import { DurableObject } from "cloudflare:workers";
import {
  CLOSE_CODES,
  LIMITS,
  cleanDisplayName,
  parseClientMessage,
  type Peer,
  type Role,
  type ServerMessage,
} from "@magnolia/shared";
import { takeToken, type Bucket } from "./windows";

/** Stored once, when the room is created. A room without this doesn't exist. */
interface RoomMeta {
  createdAt: number;
  maxParticipants: number;
  /** When the room last became empty (null while someone is in it). */
  emptySince: number | null;
}

/** Kept on each WebSocket; survives the room hibernating. */
interface Attachment extends Peer {
  bucket: Bucket;
}

export type RoomStatus = "open" | "full" | "not-found";

/**
 * One instance per room code. Uses the WebSocket Hibernation API, so a quiet room is evicted from memory
 * and costs nothing while sockets stay open. All checks that matter (capacity, existence) happen here,
 * inside the room, where requests are processed one at a time, so two people can't race past the cap.
 */
export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keep-alive pings without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Creates the room. Returns false if a room with this code already exists. */
  async create(maxParticipants: number): Promise<boolean> {
    if (await this.meta()) return false;
    const now = Date.now();
    const max = Math.min(Math.max(1, maxParticipants), LIMITS.absoluteMaxParticipants);
    await this.ctx.storage.put<RoomMeta>("meta", {
      createdAt: now,
      maxParticipants: max,
      emptySince: now,
    });
    await this.ctx.storage.setAlarm(now + LIMITS.emptyRoomTtlMs);
    return true;
  }

  async status(): Promise<RoomStatus> {
    const meta = await this.meta();
    if (!meta) return "not-found";
    return this.openSockets().length >= meta.maxParticipants ? "full" : "open";
  }

  /** Joins via WebSocket. The Worker has already checked origin, rate limits and the code. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    const meta = await this.meta();
    if (!meta) return new Response("Room not found", { status: 404 });

    const existing = this.openSockets();
    if (existing.length >= meta.maxParticipants)
      return new Response("Room is full", { status: 409 });

    const roles = new Set(existing.map((ws) => attachment(ws).role));
    const role: Role = roles.has("host") ? "guest" : "host";
    const now = Date.now();

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const you: Attachment = {
      role,
      name: "",
      bucket: { tokens: LIMITS.messageBurst, refilledAt: now },
    };
    server.serializeAttachment(you);

    if (meta.emptySince !== null) {
      await this.ctx.storage.put<RoomMeta>("meta", { ...meta, emptySince: null });
      await this.ctx.storage.setAlarm(meta.createdAt + LIMITS.maxSessionMs);
    }

    send(server, {
      type: "welcome",
      you: peerOf(you),
      peers: existing.map((ws) => peerOf(attachment(ws))),
      maxParticipants: meta.maxParticipants,
    });
    for (const ws of existing) send(ws, { type: "peer-joined", peer: peerOf(you) });

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const me = attachment(ws);
    const token = takeToken(me.bucket, Date.now(), LIMITS.messagesPerSecond, LIMITS.messageBurst);
    me.bucket = token.next;
    if (!token.allowed) {
      ws.serializeAttachment(me);
      ws.close(CLOSE_CODES.tooManyMessages, "Too many messages");
      this.peerLeft(ws, me.role);
      return;
    }

    if (byteLength(message) > LIMITS.maxMessageBytes) {
      ws.serializeAttachment(me);
      send(ws, { type: "error", code: "bad-message", message: "Message too large." });
      return;
    }

    const msg = parseClientMessage(message);
    if (!msg) {
      ws.serializeAttachment(me);
      send(ws, { type: "error", code: "bad-message", message: "Unrecognized message." });
      return;
    }

    switch (msg.type) {
      case "hello":
      case "set-name": {
        me.name = cleanDisplayName(msg.name);
        ws.serializeAttachment(me);
        for (const other of this.openSockets(ws))
          send(other, { type: "peer-updated", peer: peerOf(me) });
        return;
      }
      case "leave":
        ws.serializeAttachment(me);
        ws.close(1000, "Left the room");
        await this.peerLeft(ws, me.role);
        return;
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // 1005/1006 are reserved and can't be sent back, so reply with a normal close.
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // Already closed.
    }
    await this.peerLeft(ws, attachment(ws).role);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.peerLeft(ws, attachment(ws).role);
  }

  /** Handles both deadlines: the empty-room timeout and the maximum session length. */
  override async alarm(): Promise<void> {
    const meta = await this.meta();
    if (!meta) return;
    const now = Date.now();
    const sessionEnds = meta.createdAt + LIMITS.maxSessionMs;

    if (now >= sessionEnds) {
      for (const ws of this.openSockets()) ws.close(CLOSE_CODES.sessionEnded, "Session ended");
      await this.destroy();
      return;
    }
    if (meta.emptySince !== null && this.openSockets().length === 0) {
      const emptyEnds = meta.emptySince + LIMITS.emptyRoomTtlMs;
      if (now >= emptyEnds) {
        await this.destroy();
        return;
      }
      await this.ctx.storage.setAlarm(Math.min(emptyEnds, sessionEnds));
      return;
    }
    await this.ctx.storage.setAlarm(sessionEnds);
  }

  private async peerLeft(left: WebSocket, role: Role) {
    const remaining = this.openSockets(left);
    for (const ws of remaining) send(ws, { type: "peer-left", role });
    if (remaining.length > 0) return;
    const meta = await this.meta();
    if (!meta || meta.emptySince !== null) return;
    const now = Date.now();
    await this.ctx.storage.put<RoomMeta>("meta", { ...meta, emptySince: now });
    await this.ctx.storage.setAlarm(
      Math.min(now + LIMITS.emptyRoomTtlMs, meta.createdAt + LIMITS.maxSessionMs),
    );
  }

  private async destroy() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private meta(): Promise<RoomMeta | undefined> {
    return this.ctx.storage.get<RoomMeta>("meta");
  }

  private openSockets(except?: WebSocket): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN);
  }
}

function attachment(ws: WebSocket): Attachment {
  return ws.deserializeAttachment() as Attachment;
}

function peerOf(a: Attachment): Peer {
  return { role: a.role, name: a.name };
}

function send(ws: WebSocket, message: ServerMessage): void {
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // Socket closed mid-send; the close handler cleans up.
  }
}

function byteLength(message: string | ArrayBuffer): number {
  return typeof message === "string"
    ? new TextEncoder().encode(message).byteLength
    : message.byteLength;
}
