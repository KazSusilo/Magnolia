import { DurableObject } from "cloudflare:workers";
import { LIMITS, parseClientMessage, type Role, type ServerMessage } from "@magnolia/shared";

interface Attachment {
  role: Role;
}

/** App-defined WebSocket close codes (4000-4999 are reserved for applications). */
export const CLOSE_ROOM_FULL = 4003;

/**
 * One instance per room code. Uses the WebSocket Hibernation API, so a room where nobody is
 * sending messages is evicted from memory and costs nothing while the sockets stay open.
 */
export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keep-alive pings without waking the room (limit #10).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  override async fetch(): Promise<Response> {
    const maxParticipants = LIMITS.defaultMaxParticipants;
    const existing = this.openSockets();
    const { 0: client, 1: server } = new WebSocketPair();

    if (existing.length >= maxParticipants) {
      server.accept();
      send(server, { type: "error", code: "room-full", message: "This room is already full." });
      server.close(CLOSE_ROOM_FULL, "Room is full");
      return new Response(null, { status: 101, webSocket: client });
    }

    const taken = new Set(existing.map((ws) => readAttachment(ws)?.role));
    const role: Role = taken.has("host") ? "guest" : "host";

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role } satisfies Attachment);

    const participantCount = existing.length + 1;
    send(server, { type: "welcome", role, participantCount, maxParticipants });
    for (const ws of existing) send(ws, { type: "peer-joined", participantCount });

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (byteLength(message) > LIMITS.maxMessageBytes) {
      send(ws, { type: "error", code: "bad-message", message: "Message too large." });
      return;
    }
    const msg = parseClientMessage(message);
    if (!msg) {
      send(ws, { type: "error", code: "bad-message", message: "Unrecognized message." });
      return;
    }
    switch (msg.type) {
      case "leave":
        ws.close(1000, "Left the room");
        this.notifyPeerLeft(ws);
        break;
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // 1005/1006 are reserved and can't be sent back, so reply with a normal close.
    const replyCode = code === 1005 || code === 1006 ? 1000 : code;
    try {
      ws.close(replyCode, reason);
    } catch {
      // Already closed.
    }
    this.notifyPeerLeft(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.notifyPeerLeft(ws);
  }

  private openSockets(except?: WebSocket): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN);
  }

  private notifyPeerLeft(left: WebSocket): void {
    const remaining = this.openSockets(left);
    for (const ws of remaining) send(ws, { type: "peer-left", participantCount: remaining.length });
  }
}

function send(ws: WebSocket, message: ServerMessage): void {
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // Socket closed mid-send; the close handler will clean up.
  }
}

function readAttachment(ws: WebSocket): Attachment | null {
  return (ws.deserializeAttachment() as Attachment | null) ?? null;
}

function byteLength(message: string | ArrayBuffer): number {
  return typeof message === "string"
    ? new TextEncoder().encode(message).byteLength
    : message.byteLength;
}
