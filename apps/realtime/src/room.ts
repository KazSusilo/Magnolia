import { DurableObject } from "cloudflare:workers";
import {
  CLOSE_CODES,
  LIMITS,
  cleanDisplayName,
  generateRoomCode,
  parseClientMessage,
  type ClientMessage,
  type Peer,
  type Role,
  type ServerMessage,
} from "@magnolia/shared";
import { generateId, generateSecret, sameHash, sha256Hex } from "./keys";
import { takeToken, type Bucket } from "./windows";

/** Stored when the room is created. A room without this doesn't exist. */
interface RoomMeta {
  createdAt: number;
  maxParticipants: number;
  /** When the room last had nobody seated (null while someone is in it). */
  emptySince: number | null;
  /** SHA-256 of the host key. Only whoever holds the key can take the host seat. */
  hostKeyHash: string;
  /** How many times this room (and the rooms it was refreshed from) has been refreshed. */
  refreshes: number;
  /** After the guest turns a knock down, new knocks are refused until this time. */
  knocksPausedUntil?: number;
}

/**
 * A connection's state: `pending` until it says hello; `knocking` while asking the guest to let it into the
 * empty host seat; `seated` once it has a seat (host or guest).
 */
interface Attachment {
  state: "pending" | "knocking" | "seated";
  role?: Role;
  name: string;
  bucket: Bucket;
  connectedAt: number;
  lastNameAt: number;
  knockId?: string;
  knockedAt?: number;
}

export interface CreateOptions {
  /** Keeps the original start time when a room is refreshed, so refreshing can't extend the 8-hour cap. */
  createdAt?: number;
  refreshes?: number;
}

export type RoomStatus = "open" | "full" | "not-found";

/**
 * One instance per room code. Seats: one host seat (only for the holder of the room's host key) and
 * `maxParticipants - 1` guest seats. If the host's seat is empty while a guest is in the room, a newcomer
 * without the key can only "knock", and the guest decides whether to let them in (e.g. the host on a new
 * device). Requests are processed one at a time, so seats can't be double-booked.
 * Uses the WebSocket Hibernation API, so a quiet room costs nothing while sockets stay open.
 */
export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keep-alive pings without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Creates the room. Returns false if a room with this code already exists. */
  async create(
    maxParticipants: number,
    hostKeyHash: string,
    opts: CreateOptions = {},
  ): Promise<boolean> {
    if (await this.meta()) return false;
    const now = Date.now();
    const max = Math.min(Math.max(2, maxParticipants), LIMITS.absoluteMaxParticipants);
    await this.ctx.storage.put<RoomMeta>("meta", {
      createdAt: opts.createdAt ?? now,
      maxParticipants: max,
      emptySince: now,
      hostKeyHash,
      refreshes: opts.refreshes ?? 0,
    });
    await this.scheduleAlarm();
    return true;
  }

  async status(): Promise<RoomStatus> {
    const meta = await this.meta();
    if (!meta) return "not-found";
    return this.seated().length >= meta.maxParticipants ? "full" : "open";
  }

  /** Opens a WebSocket. The Worker has already checked origin, rate limits and the code. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    const meta = await this.meta();
    if (!meta) return new Response("Room not found", { status: 404 });

    // Everyone seated, plus at most one newcomer waiting to say hello or knock.
    if (this.open().length >= meta.maxParticipants + 1) {
      return new Response("Room is full", { status: 409 });
    }

    const now = Date.now();
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      state: "pending",
      name: "",
      bucket: { tokens: LIMITS.messageBurst, refilledAt: now },
      connectedAt: now,
      lastNameAt: 0,
    } satisfies Attachment);
    await this.scheduleAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const me = attachment(ws);
    const token = takeToken(me.bucket, Date.now(), LIMITS.messagesPerSecond, LIMITS.messageBurst);
    me.bucket = token.next;
    ws.serializeAttachment(me);
    if (!token.allowed) {
      ws.close(CLOSE_CODES.tooManyMessages, "Too many messages");
      await this.left(ws, me);
      return;
    }
    if (byteLength(message) > LIMITS.maxMessageBytes) {
      send(ws, { type: "error", code: "bad-message", message: "Message too large." });
      return;
    }
    const msg = parseClientMessage(message);
    if (!msg) {
      send(ws, { type: "error", code: "bad-message", message: "Unrecognized message." });
      return;
    }

    if (msg.type === "leave") {
      ws.close(1000, "Left the room");
      await this.left(ws, me);
      return;
    }
    if (me.state === "pending") {
      if (msg.type === "hello") return this.seat(ws, me, msg);
      send(ws, { type: "error", code: "bad-message", message: "Say hello first." });
      return;
    }
    if (me.state === "knocking") {
      send(ws, { type: "error", code: "not-allowed", message: "Waiting to be let in." });
      return;
    }

    switch (msg.type) {
      case "hello":
        send(ws, { type: "error", code: "bad-message", message: "Already joined." });
        return;
      case "set-name":
        return this.setName(ws, me, msg.name);
      case "knock-answer":
        return this.answerKnock(ws, me, msg.knockId, msg.allow);
      case "refresh-room":
        return this.refresh(ws, me);
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // 1005/1006 are reserved and can't be sent back, so reply with a normal close.
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // Already closed.
    }
    await this.left(ws, attachment(ws));
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.left(ws, attachment(ws));
  }

  /** Handles every deadline: hello and knock timeouts, the empty-room timeout, the 8-hour cap. */
  override async alarm(): Promise<void> {
    const meta = await this.meta();
    if (!meta) return;
    const now = Date.now();

    if (now >= meta.createdAt + LIMITS.maxSessionMs) {
      for (const ws of this.open()) ws.close(CLOSE_CODES.sessionEnded, "Session ended");
      await this.destroy();
      return;
    }
    for (const ws of this.open()) {
      const a = attachment(ws);
      if (a.state === "pending" && now >= a.connectedAt + LIMITS.helloTimeoutMs) {
        ws.close(CLOSE_CODES.helloTimedOut, "No hello received");
      } else if (a.state === "knocking" && now >= (a.knockedAt ?? 0) + LIMITS.knockTimeoutMs) {
        ws.close(CLOSE_CODES.knockTimedOut, "Nobody answered");
        this.knockEnded(a.knockId);
      }
    }
    if (
      meta.emptySince !== null &&
      this.seated().length === 0 &&
      now >= meta.emptySince + LIMITS.emptyRoomTtlMs
    ) {
      for (const ws of this.open()) ws.close(CLOSE_CODES.roomNotFound, "Room closed");
      await this.destroy();
      return;
    }
    await this.scheduleAlarm();
  }

  // --- Seats ---

  private async seat(
    ws: WebSocket,
    me: Attachment,
    hello: Extract<ClientMessage, { type: "hello" }>,
  ) {
    const meta = await this.meta();
    if (!meta) {
      ws.close(CLOSE_CODES.roomNotFound, "Room closed");
      return;
    }
    me.name = cleanDisplayName(hello.name);
    me.lastNameAt = Date.now();

    // The key holder always gets the host seat, replacing an older connection (e.g. another tab).
    if (hello.hostKey && sameHash(await sha256Hex(hello.hostKey), meta.hostKeyHash)) {
      for (const other of this.seated(ws)) {
        if (attachment(other).role === "host")
          other.close(CLOSE_CODES.replaced, "Joined elsewhere");
      }
      for (const other of this.open(ws)) {
        const a = attachment(other);
        if (a.state === "knocking") {
          other.close(CLOSE_CODES.roomFull, "The host is back");
          this.knockEnded(a.knockId);
        }
      }
      return this.seatAs(ws, me, "host");
    }

    const seated = this.seated(ws);
    const guests = seated.filter((s) => attachment(s).role === "guest");
    const hostPresent = seated.some((s) => attachment(s).role === "host");

    if (guests.length < meta.maxParticipants - 1) return this.seatAs(ws, me, "guest");

    const someoneKnocking = this.open(ws).some((s) => attachment(s).state === "knocking");
    if (!hostPresent && (meta.knocksPausedUntil ?? 0) > Date.now()) {
      ws.close(CLOSE_CODES.notLetIn, "Not accepting requests right now");
      return;
    }
    if (!hostPresent && !someoneKnocking) {
      me.state = "knocking";
      me.knockId = generateId();
      me.knockedAt = Date.now();
      ws.serializeAttachment(me);
      send(ws, { type: "waiting-for-approval" });
      for (const g of guests) send(g, { type: "knock", knockId: me.knockId, name: me.name });
      await this.scheduleAlarm();
      return;
    }

    ws.close(CLOSE_CODES.roomFull, "Room is full");
  }

  private async seatAs(ws: WebSocket, me: Attachment, role: Role, newHostKey?: string) {
    const others = this.seated(ws);
    me.state = "seated";
    me.role = role;
    delete me.knockId;
    delete me.knockedAt;
    ws.serializeAttachment(me);

    const meta = await this.meta();
    if (meta && meta.emptySince !== null) {
      await this.ctx.storage.put<RoomMeta>("meta", { ...meta, emptySince: null });
    }
    await this.scheduleAlarm();

    send(ws, {
      type: "welcome",
      you: peerOf(me),
      peers: others.map((o) => peerOf(attachment(o))),
      maxParticipants: meta?.maxParticipants ?? LIMITS.defaultMaxParticipants,
      ...(newHostKey ? { hostKey: newHostKey } : {}),
    });
    for (const o of others) send(o, { type: "peer-joined", peer: peerOf(me) });
  }

  private async answerKnock(ws: WebSocket, me: Attachment, knockId: string, allow: boolean) {
    if (me.role !== "guest") {
      send(ws, { type: "error", code: "not-allowed", message: "Only the guest can answer." });
      return;
    }
    const knocker = this.open(ws).find((s) => {
      const a = attachment(s);
      return a.state === "knocking" && a.knockId === knockId;
    });
    if (!knocker) return; // already answered, timed out, or gone
    const k = attachment(knocker);
    this.knockEnded(knockId);

    if (!allow) {
      knocker.close(CLOSE_CODES.notLetIn, "Not let in");
      const meta = await this.meta();
      if (meta) {
        await this.ctx.storage.put<RoomMeta>("meta", {
          ...meta,
          knocksPausedUntil: Date.now() + LIMITS.knockCooldownMs,
        });
      }
      await this.scheduleAlarm();
      return;
    }
    if (this.seated().some((s) => attachment(s).role === "host")) {
      knocker.close(CLOSE_CODES.roomFull, "The host is back");
      return;
    }
    // Let in as host with a brand-new key (the old one is presumably on a dead device).
    const meta = await this.meta();
    if (!meta) return;
    const hostKey = generateSecret();
    await this.ctx.storage.put<RoomMeta>("meta", {
      ...meta,
      hostKeyHash: await sha256Hex(hostKey),
    });
    await this.seatAs(knocker, k, "host", hostKey);
  }

  /** Host only: create a fresh room with a new code and key, remove everyone else, delete this room. */
  private async refresh(ws: WebSocket, me: Attachment) {
    if (me.role !== "host") {
      send(ws, {
        type: "error",
        code: "not-allowed",
        message: "Only the host can refresh the room.",
      });
      return;
    }
    const meta = await this.meta();
    if (!meta) return;
    if (meta.refreshes >= LIMITS.maxRoomRefreshes) {
      send(ws, {
        type: "error",
        code: "rate-limited",
        message: "This room can't be refreshed again.",
      });
      return;
    }

    const hostKey = generateSecret();
    const hostKeyHash = await sha256Hex(hostKey);
    let code: string | null = null;
    for (let attempt = 0; attempt < 5 && !code; attempt++) {
      const candidate = generateRoomCode();
      const next = this.env.ROOMS.get(this.env.ROOMS.idFromName(candidate));
      const ok = await next.create(meta.maxParticipants, hostKeyHash, {
        createdAt: meta.createdAt,
        refreshes: meta.refreshes + 1,
      });
      if (ok) code = candidate;
    }
    if (!code) {
      send(ws, {
        type: "error",
        code: "rate-limited",
        message: "Couldn't refresh right now. Try again.",
      });
      return;
    }

    send(ws, { type: "room-moved", code, hostKey });
    for (const other of this.open(ws)) other.close(CLOSE_CODES.removed, "Removed by the host");
    ws.close(CLOSE_CODES.moved, "Moved to a new room");
    await this.destroy();
  }

  private setName(ws: WebSocket, me: Attachment, raw: string) {
    const now = Date.now();
    if (now - me.lastNameAt < LIMITS.nameChangeIntervalMs) {
      send(ws, { type: "error", code: "rate-limited", message: "Changing names too quickly." });
      return;
    }
    me.name = cleanDisplayName(raw);
    me.lastNameAt = now;
    ws.serializeAttachment(me);
    for (const other of this.seated(ws)) send(other, { type: "peer-updated", peer: peerOf(me) });
  }

  /** Someone left (closed, dropped, or was disconnected): tell the others; start the empty timer if needed. */
  private async left(ws: WebSocket, me: Attachment) {
    if (me.state === "knocking") this.knockEnded(me.knockId);
    if (me.state === "seated" && me.role) {
      for (const other of this.seated(ws)) send(other, { type: "peer-left", role: me.role });
    }
    const meta = await this.meta();
    if (meta && this.seated(ws).length === 0 && meta.emptySince === null) {
      await this.ctx.storage.put<RoomMeta>("meta", { ...meta, emptySince: Date.now() });
    }
    await this.scheduleAlarm();
  }

  private knockEnded(knockId: string | undefined) {
    if (!knockId) return;
    for (const g of this.seated()) {
      if (attachment(g).role === "guest") send(g, { type: "knock-ended", knockId });
    }
  }

  /** Sets the alarm to the earliest upcoming deadline. */
  private async scheduleAlarm() {
    const meta = await this.meta();
    if (!meta) return;
    const deadlines = [meta.createdAt + LIMITS.maxSessionMs];
    if (meta.emptySince !== null) deadlines.push(meta.emptySince + LIMITS.emptyRoomTtlMs);
    for (const ws of this.open()) {
      const a = attachment(ws);
      if (a.state === "pending") deadlines.push(a.connectedAt + LIMITS.helloTimeoutMs);
      if (a.state === "knocking") deadlines.push((a.knockedAt ?? 0) + LIMITS.knockTimeoutMs);
    }
    await this.ctx.storage.setAlarm(Math.min(...deadlines));
  }

  private async destroy() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private meta(): Promise<RoomMeta | undefined> {
    return this.ctx.storage.get<RoomMeta>("meta");
  }

  private open(except?: WebSocket): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN);
  }

  private seated(except?: WebSocket): WebSocket[] {
    return this.open(except).filter((ws) => attachment(ws).state === "seated");
  }
}

function attachment(ws: WebSocket): Attachment {
  return ws.deserializeAttachment() as Attachment;
}

function peerOf(a: Attachment): Peer {
  return { role: a.role ?? "guest", name: a.name };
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
