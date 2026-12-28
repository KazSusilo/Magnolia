import { DurableObject } from "cloudflare:workers";
import { type BoothEnded, newBoothId, sendBoothEnded } from "./stats";
import {
  CLOSE_CODES,
  DEFAULT_BOOTH,
  LIMITS,
  STEPS,
  type BoothState,
  LAYOUTS,
  ROLL_MS,
  activityAvailable,
  previewActivities,
  rollActivity,
  rollableActivities,
  type ActivityId,
  arrivalColour,
  canSwap,
  cardFull,
  plausibleCardDate,
  emptyCard,
  placePhoto,
  cleanDisplayName,
  colourMatchFor,
  colourScore,
  DEFAULT_COLOUR_MATCH,
  EARLY_LOCK_MS,
  LOCK_GRACE_MS,
  matchOutcome,
  newColourMatch,
  randomColour,
  roundPoint,
  sameSettings,
  type ColourSettings,
  type Hsb,
  DEFAULT_DIALED_IN,
  DIALED_EARLY_LOCK_MS,
  DIALED_LOCK_GRACE_MS,
  dialedInFor,
  dialedTimes,
  dialedOutcome,
  keptPitch,
  newDialedIn,
  pitchPoint,
  pitchScore,
  randomNote,
  sameDialedSettings,
  DEFAULT_STACKED,
  STACKED_EARLY_LOCK_MS,
  STACKED_LOCK_GRACE_MS,
  STACKED_NEXT_START_MS,
  STACKED_READY_START_MS,
  STACKED_SET_SIZE,
  STACKED_AUTO_LOCK_MS,
  STACKED_CUT_OFFS,
  STACKED_LEVELS,
  STACKED_RECENT,
  STACKED_REPEATS,
  STACKED_SLICES_PER_HOUR,
  decodePile,
  encodePile,
  stackedCodeFingerprint,
  stackedFingerprint,
  stackedJob,
  stackedSliceChecks,
  stackedWork,
  type StackedDifficulty,
  type StackedJob,
  type StackedPile,
  newStacked,
  pileCount,
  sameStackedSettings,
  stackedFor,
  stackedKeptMs,
  stackedOutcome,
  STACKED_ROUNDS,
  stackedRounds,
  STACKED_SHORT_ROUNDS,
  stackedRoundWon,
  stackedTimes,
  stackedTotalMs,
  recordSides,
  newSuitGame,
  PICK_MS,
  suitContinue,
  suitDueAt,
  suitFor,
  suitPause,
  suitPick,
  suitResume,
  suitStarter,
  suitTimeOut,
  settleShoot,
  startRun,
  stopShoot,
  parseClientMessage,
  checkedClock,
  gameTime,
  realTime,
  REAL_CLOCK,
  type GameClock,
  type ClientMessage,
  type ColourId,
  type Peer,
  type Role,
  type ServerMessage,
  type Signal,
} from "@magnolia/shared";
import { stackedPile } from "@magnolia/shared/stacked-set";
import { brakeFor } from "./brake";
import { limiterFor, limiterName } from "./identity";
import { VISITOR_HEADER } from "./http";
import { logLimit, logRoomEnded, type RoomSummary } from "./log";
import { generateSecret, sameHash, sha256Hex } from "./keys";
import { takeToken, type Bucket } from "./windows";

/** One seat: seat 0 is the host's, the rest are guests'. */
interface Seat {
  /** SHA-256 of the seat's current key (null until someone first sits here). Only one key works at a time. */
  keyHash: string | null;
  /**
   * #48 P4: the counter name of the device last seated here (a salted hash, never the device ID), so its rejoin pass
   * can be ended when someone else takes the seat over.
   */
  holder?: string;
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
  /** The booth's layout and sides, saved when the last person leaves (while anyone's here, see Attachment). */
  booth?: BoothState;
  boothVersion?: number;
  /** What the room has cost so far (#40 P1, P10), saved with the details whenever they're saved anyway. */
  usage?: Usage;
  /** #52 P5: the booth's random ID for the stats (never the code). */
  boothId?: string;
  /** #75 P3: a fast game clock, fixed when the room was made (only ever on the browser tests' servers). */
  clock?: GameClock;
  /** #74 P9: Stacked's building, saved with the booth when the last person leaves (never sent). */
  stackedMaker?: Maker;
}

/**
 * #74: Stacked's live piles, being built (the room's alone: never in what's sent, P8). Every seated connection holds
 * the same copy (no storage write per slice; the newest, highest `v`, wins), saved with the booth when the last person
 * leaves (P9), gone when the room closes (P4).
 */
interface Maker {
  v: number;
  /** Round 1's pile for each level, built when Stacked is picked and kept until used ("x": given up). */
  first: Partial<Record<StackedDifficulty, string>>;
  /** The game being played: its level, and rounds 2-10's piles as they're built (null: not yet; "x": given up). */
  game: { level: StackedDifficulty; piles: Array<string | null> } | null;
  /** The pile being built now (P5: picked up where it stopped). */
  job: StackedJob | null;
  /** P4: how many times this pile came out as one shown lately. */
  repeats: number;
  /** P5: slices started and never finished (cut off) in a row. */
  inFlight: number;
  /** P10: slices this hour. */
  hour: { slices: number; resetAt: number };
  /** P4: the fingerprints of the last 30 piles shown. */
  recent: string[];
  /** P5: the last slice's work, for the tests. */
  lastSlice: { size: number; checks: number } | null;
}

function newMaker(): Maker {
  return {
    v: 0,
    first: {},
    game: null,
    job: null,
    repeats: 0,
    inFlight: 0,
    hour: { slices: 0, resetAt: 0 },
    recent: [],
    lastSlice: null,
  };
}

/**
 * What a room has cost (#40): its awake time this hour and today (P1), and its totals for the summary line (P10).
 * The newest copy (highest `v`) is kept in the connections' attachments (no storage write per message) and saved
 * with the room's details when the last person leaves.
 */
interface Usage {
  v: number;
  /** When the room last received a message. */
  lastAt: number;
  hour: { ms: number; resetAt: number };
  day: { ms: number; resetAt: number };
  /** Kept awake too long: closed to everyone until then (0: open). */
  busyUntil: number;
  messages: number;
  awakeMs: number;
  writes: number;
  reconnects: number;
  /** Which seats have been sat in (a bit per seat), so a seat's second seating counts as a reconnect. */
  seatsUsed: number;
  /**
   * #48 P6: strangers' looks at the full booth this hour. Here (carried in the connections, never written) so it
   * survives the room leaving memory during a quiet call (review).
   */
  visits?: { count: number; resetAt: number };
}

function newUsage(): Usage {
  return {
    v: 0,
    lastAt: 0,
    hour: { ms: 0, resetAt: 0 },
    day: { ms: 0, resetAt: 0 },
    busyUntil: 0,
    messages: 0,
    awakeMs: 0,
    writes: 0,
    reconnects: 0,
    seatsUsed: 0,
  };
}

/**
 * A connection's state: `pending` until it says hello, then `seated` in seat number `seat`. `closed` once we
 * closed it ourselves (replaced by a newer connection, or silent too long), so its late close event is ignored.
 */
interface Attachment {
  state: "pending" | "seated" | "closed";
  seat?: number;
  /** #48 P6: came in without a pass (marked by the Worker): a stranger's until it sits down. */
  visitor?: boolean;
  /** The device ID from the URL (for its rejoin pass and room limits). */
  device?: string;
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
  /** When the layout, sides and step each last changed (for the half-second gap, per kind; Ready doesn't count). */
  boothChangedAt?: ChangedAt;
  /** The room's usage, as of this connection's last message (see Usage). */
  usage?: Usage;
  /** #74: Stacked's building (see Maker). */
  stackedMaker?: Maker;
  /**
   * #84 P1 (M2): your last Ready, while the room holds it for you, so both-Ready can be checked again when a quiet seat
   * is heard from (see recheckReady). Cleared once it's taken back, refused or used up.
   */
  lastReady?: Extract<ClientMessage, { type: "set-ready" }>;
  /** #80: when this connection's own "camera off" stopped the shoot (a closing page can send one just before it goes). */
  cameraOffStopAt?: number;
  /**
   * When this person's partner's connection dropped (no Leave), until they're back (#42 P13): Back to lobby alone
   * waits `partnerDropWaitMs` from then, so a Wi-Fi blip doesn't wipe their photos.
   */
  partnerDroppedAt?: number;
}

/**
 * The kinds of booth change that keep a gap from the last change of the same kind: half a second (#14 P16), or for
 * a colour 250 ms, each person's own (#20 P21).
 */
type GapKind =
  | "layout"
  | "sides"
  | "step"
  | "frame"
  | "activity"
  | "colour-host"
  | "colour-guest"
  | "pick-host"
  | "pick-guest"
  | "layout-host"
  | "layout-guest"
  | "frame-host"
  | "frame-guest"
  | "time-host"
  | "time-guest"
  | "match-host"
  | "match-guest"
  | "roll";
type ChangedAt = Partial<Record<GapKind, number>>;

/** Messages and seatings (sitting down: a join, a reconnect, a reload) a seat has used this hour. */
interface Budget {
  count: number;
  seatings: number;
  resetAt: number;
}

/** The strictest of several budgets for the same seat (never lets a reconnect or takeover lower the count). */
function strictest(budgets: Array<Budget | undefined>, now: number): Budget | undefined {
  const live = budgets.filter((b): b is Budget => !!b && now < b.resetAt);
  if (live.length === 0) return undefined;
  return {
    count: Math.max(...live.map((b) => b.count)),
    seatings: Math.max(...live.map((b) => b.seatings ?? 0)),
    resetAt: Math.min(...live.map((b) => b.resetAt)),
  };
}

/** "ended": the code was real but is retired (see LIMITS.retiredCodeTtlMs). "busy": kept awake too long (#40 P1). */
export type RoomStatus = "open" | "full" | "not-found" | "ended" | "busy";

/** Kept for a day after a room ends, instead of the room itself. */
interface Retired {
  reason: "ended";
  until: number;
}

const HOST_SEAT = 0;
const NOBODY_READY: BoothState["ready"] = { host: false, guest: false };
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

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
  /** Storage writes since the usage was last saved (for the summary line; approximate if the room is unloaded). */
  private writes = 0;
  /**
   * #75 P3: the room's game clock (real speed unless the room was made fast on a test server), read once from its
   * details: it never changes. Every game time (a round's start, a lock-in, a turn's 30 s, a pause) is on it, and
   * (#85 P16) the photobooth's shoot (each photo's moment, the 1 s grace, Swap sides' lock, a Stop, a dropout); the
   * rest (limits, seats, the 8 hours) stays on the real clock.
   */
  private clock: GameClock = REAL_CLOCK;
  private clockRead = false;
  /** #74: Stacked's building records for a Ready that may start a round (see roundPile), and whether it took one. */
  private pendingMaker: Maker | null = null;
  private makerTaken = false;
  /** #74: inside the alarm handler (its own alarm is no longer pending). */
  private inAlarm = false;
  /** #74 P13: the brake was on; not asked again (for building) until then. */
  private makerBrakedUntil = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keep-alive pings without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** #57: activities switched on early for local trying-out only (never set in production). */
  private preview(): ActivityId[] {
    return previewActivities(this.env.PREVIEW_ACTIVITIES);
  }

  /** #75 P3: reads the room's game clock (once: it's fixed when the room is made). */
  private async readClock(): Promise<void> {
    if (this.clockRead) return;
    const meta = await this.meta();
    if (!meta) return;
    this.clock = meta.clock ? checkedClock(meta.clock) : REAL_CLOCK;
    this.clockRead = true;
  }

  /** #75 P3: the game time at real time `now` (real speed: the same). */
  private game(now = Date.now()): number {
    return gameTime(this.clock, now);
  }

  /** Creates the room with the host's seat key. Returns false if a room with this code already exists. */
  async create(
    maxParticipants: number,
    hostKeyHash: string,
    code?: string,
    boothId: string = newBoothId(),
    clock: GameClock = REAL_CLOCK,
  ): Promise<boolean> {
    if (await this.meta()) return false;
    // A retired code isn't handed to anyone new while old links to it may still be around.
    const retired = await this.retired();
    if (retired && retired.until > Date.now()) return false;
    const now = Date.now();
    const max = Math.min(Math.max(2, maxParticipants), LIMITS.absoluteMaxParticipants);
    const seats: Seat[] = Array.from({ length: max }, () => ({ keyHash: null }));
    seats[HOST_SEAT] = { keyHash: hostKeyHash };
    if (code) await this.ctx.storage.put("code", code);
    await this.ctx.storage.put<RoomMeta>("meta", {
      createdAt: now,
      maxParticipants: max,
      emptySince: now,
      seats,
      hostArrived: false,
      usage: { ...newUsage(), writes: code ? 2 : 1 },
      boothId,
      ...(clock.speed !== 1 ? { clock } : {}),
    });
    this.clock = clock.speed !== 1 ? clock : REAL_CLOCK;
    this.clockRead = true;
    await this.scheduleAlarm();
    return true;
  }

  /** Someone is in the booth (#40 P5: under the brake, their partner may still join: a date in progress). */
  async occupied(): Promise<boolean> {
    return (await this.meta()) !== undefined && this.seated().length > 0;
  }

  /**
   * Milliseconds until a busy room opens again (#40 P1), 0 if it isn't busy. For a stranger (`visitor`, #48 P6),
   * also until the hour's looks at the full booth are counted again.
   */
  async busyFor(opts: { visitor?: boolean } = {}): Promise<number> {
    const u = await this.usage();
    const now = Date.now();
    const v = u.visits;
    const visitorsUntil =
      opts.visitor && v && now < v.resetAt && v.count >= LIMITS.roomVisitorChecksPerHour
        ? v.resetAt
        : 0;
    return Math.max(0, u.busyUntil - now, visitorsUntil - now);
  }

  /**
   * Is the booth open, full, busy, ended? `visitor`: asked for someone without a seat in it (a code check, #48 P6),
   * which doesn't count towards the couple's awake time (a stranger can't close it); at most
   * `roomVisitorChecksPerHour` of those an hour while it's full, then "busy" (only to them).
   */
  async status(opts: { visitor?: boolean } = {}): Promise<RoomStatus> {
    const meta = await this.meta();
    if (!meta) {
      const retired = await this.retired();
      return retired && retired.until > Date.now() ? retired.reason : "not-found";
    }
    if (opts.visitor) {
      const u = await this.usage();
      if (u.busyUntil > Date.now()) return "busy"; // (the couple's own time: as for anyone)
    } else if (await this.chargeVisit()) return (await this.meta()) ? "busy" : "ended";
    // Silent connections don't count (but aren't removed here: that happens quietly when someone joins).
    const live = this.seated().filter((ws) => !this.isStale(ws, Date.now()));
    const full = live.length >= meta.maxParticipants;
    if (opts.visitor && full && !(await this.countVisitor())) return "busy";
    return full ? "full" : "open";
  }

  /** #48 P6: counts one stranger's look at the full booth; false once this hour's are used up. */
  private async countVisitor(now = Date.now()): Promise<boolean> {
    const u = await this.usage();
    if (!u.visits || now >= u.visits.resetAt) u.visits = { count: 0, resetAt: now + HOUR_MS };
    if (u.visits.count >= LIMITS.roomVisitorChecksPerHour) {
      logLimit("roomVisitorChecksPerHour", "room");
      return false;
    }
    u.visits.count++;
    this.shareUsage(u);
    return true;
  }

  /** Opens a WebSocket. The Worker has already checked origin, rate limits and the code. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    const meta = await this.meta();
    if (!meta) return new Response("Room not found", { status: 404 });

    // A connection from someone without a pass (#48 P6) is a visitor's: it doesn't use the couple's time (the front
    // door's check has counted it as a look). Everyone else's is charged as a visit (#40 P1).
    const visitor = request.headers.get(VISITOR_HEADER) === "1";
    if (!visitor && (await this.chargeVisit()))
      return new Response("Room is busy", { status: 429 });
    // Everyone seated, plus one newcomer saying hello (e.g. someone back with their key while their old
    // connection still looks alive). A newcomer takes the slot from one that hasn't said hello (#40 P7: a
    // stranger with the code holding it silently can't keep your partner out for 10 s at a time).
    if (this.open().length >= meta.maxParticipants + 1) {
      const silent = this.open().find((ws) => attachment(ws).state === "pending");
      if (!silent) return new Response("Room is full", { status: 409 });
      silent.serializeAttachment({ ...attachment(silent), state: "closed" });
      silent.close(CLOSE_CODES.helloTimedOut, "Replaced while silent");
      logLimit("helloTimeoutMs", "room");
    }

    const now = Date.now();
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const device = new URL(request.url).searchParams.get("device") ?? undefined;
    server.serializeAttachment({
      state: "pending",
      device,
      name: "",
      bucket: { tokens: LIMITS.messageBurst, refilledAt: now },
      connectedAt: now,
      lastNameAt: 0,
      ...(visitor ? { visitor: true } : {}),
    } satisfies Attachment);
    await this.scheduleAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.onMessage(ws, message);
    // #84 P1 (M2): both Ready, nothing started (a seat was quiet at the second Ready): check again now.
    await this.recheckReady(ws);
    // #74 P6: Stacked picked, a game started, someone back: the building's next slice, straight away (not every
    // message reschedules the alarm, and the one set may be seconds away).
    await this.makerKick();
  }

  private async onMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const me = attachment(ws);
    if (me.state === "closed") return;
    await this.readClock();
    // The room's awake time (#40 P1): every message, from anyone, counts the time since the room's previous one
    // (at most 10 s). Past 20 minutes an hour or 60 a day, everyone is closed out until the window ends.
    const usage = await this.usage(me);
    me.usage = usage;
    // (#48 P6, review: a stranger's connection, until it sits down with a seat key, doesn't use the couple's time.)
    const stranger = me.visitor === true && me.state === "pending";
    if (!stranger && this.chargeAwake(usage, Date.now())) {
      ws.serializeAttachment(me);
      return this.closeBusy(usage);
    }
    const token = takeToken(me.bucket, Date.now(), LIMITS.messagesPerSecond, LIMITS.messageBurst);
    me.bucket = token.next;
    me.lastSeenAt = Date.now();
    const allowed = token.allowed && this.takeSeatBudget(me);
    ws.serializeAttachment(me);
    if (!allowed) {
      logLimit(token.allowed ? "seatMessagesPerHour" : "messageBurst", "seat");
      ws.close(CLOSE_CODES.tooManyMessages, "Too many messages");
      await this.left(ws, me);
      return;
    }
    const msg = byteLength(message) > LIMITS.maxMessageBytes ? null : parseClientMessage(message);
    if (!msg) {
      // Before hello, the only valid message is hello: anything else closes the connection.
      if (me.state === "pending") return ws.close(CLOSE_CODES.badMessage, "Say hello first");
      const tooBig = byteLength(message) > LIMITS.maxMessageBytes;
      if (tooBig) logLimit("maxMessageBytes", "seat");
      send(ws, {
        type: "error",
        code: "bad-message",
        message: tooBig ? "Message too large." : "Unrecognized message.",
      });
      return;
    }

    if (msg.type === "leave") {
      // Marked closed first, so its close event isn't handled as a second departure (a dropped one).
      ws.serializeAttachment({ ...me, state: "closed" });
      ws.close(1000, "Left the room");
      await this.left(ws, me, undefined, true);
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
      case "set-colour":
        return this.setColour(ws, me, msg.colour);
      case "set-activity": {
        // The lobby (#30 P15): your own pick, any on the list (a Coming soon one too, to read about it); not while
        // a Random roll plays; a new pick clears both Readys. Each person's own, at most one per 250 ms.
        const role = roleOf(me);
        let refused = false;
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => {
            // Only in the lobby, and only an available activity (#30 P22: Coming soon is shown, not pickable).
            if (b.step !== "lobby" || !activityAvailable(msg.activity, this.preview())) {
              refused = true;
              return b;
            }
            if (rolling(b, Date.now()) || b.picks[role] === msg.activity) return b;
            // (Your Ready clears; your partner's stays, for their own pick: #32 P12.)
            return {
              ...b,
              picks: { ...b.picks, [role]: msg.activity },
              ready: { ...b.ready, [role]: false },
              clash: false,
            };
          },
          { gap: role === "host" ? "pick-host" : "pick-guest" },
        );
        if (refused) refuse(ws, "That activity can't be picked.", "activity");
        else if (result === "gap") refuse(ws, "Picking too quickly.", "activity", "rate-limited");
        return;
      }
      case "set-time": {
        // Your local time (#30 P11): your own, any step, at most one change per 250 ms. #84 P2: one inside the gap is
        // refused out loud (it was dropped silently), so the website sends your latest again.
        const role = roleOf(me);
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => ({ ...b, times: { ...b.times, [role]: msg.offset } }),
          { gap: role === "host" ? "time-host" : "time-guest" },
        );
        if (result === "gap") refuse(ws, "Changing too quickly.", "time", "rate-limited");
        return;
      }
      case "roll": {
        // Random (#30 P17): the room chooses (never the browser), only in the lobby, only with 2+ available; both
        // picks go to it and both Readys clear. One per room every 3 s. #67 P4: from the tab it was pressed in (one
        // available there: that one; none: refused), and the roll keeps the tab so both screens go to it.
        let refused: string | null = null;
        await this.changeBooth(
          ws,
          me,
          (b) => {
            // (Activities switched on early too, #61: what you can pick, Random can land on.)
            const available = rollableActivities(this.preview());
            const landed =
              b.step === "lobby"
                ? rollActivity(available, b.picks[roleOf(me)], randomUnit, msg.tab)
                : null;
            if (!landed) {
              refused =
                b.step === "lobby" && available.length >= 2
                  ? "Nothing to pick here yet."
                  : "Nothing to choose between yet.";
              return b;
            }
            return {
              ...b,
              picks: { host: landed, guest: landed },
              ready: NOBODY_READY,
              roll: { activity: landed, at: Date.now(), tab: msg.tab },
              // (You both land on the same one: nothing to clash about, review.)
              clash: false,
            };
          },
          { gap: "roll" },
        );
        if (refused) refuse(ws, refused, "activity");
        return;
      }
      case "signal":
        return this.relaySignal(ws, me, msg.signal);
      case "set-layout": {
        // Only while choosing: your own pick (#30 P33); the card's layout changes once you both picked the same. A
        // change clears both Selects. Each person's own, at most one per 250 ms.
        const role = roleOf(me);
        // #84 P2: inside the gap, refused out loud (it used to be dropped silently), so the website sends it again;
        // a pick that changes nothing is never refused.
        if (me.booth?.step === "layout" && me.booth.layouts[role] === msg.layout) return;
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => {
            if (b.step !== "layout" || b.layouts[role] === msg.layout) return b;
            const layouts = { ...b.layouts, [role]: msg.layout };
            return {
              ...b,
              layouts,
              layout: layouts.host === layouts.guest ? msg.layout : b.layout,
              ready: { ...b.ready, [role]: false },
              clash: false,
            };
          },
          { gap: role === "host" ? "layout-host" : "layout-guest" },
        );
        if (result === "gap") refuse(ws, "Picking too quickly.", "layout", "rate-limited");
        return;
      }
      case "swap-sides":
        // Any time, even mid-countdown, except in the last second before a photo (each photo keeps its sides).
        return this.changeBooth(
          ws,
          me,
          (b) => {
            const now = Date.now();
            // (Not in the lobby: the sides are the Photobooth's.)
            // (#85 P16: the shoot's moments are on the room's game clock.)
            if (b.step === "lobby" || !canSwap(b, this.game(now))) return b;
            const kept = recordSides(b, this.game(now));
            return { ...kept, left: kept.left === "host" ? "guest" : "host" };
          },
          { gap: "sides" },
        );
      case "set-frame": {
        // Style: your own pick (#30 P38), only on Style; the card's style changes once you both picked the same. A
        // change clears both Dones. Each person's own, at most one per 250 ms.
        const role = roleOf(me);
        // #84 P2: as the layout's.
        if (me.booth?.step === "style" && me.booth.frames[role] === msg.frame) return;
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => {
            if (b.step !== "style" || b.frames[role] === msg.frame) return b;
            const frames = { ...b.frames, [role]: msg.frame };
            return {
              ...b,
              frames,
              frame: frames.host === frames.guest ? msg.frame : b.frame,
              ready: { ...b.ready, [role]: false },
              clash: false,
            };
          },
          { gap: role === "host" ? "frame-host" : "frame-guest" },
        );
        if (result === "gap") refuse(ws, "Picking too quickly.", "frame", "rate-limited");
        return;
      }
      case "set-pick":
        // Pick (#18 P6, P7): one card, either of you; the first to a slot wins (a move names what it saw there).
        // No half-second gap: every move counts (message budgets still apply).
        return this.changeBooth(
          ws,
          me,
          (b) => placePhoto(b, msg.slot, msg.photo, msg.was, roleOf(me)) ?? b,
          {
            gap: false,
          },
        );
      case "step-back": {
        return this.changeBooth(
          ws,
          me,
          (b) => {
            // Never back from the shoot (#32 P18; it was allowed on Get ready before, #17 P9).
            if (b.step === "shoot") return b;
            // Never back from Pick or later: no reshoot, no new layout (#18 P9; starting over goes on Done).
            if (stepIndex(b.step) >= stepIndex("pick")) return b;
            // (Not into the lobby: going back to it is #21's Back to room; the lobby has no Back.)
            const i = stepIndex(b.step);
            return i > 0 ? { ...b, step: STEPS[i - 1]!, ready: NOBODY_READY } : b;
          },
          { gap: "step" },
        );
      }
      case "set-shoot":
        // The Get ready settings: only there (locked once the shoot starts); a change clears both Readys. No
        // half-second gap: every click counts (a second quick click was being ignored; message budgets still apply).
        return this.changeBooth(
          ws,
          me,
          (b) =>
            b.step === "shoot" && b.shoot.screen === "get-ready"
              ? {
                  ...b,
                  ready: NOBODY_READY,
                  shoot: {
                    ...b.shoot,
                    timer: msg.timer,
                    oneByOne: msg.oneByOne,
                  },
                }
              : b,
          { gap: false },
        );
      case "set-colour-settings": {
        // Colour Match (#55 P1): your own settings, only on its settings screen; a change takes back both Readys.
        const role = roleOf(me);
        const { see, answer, bestOf } = msg;
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => {
            const m = b.colourMatch;
            if (b.step !== "colour-match" || !m || m.screen !== "settings") return b;
            if (sameSettings(m.picks[role], { see, answer, bestOf })) return b;
            return {
              ...b,
              ready: NOBODY_READY,
              colourMatch: { ...m, picks: { ...m.picks, [role]: { see, answer, bestOf } } },
            };
          },
          { gap: role === "host" ? "match-host" : "match-guest" },
        );
        // (#84 P2: about the settings, so the website sends your latest again after the gap.)
        if (result === "gap") refuse(ws, "Changing too quickly.", "settings", "rate-limited");
        return;
      }
      case "set-dialed-settings": {
        // Dialed In (#63 P1): your own settings, only on its settings screen; a change takes back both Readys.
        const role = roleOf(me);
        const { hear, answer, firstTo } = msg;
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => {
            const m = b.dialedIn;
            if (b.step !== "dialed-in" || !m || m.screen !== "settings") return b;
            if (sameDialedSettings(m.picks[role], { hear, answer, firstTo })) return b;
            return {
              ...b,
              ready: NOBODY_READY,
              dialedIn: { ...m, picks: { ...m.picks, [role]: { hear, answer, firstTo } } },
            };
          },
          { gap: role === "host" ? "match-host" : "match-guest" },
        );
        // (#84 P2: about the settings, so the website sends your latest again after the gap.)
        if (result === "gap") refuse(ws, "Changing too quickly.", "settings", "rate-limited");
        return;
      }
      case "set-stacked-settings": {
        // Stacked (#68 P1): your own level, only on its settings screen; a change takes back both Readys.
        const role = roleOf(me);
        const { level } = msg;
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => {
            const g = b.stacked;
            if (b.step !== "stacked" || !g || g.screen !== "settings") return b;
            if (sameStackedSettings(g.picks[role], { level })) return b;
            return {
              ...b,
              ready: NOBODY_READY,
              stacked: { ...g, picks: { ...g.picks, [role]: { level } } },
            };
          },
          { gap: role === "host" ? "match-host" : "match-guest" },
        );
        // (#84 P2: about the settings, so the website sends your latest again after the gap.)
        if (result === "gap") refuse(ws, "Changing too quickly.", "settings", "rate-limited");
        return;
      }
      case "stacked-lock":
        // Stacked (#68 P5): your count, once, while counting this round. No gap: both at once must count.
        if (
          (await this.tryChangeBooth(
            ws,
            me,
            (b) => stackedLockIn(b, roleOf(me), msg.round, msg.count, msg.ms, this.game()),
            { gap: false },
          )) === "same"
        )
          refuse(ws, "That count can't be locked in now.");
        return this.scheduleAlarm();
      case "dialed-lock":
        // Dialed In (#63 P3): your guess, once, while matching this round. No gap: both at once must count.
        if (
          (await this.tryChangeBooth(
            ws,
            me,
            (b) => dialedLockIn(b, roleOf(me), msg.round, msg.guess, this.game()),
            { gap: false },
          )) === "same"
        )
          refuse(ws, "That guess can't be locked in now.");
        return this.scheduleAlarm();
      case "colour-lock":
        // Colour Match (#55 P3): your guess, once, while matching this round. No gap: both at once must count.
        if (
          (await this.tryChangeBooth(
            ws,
            me,
            (b) => lockIn(b, roleOf(me), msg.round, msg.guess, this.game()),
            { gap: false },
          )) === "same"
        )
          refuse(ws, "That guess can't be locked in now.");
        return this.scheduleAlarm();
      case "suit-pick": {
        // Suit Yourself (#59 P2-P7): only on your turn, one of this trial's choices, once per card, in its time.
        // No gap: the room judges each pick at once (the pick names its place, so a repeat can't count).
        const role = roleOf(me);
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => {
            if (b.step !== "suit-yourself" || !b.suitYourself) return b;
            const next = suitPick(b.suitYourself, role, msg.seq, msg.guess, this.game(), randomInt);
            return next ? { ...b, suitYourself: next } : b;
          },
          { gap: false },
        );
        if (result === "same") refuse(ws, "That pick can't be made now.");
        return this.scheduleAlarm();
      }
      case "suit-continue": {
        // Suit Yourself (#59 P7): carry on after the game paused (nobody there). Either of you. With your partner
        // away, the fresh 30 s wait for them (P8, review M1).
        const now = Date.now();
        const partnerAway = this.seated().filter((w) => !this.isStale(w, now)).length < 2;
        await this.changeBooth(
          ws,
          me,
          (b) =>
            b.step === "suit-yourself" && b.suitYourself
              ? { ...b, suitYourself: suitContinue(b.suitYourself, this.game(now), partnerAway) }
              : b,
          { gap: false },
        );
        return this.scheduleAlarm();
      }
      case "stop-shoot": {
        // No half-second gap: Stop must always work.
        const result = await this.tryChangeBooth(
          ws,
          me,
          (b) => stopShoot(b, this.game(), roleOf(me), msg.reason),
          { gap: false },
        );
        // (#80: noted, so a leave straight after it is told as a leave. No storage write.)
        if (result === "changed" && msg.reason === "camera-off") {
          me.cameraOffStopAt = Date.now();
          ws.serializeAttachment(me);
        }
        return;
      }
      case "set-ready":
        return this.applyReady(ws, me, msg);
    }
  }

  /**
   * A Ready (or Not ready) pressed: for every both-Ready step. #84 P1 (M2): a Ready the room keeps is remembered with
   * its connection (`lastReady`), so when a quiet seat is heard from again the room can check both-Ready again with
   * exactly the Readys it already holds (`recheckReady`).
   */
  private async applyReady(
    ws: WebSocket,
    me: Attachment,
    msg: Extract<ClientMessage, { type: "set-ready" }>,
  ): Promise<void> {
    // No half-second gap: two Readys at the same instant must both count.
    // (#74: Stacked's built piles, for a round that starts now; saved after, if one was taken.)
    this.pendingMaker = await this.maker();
    this.makerTaken = false;
    await this.changeBooth(
      ws,
      me,
      (current) => {
        if (current.step === "colour-match")
          return msg.dialedIn || msg.stacked
            ? current
            : this.colourReady(current, me, msg, Date.now());
        if (current.step === "dialed-in")
          return msg.stacked ? current : this.dialedReady(current, me, msg, Date.now());
        if (current.step === "stacked") return this.stackedReady(current, me, msg, Date.now());
        // Doodle (#83: #80 P21, P24): Finish, and the last look's Keep drawing and Lobby; nothing else.
        if (current.step === "draw") return this.doodleReady(current, me, msg, Date.now());
        // (A Ready naming Doodle's screens anywhere else does nothing.)
        if (msg.doodle) return current;
        if (current.step === "suit-yourself") {
          // #59 P9: Lobby / Again, only once the game's over (as on the photobooth's Done).
          const g = current.suitYourself;
          if (!g?.outcome || !(msg.lobby || msg.again) || (msg.lobby && msg.again)) return current;
          if (msg.colourMatch || msg.dialedIn || msg.stacked || msg.round !== undefined)
            return current;
          return this.doneChoice(current, me, msg.lobby ? "lobby" : "again", msg.ready, Date.now());
        }
        // The card's date is the host's own (#19 P9), if it's today somewhere on Earth: the latest until
        // the shoot starts (the day of the shoot); after that only if there's none yet; never from Style on.
        const beforeShoot =
          current.step === "layout" ||
          (current.step === "shoot" &&
            current.shoot.screen === "get-ready" &&
            current.shoot.photos.length === 0);
        const b =
          roleOf(me) === "host" &&
          msg.date !== undefined &&
          stepIndex(current.step) < stepIndex("style") &&
          (beforeShoot || current.date === null) &&
          plausibleCardDate(msg.date, Date.now())
            ? { ...current, date: msg.date }
            : current;
        // A Ready for a layout your partner just switched away from doesn't count. On Layout it's your own pick
        // (#30 P33), and only when you both picked the same.
        if (b.step === "layout") {
          if (msg.layout !== b.layouts[roleOf(me)]) return b;
        } else if (msg.layout !== b.layout) return b;
        // Back to lobby only from the Done screen (#25 P4); never at the same time as Go again.
        // (Go again likewise: a late one arriving after you both moved on isn't a Ready on Layout.)
        if ((msg.lobby || msg.again) && (b.step !== "done" || (msg.lobby && msg.again))) return b;
        if (b.step === "lobby") {
          // The lobby (#30 P15): only for your own pick as you saw it, only when you both picked the same
          // available activity, and not while a Random roll plays.
          const mine = b.picks[roleOf(me)];
          if (rolling(b, Date.now()) || msg.activity !== mine) return b;
          if (!activityAvailable(mine, this.preview())) return b;
        } else if (b.step === "shoot") {
          // I'm ready / Continue / Take photo / (all taken) on to Pick: not while a run is going…
          if (b.shoot.run) return b;
          // …and only for the settings you saw.
          const s = msg.shoot;
          if (!s || s.timer !== b.shoot.timer || s.oneByOne !== b.shoot.oneByOne) return b;
        } else if (b.step === "pick") {
          // Next (#18 P8): only on a full card, and only for the card you saw.
          if (!cardFull(b) || !sameCard(msg.pick, b.pick)) return b;
        } else if (b.step === "style") {
          // Done (#19 P4, #30 P38): only for your own pick, when you both picked the same (not a Go again).
          if (msg.frame !== b.frames[roleOf(me)] || msg.again) return b;
        } else if (b.step === "done") {
          // Go again (#19 P10) or Back to lobby (#25 P2): only when it says which (a late Done from Style,
          // naming a frame, doesn't count).
          if (!(msg.again || msg.lobby) || msg.frame !== undefined) return b;
        } else if (b.step !== "layout") {
          return b;
        }
        const now = Date.now();
        if (b.step === "done")
          return this.doneChoice(b, me, msg.lobby ? "lobby" : "again", msg.ready, now);
        const ready = { ...b.ready, [roleOf(me)]: msg.ready };
        // Lobby, Layout, Style (#32 P12): you can Select your own pick while you differ; if you both have, on
        // different ones, both clear and you're told to pick the same one.
        const picksOf = (x: BoothState) =>
          x.step === "lobby"
            ? x.picks
            : x.step === "layout"
              ? x.layouts
              : x.step === "style"
                ? x.frames
                : null;
        const picks = picksOf(b);
        if (picks && picks.host !== picks.guest) {
          if (ready.host && ready.guest) return { ...b, ready: NOBODY_READY, clash: true };
          return { ...b, ready, clash: false };
        }
        // Both of you here (a connection gone silent doesn't count) and ready: move on together.
        const bothHere = this.seated().filter((w) => !this.isStale(w, now)).length >= 2;
        if (!(ready.host && ready.guest && bothHere)) return { ...b, ready };
        // From the lobby into the activity: the Photobooth's first step (#20 P3), or Colour Match's settings
        // with the defaults (#55 P1).
        if (b.step === "lobby") {
          // Suit Yourself (#59 P1, P5): straight into the first game: a fresh deck, a random starter.
          if (b.picks.host === "suit-yourself")
            return {
              ...b,
              activity: b.picks.host,
              step: "suit-yourself",
              ready: NOBODY_READY,
              clash: false,
              colourMatch: null,
              suitYourself: newSuitGame({
                starter: randomInt(2) === 0 ? "host" : "guest",
                game: 1,
                now: this.game(now),
                randomInt,
              }),
            };
          // Dialed In (#63 P1): its settings screen with the defaults.
          if (b.picks.host === "dialed-in")
            return {
              ...b,
              activity: b.picks.host,
              step: "dialed-in",
              ready: NOBODY_READY,
              clash: false,
              colourMatch: null,
              dialedIn: DEFAULT_DIALED_IN,
            };
          // Doodle (#80 P1): straight to a blank page, with a new page number (never the last one).
          if (b.picks.host === "draw")
            return {
              ...b,
              activity: b.picks.host,
              step: "draw",
              ready: NOBODY_READY,
              clash: false,
              colourMatch: null,
              doodle: { page: newDoodlePage(b.doodle?.page), screen: "draw" },
            };
          // Stacked (#68 P1): its settings screen with Normal.
          if (b.picks.host === "stacked")
            return {
              ...b,
              activity: b.picks.host,
              step: "stacked",
              ready: NOBODY_READY,
              clash: false,
              colourMatch: null,
              stacked: DEFAULT_STACKED,
            };
          return {
            ...b,
            activity: b.picks.host,
            step: b.picks.host === "colour-match" ? "colour-match" : "layout",
            ready: NOBODY_READY,
            clash: false,
            colourMatch: b.picks.host === "colour-match" ? DEFAULT_COLOUR_MATCH : null,
          };
        }
        if (b.step === "layout") return { ...b, step: "shoot", ready: NOBODY_READY, clash: false };
        if (b.step === "pick") return { ...b, step: "style", ready: NOBODY_READY };
        if (b.step === "style")
          return { ...b, step: "done", ready: NOBODY_READY, choice: null, clash: false };
        // All the photos taken: on to Pick (no retakes: the extra photos are the retakes; #17 P17).
        if (b.shoot.screen === "done") {
          return withCard({ ...b, step: "pick", ready: NOBODY_READY, pick: [] });
        }
        // On to the shoot screen; Timed starts counting at once, 1 by 1 waits for Take photo.
        const next: BoothState = { ...b, ready: NOBODY_READY };
        if (b.shoot.screen === "get-ready") {
          const shooting = { ...next, shoot: { ...next.shoot, screen: "shooting" as const } };
          return b.shoot.oneByOne ? shooting : startRun(shooting, this.game(now));
        }
        return startRun(next, this.game(now));
      },
      { gap: false },
    );
    // #74: a round took one of the built piles (or the bank): kept with the building's records.
    if (this.makerTaken && this.pendingMaker) this.saveMaker(this.pendingMaker, me);
    this.pendingMaker = null;
    this.makerTaken = false;
    // Back to lobby pressed alone after a dropout: the alarm for its 30 s (#42 P13); Colour Match: a new round's
    // time's up (#55 P3). (Nothing on the photobooth's steps: #18 P10.)
    // (Suit Yourself, #59 P7: its first pick's time's up.)
    if (
      me.partnerDroppedAt !== undefined ||
      me.booth?.step === "colour-match" ||
      me.booth?.step === "suit-yourself" ||
      me.booth?.step === "dialed-in" ||
      me.booth?.step === "stacked"
    )
      await this.scheduleAlarm();
    // #84 P1: remembered only while it holds a Ready for you (a Ready taken back, refused or used up: gone).
    const kept = me.booth?.ready[roleOf(me)] === true && msg.ready;
    if (kept || me.lastReady) {
      me.lastReady = kept ? msg : undefined;
      ws.serializeAttachment(me);
    }
  }

  /**
   * #84 P1 (M2): both of you Ready but nothing started, because a seat had gone quiet (nothing heard for 90 s) when
   * the second Ready came. Now everyone is heard from again: the room moves on as if the second Ready had just
   * arrived, using only the Readys it already holds, each checked against the current step as any Ready is. Run
   * after any message (a keep-alive doesn't wake the room, so the next message from either of you does it) and
   * after sitting back down. No alarm, no storage read unless both are Ready and here.
   */
  private async recheckReady(from: WebSocket): Promise<void> {
    const held = (w: WebSocket) => attachment(w).booth?.ready;
    const both = (w: WebSocket) => held(w)?.host === true && held(w)?.guest === true;
    if (attachment(from).state !== "seated" || !both(from)) return;
    const now = Date.now();
    const here = this.seated();
    if (here.filter((w) => !this.isStale(w, now)).length < 2) return;
    for (const w of here) {
      const a = attachment(w);
      if (!a.lastReady?.ready || a.booth?.ready[roleOf(a)] !== true) continue;
      await this.applyReady(w, a, a.lastReady);
      if (!both(from)) return;
    }
  }

  /**
   * Colour Match's Readys (#55): on the settings screen, for the settings you saw, and only once you both picked the
   * same (P1); Next round after a reveal, for the round you saw (P5); Lobby / Again once it's over (P6). Both of you
   * here and ready: the next round starts, on the room's clock, with a colour the room picks.
   */
  private colourReady(
    b: BoothState,
    me: Attachment,
    msg: Extract<ClientMessage, { type: "set-ready" }>,
    now: number,
  ): BoothState {
    const m = b.colourMatch;
    const role = roleOf(me);
    if (!m) return b;
    if (msg.lobby || msg.again) {
      if (
        m.screen !== "end" ||
        (msg.lobby && msg.again) ||
        msg.colourMatch ||
        msg.round !== undefined
      )
        return b;
      return this.doneChoice(b, me, msg.lobby ? "lobby" : "again", msg.ready, now);
    }
    if (m.screen === "settings") {
      if (!sameSettings(m.picks[role], msg.colourMatch) || msg.round !== undefined) return b;
      if (msg.ready && !sameSettings(m.picks.host, m.picks.guest)) return b;
    } else if (m.screen === "reveal") {
      if (msg.round !== m.rounds.length - 1 || msg.colourMatch) return b;
    } else {
      return b;
    }
    const ready = { ...b.ready, [role]: msg.ready };
    const bothHere = this.seated().filter((w) => !this.isStale(w, now)).length >= 2;
    if (!(ready.host && ready.guest && bothHere)) return { ...b, ready };
    const settings = m.screen === "settings" ? m.picks.host : m.settings;
    return {
      ...b,
      ready: NOBODY_READY,
      colourMatch: {
        ...m,
        settings,
        screen: "round",
        // P2: the colour reaches the browsers only now, as it starts showing.
        round: {
          startedAt: this.game(now),
          pausedAt: null,
          target: randomColour(randomUnit),
          locked: { host: false, guest: false },
          guesses: { host: null, guest: null },
        },
      },
    };
  }

  /**
   * Dialed In's Readys (#63): on the settings screen, for the settings you saw, and only once you both picked the same
   * (P1); Next round after a reveal, for the round you saw (P6); Lobby / Again once it's over (P7). Both of you here
   * and ready: the next round starts (its 3-2-1), on the room's clock, with a note the room picks.
   */
  private dialedReady(
    b: BoothState,
    me: Attachment,
    msg: Extract<ClientMessage, { type: "set-ready" }>,
    now: number,
  ): BoothState {
    const m = b.dialedIn;
    const role = roleOf(me);
    if (!m || msg.colourMatch) return b;
    if (msg.lobby || msg.again) {
      if (m.screen !== "end" || (msg.lobby && msg.again) || msg.dialedIn || msg.round !== undefined)
        return b;
      return this.doneChoice(b, me, msg.lobby ? "lobby" : "again", msg.ready, now);
    }
    if (m.screen === "settings") {
      if (!sameDialedSettings(m.picks[role], msg.dialedIn) || msg.round !== undefined) return b;
      if (msg.ready && !sameDialedSettings(m.picks.host, m.picks.guest)) return b;
    } else if (m.screen === "reveal") {
      if (msg.round !== m.rounds.length - 1 || msg.dialedIn) return b;
    } else {
      return b;
    }
    const ready = { ...b.ready, [role]: msg.ready };
    const bothHere = this.seated().filter((w) => !this.isStale(w, now)).length >= 2;
    if (!(ready.host && ready.guest && bothHere)) return { ...b, ready };
    const settings = m.screen === "settings" ? m.picks.host : m.settings;
    return {
      ...b,
      ready: NOBODY_READY,
      dialedIn: {
        ...m,
        settings,
        screen: "round",
        // P2: the note reaches the browsers only now, as its 3-2-1 starts.
        round: {
          startedAt: this.game(now),
          pausedAt: null,
          target: randomNote(randomUnit),
          locked: { host: false, guest: false },
          guesses: { host: null, guest: null },
        },
      },
    };
  }

  /**
   * Stacked's Readys (#68): on the settings screen, for the level you saw, and only once you both picked the same (P1);
   * Next after a reveal, for the round you saw (P7); Lobby / Again once it's over (P8). Both of you here and ready: the
   * next round starts (its 3-2-1), on the room's clock, with a pile the room picks from the set (P4).
   */
  private stackedReady(
    b: BoothState,
    me: Attachment,
    msg: Extract<ClientMessage, { type: "set-ready" }>,
    now: number,
  ): BoothState {
    const g = b.stacked;
    const role = roleOf(me);
    if (!g || msg.colourMatch || msg.dialedIn) return b;
    if (msg.lobby || msg.again) {
      if (g.screen !== "end" || (msg.lobby && msg.again) || msg.stacked || msg.round !== undefined)
        return b;
      return this.doneChoice(b, me, msg.lobby ? "lobby" : "again", msg.ready, now);
    }
    if (g.screen === "settings") {
      if (!sameStackedSettings(g.picks[role], msg.stacked) || msg.round !== undefined) return b;
      if (msg.ready && !sameStackedSettings(g.picks.host, g.picks.guest)) return b;
    } else if (g.screen === "reveal") {
      if (msg.round !== g.rounds.length - 1 || msg.stacked) return b;
    } else {
      return b;
    }
    const ready = { ...b.ready, [role]: msg.ready };
    const bothHere = this.seated().filter((w) => !this.isStale(w, now)).length >= 2;
    if (!(ready.host && ready.guest && bothHere)) return { ...b, ready };
    const settings = g.screen === "settings" ? g.picks.host : g.settings;
    // #74 P6, P7: the pile the room built for this round, else (rarely) one from the bank; it reaches the browsers only
    // now, with its round (P8).
    const index = g.screen === "settings" ? 0 : g.rounds.length;
    const { pile, from } = this.roundPile(settings.level, index);
    return {
      ...b,
      ready: NOBODY_READY,
      stacked: {
        ...g,
        settings,
        screen: "round",
        rounds: g.screen === "settings" ? [] : g.rounds,
        // #85 P15: a test room's short game (its clock says so, only on the browser tests' own servers).
        ...(this.clock.stackedRounds === STACKED_SHORT_ROUNDS
          ? { length: STACKED_SHORT_ROUNDS }
          : {}),
        round: {
          // #73 (the owner): once the screen before has slid away, so the 3 shows a whole second.
          startedAt:
            this.game(now) +
            (g.screen === "reveal" ? STACKED_NEXT_START_MS : STACKED_READY_START_MS),
          pausedAt: null,
          from,
          pile,
          locked: { host: false, guest: false },
          counts: { host: null, guest: null },
          ms: { host: null, guest: null },
          auto: { host: false, guest: false },
        },
      },
    };
  }

  /**
   * #74 P6, P7: a round's pile as it starts: round 1's built for its level, or this game's built for the round; else a
   * random bank pile the room hasn't shown in its last 3 games (P4). Remembered as shown (P4).
   */
  private roundPile(
    level: StackedDifficulty,
    index: number,
  ): { pile: StackedPile; from: "live" | "bank" } {
    const m = this.pendingMaker ?? newMaker();
    this.makerTaken = true;
    const rule = STACKED_LEVELS[level][index]!;
    let code: string | null = null;
    if (index === 0) {
      code = m.first[level] ?? null;
      delete m.first[level];
      // A new game: its piles from now on (a job for an old game's round is dropped).
      m.game = {
        level,
        piles: Array<string | null>(
          this.clock.stackedRounds === STACKED_SHORT_ROUNDS ? STACKED_SHORT_ROUNDS : STACKED_ROUNDS,
        ).fill(null),
      };
      if (m.job && m.job.index !== 0) m.job = null;
    } else if (m.game?.level === level) {
      code = m.game.piles[index] ?? null;
    }
    let pile: StackedPile | null = null;
    if (code && code !== "x") {
      try {
        pile = decodePile(code, rule);
      } catch {
        pile = null;
      }
    }
    const from = pile ? "live" : "bank";
    if (!pile) {
      const fresh = Array.from({ length: STACKED_SET_SIZE }, (_x, id) => id).filter(
        (id) => !m.recent.includes(stackedFingerprint(stackedPile(level, index, id))),
      );
      const id = fresh.length ? fresh[randomInt(fresh.length)]! : randomInt(STACKED_SET_SIZE);
      pile = stackedPile(level, index, id);
    }
    m.recent = [...m.recent, stackedFingerprint(pile)].slice(-STACKED_RECENT);
    return { pile, from };
  }

  /** #74: the building's records: the newest copy any connection holds (or `also`), else as saved, else new. */
  private async maker(...also: Array<Attachment | undefined>): Promise<Maker> {
    let best = (await this.meta())?.stackedMaker;
    for (const a of [...this.ctx.getWebSockets().map(attachment), ...also]) {
      if (a?.stackedMaker && (!best || a.stackedMaker.v > best.v)) best = a.stackedMaker;
    }
    return structuredClone(best ?? newMaker());
  }

  /** #74: gives every seated connection the same (newer) copy of the building's records. No storage write. */
  private saveMaker(m: Maker, me?: Attachment) {
    m.v++;
    if (me) me.stackedMaker = m;
    for (const ws of this.seated()) ws.serializeAttachment({ ...attachment(ws), stackedMaker: m });
  }

  /** #74 P6, P10, P13: whether the room has a slice to do now (someone here, under the hour's cap, the brake off). */
  private async makerDue(now: number): Promise<boolean> {
    if (this.seated().length === 0) return false;
    const booth = (await this.currentBooth()).booth;
    if (!stackedish(booth)) return false;
    const m = await this.maker();
    if (m.hour.resetAt > now && m.hour.slices >= STACKED_SLICES_PER_HOUR) return false;
    if (!makerWant(booth, m)) return false;
    // (The brake asked at most once every 5 minutes here, so a message while it's on doesn't log it each time:
    // the review.)
    if (now < this.makerBrakedUntil) return false;
    const brake = await brakeFor(this.env, now);
    if (brake > 0) this.makerBrakedUntil = now + Math.min(brake, LIMITS.brakeReadEveryMs);
    return brake === 0;
  }

  /** #74 P6: after a message, an alarm for straight away if there's building to do and none is due already. */
  private async makerKick() {
    const now = Date.now();
    if (!(await this.makerDue(now))) return;
    const current = await this.ctx.storage.getAlarm();
    if (current !== null && current <= now) return;
    this.writes++;
    await this.ctx.storage.setAlarm(now);
  }

  /**
   * #74 P5: one slice of building (an alarm's): at most 12 / 4 / 2 checks (3 × 3 / 4 × 4 / 5 × 5), picked up where
   * the last one stopped. Noted as started first, so a slice cut off twice gives its pile up (no loop). A pile shown in
   * the room's last 3 games is built again (with a new seed), at most 3 times, then given up (the bank).
   */
  private async makerSlice(now: number) {
    if (!(await this.makerDue(now))) return;
    const booth = (await this.currentBooth()).booth;
    const m = await this.maker();
    if (m.hour.resetAt <= now) m.hour = { slices: 0, resetAt: now + HOUR_MS };
    const want = makerWant(booth, m)!;
    if (!m.job || m.job.level !== want.level || m.job.index !== want.index) {
      m.job = stackedJob(want.level, want.index, secureSeed());
      m.repeats = 0;
      m.inFlight = 0;
    }
    if (m.inFlight >= STACKED_CUT_OFFS) {
      makerRecord(m, want, "x");
      this.saveMaker(m);
      return;
    }
    m.inFlight++;
    this.saveMaker(m);
    const size = STACKED_LEVELS[want.level][want.index]!.size;
    const job = stackedWork(m.job, stackedSliceChecks(size));
    m.lastSlice = { size, checks: job.checks - m.job.checks };
    m.hour.slices++;
    m.inFlight = 0;
    if (job.state === "done") {
      const code = encodePile(job.pile!);
      const fingerprint = stackedCodeFingerprint(code);
      if (makerTaken(m).has(fingerprint)) {
        m.repeats++;
        if (m.repeats >= STACKED_REPEATS) makerRecord(m, want, "x");
        else m.job = stackedJob(want.level, want.index, secureSeed());
      } else makerRecord(m, want, code);
    } else if (job.state === "failed") makerRecord(m, want, "x");
    else m.job = job;
    this.saveMaker(m);
  }

  /**
   * Doodle's Readys (#83: #80 P21, P24). On the page, Finish: both of you (here) and it's the last look, the same page
   * number; `ready: false` from either of you (Cancel, or Not now) drops it on both screens. On the last look, Keep
   * drawing and Lobby as the other games' Again and Lobby (the clash, Lobby alone: `doneChoice`), and `ready: false`
   * for the pick on the table (taking yours back, or Not now to your partner's) clears it on both. Keep drawing: back
   * to the same page. A Ready names its screen: anything else does nothing.
   */
  private doodleReady(
    b: BoothState,
    me: Attachment,
    msg: Extract<ClientMessage, { type: "set-ready" }>,
    now: number,
  ): BoothState {
    const d = b.doodle;
    if (!d || !msg.doodle) return b;
    if (
      msg.activity !== undefined ||
      msg.lobby ||
      msg.again ||
      msg.frame !== undefined ||
      msg.round !== undefined ||
      msg.colourMatch ||
      msg.dialedIn ||
      msg.stacked ||
      msg.shoot ||
      msg.pick ||
      msg.date !== undefined
    )
      return b;
    const role = roleOf(me);
    if (d.screen === "draw") {
      if (msg.doodle !== "finish") return b;
      if (!msg.ready) return { ...b, ready: NOBODY_READY, clash: false };
      const ready = { ...b.ready, [role]: true };
      const bothHere = this.seated().filter((w) => !this.isStale(w, now)).length >= 2;
      if (!(ready.host && ready.guest && bothHere)) return { ...b, ready };
      return {
        ...b,
        ready: NOBODY_READY,
        choice: null,
        clash: false,
        doodle: { ...d, screen: "done" },
      };
    }
    if (msg.doodle === "finish") return b;
    const choice = msg.doodle === "keep" ? "again" : "lobby";
    if (!msg.ready) {
      if (b.choice !== choice || !(b.ready.host || b.ready.guest)) return b;
      return { ...b, ready: NOBODY_READY, choice: null, clash: false };
    }
    const next = this.doneChoice(b, me, choice, true, now);
    // Keep drawing, agreed: back to the same page (doneChoice's new round would be the photobooth's Layout).
    if (next.step === "layout")
      return {
        ...b,
        ready: NOBODY_READY,
        choice: null,
        clash: false,
        doodle: { ...d, screen: "draw" },
      };
    return next;
  }

  /**
   * The Done screen's two choices (#25 P1-P3): Go again (#19 P10) or Back to lobby, each needing both of you.
   * Choosing one clears a Ready for the other; taking back a choice that isn't on the table changes nothing.
   * Alone (nobody else in the room, not even a silent connection), Back to lobby works on your own; Go again waits.
   */
  private doneChoice(
    b: BoothState,
    me: Attachment,
    choice: "again" | "lobby",
    pressed: boolean,
    now: number,
  ): BoothState {
    const role = roleOf(me);
    const same = b.choice === choice;
    if (!pressed && !same) return b;
    // Your partner chose the other one and you press yours (#32 round 4): both cleared, and the clash, as on Layout.
    const partner: Role = role === "host" ? "guest" : "host";
    if (pressed && !same && b.ready[partner]) {
      return { ...b, ready: NOBODY_READY, choice: null, clash: true };
    }
    const ready =
      pressed && !same ? { ...NOBODY_READY, [role]: true } : { ...b.ready, [role]: pressed };
    const next: BoothState = {
      ...b,
      ready,
      choice: ready.host || ready.guest ? choice : null,
      clash: false,
    };
    const here = this.seated();
    const bothHere = here.filter((w) => !this.isStale(w, now)).length >= 2;
    // Alone: your partner left with Leave, or dropped at least 30 s ago (#42 P13: a blip doesn't wipe their photos).
    const alone =
      here.length < 2 &&
      (me.partnerDroppedAt === undefined || now - me.partnerDroppedAt >= LIMITS.partnerDropWaitMs);
    const agreed = ready.host && ready.guest && bothHere;
    if (!agreed && !(choice === "lobby" && alone && ready[role])) return next;
    // A new round: the layout and sides you had, your colours and names; the round's card and photos are gone.
    const round: BoothState = {
      ...DEFAULT_BOOTH,
      activity: b.activity,
      colours: b.colours,
      names: b.names,
      layout: b.layout,
      left: b.left,
      // (#30 P32) your local times stay; you're both on the activity you just did, and on its layout.
      times: b.times,
      layouts: { host: b.layout, guest: b.layout },
      picks: { host: b.activity, guest: b.activity },
    };
    // Colour Match's Again: its settings screen, with the last match's settings picked for both (#55 P6).
    if (b.step === "colour-match" && choice === "again")
      return {
        ...round,
        step: "colour-match",
        colourMatch: newColourMatch(b.colourMatch?.settings),
      };
    // Dialed In's Again (#63 P7): its settings screen, with the last match's settings picked for both.
    if (b.step === "dialed-in" && choice === "again")
      return { ...round, step: "dialed-in", dialedIn: newDialedIn(b.dialedIn?.settings) };
    // Stacked's Again (#68 P8): its settings screen, with the last level picked for both.
    if (b.step === "stacked" && choice === "again")
      return { ...round, step: "stacked", stacked: newStacked(b.stacked?.settings) };
    // Suit Yourself's Again (#59 P5, P9): a new game with a fresh deck; whoever lost starts (a draw: random).
    if (b.step === "suit-yourself" && choice === "again" && b.suitYourself?.outcome)
      return {
        ...round,
        step: "suit-yourself",
        suitYourself: newSuitGame({
          starter: suitStarter(b.suitYourself.outcome, randomInt),
          game: b.suitYourself.game + 1,
          now: this.game(now),
          randomInt,
        }),
      };
    // Go again stays in the photobooth (its Layout, not the lobby: #20 P22); Back to lobby goes to the lobby.
    return { ...round, step: choice === "again" ? "layout" : "lobby" };
  }

  /**
   * The booth's state: the newest copy any connection holds (including one that's just being replaced, e.g. your
   * own old connection after a network change), else as saved when the last person left, else new.
   */
  private async currentBooth(
    except?: WebSocket,
  ): Promise<{ booth: BoothState; version: number; changedAt: ChangedAt }> {
    // The saved copy (with its version) counts too, so an old connection's copy can't win over it.
    const meta = await this.meta();
    let latest: { booth: BoothState; version: number; changedAt: ChangedAt } | null = meta?.booth
      ? { booth: meta.booth, version: meta.boothVersion ?? 0, changedAt: {} }
      : null;
    for (const other of this.ctx.getWebSockets()) {
      if (other === except) continue;
      const a = attachment(other);
      if (a.booth && (!latest || (a.boothVersion ?? 0) > latest.version)) {
        latest = {
          booth: a.booth,
          version: a.boothVersion ?? 0,
          changedAt: a.boothChangedAt ?? {},
        };
      }
    }
    const found = latest ?? { booth: DEFAULT_BOOTH, version: 0, changedAt: {} };
    // A shoot whose last photo is over is done: worked out now, so the room needs no timer (#17 P24).
    return {
      ...found,
      booth: withStacked(
        withDialedIn(
          withSuit(
            withColourMatch(withLobby(withStyle(withCard(settleShoot(found.booth, this.game()))))),
          ),
        ),
      ),
    };
  }

  /**
   * A booth change from someone seated (a group decision: either person). The room's answer is what both screens
   * show. A layout, sides or step change closer than boothChangeGapMs to the last one OF THE SAME KIND is ignored
   * (no flickering the partner's screen; two clicks at the same instant: the first wins); different kinds don't
   * wait for each other (a layout right after Back counts). Ready, Stop and the shoot settings have no gap. A change
   * that changes nothing is ignored (and doesn't start the gap). No storage write.
   */
  private async changeBooth(
    ws: WebSocket,
    me: Attachment,
    change: (b: BoothState) => BoothState,
    opts: { gap?: GapKind | false } = {},
  ): Promise<void> {
    await this.tryChangeBooth(ws, me, change, opts);
  }

  /** The same, saying what happened: inside the gap, nothing to change, or changed. */
  private async tryChangeBooth(
    ws: WebSocket,
    me: Attachment,
    change: (b: BoothState) => BoothState,
    { gap = false }: { gap?: GapKind | false } = {},
  ): Promise<"gap" | "same" | "changed"> {
    const now = Date.now();
    const current = await this.currentBooth();
    const gapMs = gap ? gapFor(gap) : 0;
    if (gap && now - (current.changedAt[gap] ?? 0) < gapMs) {
      logLimit(gapName(gap), "seat");
      return "gap";
    }
    const booth = change(current.booth);
    if (JSON.stringify(booth) === JSON.stringify(current.booth)) return "same";
    const changedAt = gap ? { ...current.changedAt, [gap]: now } : current.changedAt;
    this.shareBooth(booth, current.version + 1, changedAt, roleOf(me), ws, me);
    return "changed";
  }

  /** Gives every seated connection the same copy of the booth, and tells them. */
  private shareBooth(
    booth: BoothState,
    version: number,
    changedAt: ChangedAt,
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
    const at = Date.now();
    for (const socket of ws ? [ws, ...others] : others) {
      // (#55 P3: your partner's guess stays with the room until you're both in.)
      const role = roleOf(attachment(socket));
      send(socket, { type: "booth", booth: boothFor(booth, role), by, at });
    }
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
      me.budget = { count: 0, seatings: 0, resetAt: now + HOUR_MS };
    }
    me.budget.count++;
    return me.budget.count <= LIMITS.seatMessagesPerHour;
  }

  /**
   * The room's usage: the newest copy among the connections (and `also`, e.g. one that's leaving) and the saved
   * details. A room made before #40 starts from nothing.
   */
  private async usage(...also: Array<Attachment | undefined>): Promise<Usage> {
    let best = (await this.meta())?.usage;
    for (const a of [...this.ctx.getWebSockets().map(attachment), ...also]) {
      if (a?.usage && (!best || a.usage.v > best.v)) best = a.usage;
    }
    return structuredClone(best ?? newUsage());
  }

  /** Gives every open connection the newest usage (so it survives whoever leaves next). */
  private shareUsage(u: Usage, me?: Attachment) {
    u.writes += this.writes;
    this.writes = 0;
    u.v++;
    if (me) me.usage = u;
    for (const ws of this.open()) ws.serializeAttachment({ ...attachment(ws), usage: u });
  }

  /**
   * A visit (a code check, a connection) wakes the room too, so it's charged like a message (review: a check every
   * 12 s kept a room awake for free). Only while someone's connected: that's when the usage is kept without a
   * write (and when a quiet room's wake-ups cost the most). True if the room is busy.
   */
  private async chargeVisit(): Promise<boolean> {
    const u = await this.usage();
    if (this.open().length === 0) return u.busyUntil > Date.now();
    if (this.chargeAwake(u, Date.now(), false)) {
      await this.closeBusy(u);
      return true;
    }
    this.shareUsage(u);
    return false;
  }

  /** Counts one message's (or visit's) awake time (#40 P1). True if the room is now (or still) busy. */
  private chargeAwake(u: Usage, now: number, message = true): boolean {
    if (u.busyUntil > now) return true;
    const gap = u.lastAt
      ? Math.min(Math.max(0, now - u.lastAt), LIMITS.awakeGapMs)
      : LIMITS.awakeGapMs;
    if (now >= u.hour.resetAt) u.hour = { ms: 0, resetAt: now + HOUR_MS };
    if (now >= u.day.resetAt) u.day = { ms: 0, resetAt: now + DAY_MS };
    u.hour.ms += gap;
    u.day.ms += gap;
    u.awakeMs += gap;
    if (message) u.messages++;
    u.lastAt = now;
    u.v++;
    const overDay = u.day.ms > LIMITS.roomAwakeMsPerDay;
    if (!overDay && u.hour.ms <= LIMITS.roomAwakeMsPerHour) return false;
    u.busyUntil = overDay ? u.day.resetAt : u.hour.resetAt;
    logLimit(overDay ? "roomAwakeMsPerDay" : "roomAwakeMsPerHour", "room");
    return true;
  }

  /**
   * Closes everyone out of a room that's been kept awake too long, saying how long until it opens again. If that's
   * past the booth's 8 hours (always, for the day's 60 minutes), the booth ends instead (review: "come back in 22
   * hours" to a booth that ends at 8 couldn't be acted on).
   */
  private async closeBusy(u: Usage) {
    const meta = await this.meta();
    if (meta && u.busyUntil >= meta.createdAt + LIMITS.maxSessionMs) {
      this.shareUsage(u);
      for (const ws of this.open()) {
        ws.serializeAttachment({ ...attachment(ws), state: "closed" });
        try {
          ws.close(CLOSE_CODES.sessionEnded, "Booth very busy");
        } catch {
          // already gone
        }
      }
      await this.retire("ended", "busy", meta);
      return;
    }
    const seconds = Math.ceil(Math.max(0, u.busyUntil - Date.now()) / 1000);
    this.shareUsage(u);
    for (const ws of this.open()) {
      const a = attachment(ws);
      ws.serializeAttachment({ ...a, state: "closed" });
      try {
        ws.close(CLOSE_CODES.roomBusy, `Room busy ${seconds}`);
      } catch {
        // already gone
      }
      if (a.state === "seated") await this.left(ws, a);
    }
  }

  /**
   * Passes a video setup message to the partner: only from someone seated, only to the other seated person,
   * and only the parsed (validated, size-capped) fields. No storage, no reply: the cheapest path we have.
   */
  private relaySignal(ws: WebSocket, me: Attachment, signal: Signal) {
    // Doodle's own connection (#80 P11): its setup messages only while the room is in Doodle; dropped otherwise.
    if (signal.kind.startsWith("doodle-") && me.booth?.step !== "draw") return;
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
    await this.readClock();
    const now = Date.now();
    // (#75 P3: the games' deadlines are on the game clock.)
    const at = this.game(now);
    if (!meta) {
      // A retired code's note has expired: forget it completely.
      const retired = await this.retired();
      if (retired && now >= retired.until) await this.ctx.storage.deleteAll();
      return;
    }

    // #74 P5: Stacked's building, one slice.
    await this.makerSlice(now);

    // Done, alone, Back to lobby pressed, and your partner has been gone 30 s: off to the lobby (#42 P13).
    for (const ws of this.seated()) {
      const a = attachment(ws);
      const b = a.booth;
      if (
        this.seated().length === 1 &&
        a.partnerDroppedAt !== undefined &&
        now - a.partnerDroppedAt >= LIMITS.partnerDropWaitMs &&
        atEnd(b) &&
        b!.choice === "lobby" &&
        b!.ready[roleOf(a)]
      ) {
        await this.changeBooth(ws, a, (current) => this.doneChoice(current, a, "lobby", true, now));
      }
    }

    // Colour Match (#55 P3): 1 s after time's up, a guess still missing from someone here is no answer. A seat gone
    // silent (no close) is let go first, so the round stands still from when they were last heard (P7, review M1);
    // their browser reconnects and gets its time back.
    const due = this.seated()
      .map((w) => attachment(w).booth)
      .map((b) => (b ? (noAnswerAt(b) ?? dialedNoAnswerAt(b) ?? stackedAutoLockAt(b)) : null))
      .find((t) => t !== null);
    if (due !== undefined && due !== null && at >= due) {
      for (const ws of this.seated()) {
        if (!this.isStale(ws, now)) continue;
        const a = attachment(ws);
        ws.serializeAttachment({ ...a, state: "closed" });
        try {
          ws.close(CLOSE_CODES.noResponse, "No response");
        } catch {
          // already gone
        }
        await this.left(ws, a, this.lastHeard(ws));
      }
    }
    const anyone = this.seated()[0];
    if (anyone) {
      const a = attachment(anyone);
      const here = (role: Role) =>
        this.seated().some((w) => roleOf(attachment(w)) === role && !this.isStale(w, now));
      await this.changeBooth(anyone, a, (b) =>
        stackedAutoLocks(dialedNoAnswers(noAnswers(b, at, here), at, here), at, here),
      );
    }

    // Suit Yourself (#59 P7): the time's up: the room picks at random for whoever's turn it is, if they're here
    // (someone away: the clock stands still instead, P8; a silent seat is let go first, as above).
    const suit = this.seated()
      .map((w) => attachment(w).booth?.suitYourself)
      .find((g) => g);
    const suitDue = suit ? suitDueAt(suit) : null;
    if (suitDue !== null && at >= suitDue) {
      for (const ws of this.seated()) {
        if (!this.isStale(ws, now)) continue;
        const a = attachment(ws);
        ws.serializeAttachment({ ...a, state: "closed" });
        try {
          ws.close(CLOSE_CODES.noResponse, "No response");
        } catch {
          // already gone
        }
        await this.left(ws, a, this.lastHeard(ws));
      }
      const first = this.seated()[0];
      if (first) {
        const bothHere = this.seated().filter((w) => !this.isStale(w, now)).length >= 2;
        await this.changeBooth(first, attachment(first), (b) =>
          b.step === "suit-yourself" && b.suitYourself
            ? {
                ...b,
                suitYourself: bothHere
                  ? suitTimeOut(b.suitYourself, at, randomInt)
                  : suitPause(
                      b.suitYourself,
                      Math.min(at, b.suitYourself.timer!.startsAt + PICK_MS),
                    ),
              }
            : b,
        );
      }
    }

    if (now >= meta.createdAt + LIMITS.maxSessionMs) {
      for (const ws of this.open()) ws.close(CLOSE_CODES.sessionEnded, "Session ended");
      await this.retire("ended", "8-hours", meta);
      return;
    }
    for (const ws of this.open()) {
      const a = attachment(ws);
      if (a.state === "pending" && now >= a.connectedAt + LIMITS.helloTimeoutMs) {
        logLimit("helloTimeoutMs", "room");
        ws.close(CLOSE_CODES.helloTimedOut, "No hello received");
      }
    }
    if (
      meta.emptySince !== null &&
      this.seated().length === 0 &&
      now >= meta.emptySince + LIMITS.emptyRoomTtlMs
    ) {
      for (const ws of this.open()) ws.close(CLOSE_CODES.roomNotFound, "Room closed");
      await this.retire("ended", "empty", meta);
      return;
    }
    // (#74, the review: the alarm running now isn't pending any more, whatever getAlarm() says while it runs, so the
    // next one, e.g. building's next slice "now", is always set.)
    this.inAlarm = true;
    try {
      await this.scheduleAlarm();
    } finally {
      this.inAlarm = false;
    }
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
    // (#48 P4: who this is, as a salted hash, for the seat's record.)
    const holder = me.device ? await limiterName(this.env, "device", me.device) : undefined;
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
        if (await this.tooManySeatings(ws, seat)) return;
        // Replace an older connection in this seat (another tab, or one that dropped silently). It's marked
        // closed first, so its late close event doesn't tell the partner "they left".
        for (const other of this.inSeat(seat, ws)) {
          other.serializeAttachment({ ...attachment(other), state: "closed" });
          other.close(CLOSE_CODES.replaced, "Joined elsewhere");
        }
        if (holder && meta.seats[seat]!.holder !== holder)
          meta.seats[seat] = { ...meta.seats[seat]!, holder }; // (#48 P4; saved only if it changed)
        return this.seatAs(ws, me, meta, seat, hello.colour, undefined, false, hello.offset);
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
    if (await this.tooManySeatings(ws, seat)) return;
    // Someone else held this seat (with a key we're now revoking): their partner should know it's a new person.
    const takeover = meta.seats[seat]!.keyHash !== null;
    // (#48 P4: the device that held it can't come back in on its rejoin pass; ended once they're seated.)
    const replaced = takeover ? meta.seats[seat]!.holder : undefined;
    meta.seats[seat] = { keyHash: newKeyHash, ...(holder ? { holder } : {}) };
    return this.seatAs(ws, me, meta, seat, hello.colour, newKey, takeover, hello.offset, replaced);
  }

  /** This seat's budget as it stands: from its other connections, or as saved when someone last left it. */
  private async seatBudget(seat: number, ws: WebSocket): Promise<Budget | undefined> {
    const saved = await this.ctx.storage.get<Record<number, Budget>>("budgets");
    const previous = this.ctx
      .getWebSockets()
      .filter((o) => o !== ws && attachment(o).seat === seat)
      .map((o) => attachment(o).budget);
    return strictest([saved?.[seat], ...previous], Date.now());
  }

  /** One seat sits down at most 60 times an hour (#40 P3): a reconnect loop costs writes. Closes the newcomer. */
  private async tooManySeatings(ws: WebSocket, seat: number): Promise<boolean> {
    const budget = await this.seatBudget(seat, ws);
    if ((budget?.seatings ?? 0) < LIMITS.seatingsPerSeatPerHour) return false;
    logLimit("seatingsPerSeatPerHour", "seat");
    ws.close(CLOSE_CODES.tooManyMessages, "Too many reconnects");
    return true;
  }

  private async seatAs(
    ws: WebSocket,
    me: Attachment,
    meta: RoomMeta,
    seat: number,
    wantedColour: ColourId | undefined,
    newKey?: string,
    takeover = false,
    offset?: number | null,
    /** #48 P4: the counter name of the device whose seat this was (its rejoin pass ends). */
    replaced?: string,
  ) {
    const others = this.seated(ws);
    me.state = "seated";
    me.seat = seat;
    // Taking a seat back (reconnect, reload, takeover) continues its hourly budget: from the seat's previous
    // connection if it's still around, or from what was saved when it left. Sitting down counts (#40 P3).
    const budget = (await this.seatBudget(seat, ws)) ?? {
      count: 0,
      seatings: 0,
      resetAt: Date.now() + HOUR_MS,
    };
    me.budget = { ...budget, seatings: budget.seatings + 1 };
    // A reload or a second tab in your seat keeps "your partner dropped at…" (#42 P13, review), so it still waits.
    const droppedAt = this.ctx
      .getWebSockets()
      .filter((o) => o !== ws && attachment(o).seat === seat)
      .map((o) => attachment(o).partnerDroppedAt)
      .find((t) => t !== undefined);
    if (droppedAt !== undefined && !others.some((o) => attachment(o).seat !== seat)) {
      me.partnerDroppedAt = droppedAt;
    }
    const usage = await this.usage(me);
    const bit = 1 << seat;
    if (usage.seatsUsed & bit) usage.reconnects++;
    usage.seatsUsed |= bit;
    let current = await this.currentBooth(ws);
    let booth = current.booth;
    if (booth.shoot.run) {
      // Back (or in a new tab) mid-shoot: the old tab's camera is gone, so the shoot stops (#17 P23).
      booth = stopShoot(booth, this.game(), roleOf(me), "connection");
    }
    // Colour Match (#55 P7): back with your partner here, the round carries on where it stood.
    const partnerAround = others.some(
      (o) => attachment(o).seat !== seat && !this.isStale(o, Date.now()),
    );
    const at = this.game();
    if (partnerAround) booth = stackedResume(dialedResume(resumeRound(booth, at), at), at);
    // Suit Yourself (#59 P8): the same.
    if (partnerAround && booth.suitYourself)
      booth = { ...booth, suitYourself: suitResume(booth.suitYourself, at) };
    // Your name and colour (#20 P10, P14, P16). Back with your own key in an activity: the room's stand (a
    // different name or colour in this browser doesn't change them). Otherwise (the lobby, a first arrival, or
    // someone new in the seat): the name you came with, and your colour as you arrive: the one this browser
    // remembers (or the seat's), unless it's your partner's.
    const role = roleOf(me);
    const partner: Role = role === "host" ? "guest" : "host";
    const returning = !newKey && booth.names[role] !== null;
    const kept = returning && booth.step !== "lobby";
    if (kept) me.name = booth.names[role]!;
    // In an activity the seat's colour stays, whoever sits in it and whatever they remember (review: a takeover,
    // or coming back after you've both left, can't bring a new one).
    const colour =
      booth.step !== "lobby" && booth.colours[role] !== null
        ? booth.colours[role]
        : arrivalColour(
            role,
            wantedColour ?? (newKey && takeover ? null : booth.colours[role]),
            booth.colours[partner],
          );
    // Someone arriving in the lobby (not back with their own key) starts on their partner's pick (#30 P15).
    const partnerHere = others.some((o) => attachment(o).seat !== me.seat);
    const picks =
      booth.step === "lobby" && !returning && partnerHere
        ? { ...booth.picks, [role]: booth.picks[partner] }
        : booth.picks;
    // …and on Layout or Style, on their layout or style (#30 P33, P38).
    const onTheirs = !returning && partnerHere;
    booth = {
      ...booth,
      picks,
      ...(onTheirs && booth.step === "layout"
        ? { layouts: { ...booth.layouts, [role]: booth.layouts[partner] } }
        : {}),
      ...(onTheirs && booth.step === "style"
        ? { frames: { ...booth.frames, [role]: booth.frames[partner] } }
        : {}),
      // Your local time as this browser says it (#30 P11); an older browser that doesn't say keeps the seat's,
      // unless someone new took the seat (#40 P8: they don't inherit the last person's time).
      times:
        offset !== undefined
          ? { ...booth.times, [role]: offset }
          : takeover
            ? { ...booth.times, [role]: null }
            : booth.times,
      colours: { ...booth.colours, [role]: colour },
      names: { ...booth.names, [role]: me.name },
      // Someone new in this seat after this round's photos were taken (#25 P9): they aren't theirs. (Your partner
      // back with their own key isn't new; a new round clears it.)
      ...(takeover && booth.shoot.photos.length > 0
        ? { newPerson: { ...booth.newPerson, [role]: true } }
        : {}),
    };
    if (JSON.stringify(booth) !== JSON.stringify(current.booth)) {
      this.shareBooth(booth, current.version + 1, current.changedAt, role);
      current = { ...current, booth, version: current.version + 1 };
    }
    me.booth = current.booth;
    me.boothVersion = current.version;
    me.boothChangedAt = current.changedAt;

    // Saved only when something changed (#40 P3): a new key, the first arrival, or the room no longer empty.
    const next: RoomMeta = {
      ...meta,
      emptySince: null,
      hostArrived: meta.hostArrived || seat === HOST_SEAT,
    };
    const stored = await this.meta();
    if (JSON.stringify({ ...stored, usage: null }) !== JSON.stringify({ ...next, usage: null })) {
      this.writes++;
      usage.writes += this.writes;
      this.writes = 0;
      await this.ctx.storage.put<RoomMeta>("meta", { ...next, usage });
    }
    this.shareUsage(usage, me);
    // (#74 P9: the newest copy of the building's records goes with you, so it's never only in a closed connection.)
    const maker = await this.maker(me);
    if (maker.v > 0) me.stackedMaker = maker;
    ws.serializeAttachment(me);
    await this.scheduleAlarm();

    send(ws, {
      type: "welcome",
      you: peerOf(me),
      peers: others.map((o) => peerOf(attachment(o))),
      maxParticipants: meta.maxParticipants,
      ...(newKey ? { seatKey: newKey } : {}),
      booth: boothFor(me.booth!, roleOf(me)),
      at: Date.now(),
      ...(meta.boothId ? { boothId: meta.boothId, openedAt: meta.createdAt } : {}),
      // #75 P3: a fast room tells both screens its game clock (a real room says nothing).
      // (#85 P15: not its round count: the screens read that from the game.)
      ...(this.clock.speed !== 1
        ? { clock: { speed: this.clock.speed, origin: this.clock.origin } }
        : {}),
    });
    for (const o of others) {
      send(o, { type: "peer-joined", peer: peerOf(me), ...(takeover ? { takeover: true } : {}) });
      // (They're back, or someone's here: no partner waiting to come back, #42 P13.)
      const a = attachment(o);
      if (a.partnerDroppedAt !== undefined)
        o.serializeAttachment({ ...a, partnerDroppedAt: undefined });
    }

    // This device may reconnect to this room without a code check until the room's time is up.
    if (me.device) {
      try {
        const code = await this.code();
        if (code) {
          const device = await limiterFor(this.env, "device", me.device);
          await device.grantRejoinPass(code, meta.createdAt + LIMITS.maxSessionMs);
          if (replaced && replaced !== (await limiterName(this.env, "device", me.device))) {
            const old = this.env.LIMITER.get(this.env.LIMITER.idFromName(replaced));
            await old.revokeRejoinPass(code);
          }
        }
      } catch {
        // Not critical: without it, a reconnect just goes through a normal check.
      }
    }
  }

  private async setName(ws: WebSocket, me: Attachment, raw: string) {
    const now = Date.now();
    // Only in the lobby (#20 P10): in an activity your name is set (so a modified browser can't either).
    if ((await this.currentBooth()).booth.step !== "lobby") {
      return refuse(ws, "Names can only be changed in the lobby.", "name");
    }
    if (now - me.lastNameAt < LIMITS.nameChangeIntervalMs) {
      logLimit("nameChangeIntervalMs", "seat");
      send(ws, { type: "error", code: "rate-limited", message: "Changing names too quickly." });
      return;
    }
    me.name = cleanDisplayName(raw);
    me.lastNameAt = now;
    ws.serializeAttachment(me);
    for (const other of this.seated(ws)) send(other, { type: "peer-updated", peer: peerOf(me) });
    // The room keeps it with the booth too, for a reconnect (one small message; no storage write).
    const role = roleOf(me);
    const name = me.name;
    await this.changeBooth(ws, me, (b) => ({ ...b, names: { ...b.names, [role]: name } }));
  }

  /**
   * Your colour (#20 P12, P14, P21): only your own, only from the list (the schema), only in the lobby, never your
   * partner's (both clicking the same one at the same instant: the first wins, the second is refused), at most
   * one per 250 ms each. No storage write.
   */
  private async setColour(ws: WebSocket, me: Attachment, colour: ColourId) {
    const role = roleOf(me);
    const partner: Role = role === "host" ? "guest" : "host";
    let refused: string | null = null;
    const result = await this.tryChangeBooth(
      ws,
      me,
      (b) => {
        if (b.step !== "lobby") refused = "Colours can only be changed in the lobby.";
        else if (b.colours[partner] === colour) refused = "That's your partner's colour.";
        return refused ? b : { ...b, colours: { ...b.colours, [role]: colour } };
      },
      { gap: role === "host" ? "colour-host" : "colour-guest" },
    );
    // Always an answer, so your screen never keeps a colour the room didn't take (review).
    if (refused) return refuse(ws, refused, "colour");
    if (result === "gap") refuse(ws, "Changing colours too quickly.", "colour", "rate-limited");
  }

  /** Someone left (closed, dropped, or was disconnected): tell the others; start the empty timer if needed. */
  private async left(ws: WebSocket, me: Attachment, silentSince?: number, deliberate = false) {
    await this.readClock();
    // Keep the seat's budget for whoever takes the seat next (one storage write per departure, and none when it
    // hasn't changed: #40 P3).
    if (me.state === "seated" && me.budget) {
      const saved = (await this.ctx.storage.get<Record<number, Budget>>("budgets")) ?? {};
      const kept = strictest([saved[me.seat!], me.budget], Date.now());
      if (kept && JSON.stringify(kept) !== JSON.stringify(saved[me.seat!])) {
        this.writes++;
        await this.ctx.storage.put("budgets", { ...saved, [me.seat!]: kept });
      }
    }
    // The room's usage stays with whoever's still here, or with the details below.
    const usage = await this.usage(me);
    this.shareUsage(usage);
    // Not if a newer connection already took this seat (that person is still here).
    if (me.state === "seated" && this.inSeat(me.seat!, ws).length === 0) {
      for (const other of this.seated(ws)) {
        send(other, { type: "peer-left", role: roleOf(me) });
        // Dropped (not Leave): remembered by whoever's still here (#42 P13), no storage write.
        const a = attachment(other);
        other.serializeAttachment({ ...a, partnerDroppedAt: deliberate ? undefined : Date.now() });
      }
      const current = await this.currentBooth(ws);
      if (current.booth.shoot.run) {
        // A dropout stops the shoot (photos kept); a silent one counts up to when they were last heard.
        const booth =
          silentSince === undefined
            ? stopShoot(current.booth, this.game(), roleOf(me), "left")
            : stopShoot(current.booth, this.game(silentSince), roleOf(me), "connection");
        me.booth = booth;
        this.shareBooth(booth, current.version + 1, current.changedAt, roleOf(me));
      } else {
        let base = current.booth;
        if (
          // #80: their own camera off stopped it just before they went (a page closing can end its camera first):
          // told as what it was, a leave. Only the reason changes: both keep the 1 s rule, so the same photos. Then on
          // down the rest, so a Ready pressed since is still cleared (#82 review).
          me.cameraOffStopAt !== undefined &&
          Date.now() - me.cameraOffStopAt <= LIMITS.cameraOffThenLeftMs &&
          base.shoot.stopped?.by === roleOf(me) &&
          base.shoot.stopped.reason === "camera-off"
        ) {
          base = {
            ...base,
            shoot: { ...base.shoot, stopped: { by: roleOf(me), reason: "left" as const } },
          };
        }
        let booth: typeof base | undefined;
        if (
          base.step === "suit-yourself" &&
          base.suitYourself?.timer &&
          base.suitYourself.timer.pausedAt === null
        ) {
          // Suit Yourself (#59 P8): the clock stands still while someone's away (a silent one: from when last heard).
          booth = {
            ...base,
            suitYourself: suitPause(base.suitYourself, this.game(silentSince ?? Date.now())),
          };
        } else if (stackedPlaying(base)) {
          // Stacked (#68 P9): the round stands still while someone's away (a silent one: from when last heard).
          booth = stackedPause(base, this.game(silentSince ?? Date.now()));
        } else if (dialedPlaying(base)) {
          // Dialed In (#63 P8): the round stands still while someone's away (a silent one: from when last heard).
          booth = dialedPause(base, this.game(silentSince ?? Date.now()));
        } else if (playingRound(base)) {
          // Colour Match (#55 P7): the round stands still while someone's away (a silent one: from when last heard).
          booth = pauseRound(base, this.game(silentSince ?? Date.now()));
        } else if (base.ready.host || base.ready.guest || base.clash) {
          // (Your partner gone: no Selects, and no clash left on screen; review.)
          booth = { ...base, ready: NOBODY_READY, clash: false };
        } else if (base !== current.booth) {
          booth = base;
        }
        if (booth) {
          me.booth = booth;
          this.shareBooth(booth, current.version + 1, current.changedAt, roleOf(me));
        }
      }
    }
    const meta = await this.meta();
    if (meta && this.seated(ws).length === 0 && meta.emptySince === null) {
      // The last one out: keep the booth's layout and sides for when they come back (same write as before). A busy
      // room (#40 P1) counts as empty only from when it opens again, so it's still there to come back to.
      usage.writes += 1;
      // (#74 P9: Stacked's building too, in the same write.)
      const maker = await this.maker(me);
      await this.ctx.storage.put<RoomMeta>("meta", {
        ...meta,
        usage,
        ...(maker.v > 0 ? { stackedMaker: maker } : {}),
        emptySince: Math.max(Date.now(), usage.busyUntil),
        // Never names or local times in storage (#11 P30, #30 P11): they're only kept while someone's here.
        ...(me.booth
          ? {
              booth: {
                ...me.booth,
                names: { host: null, guest: null },
                times: { host: null, guest: null },
              },
              boothVersion: me.boothVersion ?? 0,
            }
          : {}),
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
      await this.left(ws, a, this.lastHeard(ws));
    }
  }

  /** Nothing heard from this connection (no message, no keep-alive) for `staleSeatMs`. */
  private isStale(ws: WebSocket, now: number): boolean {
    return now - this.lastHeard(ws) >= LIMITS.staleSeatMs;
  }

  /** When we last heard anything from this connection (a message or a keep-alive). */
  private lastHeard(ws: WebSocket): number {
    const a = attachment(ws);
    const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
    return Math.max(ping, a.lastSeenAt ?? 0, a.connectedAt);
  }

  /** This room's code (its Durable Object name). */
  private async code(): Promise<string | null> {
    return (await this.ctx.storage.get<string>("code")) ?? null;
  }

  /**
   * Makes sure the alarm goes off by the earliest upcoming deadline. Only moved earlier (each set is a storage
   * write, #40 P3): an alarm that goes off early just sets the next one.
   */
  private async scheduleAlarm() {
    const meta = await this.meta();
    if (!meta) return;
    await this.readClock();
    const deadlines = [meta.createdAt + LIMITS.maxSessionMs];
    if (meta.emptySince !== null) deadlines.push(meta.emptySince + LIMITS.emptyRoomTtlMs);
    for (const ws of this.open()) {
      const a = attachment(ws);
      if (a.state === "pending") deadlines.push(a.connectedAt + LIMITS.helloTimeoutMs);
      // On Done, alone after a dropout: Back to lobby may go on its own at 30 s (#42 P13).
      // (Only while it's still to come and Back to lobby is pressed: a deadline in the past would set the alarm again
      // and again; review.)
      const at =
        a.partnerDroppedAt === undefined ? 0 : a.partnerDroppedAt + LIMITS.partnerDropWaitMs;
      if (
        a.state === "seated" &&
        at > Date.now() &&
        atEnd(a.booth) &&
        a.booth!.choice === "lobby" &&
        a.booth!.ready[roleOf(a)]
      ) {
        deadlines.push(at);
      }
    }
    // Colour Match (#55 P3): 1 s after a round's time is up (not while it stands still, P7).
    const booth = this.seated()
      .map((w) => attachment(w).booth)
      .find((b) => b !== undefined);
    // (Dialed In, #63 P3: the same.)
    // (Stacked, #68 P5: 1 s after the 60 s of counting.)
    // (#75 P3: on the game clock; the alarm is on the real one.)
    const gameDue = booth
      ? (noAnswerAt(booth) ?? dialedNoAnswerAt(booth) ?? stackedAutoLockAt(booth))
      : null;
    const due = gameDue === null ? null : Math.ceil(realTime(this.clock, gameDue));
    // #84: one that's due already and not yet handled, outside the alarm (a message just after a round's time is up,
    // on a busy machine before the alarm ran): straight away. Left out, it moved the alarm to the 8-hour cap and the
    // round never ended (seen on CI). In the alarm itself a past one is left out, as before, so it can't repeat.
    const pending = (t: number | null) =>
      t === null ? null : t > Date.now() ? t : this.inAlarm ? null : Date.now();
    const gameAt = pending(due);
    if (gameAt !== null) deadlines.push(gameAt);
    // Suit Yourself (#59 P7): 1 s after the pick's time is up (none while it stands still or is paused).
    const suitGameDue = booth?.suitYourself ? suitDueAt(booth.suitYourself) : null;
    const suitDue = suitGameDue === null ? null : Math.ceil(realTime(this.clock, suitGameDue));
    const suitAt = pending(suitDue);
    if (suitAt !== null) deadlines.push(suitAt);
    // #74 P6: Stacked's building: the next slice straight away.
    if (await this.makerDue(Date.now())) deadlines.push(Date.now());
    const at = Math.min(...deadlines);
    const current = this.inAlarm ? null : await this.ctx.storage.getAlarm();
    // (Already set for then or sooner: kept. One for now that's still to go off counts too, #74.)
    if (current !== null && current <= at && (current > Date.now() || at <= Date.now())) return;
    this.writes++;
    await this.ctx.storage.setAlarm(at);
  }

  /** Deletes the room, keeping only a small "ended" note for a day (then that's deleted too). */
  private async retire(
    reason: Retired["reason"],
    endedBy?: RoomSummary["endedBy"],
    meta?: RoomMeta,
  ) {
    let summary: { booth: string; props: BoothEnded } | null = null;
    if (meta && endedBy) {
      // What the room really cost (#40 P10): no code, names, IPs or device IDs.
      const u = await this.usage();
      logRoomEnded({
        openMin: Math.round((Date.now() - meta.createdAt) / 60_000),
        awakeSec: Math.round(u.awakeMs / 1000),
        messages: u.messages,
        // (+ the three writes below: delete, the ended note, its alarm)
        writes: u.writes + this.writes + 3,
        reconnects: u.reconnects,
        endedBy,
      });
      // #52 P9: the same, privately, to the stats: sent once the room is retired (below), at most once.
      if (meta.boothId) {
        summary = {
          booth: meta.boothId,
          props: {
            open_min: Math.round((Date.now() - meta.createdAt) / 60_000),
            awake_s: Math.round(u.awakeMs / 1000),
            messages: u.messages,
            reconnects: u.reconnects,
            ended_by: endedBy,
            // (Any seat but the host's was ever sat in.)
            partner_came: (u.seatsUsed & ~1) !== 0,
          },
        };
      }
    }
    const until = Date.now() + LIMITS.retiredCodeTtlMs;
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.put<Retired>("retired", { reason, until });
    await this.ctx.storage.setAlarm(until);
    // Waited for (at most 3 s), not left in the background: a Durable Object may be put away once this returns
    // (review). After the room is retired, so nobody can join a booth that's about to be deleted meanwhile.
    if (summary) await sendBoothEnded(this.env.POSTHOG_SERVER_KEY, summary.booth, summary.props);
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

/** Refuses something the room doesn't allow (now, or for you). */
function refuse(
  ws: WebSocket,
  message: string,
  about?: "colour" | "name" | "activity" | "layout" | "frame" | "settings" | "time",
  code: "not-allowed" | "rate-limited" = "not-allowed",
): void {
  send(ws, { type: "error", code, message, ...(about ? { about } : {}) });
}

/** Where a step is: the lobby is before the Photobooth's steps (-1). */
function stepIndex(step: BoothState["step"]): number {
  return (STEPS as readonly string[]).indexOf(step);
}

/** A booth saved before #20 has no activity, colours or names: the Photobooth, and none yet. */
function withLobby(b: BoothState): BoothState {
  return b.activity &&
    b.colours &&
    b.names &&
    b.picks &&
    b.times &&
    b.roll !== undefined &&
    b.layouts &&
    b.frames
    ? b
    : {
        ...b,
        activity: b.activity ?? "photobooth",
        colours: b.colours ?? { host: null, guest: null },
        names: b.names ?? { host: null, guest: null },
        // (#30: saved before each of you had your own pick, a local time and Random.)
        picks: b.picks ?? { host: b.activity ?? "photobooth", guest: b.activity ?? "photobooth" },
        layouts: b.layouts ?? { host: b.layout, guest: b.layout },
        frames: b.frames ?? { host: b.frame ?? "white", guest: b.frame ?? "white" },
        times: b.times ?? { host: null, guest: null },
        roll: b.roll ?? null,
      };
}

/** A Random roll is still playing (#30 P17): picks and Ready wait for it. */
function rolling(b: BoothState, now: number): boolean {
  return b.roll !== null && now < b.roll.at + ROLL_MS;
}

/** The limit's name (in limits.ts) for a kind of change's gap, for the log line (#40 P9). */
function gapName(kind: GapKind): string {
  if (kind === "roll") return "rollGapMs";
  if (kind.startsWith("colour")) return "colourChangeGapMs";
  if (kind.startsWith("time")) return "timeChangeGapMs";
  if (kind.startsWith("pick") || kind.includes("-")) return "pickChangeGapMs";
  return "boothChangeGapMs";
}

/** How long each kind of change waits after the last one of its kind. */
function gapFor(kind: GapKind): number {
  if (kind === "roll") return LIMITS.rollGapMs;
  if (kind.startsWith("colour")) return LIMITS.colourChangeGapMs;
  if (kind.startsWith("pick")) return LIMITS.pickChangeGapMs;
  // (Your own layout or style pick: like your activity pick, #30 P33, P38.)
  if (kind === "layout-host" || kind === "layout-guest") return LIMITS.pickChangeGapMs;
  if (kind === "frame-host" || kind === "frame-guest") return LIMITS.pickChangeGapMs;
  if (kind.startsWith("time")) return LIMITS.timeChangeGapMs;
  // (Colour Match's settings, #55 P1: your own pick, like your activity.)
  if (kind.startsWith("match")) return LIMITS.pickChangeGapMs;
  return LIMITS.boothChangeGapMs;
}

/**
 * A random whole number in [0, n), from the runtime's secure generator, without modulo bias (#59 P1: values past
 * the last whole multiple of n are drawn again), so every shuffle order is equally likely.
 */
function randomInt(n: number): number {
  const limit = Math.floor(2 ** 32 / n) * n;
  for (;;) {
    const x = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (x < limit) return x % n;
  }
}

/** #80 P1: a page number, 1..2^31-1, from the secure generator, never `last` (anything for another page is ignored). */
function newDoodlePage(last?: number): number {
  for (;;) {
    const page = randomInt(2 ** 31 - 1) + 1;
    if (page !== last) return page;
  }
}

/** #74 P4: a new seed for a pile, from the runtime's secure generator (never derived from another, never sent). */
function secureSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/** #74 P6: where Stacked's building applies: Stacked picked in the lobby, or in Stacked. */
function stackedish(b: BoothState): boolean {
  return b.step === "stacked" || b.picks.host === "stacked" || b.picks.guest === "stacked";
}

/**
 * #74 P6: the pile to build next, if any: this game's rounds still to come in order (the next one first), then round
 * 1's for each level (the one you picked first), kept for the next game.
 */
function makerWant(b: BoothState, m: Maker): { level: StackedDifficulty; index: number } | null {
  if (!stackedish(b)) return null;
  const g = b.step === "stacked" ? b.stacked : null;
  if (g && (g.screen === "round" || g.screen === "reveal") && m.game?.level === g.settings.level) {
    const from = g.screen === "round" ? g.rounds.length + 1 : g.rounds.length;
    // (#85 P15: a test room's short game has only its 2 rounds to build for.)
    for (let i = Math.max(1, from); i < stackedRounds(g, true); i++)
      if (m.game.piles[i] === null) return { level: g.settings.level, index: i };
  }
  const order: StackedDifficulty[] = g
    ? [g.picks.host.level, g.picks.guest.level, "normal", "easy", "hard"]
    : ["normal", "easy", "hard"];
  for (const level of order) if (m.first[level] === undefined) return { level, index: 0 };
  return null;
}

/** #74: a pile built (or "x", given up) for what was wanted; the job's done. */
function makerRecord(m: Maker, want: { level: StackedDifficulty; index: number }, code: string) {
  if (want.index === 0) m.first[want.level] = code;
  else if (m.game) m.game.piles[want.index] = code;
  m.job = null;
  m.repeats = 0;
}

/** #74 P4: the fingerprints a new pile mustn't have: shown lately, or built and waiting. */
function makerTaken(m: Maker): Set<string> {
  const built = [...Object.values(m.first), ...(m.game?.piles ?? [])].filter(
    (c): c is string => !!c && c !== "x",
  );
  return new Set([...m.recent, ...built.map(stackedCodeFingerprint)]);
}

/** A random number in [0, 1), from the runtime's secure generator (Random can't be predicted). */
function randomUnit(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
}

/** The card you saw is the room's card. */
function sameCard(
  seen: ReadonlyArray<number | null> | undefined,
  card: ReadonlyArray<number | null>,
) {
  return !!seen && seen.length === card.length && seen.every((p, i) => p === card[i]);
}

/** A booth saved before #19 has no frame or date: White, and each screen shows its own date until the host's. */
function withStyle(b: BoothState): BoothState {
  return b.frame && b.date !== undefined
    ? b
    : { ...b, frame: b.frame ?? "white", date: b.date ?? null };
}

/**
 * On Pick or later, the card has one slot per layout photo. (A booth saved before #18 has no card, or reached Pick
 * the older way: it gets an empty one, so Pick works.)
 */
function withCard(b: BoothState): BoothState {
  const shots = LAYOUTS.find((l) => l.id === b.layout)!.shots;
  const pick = b.pick ?? [];
  const card = (p: Array<number | null>) => ({
    pick: p,
    // (#30 P35) one placer per slot.
    pickBy: p.map((_, i) => (b.pickBy ?? [])[i] ?? null),
  });
  if (stepIndex(b.step) < stepIndex("pick"))
    return b.pick && b.pickBy ? b : { ...b, ...card(pick) };
  if (pick.length !== shots) return { ...b, ...card(emptyCard(shots)) };
  return b.pick && b.pickBy && b.pickBy.length === pick.length ? b : { ...b, ...card(pick) };
}

/**
 * Colour Match's state is there only while you're in it (null otherwise, so the lobby and the photobooth stay as
 * small as before in each connection's record). A booth saved before #55 has none.
 */
function withColourMatch(b: BoothState): BoothState {
  if (b.step === "colour-match")
    return b.colourMatch ? b : { ...b, colourMatch: DEFAULT_COLOUR_MATCH };
  return b.colourMatch === null ? b : { ...b, colourMatch: null };
}

/** Dialed In's match is there only while you're in it (#63), like Colour Match's. */
function withDialedIn(b: BoothState): BoothState {
  if (b.step === "dialed-in") return b.dialedIn ? b : { ...b, dialedIn: DEFAULT_DIALED_IN };
  return b.dialedIn === null ? b : { ...b, dialedIn: null };
}

/** A Dialed In round with a guess still to come (#63). */
function dialedPlaying(b: BoothState): boolean {
  const r = b.dialedIn?.round;
  return b.step === "dialed-in" && !!r && !(r.locked.host && r.locked.guest);
}

/** #63 P8: the round stands still from `at` (someone left). */
function dialedPause(b: BoothState, at: number): BoothState {
  const m = b.dialedIn;
  if (!m || !dialedPlaying(b) || m.round!.pausedAt !== null) return b;
  // (Never before the round began: silent all round, they get all of it back.)
  const pausedAt = Math.max(at, m.round!.startedAt);
  return { ...b, dialedIn: { ...m, round: { ...m.round!, pausedAt } } };
}

/** #63 P8: …and carries on where it stood (its clock moved on by the time they were away). */
function dialedResume(b: BoothState, now: number): BoothState {
  const m = b.dialedIn;
  const r = m?.round;
  if (b.step !== "dialed-in" || !m || !r || r.pausedAt === null) return b;
  const away = Math.max(0, now - r.pausedAt);
  return {
    ...b,
    dialedIn: { ...m, round: { ...r, startedAt: r.startedAt + away, pausedAt: null } },
  };
}

/**
 * #63 P3: your guess (150-1,200 Hz, kept to two decimals; null: no answer), once, for this round, while matching:
 * from just before the note stops until 1 s after time's up (network delay). Both in: the room scores them.
 */
function dialedLockIn(
  b: BoothState,
  role: Role,
  index: number,
  guess: number | null,
  now: number,
): BoothState {
  const m = b.dialedIn;
  const r = m?.round;
  if (b.step !== "dialed-in" || !m || m.screen !== "round" || !r) return b;
  if (index !== m.rounds.length || r.locked[role]) return b;
  const at = r.pausedAt ?? now;
  const { listenEnds, endsAt } = dialedTimes(r, m.settings);
  if (at < listenEnds - DIALED_EARLY_LOCK_MS) return b;
  if (endsAt !== null && at > endsAt + DIALED_LOCK_GRACE_MS) return b;
  return dialedScore({
    ...b,
    dialedIn: {
      ...m,
      round: {
        ...r,
        locked: { ...r.locked, [role]: true },
        guesses: { ...r.guesses, [role]: guess === null ? null : keptPitch(guess) },
      },
    },
  });
}

/** When the room must look for missing guesses (#63 P3): 1 s after time's up; null: no limit, or nothing due. */
function dialedNoAnswerAt(b: BoothState): number | null {
  const m = b.dialedIn;
  if (!m || !dialedPlaying(b) || m.round!.pausedAt !== null) return null;
  const { endsAt } = dialedTimes(m.round!, m.settings);
  return endsAt === null ? null : endsAt + DIALED_LOCK_GRACE_MS;
}

/**
 * #63 P3: 1 s after time's up, a guess missing from someone here (a stuck tab) is no answer; someone away isn't
 * here to answer, so the round stands still for them instead (P8).
 */
function dialedNoAnswers(b: BoothState, now: number, here: (role: Role) => boolean): BoothState {
  const due = dialedNoAnswerAt(b);
  if (due === null || now < due) return b;
  const m = b.dialedIn!;
  const r = m.round!;
  const missing = (["host", "guest"] as const).filter((role) => !r.locked[role]);
  if (missing.some((role) => !here(role)))
    return dialedPause(b, Math.min(now, due - DIALED_LOCK_GRACE_MS));
  const locked = { ...r.locked };
  for (const role of missing) locked[role] = true;
  return dialedScore({ ...b, dialedIn: { ...m, round: { ...r, locked } } });
}

/** #63 P4-P6: both in: the room scores them; the round's point; the reveal, or who won. */
function dialedScore(b: BoothState): BoothState {
  const m = b.dialedIn;
  const r = m?.round;
  if (!m || !r || !(r.locked.host && r.locked.guest)) return b;
  const rounds = [
    ...m.rounds,
    {
      target: r.target,
      guesses: r.guesses,
      scores: {
        host: pitchScore(r.target, r.guesses.host),
        guest: pitchScore(r.target, r.guesses.guest),
      },
      point: pitchPoint(r.target, r.guesses),
    },
  ];
  const over = dialedOutcome(
    rounds.map((x) => x.point),
    m.settings.firstTo,
  );
  return {
    ...b,
    ready: NOBODY_READY,
    dialedIn: { ...m, round: null, rounds, screen: over ? "end" : "reveal" },
  };
}

/** Stacked's game is there only while you're in it (#68), like Colour Match's. */
function withStacked(b: BoothState): BoothState {
  if (b.step === "stacked") return b.stacked ? b : { ...b, stacked: DEFAULT_STACKED };
  return b.stacked === null ? b : { ...b, stacked: null };
}

/** A Stacked round with a count still to come (#68). */
function stackedPlaying(b: BoothState): boolean {
  const r = b.stacked?.round;
  return b.step === "stacked" && !!r && !(r.locked.host && r.locked.guest);
}

/** #68 P9: the round stands still from `at` (someone left). */
function stackedPause(b: BoothState, at: number): BoothState {
  const g = b.stacked;
  if (!g || !stackedPlaying(b) || g.round!.pausedAt !== null) return b;
  // (Never before the round began: silent all round, they get all of it back.)
  const pausedAt = Math.max(at, g.round!.startedAt);
  return { ...b, stacked: { ...g, round: { ...g.round!, pausedAt } } };
}

/** #68 P9: …and carries on where it stood (its clock moved on by the time they were away). */
function stackedResume(b: BoothState, now: number): BoothState {
  const g = b.stacked;
  const r = g?.round;
  if (b.step !== "stacked" || !g || !r || r.pausedAt === null) return b;
  const away = Math.max(0, now - r.pausedAt);
  return {
    ...b,
    stacked: { ...g, round: { ...r, startedAt: r.startedAt + away, pausedAt: null } },
  };
}

/**
 * #68 P5: your count (0-99), once, for this round, while counting: from just before the pile is gone until 1 s after
 * the 60 s (network delay). Your browser's time is kept if it's 0 to what the room saw + 1 s, else the room's; never
 * more than 60 s. Both in: the room scores them.
 */
function stackedLockIn(
  b: BoothState,
  role: Role,
  index: number,
  count: number,
  sent: number,
  now: number,
): BoothState {
  const g = b.stacked;
  const r = g?.round;
  if (b.step !== "stacked" || !g || g.screen !== "round" || !r) return b;
  if (index !== g.rounds.length || r.locked[role]) return b;
  const at = r.pausedAt ?? now;
  const { goneAt, autoAt } = stackedTimes(r, g.settings.level, index);
  if (at < goneAt - STACKED_EARLY_LOCK_MS || at > autoAt + STACKED_LOCK_GRACE_MS) return b;
  return stackedScore({
    ...b,
    stacked: {
      ...g,
      round: {
        ...r,
        locked: { ...r.locked, [role]: true },
        counts: { ...r.counts, [role]: count },
        ms: { ...r.ms, [role]: stackedKeptMs(sent, at - goneAt) },
        // (Your browser's own 60 s lock-in says 60,000 ms, whatever time the room keeps for it: the review.)
        auto: { ...r.auto, [role]: sent === STACKED_AUTO_LOCK_MS },
      },
    },
  });
}

/** When the room must lock in whoever hasn't (#68 P5): 1 s after the 60 s; null: nothing due, or it stands still. */
function stackedAutoLockAt(b: BoothState): number | null {
  const g = b.stacked;
  if (!g || !stackedPlaying(b) || g.round!.pausedAt !== null) return null;
  return stackedTimes(g.round!, g.settings.level, g.rounds.length).autoAt + STACKED_LOCK_GRACE_MS;
}

/**
 * #68 P5: 1 s after the 60 s, someone here who never locked in (a stuck tab: only their browser knows their count)
 * is locked in with 0 at 60 s; someone away isn't here to count, so the round stands still for them instead (P9).
 */
function stackedAutoLocks(b: BoothState, now: number, here: (role: Role) => boolean): BoothState {
  const due = stackedAutoLockAt(b);
  if (due === null || now < due) return b;
  const g = b.stacked!;
  const r = g.round!;
  const missing = (["host", "guest"] as const).filter((role) => !r.locked[role]);
  // (Someone away: it stands still for them. A seat that went silent is let go first, so this is for one closed
  // between the alarm being set and it firing; kept as Dialed In's.)
  if (missing.some((role) => !here(role)))
    return stackedPause(b, Math.min(now, due - STACKED_LOCK_GRACE_MS));
  const round = {
    ...r,
    locked: { ...r.locked },
    counts: { ...r.counts },
    ms: { ...r.ms },
    auto: { ...r.auto },
  };
  for (const role of missing) {
    round.locked[role] = true;
    round.auto[role] = true;
    round.counts[role] = 0;
    round.ms[role] = STACKED_AUTO_LOCK_MS;
  }
  return stackedScore({ ...b, stacked: { ...g, round } });
}

/** #68 P6, P7: both in: the room scores them; the round's quicker; the reveal, or who won after the 10th. */
function stackedScore(b: BoothState): BoothState {
  const g = b.stacked;
  const r = g?.round;
  if (!g || !r || !(r.locked.host && r.locked.guest)) return b;
  const count = pileCount(r.pile);
  const counts = { host: r.counts.host ?? 0, guest: r.counts.guest ?? 0 };
  const ms = { host: r.ms.host ?? STACKED_AUTO_LOCK_MS, guest: r.ms.guest ?? STACKED_AUTO_LOCK_MS };
  const totals = {
    host: stackedTotalMs(counts.host, count, ms.host),
    guest: stackedTotalMs(counts.guest, count, ms.guest),
  };
  const rounds = [
    ...g.rounds,
    {
      from: r.from,
      pile: r.pile,
      count,
      counts,
      ms,
      auto: r.auto,
      totals,
      won: stackedRoundWon(totals),
    },
  ];
  return {
    ...b,
    ready: NOBODY_READY,
    stacked: {
      ...g,
      round: null,
      rounds,
      screen: stackedOutcome(rounds, stackedRounds(g, true)) ? "end" : "reveal",
    },
  };
}

/** Suit Yourself's game is there only while you're in it (#59), like Colour Match's. */
function withSuit(b: BoothState): BoothState {
  if (b.step === "suit-yourself" || b.suitYourself === null) return b;
  return { ...b, suitYourself: null };
}

/**
 * What one of you is told (#55 P3: your partner's guess is hidden until you're both in; #59 P1: the deck's order
 * never leaves the room).
 */
function boothFor(b: BoothState, role: Role): BoothState {
  let told = b;
  if (b.colourMatch?.round) told = { ...told, colourMatch: colourMatchFor(b.colourMatch, role) };
  if (b.suitYourself) told = { ...told, suitYourself: suitFor(b.suitYourself) };
  if (b.dialedIn?.round) told = { ...told, dialedIn: dialedInFor(b.dialedIn, role) };
  if (b.stacked?.round) told = { ...told, stacked: stackedFor(b.stacked, role) };
  return told;
}

/** A Colour Match round with a guess still to come. */
function playingRound(b: BoothState): boolean {
  const r = b.colourMatch?.round;
  return b.step === "colour-match" && !!r && !(r.locked.host && r.locked.guest);
}

/** #55 P7: the round stands still from `at` (someone left). */
function pauseRound(b: BoothState, at: number): BoothState {
  const m = b.colourMatch;
  if (!m || !playingRound(b) || m.round!.pausedAt !== null) return b;
  // (Never before the round began: silent all round, they get all of it back.)
  const pausedAt = Math.max(at, m.round!.startedAt);
  return { ...b, colourMatch: { ...m, round: { ...m.round!, pausedAt } } };
}

/** #55 P7: …and carries on where it stood (its clock moved on by the time they were away). */
function resumeRound(b: BoothState, now: number): BoothState {
  const m = b.colourMatch;
  const r = m?.round;
  if (b.step !== "colour-match" || !m || !r || r.pausedAt === null) return b;
  const away = Math.max(0, now - r.pausedAt);
  return {
    ...b,
    colourMatch: { ...m, round: { ...r, startedAt: r.startedAt + away, pausedAt: null } },
  };
}

/**
 * #55 P3: your guess, once, for this round, while matching: from just before the colour's time is up until 1 s
 * after time's up (network delay). Both in: the room scores them.
 */
function lockIn(
  b: BoothState,
  role: Role,
  index: number,
  guess: Hsb | null,
  now: number,
): BoothState {
  const m = b.colourMatch;
  const r = m?.round;
  if (b.step !== "colour-match" || !m || m.screen !== "round" || !r) return b;
  if (index !== m.rounds.length || r.locked[role]) return b;
  const at = r.pausedAt ?? now;
  if (at < r.startedAt + m.settings.see * 1000 - EARLY_LOCK_MS) return b;
  const endsAt = answerEndsAt(r, m.settings);
  if (endsAt !== null && at > endsAt + LOCK_GRACE_MS) return b;
  return scoreRound({
    ...b,
    colourMatch: {
      ...m,
      round: {
        ...r,
        locked: { ...r.locked, [role]: true },
        guesses: { ...r.guesses, [role]: guess },
      },
    },
  });
}

/** When the room must look for missing guesses (#55 P3): 1 s after time's up; null: no limit, or nothing due. */
function noAnswerAt(b: BoothState): number | null {
  const m = b.colourMatch;
  if (!m || !playingRound(b) || m.round!.pausedAt !== null) return null;
  const endsAt = answerEndsAt(m.round!, m.settings);
  return endsAt === null ? null : endsAt + LOCK_GRACE_MS;
}

/** When the round's time is up (null: no limit). */
function answerEndsAt(r: { startedAt: number }, s: ColourSettings): number | null {
  return s.answer === null ? null : r.startedAt + (s.see + s.answer) * 1000;
}

/**
 * #55 P3: 1 s after time's up, a guess missing from someone here (a stuck tab) is no answer; someone away isn't
 * here to answer, so the round stands still for them instead (P7).
 */
function noAnswers(b: BoothState, now: number, here: (role: Role) => boolean): BoothState {
  const due = noAnswerAt(b);
  if (due === null || now < due) return b;
  const m = b.colourMatch!;
  const r = m.round!;
  const missing = (["host", "guest"] as const).filter((role) => !r.locked[role]);
  // (Someone away: it stands still, at the latest from time's up, so they get their time back: review M1.)
  if (missing.some((role) => !here(role))) return pauseRound(b, Math.min(now, due - LOCK_GRACE_MS));
  const locked = { ...r.locked };
  for (const role of missing) locked[role] = true;
  return scoreRound({ ...b, colourMatch: { ...m, round: { ...r, locked } } });
}

/** #55 P4, P5: both in: the room scores them; the round's point; the reveal, or who won. */
function scoreRound(b: BoothState): BoothState {
  const m = b.colourMatch;
  const r = m?.round;
  if (!m || !r || !(r.locked.host && r.locked.guest)) return b;
  const scores = {
    host: colourScore(r.target, r.guesses.host),
    guest: colourScore(r.target, r.guesses.guest),
  };
  const rounds = [
    ...m.rounds,
    {
      target: r.target,
      guesses: r.guesses,
      scores,
      // (No answer never gets the point, #57.)
      point: roundPoint(scores, {
        host: r.guesses.host !== null,
        guest: r.guesses.guest !== null,
      }),
    },
  ];
  const over = matchOutcome(
    rounds.map((x) => x.point),
    m.settings.bestOf,
  );
  return {
    ...b,
    ready: NOBODY_READY,
    colourMatch: { ...m, round: null, rounds, screen: over ? "end" : "reveal" },
  };
}

/** The Done screen, or Colour Match's who-won screen: Lobby / Again (#25, #55 P6). */
function atEnd(b: BoothState | undefined): boolean {
  return (
    b?.step === "done" ||
    (b?.step === "colour-match" && b.colourMatch?.screen === "end") ||
    (b?.step === "suit-yourself" && !!b.suitYourself?.outcome) ||
    (b?.step === "dialed-in" && b.dialedIn?.screen === "end") ||
    (b?.step === "stacked" && b.stacked?.screen === "end") ||
    // (#83: Doodle's last look.)
    (b?.step === "draw" && b.doodle?.screen === "done")
  );
}
