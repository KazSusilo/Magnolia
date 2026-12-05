import { DurableObject } from "cloudflare:workers";
import {
  CLOSE_CODES,
  DEFAULT_BOOTH,
  LIMITS,
  STEPS,
  type BoothState,
  cleanDisplayName,
  generateRoomCode,
  parseClientMessage,
  type ClientMessage,
  type Peer,
  type Role,
  type ServerMessage,
  type Signal,
} from "@magnolia/shared";
import { limiterFor, limiterName, networkKey } from "./identity";
import { generateSecret, sameHash, sha256Hex } from "./keys";
import { takeToken, type Bucket } from "./windows";

/** One seat: seat 0 is the host's, the rest are guests'. */
interface Seat {
  /** SHA-256 of the seat's current key (null until someone first sits here). Only one key works at a time. */
  keyHash: string | null;
}

/** Stored when the room is created. A room without this doesn't exist. */
interface RoomMeta {
  createdAt: number;
  maxParticipants: number;
  /** When the room last had nobody seated (null while someone is in it). */
  emptySince: number | null;
  seats: Seat[];
  /** Whether the host has sat down at least once (until then, the host seat is only for the creator's key). */
  hostArrived: boolean;
  /** How many times this room (and the rooms it was refreshed from) has been refreshed. */
  refreshes: number;
  /** The booth's layout and sides, saved when the last person leaves (while anyone's here, see Attachment). */
  booth?: BoothState;
  boothVersion?: number;
}

/**
 * A connection's state: `pending` until it says hello, then `seated` in seat number `seat`. `closed` once we
 * closed it ourselves (replaced by a newer connection, or silent too long), so its late close event is ignored.
 */
interface Attachment {
  state: "pending" | "seated" | "closed";
  seat?: number;
  /** The device ID from the URL (for its rejoin pass and room limits). */
  device?: string;
  /** The (hashed) network limiter this connection came from, so Refresh room counts toward its daily rooms. */
  network?: string;
  /** Last time we heard anything but a keep-alive (keep-alives are tracked by the runtime). */
  lastSeenAt?: number;
  name: string;
  bucket: Bucket;
  connectedAt: number;
  lastNameAt: number;
  /** This seat's hourly budget (seated only). Kept here so it survives the room being unloaded from memory. */
  budget?: Budget;
  /**
   * The booth's layout and sides, and when they last changed. Every seated connection holds the same copy (no
   * storage write per change, and it survives the room being unloaded between messages).
   */
  booth?: BoothState;
  /** Which copy is newest (every change bumps it). */
  boothVersion?: number;
  /** When the layout, sides or step last changed (for the half-second gap; Ready doesn't count). */
  boothChangedAt?: number;
}

/** Messages and wake-ups a seat has used this hour. */
interface Budget {
  count: number;
  wakes: number;
  lastAt: number;
  resetAt: number;
}

/** The strictest of several budgets for the same seat (never lets a reconnect or takeover lower the count). */
function strictest(budgets: Array<Budget | undefined>, now: number): Budget | undefined {
  const live = budgets.filter((b): b is Budget => !!b && now < b.resetAt);
  if (live.length === 0) return undefined;
  return {
    count: Math.max(...live.map((b) => b.count)),
    wakes: Math.max(...live.map((b) => b.wakes)),
    lastAt: Math.max(...live.map((b) => b.lastAt)),
    resetAt: Math.min(...live.map((b) => b.resetAt)),
  };
}

export interface CreateOptions {
  /** Keeps the original start time when a room is refreshed, so refreshing can't extend the 8-hour cap. */
  createdAt?: number;
  refreshes?: number;
  /** Refresh room keeps the layout and sides (the couple carries on in the new booth). */
  booth?: BoothState;
}

/** "refreshed" / "ended": the code was real but is retired (see LIMITS.retiredCodeTtlMs). */
export type RoomStatus = "open" | "full" | "not-found" | "refreshed" | "ended";

/** Kept for a day after a room is refreshed or ends, instead of the room itself. */
interface Retired {
  reason: "refreshed" | "ended";
  until: number;
}

const HOST_SEAT = 0;
const NOBODY_READY: BoothState["ready"] = { host: false, guest: false };
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * One instance per room code, with `maxParticipants` seats (seat 0 is the host's). Each seat has one secret
 * key, kept by whoever sits there, so a dropped connection gets its own seat back from any network.
 *
 * Joining without a key (a new device) takes an empty seat and gets a new key; that seat's old key stops
 * working. Anyone with the code can do that, by design: a leaked code means making a new room anyway.
 * Requests are processed one at a time, so seats can't be double-booked.
 * Uses the WebSocket Hibernation API, so a quiet room costs nothing while sockets stay open.
 */
export class Room extends DurableObject<Env> {
  /** A refresh is in progress (it waits on creating the new room, during which more messages can arrive). */
  private refreshing = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keep-alive pings without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** Creates the room with the host's seat key. Returns false if a room with this code already exists. */
  async create(
    maxParticipants: number,
    hostKeyHash: string,
    opts: CreateOptions = {},
    code?: string,
  ): Promise<boolean> {
    if (await this.meta()) return false;
    // A retired code isn't handed to anyone new while old links to it may still be around.
    const retired = await this.retired();
    if (retired && retired.until > Date.now()) return false;
    const now = Date.now();
    const max = Math.min(Math.max(2, maxParticipants), LIMITS.absoluteMaxParticipants);
    const seats: Seat[] = Array.from({ length: max }, () => ({ keyHash: null }));
    seats[HOST_SEAT] = { keyHash: hostKeyHash };
    await this.ctx.storage.put<RoomMeta>("meta", {
      createdAt: opts.createdAt ?? now,
      maxParticipants: max,
      emptySince: now,
      seats,
      hostArrived: false,
      refreshes: opts.refreshes ?? 0,
      ...(opts.booth ? { booth: opts.booth } : {}),
    });
    if (code) await this.ctx.storage.put("code", code);
    await this.scheduleAlarm();
    return true;
  }

  async status(): Promise<RoomStatus> {
    const meta = await this.meta();
    if (!meta) {
      const retired = await this.retired();
      return retired && retired.until > Date.now() ? retired.reason : "not-found";
    }
    // Silent connections don't count (but aren't removed here: that happens quietly when someone joins).
    const live = this.seated().filter((ws) => !this.isStale(ws, Date.now()));
    return live.length >= meta.maxParticipants ? "full" : "open";
  }

  /** Opens a WebSocket. The Worker has already checked origin, rate limits and the code. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    const meta = await this.meta();
    if (!meta) return new Response("Room not found", { status: 404 });

    // Everyone seated, plus one newcomer saying hello (e.g. someone back with their key while their old
    // connection still looks alive).
    if (this.open().length >= meta.maxParticipants + 1) {
      return new Response("Room is full", { status: 409 });
    }

    const now = Date.now();
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const device = new URL(request.url).searchParams.get("device") ?? undefined;
    server.serializeAttachment({
      state: "pending",
      device,
      network: device
        ? await limiterName(this.env, "ip", networkKey(request, this.env, device))
        : undefined,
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
    if (me.state === "closed") return;
    const token = takeToken(me.bucket, Date.now(), LIMITS.messagesPerSecond, LIMITS.messageBurst);
    me.bucket = token.next;
    me.lastSeenAt = Date.now();
    const allowed = token.allowed && this.takeSeatBudget(me);
    ws.serializeAttachment(me);
    if (!allowed) {
      ws.close(CLOSE_CODES.tooManyMessages, "Too many messages");
      await this.left(ws, me);
      return;
    }
    const msg = byteLength(message) > LIMITS.maxMessageBytes ? null : parseClientMessage(message);
    if (!msg) {
      // Before hello, the only valid message is hello: anything else closes the connection.
      if (me.state === "pending") return ws.close(CLOSE_CODES.badMessage, "Say hello first");
      const tooBig = byteLength(message) > LIMITS.maxMessageBytes;
      send(ws, {
        type: "error",
        code: "bad-message",
        message: tooBig ? "Message too large." : "Unrecognized message.",
      });
      return;
    }

    if (msg.type === "leave") {
      ws.close(1000, "Left the room");
      await this.left(ws, me);
      return;
    }
    if (me.state === "pending") {
      if (msg.type === "hello") return this.sit(ws, me, msg);
      ws.close(CLOSE_CODES.badMessage, "Say hello first");
      return;
    }

    switch (msg.type) {
      case "hello":
        send(ws, { type: "error", code: "bad-message", message: "Already joined." });
        return;
      case "set-name":
        return this.setName(ws, me, msg.name);
      case "refresh-room":
        return this.refresh(ws, me);
      case "signal":
        return this.relaySignal(ws, me, msg.signal);
      case "set-layout":
        // Only while choosing; a new layout clears both Readys (you agree on the final choice).
        return this.changeBooth(ws, me, (b) =>
          b.step === "layout" ? { ...b, layout: msg.layout, ready: NOBODY_READY } : b,
        );
      case "swap-sides":
        return this.changeBooth(ws, me, (b) => ({
          ...b,
          left: b.left === "host" ? "guest" : "host",
        }));
      case "step-back": {
        return this.changeBooth(ws, me, (b) => {
          const i = STEPS.indexOf(b.step);
          return i > 0 ? { ...b, step: STEPS[i - 1]!, ready: NOBODY_READY } : b;
        });
      }
      case "set-ready":
        // No half-second gap: two Readys at the same instant must both count.
        return this.changeBooth(
          ws,
          me,
          (b) => {
            if (b.step !== "layout") return b; // (the Shoot step has no Ready yet)
            // A Ready for a layout your partner just switched away from doesn't count.
            if (msg.layout !== b.layout) return b;
            const ready = { ...b.ready, [roleOf(me)]: msg.ready };
            // Both of you here (a connection gone silent doesn't count) and ready: move on together.
            const now = Date.now();
            const bothHere = this.seated().filter((w) => !this.isStale(w, now)).length >= 2;
            return ready.host && ready.guest && bothHere
              ? { ...b, step: "shoot", ready: NOBODY_READY }
              : { ...b, ready };
          },
          { gap: false },
        );
    }
  }

  /**
   * The booth's state: the newest copy any connection holds (including one that's just being replaced, e.g. your
   * own old connection after a network change), else as saved when the last person left, else new.
   */
  private async currentBooth(
    except?: WebSocket,
  ): Promise<{ booth: BoothState; version: number; changedAt: number }> {
    // The saved copy (with its version) counts too, so an old connection's copy can't win over it.
    const meta = await this.meta();
    let latest: { booth: BoothState; version: number; changedAt: number } | null = meta?.booth
      ? { booth: meta.booth, version: meta.boothVersion ?? 0, changedAt: 0 }
      : null;
    for (const other of this.ctx.getWebSockets()) {
      if (other === except) continue;
      const a = attachment(other);
      if (a.booth && (!latest || (a.boothVersion ?? 0) > latest.version)) {
        latest = { booth: a.booth, version: a.boothVersion ?? 0, changedAt: a.boothChangedAt ?? 0 };
      }
    }
    return latest ?? { booth: DEFAULT_BOOTH, version: 0, changedAt: 0 };
  }

  /**
   * A booth change from someone seated (a group decision: either person). The room's answer is what both screens
   * show. Layout, sides and step changes closer together than boothChangeGapMs are ignored (no flickering the
   * partner's screen; two clicks at the same instant: the first wins); Ready has no gap. A change that changes
   * nothing is ignored (and doesn't start the gap). No storage write.
   */
  private async changeBooth(
    ws: WebSocket,
    me: Attachment,
    change: (b: BoothState) => BoothState,
    { gap = true }: { gap?: boolean } = {},
  ) {
    const now = Date.now();
    const current = await this.currentBooth();
    if (gap && now - current.changedAt < LIMITS.boothChangeGapMs) return;
    const booth = change(current.booth);
    if (JSON.stringify(booth) === JSON.stringify(current.booth)) return;
    this.shareBooth(booth, current.version + 1, gap ? now : current.changedAt, roleOf(me), ws, me);
  }

  /** Gives every seated connection the same copy of the booth, and tells them. */
  private shareBooth(
    booth: BoothState,
    version: number,
    changedAt: number,
    by: Role,
    ws?: WebSocket,
    me?: Attachment,
  ) {
    if (ws && me) {
      me.booth = booth;
      me.boothVersion = version;
      me.boothChangedAt = changedAt;
      ws.serializeAttachment(me);
    }
    const others = this.seated(ws);
    for (const other of others) {
      other.serializeAttachment({
        ...attachment(other),
        booth,
        boothVersion: version,
        boothChangedAt: changedAt,
      });
    }
    const update: ServerMessage = { type: "booth", booth, by };
    for (const socket of ws ? [ws, ...others] : others) send(socket, update);
  }

  /**
   * Counts one message against this seat's hourly budget. False once it's used up. The budget lives in the
   * connection's attachment (no storage write per message, and it survives the room being unloaded between
   * messages, which a quiet room is after ~10 s: exactly the gap a slow-drip attack uses).
   */
  private takeSeatBudget(me: Attachment): boolean {
    // Connections still saying hello get exactly one message (the hello), so they need no budget.
    if (me.state !== "seated") return true;
    const now = Date.now();
    if (!me.budget || now >= me.budget.resetAt) {
      me.budget = { count: 0, wakes: 0, lastAt: 0, resetAt: now + HOUR_MS };
    }
    const b = me.budget;
    b.count++;
    if (now - b.lastAt > LIMITS.wakeGapMs) b.wakes++;
    b.lastAt = now;
    return b.count <= LIMITS.seatMessagesPerHour && b.wakes <= LIMITS.seatWakesPerHour;
  }

  /**
   * Passes a video setup message to the partner: only from someone seated, only to the other seated person,
   * and only the parsed (validated, size-capped) fields. No storage, no reply: the cheapest path we have.
   */
  private relaySignal(ws: WebSocket, me: Attachment, signal: Signal) {
    const from = roleOf(me);
    for (const other of this.seated(ws)) {
      if (attachment(other).seat !== me.seat) send(other, { type: "signal", from, signal });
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

  /** Handles every deadline: hello timeouts, the empty-room timeout, the 8-hour cap. */
  override async alarm(): Promise<void> {
    const meta = await this.meta();
    const now = Date.now();
    if (!meta) {
      // A retired code's note has expired: forget it completely.
      const retired = await this.retired();
      if (retired && now >= retired.until) await this.ctx.storage.deleteAll();
      return;
    }

    if (now >= meta.createdAt + LIMITS.maxSessionMs) {
      for (const ws of this.open()) ws.close(CLOSE_CODES.sessionEnded, "Session ended");
      await this.retire("ended");
      return;
    }
    for (const ws of this.open()) {
      const a = attachment(ws);
      if (a.state === "pending" && now >= a.connectedAt + LIMITS.helloTimeoutMs) {
        ws.close(CLOSE_CODES.helloTimedOut, "No hello received");
      }
    }
    if (
      meta.emptySince !== null &&
      this.seated().length === 0 &&
      now >= meta.emptySince + LIMITS.emptyRoomTtlMs
    ) {
      for (const ws of this.open()) ws.close(CLOSE_CODES.roomNotFound, "Room closed");
      await this.retire("ended");
      return;
    }
    await this.scheduleAlarm();
  }

  // --- Seats ---

  /**
   * Gives a newcomer a seat:
   * 1. A valid seat key → that seat, replacing an older connection still in it (another tab, a dropped one).
   * 2. No (valid) key → an empty seat, with a new key (the seat's old key stops working). The host seat is
   *    used only once its host has been and gone, and only when no guest seat is free.
   * 3. Otherwise the room is full.
   */
  private async sit(
    ws: WebSocket,
    me: Attachment,
    hello: Extract<ClientMessage, { type: "hello" }>,
  ) {
    // Hash first: from reading the seats to saving them there must be no other awaits, or two people
    // joining at the same instant could both read the same seats and one would overwrite the other's key.
    const givenHash = hello.seatKey ? await sha256Hex(hello.seatKey) : null;
    const newKey = generateSecret();
    const newKeyHash = await sha256Hex(newKey);
    // Free silent seats, except the one this person holds the key to (they're about to replace it quietly,
    // so their partner sees no "left, then joined" flicker).
    const before = givenHash ? await this.meta() : undefined;
    const mySeat = before?.seats.findIndex(
      (s) => s.keyHash !== null && sameHash(givenHash!, s.keyHash),
    );
    await this.freeStaleSeats(ws, mySeat ?? -1);

    const meta = await this.meta();
    if (!meta) {
      ws.close(CLOSE_CODES.roomNotFound, "Room closed");
      return;
    }
    me.name = cleanDisplayName(hello.name); // (not a "change": renaming right after joining is fine)

    if (givenHash) {
      const seat = meta.seats.findIndex(
        (s) => s.keyHash !== null && sameHash(givenHash, s.keyHash),
      );
      if (seat >= 0) {
        // Replace an older connection in this seat (another tab, or one that dropped silently). It's marked
        // closed first, so its late close event doesn't tell the partner "they left".
        for (const other of this.inSeat(seat, ws)) {
          other.serializeAttachment({ ...attachment(other), state: "closed" });
          other.close(CLOSE_CODES.replaced, "Joined elsewhere");
        }
        return this.seatAs(ws, me, meta, seat);
      }
    }

    const taken = new Set(this.seated(ws).map((s) => attachment(s).seat));
    const freeGuestSeat = meta.seats.findIndex((_, i) => i !== HOST_SEAT && !taken.has(i));
    const seat =
      freeGuestSeat >= 0
        ? freeGuestSeat
        : meta.hostArrived && !taken.has(HOST_SEAT)
          ? HOST_SEAT
          : -1;
    if (seat < 0) {
      ws.close(CLOSE_CODES.roomFull, "Room is full");
      return;
    }
    // Someone else held this seat (with a key we're now revoking): their partner should know it's a new person.
    const takeover = meta.seats[seat]!.keyHash !== null;
    meta.seats[seat] = { keyHash: newKeyHash };
    return this.seatAs(ws, me, meta, seat, newKey, takeover);
  }

  private async seatAs(
    ws: WebSocket,
    me: Attachment,
    meta: RoomMeta,
    seat: number,
    newKey?: string,
    takeover = false,
  ) {
    const others = this.seated(ws);
    me.state = "seated";
    me.seat = seat;
    // Taking a seat back (reconnect, reload, takeover) continues its hourly budget: from the seat's previous
    // connection if it's still around, or from what was saved when it left.
    const saved = await this.ctx.storage.get<Record<number, Budget>>("budgets");
    const previous = this.ctx
      .getWebSockets()
      .filter((o) => o !== ws && attachment(o).seat === seat)
      .map((o) => attachment(o).budget);
    me.budget = strictest([saved?.[seat], ...previous], Date.now());
    const current = await this.currentBooth(ws);
    me.booth = current.booth;
    me.boothVersion = current.version;
    me.boothChangedAt = current.changedAt;
    ws.serializeAttachment(me);

    await this.ctx.storage.put<RoomMeta>("meta", {
      ...meta,
      emptySince: null,
      hostArrived: meta.hostArrived || seat === HOST_SEAT,
    });
    await this.scheduleAlarm();

    send(ws, {
      type: "welcome",
      you: peerOf(me),
      peers: others.map((o) => peerOf(attachment(o))),
      maxParticipants: meta.maxParticipants,
      ...(newKey ? { seatKey: newKey } : {}),
      booth: me.booth!,
    });
    for (const o of others) {
      send(o, { type: "peer-joined", peer: peerOf(me), ...(takeover ? { takeover: true } : {}) });
    }

    // This device may reconnect to this room without a code check until the room's time is up.
    if (me.device) {
      try {
        const code = await this.code();
        if (code) {
          const device = await limiterFor(this.env, "device", me.device);
          await device.grantRejoinPass(code, meta.createdAt + LIMITS.maxSessionMs);
        }
      } catch {
        // Not critical: without it, a reconnect just goes through a normal check.
      }
    }
  }

  /** Host only: create a fresh room with a new code and key, remove everyone else, delete this room. */
  private async refresh(ws: WebSocket, me: Attachment) {
    if (this.refreshing) {
      // A second press while the first is still running: don't make a second room.
      send(ws, { type: "error", code: "rate-limited", message: "Already refreshing." });
      return;
    }
    this.refreshing = true;
    try {
      await this.doRefresh(ws, me);
    } finally {
      this.refreshing = false;
    }
  }

  private async doRefresh(ws: WebSocket, me: Attachment) {
    if (me.seat !== HOST_SEAT) {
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

    // A refresh makes a new room, so it counts toward the same daily limits as creating one.
    const counters = await this.roomCounters(me);
    for (const [i, c] of counters.entries()) {
      const limit = i === 0 ? LIMITS.roomsCreatedPerDevicePerDay : LIMITS.roomsCreatedPerIpPerDay;
      if (!(await c.consume("rooms", limit, DAY_MS)).allowed) {
        for (const done of counters.slice(0, i)) await done.refund("rooms");
        send(ws, {
          type: "error",
          code: "rate-limited",
          message: "You've made a lot of booths today. Please try again later.",
        });
        return;
      }
    }

    const seatKey = generateSecret();
    const hostKeyHash = await sha256Hex(seatKey);
    let code: string | null = null;
    for (let attempt = 0; attempt < 5 && !code; attempt++) {
      const candidate = generateRoomCode();
      const next = this.env.ROOMS.get(this.env.ROOMS.idFromName(candidate));
      const ok = await next.create(
        meta.maxParticipants,
        hostKeyHash,
        {
          createdAt: meta.createdAt,
          refreshes: meta.refreshes + 1,
          // The layout and sides carry over; the new booth starts on Layout with nobody ready (the next
          // partner hasn't agreed to anything yet).
          booth: { ...(await this.currentBooth()).booth, step: "layout", ready: NOBODY_READY },
        },
        candidate,
      );
      if (ok) code = candidate;
    }
    if (!code) {
      for (const c of counters) await c.refund("rooms");
      send(ws, {
        type: "error",
        code: "rate-limited",
        message: "Couldn't refresh right now. Try again.",
      });
      return;
    }

    send(ws, { type: "room-moved", code, seatKey });
    for (const other of this.open(ws)) other.close(CLOSE_CODES.removed, "Removed by the host");
    ws.close(CLOSE_CODES.moved, "Moved to a new room");
    await this.retire("refreshed");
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
    // Keep the seat's budget for whoever takes the seat next (one storage write per departure).
    if (me.state === "seated" && me.budget) {
      const saved = (await this.ctx.storage.get<Record<number, Budget>>("budgets")) ?? {};
      const kept = strictest([saved[me.seat!], me.budget], Date.now());
      if (kept) await this.ctx.storage.put("budgets", { ...saved, [me.seat!]: kept });
    }
    // Not if a newer connection already took this seat (that person is still here).
    if (me.state === "seated" && this.inSeat(me.seat!, ws).length === 0) {
      for (const other of this.seated(ws)) send(other, { type: "peer-left", role: roleOf(me) });
      const current = await this.currentBooth(ws);
      if (current.booth.ready.host || current.booth.ready.guest) {
        const booth = { ...current.booth, ready: NOBODY_READY };
        me.booth = booth;
        this.shareBooth(booth, current.version + 1, current.changedAt, roleOf(me));
      }
    }
    const meta = await this.meta();
    if (meta && this.seated(ws).length === 0 && meta.emptySince === null) {
      // The last one out: keep the booth's layout and sides for when they come back (same write as before).
      await this.ctx.storage.put<RoomMeta>("meta", {
        ...meta,
        emptySince: Date.now(),
        ...(me.booth ? { booth: me.booth, boothVersion: me.boothVersion ?? 0 } : {}),
      });
    }
    await this.scheduleAlarm();
  }

  /**
   * Frees seats whose connection has gone silent (no message or keep-alive for `staleSeatMs`), e.g. a phone
   * that lost signal without the connection closing. Checked whenever someone joins or checks the code, so a
   * dead connection can't keep a seat (or keep the booth "full") for minutes. Costs nothing extra.
   */
  private async freeStaleSeats(except: WebSocket, keepSeat: number) {
    const now = Date.now();
    for (const ws of this.seated(except)) {
      const a = attachment(ws);
      if (a.seat === keepSeat || !this.isStale(ws, now)) continue;
      ws.serializeAttachment({ ...a, state: "closed" });
      try {
        ws.close(CLOSE_CODES.noResponse, "No response");
      } catch {
        // already gone
      }
      await this.left(ws, a);
    }
  }

  /** Nothing heard from this connection (no message, no keep-alive) for `staleSeatMs`. */
  private isStale(ws: WebSocket, now: number): boolean {
    const a = attachment(ws);
    const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
    return now - Math.max(ping, a.lastSeenAt ?? 0, a.connectedAt) >= LIMITS.staleSeatMs;
  }

  /** The host's device and network room counters (device first). */
  private async roomCounters(me: Attachment) {
    const counters = [];
    if (me.device) counters.push(await limiterFor(this.env, "device", me.device));
    if (me.network) counters.push(this.env.LIMITER.get(this.env.LIMITER.idFromName(me.network)));
    return counters;
  }

  /** This room's code (its Durable Object name). */
  private async code(): Promise<string | null> {
    return (await this.ctx.storage.get<string>("code")) ?? null;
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
    }
    await this.ctx.storage.setAlarm(Math.min(...deadlines));
  }

  /** Deletes the room, keeping only a small "refreshed"/"ended" note for a day (then that's deleted too). */
  private async retire(reason: Retired["reason"]) {
    const until = Date.now() + LIMITS.retiredCodeTtlMs;
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.put<Retired>("retired", { reason, until });
    await this.ctx.storage.setAlarm(until);
  }

  private retired(): Promise<Retired | undefined> {
    return this.ctx.storage.get<Retired>("retired");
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

  private inSeat(seat: number, except?: WebSocket): WebSocket[] {
    return this.seated(except).filter((ws) => attachment(ws).seat === seat);
  }
}

function attachment(ws: WebSocket): Attachment {
  return ws.deserializeAttachment() as Attachment;
}

function roleOf(a: Attachment): Role {
  return a.seat === HOST_SEAT ? "host" : "guest";
}

function peerOf(a: Attachment): Peer {
  return { role: roleOf(a), name: a.name };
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
