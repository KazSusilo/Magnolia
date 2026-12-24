import {
  CLOSE_CODES,
  LIMITS,
  STEPS,
  localCardDate,
  parseServerMessage,
  ActivityIdSchema,
  activityAvailable,
  type ActivityId,
  type BoothState,
  type ClientMessage,
  type ColourId,
  type Frame,
  type LayoutId,
  type Peer,
  type Role,
  type ShootSettings,
  type Signal,
  type ColourSettings,
  type DialedSettings,
  type StackedDifficulty,
  type Guess,
  type Hsb,
  type RollTab,
} from "@magnolia/shared";
import { RoomStats } from "./roomStats";
import { config } from "@/lib/config";
import { checkRoom, takeJoinPass, type CheckResult, type Failure } from "./api";
import { rememberColour, rememberedColour } from "./colourMemory";
import { followClock } from "./gameClock";
import { myOffset } from "./timeMemory";
import {
  dismissRecentRoom,
  forgetRoom,
  getDeviceId,
  getSeatKey,
  saveSeatKey,
  sweepExpiredSeatKeys,
  touchSeatKey,
} from "./storage";

/** Why you're no longer in the room (each shows its own message). */
export type EndReason =
  | "failed" // the check said no: see `failure`
  | "seat-taken" // another device took your seat (your key stopped working)
  | "session-ended"
  | "replaced" // you opened this room in another tab or device
  | "left"
  | "unreachable" // gave up reconnecting
  | "too-busy" // this seat sent too much, so the server closed it: don't auto-reconnect (that would loop)
  | "room-busy"; // #40 P1: the room has been kept awake too long; `failure.retryAfterSeconds` says when to come back

export type RoomState =
  | { phase: "checking" }
  | { phase: "challenge" } // a busy network: show the human check, then call solveChallenge
  | { phase: "connecting" }
  | {
      phase: "in-room";
      you: Peer;
      peers: Peer[];
      /** Dropped and trying to get back (the page keeps showing the room meanwhile). */
      reconnecting: boolean;
      /** A short-lived message from the room, e.g. "Changing names too quickly." */
      notice: string | null;
      /** The booth's layout and sides: the room's answer, the same on both screens. */
      booth: BoothState;
      /**
       * The colour you just clicked (#20 P12), shown on your screen at once until the room answers (then the
       * room's is what shows: yours, or, if it was refused, the one you had).
       */
      colourWish: ColourId | null;
      /** Who made the last booth change, and what it was (null: nothing changed since you joined). */
      boothChangedBy: Role | null;
      /** ("step": on to the next step; "back": back to an earlier one.) */
      boothChange: "layout" | "sides" | "ready" | "step" | "back" | "frame" | null;
      /**
       * How far the room's clock is ahead of this browser's (ms), from its last message: the shoot's countdown
       * runs on the room's clock, so both screens count together (#17 P13).
       */
      clockOffset: number;
    }
  | { phase: "ended"; reason: EndReason; failure?: Failure };

export type RoomEvent =
  | { type: "welcome"; you: Peer; peers: Peer[] }
  | { type: "peer-joined"; peer: Peer; takeover: boolean }
  | { type: "peer-left"; role: Role };

export interface ConnectionDeps {
  check: (code: string, turnstileToken?: string) => Promise<CheckResult>;
  /** True if this tab was just let into the room (skip the first check and use the server's pass). */
  takeJoinPass: (code: string) => boolean;
  createSocket: (url: string) => WebSocket;
  getName: () => string;
  /** The colour this browser remembers (#20 P16), sent in the hello. */
  getColour: () => ColourId | undefined;
  /** Remember your colour for next time (what you clicked, and what the room gives you). */
  saveColour: (colour: ColourId) => void;
  /** Your local time as a UTC offset in minutes, or null if you've switched it off (#30 P11), for the hello. */
  getOffset: () => number | null;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
  /** 0..1, for spreading reconnects out (so a server restart isn't hit by everyone at the same instant). */
  random: () => number;
  /** The time now (ms), for pacing messages. */
  now: () => number;
  /** Whether the device thinks it has internet (navigator.onLine). */
  isOnline: () => boolean;
  /** Calls back when the device goes offline / comes back online. Returns an unsubscribe function. */
  watchNetwork: (onOffline: () => void, onOnline: () => void) => () => void;
}

const defaultDeps: ConnectionDeps = {
  check: checkRoom,
  takeJoinPass: (code) => takeJoinPass(code),
  createSocket: (url) => new WebSocket(url),
  getName: () => "",
  getColour: rememberedColour,
  saveColour: rememberColour,
  getOffset: myOffset,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  random: () => Math.random(),
  now: () => Date.now(),
  isOnline: () => typeof navigator === "undefined" || navigator.onLine !== false,
  watchNetwork: (onOffline, onOnline) => {
    if (typeof window === "undefined") return () => {};
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  },
};

/** Extra time on top of the room's gap between paced messages (your pick, your time, #30). */
export const PACING_MARGIN_MS = 100;
/**
 * What's paced that way: your activity pick, your local time, your layout and style picks, and (#84) a game's settings
 * (Colour Match's, Dialed In's, Stacked's: one gap for the three, as the room's).
 */
type Paced = "pick" | "time" | "layout" | "frame" | "settings";
interface PacedState {
  /** When the last one really left the browser (#84). */
  sentAt: number;
  timer: unknown;
  pending: ClientMessage | null;
  /** #84: the last one sent (sent again if the room refuses it as too quick), whether it's still in the send queue, and
   * how many times in a row it's been sent again. */
  last: ClientMessage | null;
  queued: boolean;
  retries: number;
  gapMs: number;
}
const newPaced = (gapMs: number): PacedState => ({
  sentAt: Number.NEGATIVE_INFINITY,
  timer: null,
  pending: null,
  last: null,
  queued: false,
  retries: 0,
  gapMs,
});
/** #84: how each paced message starts, as sent (`JSON.stringify` puts `type` first). */
const PACED_TYPES: Array<[string, Paced]> = [
  ['{"type":"set-activity"', "pick"],
  ['{"type":"set-time"', "time"],
  ['{"type":"set-layout"', "layout"],
  ['{"type":"set-frame"', "frame"],
  ['{"type":"set-colour-settings"', "settings"],
  ['{"type":"set-dialed-settings"', "settings"],
  ['{"type":"set-stacked-settings"', "settings"],
];
/** #84 P2: a change refused as too quick is sent again at most this many times in a row (as names, #75). */
const PACED_RETRIES = 3;

export const PING_INTERVAL_MS = 25_000;
/** No reply to this many pings in a row → the connection is dead (e.g. a laptop woke from sleep): reconnect. */
export const MISSED_PONGS_LIMIT = 2;
/** A connection that hasn't let us in (welcome) by now is treated as dropped. */
export const WELCOME_TIMEOUT_MS = 15_000;
/** Waits between reconnect attempts (each ±30%); after the last one we stop and offer "Try again". */
export const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 10_000, 10_000, 10_000];

/** Check answers that really end things (anything else, once you've been in the room, is retried). */
const DEFINITE_ENDINGS = new Set<string>([
  "room-not-found",
  "room-ended",
  "room-full",
  "challenge-required", // shown as the human check, then you're back in
  "room-busy", // #40 P1: retrying only wakes the room again; it says when to come back
]);

/** Close codes that mean "don't come back": everything else is treated as a dropped connection. */
const FINAL_CLOSES: Partial<Record<number, EndReason>> = {
  [CLOSE_CODES.roomFull]: "seat-taken",
  [CLOSE_CODES.sessionEnded]: "session-ended",
  [CLOSE_CODES.replaced]: "replaced",
  [CLOSE_CODES.tooManyMessages]: "too-busy",
};

/**
 * One live connection to a room: checks the code, connects, says hello with your name and seat key,
 * tracks who's in the room, and quietly reconnects after drops (Wi-Fi blips, sleeping laptops).
 * Activity-agnostic: activities (photobooth, …) build on top of it.
 */
/** We keep to 80% of the room's flood limit (see RoomConnection's pacing). */
const PACE_BURST = Math.floor(LIMITS.messageBurst * 0.8);
const PACE_PER_SECOND = LIMITS.messagesPerSecond * 0.8;
/**
 * Renaming: the room takes one name change a second. The website waits that out, plus a margin for the network
 * (two changes can arrive closer together than they left), counted from when the last change really left.
 */
const NAME_GAP_MS = LIMITS.nameChangeIntervalMs + 100;
/**
 * #75 Decision 6: a name the room refused as too quick (the change before it was held up on the way, so they arrived
 * within its second) is sent again once that second has surely passed: at most this many times in a row.
 */
const NAME_RETRIES = 3;

export class RoomConnection {
  private state: RoomState = { phase: "checking" };
  private readonly listeners = new Set<() => void>();
  private readonly signalListeners = new Set<(signal: Signal, from: Role) => void>();
  private readonly eventListeners = new Set<(event: RoomEvent) => void>();
  private deps: ConnectionDeps;
  private socket: WebSocket | null = null;
  /**
   * Pacing: an honest browser must never trip the room's flood limit (bursts of 50, refilled at 20 a second, per
   * connection), however many network addresses a machine has. We keep to 80% of it: messages beyond that wait
   * their turn, in order. Waiting messages belong to one connection and are dropped if it closes.
   */
  private pacedFor: WebSocket | null = null;
  private tokens = 0;
  private tokensAt = 0;
  private queue: string[] = [];
  private paceTimer: unknown = null;
  private pingTimer: unknown = null;
  private retryTimer: unknown = null;
  private noticeTimer: unknown = null;
  private welcomeTimer: unknown = null;
  /** Renaming (see setName): the name the room has for you, when it last got one, and the latest unsent one. */
  private roomName: string | null = null;
  private nameSentAt = -Infinity;
  private pendingName: string | null = null;
  private nameTimer: unknown = null;
  private nameRetries = 0;
  /** Colour changes (#20 P21): when the last one left, the one waiting for its turn, and its timer. */
  private colourSentAt = -Infinity;
  /** #84: a colour change in the send queue (its gap starts when it really leaves). */
  private colourQueued = false;
  /** #84: colour changes sent again in a row after the room refused them as too quick. */
  private colourRetries = 0;
  private pendingColour: ColourId | null = null;
  /** The name the room gave you when you came in (if it refuses a change before keeping one). */
  private welcomeName = "";
  private colourTimer: unknown = null;
  /** A name change is waiting in the message queue (it hasn't left yet). */
  private nameQueued = false;
  private missedPongs = 0;
  private attempt = 0;
  private everJoined = false;
  private destroyed = false;
  /** Bumped by start/destroy, so async work from an older run is ignored. */
  private run = 0;
  private unwatchNetwork: (() => void) | null = null;
  /** Offline: reconnecting is paused (no attempts used up) until the device is back online. */
  private waitingForOnline = false;
  /** Whether the current connection got as far as a welcome. */
  private welcomed = false;
  /** The last reconnect skipped the check (using the rejoin pass). */
  private lastAttemptDirect = false;
  /** A direct reconnect failed: check the code next time, to learn why (e.g. the booth ended). */
  private reconnectViaCheck = false;

  constructor(
    readonly code: string,
    deps: Partial<ConnectionDeps> = {},
  ) {
    this.deps = { ...defaultDeps, ...deps };
    this.stats = new RoomStats(() => this.deps.now());
  }

  /** #52 P4: the date's events. */
  private stats: RoomStats;
  private readonly pageHidden = () => this.stats.end();

  /** Swaps in newer callbacks (e.g. one that reads the latest name) without reconnecting. */
  setDeps(deps: Partial<ConnectionDeps>): void {
    this.deps = { ...defaultDeps, ...deps };
  }

  getState = (): RoomState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** Checks the code and connects. Safe to call again (e.g. "Try again"). */
  start(turnstileToken?: string): void {
    // #52: started again after a stop (React's strict mode): new stats. (The date's last events are sent even when
    // the page is closed without React tidying up.)
    if (this.stats.isEnded) this.stats = new RoomStats(() => this.deps.now());
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", this.pageHidden);
      window.addEventListener("pagehide", this.pageHidden);
    }
    this.destroyed = false;
    this.clearTimers();
    this.stopSocket();
    this.attempt = 0;
    sweepExpiredSeatKeys();
    this.waitingForOnline = false;
    this.unwatchNetwork ??= this.deps.watchNetwork(
      () => this.onOffline(),
      () => this.onOnline(),
    );
    const run = ++this.run;
    // "Try again" / "Use it here instead" from an ending screen must show progress again.
    if (this.state.phase !== "in-room") this.set({ phase: "checking" });
    if (!turnstileToken && !this.everJoined && this.deps.takeJoinPass(this.code))
      return this.connect();
    void this.checkThenConnect(run, turnstileToken);
  }

  /** After a `challenge` state: retry with the token from the human check. */
  solveChallenge(token: string): void {
    this.start(token);
  }

  /** Sends a video setup message to your partner (dropped if you're not connected right now). */
  sendSignal(signal: Signal): void {
    this.send({ type: "signal", signal });
  }

  /**
   * Seat events, in the order the room sent them: you were let in ("welcome", also after every reconnect),
   * someone took a seat (also when your partner reconnects), someone left. Returns an unsubscribe function.
   */
  onRoomEvent(fn: (event: RoomEvent) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  /** Video setup messages from your partner. Returns an unsubscribe function. */
  onSignal(fn: (signal: Signal, from: Role) => void): () => void {
    this.signalListeners.add(fn);
    return () => this.signalListeners.delete(fn);
  }

  /**
   * Rename yourself: your own name changes straight away. The room takes one name change a second, so a
   * second save within that second waits it out, and then only your latest name is sent (an unchanged name
   * sends nothing). Your partner always ends up seeing the last name you saved.
   */
  setName(name: string): void {
    const s = this.state;
    if (s.phase === "in-room" && s.you.name !== name) this.set({ ...s, you: { ...s.you, name } });
    this.pendingName = name;
    this.nameRetries = 0;
    // Already waiting (for the gap, or for the last change to leave): the latest name goes then.
    if (this.nameTimer !== null || this.nameQueued) return;
    const wait = this.nameSentAt + NAME_GAP_MS - this.deps.now();
    if (wait <= 0) return this.sendPendingName();
    this.waitForNameGap(wait);
  }

  private waitForNameGap(wait: number) {
    this.nameTimer = this.deps.setTimer(() => {
      this.nameTimer = null;
      this.sendPendingName();
    }, wait);
  }

  private sendPendingName() {
    const name = this.pendingName;
    this.pendingName = null;
    if (name === null || name === this.roomName) return;
    this.nameQueued = true; // the gap starts when it really leaves (see flush), which may be right now
    if (!this.send({ type: "set-name", name })) {
      this.nameQueued = false; // not connected: the next hello carries your latest name
      return;
    }
    this.roomName = name;
  }

  /** A name change just left the browser: start the gap, and send the latest waiting name after it. */
  private nameLeft() {
    this.nameQueued = false;
    this.nameSentAt = this.deps.now();
    if (this.pendingName !== null && this.nameTimer === null) this.waitForNameGap(NAME_GAP_MS);
  }

  /**
   * Your colour (#20 P12, P21): it shows on your screen at once; the room gets at most one change per 250 ms, the
   * last one you clicked. Remembered in this browser for next time (P16).
   */
  setColour(colour: ColourId): void {
    const s = this.state;
    if (s.phase !== "in-room") return;
    this.set({ ...s, colourWish: colour });
    this.deps.saveColour(colour);
    this.pendingColour = colour;
    this.colourRetries = 0;
    // The last one goes when it's its turn (#84: counted from when the one before really left).
    if (this.colourTimer !== null || this.colourQueued) return;
    const wait = this.colourSentAt + LIMITS.colourChangeGapMs - this.deps.now();
    if (wait <= 0) return this.sendPendingColour();
    this.colourTimer = this.deps.setTimer(() => {
      this.colourTimer = null;
      this.sendPendingColour();
    }, wait);
  }

  private sendPendingColour() {
    const colour = this.pendingColour;
    this.pendingColour = null;
    if (colour === null) return;
    this.colourQueued = true; // #84: the gap starts when it really leaves (see flush), which may be right now
    if (!this.send({ type: "set-colour", colour })) {
      this.colourQueued = false;
      this.dropColourWish();
    }
  }

  /** #84: a colour change just left the browser: start the gap, and send the latest waiting colour after it. */
  private colourLeft() {
    this.colourQueued = false;
    this.colourSentAt = this.deps.now();
    if (this.pendingColour !== null && this.colourTimer === null)
      this.colourTimer = this.deps.setTimer(() => {
        this.colourTimer = null;
        this.sendPendingColour();
      }, LIMITS.colourChangeGapMs);
  }

  /**
   * #84 P2: the room refused your colour as too quick (it arrived within 250 ms of your last one: a delay on the way).
   * Your colour stays on your screen and goes again once the room's gap has surely passed (at most 3 in a row). True
   * if it will.
   */
  private retryRefusedColour(): boolean {
    const s = this.state;
    if (s.phase !== "in-room" || s.colourWish === null) return false;
    if (this.pendingColour !== null || this.colourTimer !== null || this.colourQueued) return true;
    if (this.colourRetries >= PACED_RETRIES) return false;
    this.colourRetries++;
    this.pendingColour = s.colourWish;
    this.colourTimer = this.deps.setTimer(() => {
      this.colourTimer = null;
      this.sendPendingColour();
    }, LIMITS.colourChangeGapMs + PACING_MARGIN_MS);
    return true;
  }

  /** The room said no (or we're not connected): back to the room's colour. */
  private dropColourWish() {
    const s = this.state;
    if (s.phase !== "in-room" || s.colourWish === null) return;
    this.set({ ...s, colourWish: null });
    const mine = s.booth.colours[s.you.role];
    if (mine) this.deps.saveColour(mine);
  }

  /**
   * #75 Decision 6: the room said a change came too quickly. If it was your name (you've sent one, and the room still
   * has another for you when the retry is due), your latest name goes again 1.1 s from now: the room's second, counted from its last name
   * (which reached it before this answer left it), has surely passed by then. The room's limit stays as it is.
   */
  private retryRefusedName() {
    const s = this.state;
    if (s.phase !== "in-room" || this.nameRetries >= NAME_RETRIES) return;
    // (No name of yours sent: not about one. However late the answer comes, e.g. on a slow network, what decides is
    // whether the room has your latest name when the retry is due: #75 review M5.)
    if (this.nameSentAt === -Infinity) return;
    if (this.nameTimer !== null || this.nameQueued) return; // (a newer one is on its way anyway)
    this.nameRetries++;
    this.nameTimer = this.deps.setTimer(() => {
      this.nameTimer = null;
      const now = this.state;
      if (now.phase !== "in-room") return;
      const latest = this.pendingName ?? this.roomName;
      // (The room has it after all, e.g. it was another change it refused: nothing to send.)
      if (latest === null || now.booth.names?.[now.you.role] === latest) return;
      this.roomName = null;
      this.pendingName = latest;
      this.sendPendingName();
    }, NAME_GAP_MS);
  }

  /** The room refused your name (#20 P10): show the one it has for you; nothing more is sent. */
  private dropRefusedName() {
    if (this.nameTimer !== null) this.deps.clearTimer(this.nameTimer);
    this.nameTimer = null;
    this.pendingName = null;
    const s = this.state;
    if (s.phase !== "in-room") return;
    const name = s.booth.names[s.you.role] ?? this.welcomeName;
    this.roomName = name;
    if (s.you.name !== name) this.set({ ...s, you: { ...s.you, name } });
  }

  /**
   * The lobby (#30 P15): your own pick. Shown once the room answers. The room takes one per 250 ms each, so a quick
   * second pick waits its turn (the last one always goes) instead of being dropped.
   */
  setActivity(activity: ActivityId): void {
    const s = this.state;
    if (s.phase !== "in-room") return;
    // Already your pick, as far as the room has said: nothing to send. (Not while one of yours is waiting or just
    // went: the room's answer may not have arrived, so what it shows may be about to change.)
    const quiet =
      this.paced.pick.pending === null && this.deps.now() - this.paced.pick.sentAt > 1000;
    if (quiet && s.booth.picks[s.you.role] === activity) return;
    this.sendPaced("pick", { type: "set-activity", activity }, LIMITS.pickChangeGapMs);
  }

  /** Messages the room takes at most one per gap: the latest waits its turn (never dropped, never sent early). */
  private paced: Record<Paced, PacedState> = {
    pick: newPaced(LIMITS.pickChangeGapMs),
    time: newPaced(LIMITS.timeChangeGapMs),
    layout: newPaced(LIMITS.pickChangeGapMs),
    frame: newPaced(LIMITS.pickChangeGapMs),
    settings: newPaced(LIMITS.pickChangeGapMs),
  };

  private sendPaced(kind: Paced, msg: ClientMessage, gapMs: number) {
    const p = this.paced[kind];
    p.pending = msg;
    p.gapMs = gapMs;
    p.retries = 0;
    // The last one goes when it's its turn (#84: counted from when the one before really left).
    if (p.timer !== null || p.queued) return;
    // A little more than the room's gap: two messages can arrive closer together than they were sent (network
    // jitter), and the room would drop the second as too quick.
    const wait = p.sentAt + gapMs + PACING_MARGIN_MS - this.deps.now();
    if (wait <= 0) return this.flushPaced(kind);
    p.timer = this.deps.setTimer(() => {
      p.timer = null;
      this.flushPaced(kind);
    }, wait);
  }

  private flushPaced(kind: Paced) {
    const p = this.paced[kind];
    const msg = p.pending;
    p.pending = null;
    if (msg === null || this.state.phase !== "in-room") return;
    p.last = msg;
    // #84: the gap starts when it really leaves the browser (see flush), which may be right now.
    p.queued = true;
    if (!this.send(msg)) p.queued = false;
  }

  /** #84: a paced change just left the browser: start its gap, and send the latest waiting one after it. */
  private pacedLeft(kind: Paced) {
    const p = this.paced[kind];
    p.queued = false;
    p.sentAt = this.deps.now();
    if (p.pending !== null && p.timer === null)
      p.timer = this.deps.setTimer(() => {
        p.timer = null;
        this.flushPaced(kind);
      }, p.gapMs + PACING_MARGIN_MS);
  }

  /**
   * #84 P2: the room refused your pick, layout or style as too quick (it arrived within 250 ms of your last one: a delay
   * on the way). Your latest goes again once the room's gap has surely passed (at most 3 in a row), as names do (#75).
   * True if it will (or a newer one is on its way anyway).
   */
  private retryRefusedPaced(kind: Paced): boolean {
    const p = this.paced[kind];
    if (p.pending !== null || p.timer !== null || p.queued) return true;
    if (p.last === null || p.retries >= PACED_RETRIES) return false;
    p.retries++;
    p.pending = p.last;
    p.timer = this.deps.setTimer(() => {
      p.timer = null;
      this.flushPaced(kind);
    }, p.gapMs + PACING_MARGIN_MS);
    return true;
  }

  /**
   * Random (#30 P17): the room chooses for you both, and both screens play the roll. #67 P4: from the tab you're in
   * (All when not said).
   */
  roll(tab: RollTab = "all"): void {
    if (this.state.phase === "in-room") this.send({ type: "roll", tab });
  }

  /** Your local time (#30 P11): your offset, or null to stop showing it (on both screens). */
  setTime(offset: number | null): void {
    if (this.state.phase === "in-room")
      this.sendPaced("time", { type: "set-time", offset }, LIMITS.timeChangeGapMs);
  }

  /** Choose the strip layout. Shown once the room answers (so both screens always agree). */
  setLayout(layout: LayoutId): void {
    // Your own pick (#30 P33): at most one per 250 ms each, the last always goes.
    if (this.state.phase === "in-room")
      this.sendPaced("layout", { type: "set-layout", layout }, LIMITS.pickChangeGapMs);
  }

  /** Swap who's on the left, on both screens. */
  swapSides(): void {
    if (this.state.phase === "in-room") this.send({ type: "swap-sides" });
  }

  /** Pick (#18): put a photo in a slot (null: take it off), naming what you saw there. */
  setPick(slot: number, photo: number | null, was: number | null): void {
    if (this.state.phase === "in-room") this.send({ type: "set-pick", slot, photo, was });
  }

  /** Ready (or not) to move on from this step. On Pick, `card` is the card you saw (#18 P8). */
  setReady(ready: boolean, card?: Array<number | null>): void {
    // With the layout you're looking at: a Ready mustn't land on one your partner just switched to.
    const s = this.state;
    if (s.phase !== "in-room") return;
    // On the Shoot step, also the settings you saw (a Ready can't land on ones your partner just changed).
    const { timer, oneByOne } = s.booth.shoot;
    const beforeStyle = (STEPS as readonly string[]).indexOf(s.booth.step) < STEPS.indexOf("style");
    this.send({
      type: "set-ready",
      ready,
      // On Layout your own pick (#30 P33); elsewhere the card's layout.
      layout:
        s.booth.step === "layout"
          ? (s.booth.layouts?.[s.you.role] ?? s.booth.layout)
          : s.booth.layout,
      // In the lobby, the activity you saw (#20 P3).
      ...(s.booth.step === "lobby" ? { activity: s.booth.picks[s.you.role] } : {}),
      ...(s.booth.step === "shoot" ? { shoot: { timer, oneByOne } } : {}),
      ...(card ? { pick: card } : {}),
      // On Style, the frame you saw (#19 P4).
      // On Style, your own pick (#19 P4, #30 P38).
      ...(s.booth.step === "style" ? { frame: s.booth.frames?.[s.you.role] ?? s.booth.frame } : {}),
      // On the Done screen: Go again (#19 P10).
      ...(s.booth.step === "done" ? { again: true as const } : {}),
      // The host's own date, for the card (#19 P9).
      ...(s.you.role === "host" && beforeStyle
        ? { date: localCardDate(new Date(this.deps.now())) }
        : {}),
    });
  }

  /** Colour Match (#57 P1): your own settings (both see them; the room starts on them once you agree). */
  setColourSettings(settings: ColourSettings): void {
    // #84 P2: paced, the latest always goes (two quick clicks inside the room's 250 ms lost the second).
    if (this.state.phase === "in-room")
      this.sendPaced(
        "settings",
        { type: "set-colour-settings", ...settings },
        LIMITS.pickChangeGapMs,
      );
  }

  /**
   * Colour Match's Ready: on the settings screen, for the settings you see (#55 P1); after a reveal, Next round for
   * the round you saw (P5).
   */
  colourReady(ready: boolean): void {
    const s = this.state;
    const m = s.phase === "in-room" && s.booth.step === "colour-match" ? s.booth.colourMatch : null;
    if (s.phase !== "in-room" || !m) return;
    const layout = s.booth.layout;
    if (m.screen === "settings")
      this.send({ type: "set-ready", ready, layout, colourMatch: m.picks[s.you.role] });
    else if (m.screen === "reveal")
      this.send({ type: "set-ready", ready, layout, round: m.rounds.length - 1 });
  }

  /** Colour Match (#55 P3): lock in this round's guess (null: no answer, #57). */
  colourLock(round: number, guess: Hsb | null): boolean {
    return this.state.phase === "in-room" && this.send({ type: "colour-lock", round, guess });
  }

  /** Colour Match's who-won screen (#55 P6): Lobby or Again, or take it back (as on the photobooth's Done). */
  colourEnd(choice: "again" | "lobby", ready: boolean): void {
    const s = this.state;
    if (s.phase !== "in-room" || s.booth.step !== "colour-match") return;
    this.send({
      type: "set-ready",
      ready,
      layout: s.booth.layout,
      ...(choice === "again" ? { again: true as const } : { lobby: true as const }),
    });
  }

  /** Suit Yourself (#59 P2, #61): your pick for the current card, naming how many picks came before it. */
  suitPick(seq: number, guess: Guess): boolean {
    const s = this.state;
    if (s.phase !== "in-room" || s.booth.step !== "suit-yourself") return false;
    return this.send({ type: "suit-pick", seq, guess });
  }

  /** Suit Yourself (#59 P7): carry on after the game paused. */
  suitContinue(): void {
    const s = this.state;
    if (s.phase === "in-room" && s.booth.step === "suit-yourself")
      this.send({ type: "suit-continue" });
  }

  /** Suit Yourself's who-won (#59 P9): Lobby or Again, or take it back (as Colour Match's). */
  suitEnd(choice: "again" | "lobby", ready: boolean): void {
    const s = this.state;
    if (s.phase !== "in-room" || s.booth.step !== "suit-yourself") return;
    this.send({
      type: "set-ready",
      ready,
      layout: s.booth.layout,
      ...(choice === "again" ? { again: true as const } : { lobby: true as const }),
    });
  }

  /** Dialed In (#63 P1, #65): your own settings (both see them; the room starts on them once you agree). */
  setDialedSettings(settings: DialedSettings): void {
    const s = this.state;
    if (s.phase === "in-room" && s.booth.step === "dialed-in")
      this.sendPaced(
        "settings",
        { type: "set-dialed-settings", ...settings },
        LIMITS.pickChangeGapMs,
      ); // (#84 P2: paced, as Colour Match's)
  }

  /**
   * Dialed In's Ready: on the settings screen, for the settings you see (#63 P1); after a reveal, Next round for the
   * round you saw (P6).
   */
  dialedReady(ready: boolean): void {
    const s = this.state;
    const m = s.phase === "in-room" && s.booth.step === "dialed-in" ? s.booth.dialedIn : null;
    if (s.phase !== "in-room" || !m) return;
    const layout = s.booth.layout;
    if (m.screen === "settings")
      this.send({ type: "set-ready", ready, layout, dialedIn: m.picks[s.you.role] });
    else if (m.screen === "reveal")
      this.send({ type: "set-ready", ready, layout, round: m.rounds.length - 1 });
  }

  /** Dialed In (#63 P3): lock in this round's guess, 150-1,200 Hz (null: no answer). */
  dialedLock(round: number, guess: number | null): boolean {
    const s = this.state;
    if (s.phase !== "in-room" || s.booth.step !== "dialed-in") return false;
    return this.send({ type: "dialed-lock", round, guess });
  }

  /** Dialed In's who won (#63 P7): Lobby or Again, or take it back (as Colour Match's). */
  dialedEnd(choice: "again" | "lobby", ready: boolean): void {
    const s = this.state;
    if (s.phase !== "in-room" || s.booth.step !== "dialed-in") return;
    this.send({
      type: "set-ready",
      ready,
      layout: s.booth.layout,
      ...(choice === "again" ? { again: true as const } : { lobby: true as const }),
    });
  }

  /** Stacked (#68 P1, #71): your own level (both see it; the room starts on it once you agree). */
  setStackedSettings(level: StackedDifficulty): void {
    const s = this.state;
    if (s.phase === "in-room" && s.booth.step === "stacked")
      this.sendPaced("settings", { type: "set-stacked-settings", level }, LIMITS.pickChangeGapMs); // (#84 P2)
  }

  /**
   * Stacked's Ready: on the settings screen, for the level you see (#68 P1); after a reveal, Next for the round you
   * saw (P7).
   */
  stackedReady(ready: boolean): void {
    const s = this.state;
    const m = s.phase === "in-room" && s.booth.step === "stacked" ? s.booth.stacked : null;
    if (s.phase !== "in-room" || !m) return;
    const layout = s.booth.layout;
    if (m.screen === "settings")
      this.send({ type: "set-ready", ready, layout, stacked: m.picks[s.you.role] });
    else if (m.screen === "reveal" && m.rounds.length > 0)
      this.send({ type: "set-ready", ready, layout, round: m.rounds.length - 1 });
  }

  /** Stacked (#68 P5): lock in this round's count (0-99) with the time your browser measured (ms). */
  stackedLock(round: number, count: number, ms: number): boolean {
    const s = this.state;
    if (s.phase !== "in-room" || s.booth.step !== "stacked") return false;
    return this.send({ type: "stacked-lock", round, count, ms });
  }

  /** Stacked's who won (#68 P8): Lobby or Again, or take it back (as Dialed In's). */
  stackedEnd(choice: "again" | "lobby", ready: boolean): void {
    const s = this.state;
    if (s.phase !== "in-room" || s.booth.step !== "stacked") return;
    this.send({
      type: "set-ready",
      ready,
      layout: s.booth.layout,
      ...(choice === "again" ? { again: true as const } : { lobby: true as const }),
    });
  }

  /**
   * Doodle (#83, #80 P21 and P24): Finish on the page, Keep drawing or Lobby on the last look; `ready` false takes
   * yours back or turns down your partner's (Cancel, Not now). Only on the screen it belongs to.
   */
  doodleReady(choice: "finish" | "keep" | "lobby", ready: boolean): void {
    const s = this.state;
    const d = s.phase === "in-room" && s.booth.step === "draw" ? s.booth.doodle : null;
    if (s.phase !== "in-room" || !d) return;
    if ((choice === "finish") !== (d.screen === "draw")) return;
    this.send({ type: "set-ready", ready, layout: s.booth.layout, doodle: choice });
  }

  /** On the Done screen: Back to lobby, or take it back (#25 P2). Its own Ready, saying so. */
  backToLobby(ready: boolean): void {
    const s = this.state;
    if (s.phase !== "in-room" || s.booth.step !== "done") return;
    this.send({ type: "set-ready", ready, layout: s.booth.layout, lobby: true });
  }

  /** Style (#19): choose the card's frame (either of you; shown once the room answers). */
  setFrame(frame: Frame): void {
    // Your own pick (#30 P38): paced like your layout.
    if (this.state.phase === "in-room")
      this.sendPaced("frame", { type: "set-frame", frame }, LIMITS.pickChangeGapMs);
  }

  /** The Get ready settings (either of you; shown once the room answers). */
  setShoot(settings: ShootSettings): void {
    if (this.state.phase === "in-room") this.send({ type: "set-shoot", ...settings });
  }

  /** Stops the shoot (you pressed Stop, your camera went off, or the video connection dropped). */
  stopShoot(reason: "stop" | "camera-off" | "connection"): void {
    if (this.state.phase === "in-room") this.send({ type: "stop-shoot", reason });
  }

  /** Back to the previous step (either of you). */
  stepBack(): void {
    if (this.state.phase === "in-room") this.send({ type: "step-back" });
  }

  /**
   * Leave on purpose: tells the room and stops reconnecting. The seat key is KEPT (until it expires), so
   * coming back with the code puts you in your own seat again, e.g. the host stays host even if both of you
   * left and the partner returns first. Only the "Rejoin" card is hidden, since you left on purpose.
   */
  leave(): void {
    this.send({ type: "leave" });
    dismissRecentRoom();
    this.end("left");
  }

  /** Stops everything without leaving the seat (e.g. navigating away; the seat stays yours). */
  destroy(): void {
    this.stats.end();
    if (typeof window !== "undefined") window.removeEventListener("pagehide", this.pageHidden);
    this.destroyed = true;
    this.run++;
    this.clearTimers();
    this.stopSocket();
    this.unwatchNetwork?.();
    this.unwatchNetwork = null;
  }

  // --- internals ---

  private async checkThenConnect(run: number, turnstileToken?: string) {
    const hasKey = getSeatKey(this.code) !== null;
    const result = await this.deps.check(this.code, turnstileToken);
    if (this.destroyed || run !== this.run) return;

    if (!result.ok) {
      // With a key, "full" may just be our own old connection still looking alive: let the room decide.
      const fullButMine = result.problem === "room-full" && hasKey;
      if (!fullButMine) {
        // Once you've been in the room, only a definite answer ends it; anything else (the server hiccuping,
        // a busy network's limits) is retried instead of ending your date.
        if (this.everJoined && !DEFINITE_ENDINGS.has(result.problem))
          return this.scheduleReconnect();
        if (result.problem === "challenge-required") return this.set({ phase: "challenge" });
        // (#40 P1) the room has been very busy: say when to come back, don't keep retrying.
        if (result.problem === "room-busy") return this.end("room-busy", result);
        if (["room-not-found", "room-ended"].includes(result.problem)) {
          forgetRoom(this.code);
        }
        return this.end("failed", result);
      }
    }
    // Our own check just gave this device a server pass, which this connection uses: drop the tab's
    // record of it so a later page for the same code doesn't skip its check expecting a pass that's gone.
    this.deps.takeJoinPass(this.code);
    this.connect();
  }

  /** One reconnect attempt: straight in with the rejoin pass, or (if that just failed) check first. */
  private reconnectNow() {
    if (this.everJoined && !this.reconnectViaCheck) {
      this.lastAttemptDirect = true;
      return this.connect();
    }
    this.lastAttemptDirect = false;
    void this.checkThenConnect(this.run);
  }

  private connect() {
    if (this.state.phase !== "in-room") this.set({ phase: "connecting" });
    this.welcomed = false;
    const base = config.realtimeUrl.replace(/^http/, "ws");
    const url = `${base}/rooms/${encodeURIComponent(this.code)}/ws?device=${encodeURIComponent(getDeviceId())}`;
    let socket: WebSocket;
    try {
      socket = this.deps.createSocket(url);
    } catch {
      return this.scheduleReconnect();
    }
    this.socket = socket;
    this.missedPongs = 0;
    // A connection that never opens or never lets us in would otherwise leave "Opening the room…" forever.
    this.welcomeTimer = this.deps.setTimer(() => {
      this.welcomeTimer = null;
      if (this.socket === socket) this.drop();
    }, WELCOME_TIMEOUT_MS);

    socket.addEventListener("open", () => {
      if (this.socket !== socket) return;
      const seatKey = getSeatKey(this.code);
      const colour = this.deps.getColour();
      this.send({
        type: "hello",
        name: this.deps.getName(),
        ...(seatKey ? { seatKey } : {}),
        ...(colour ? { colour } : {}),
        offset: this.deps.getOffset(),
      });
      this.startPings();
    });
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) return;
      this.missedPongs = 0; // anything from the server proves the connection is alive
      this.onMessage(event.data);
    });
    socket.addEventListener("close", (event) => {
      if (this.socket === socket) this.onClose(event.code, event.reason);
    });
  }

  private onMessage(data: unknown) {
    const msg = parseServerMessage(data);
    if (!msg) return; // "pong" and anything unexpected
    const s = this.state;
    switch (msg.type) {
      case "welcome":
        this.welcomed = true;
        this.reconnectViaCheck = false;
        if (this.welcomeTimer !== null) this.deps.clearTimer(this.welcomeTimer);
        this.welcomeTimer = null;
        if (msg.seatKey) saveSeatKey(this.code, msg.seatKey);
        else if (getSeatKey(this.code)) saveSeatKey(this.code, getSeatKey(this.code)!); // refresh "recent"
        this.everJoined = true;
        this.attempt = 0;
        this.roomName = msg.you.name; // the name the room has for you
        this.stats.welcome(msg);
        // #75 P3: a fast room's game clock (followed only by the browser tests' own build).
        followClock(msg.clock);
        this.welcomeName = msg.you.name;
        this.set({
          phase: "in-room",
          you: msg.you,
          peers: msg.peers,
          reconnecting: false,
          notice: null,
          booth: msg.booth,
          colourWish: null,
          boothChangedBy: null,
          boothChange: null,
          clockOffset: msg.at - this.deps.now(),
        });
        this.rememberRoomColour(msg.booth, msg.you.role);
        this.emit({ type: "welcome", you: msg.you, peers: msg.peers });
        // #58 P13: made from an activity's own page: that activity is picked for you as you arrive (once); your
        // partner then joins on it (#30 P15).
        try {
          const key = `magnolia:start:${this.code}`;
          const start = sessionStorage.getItem(key);
          sessionStorage.removeItem(key);
          const known = ActivityIdSchema.safeParse(start);
          if (known.success && activityAvailable(known.data) && msg.booth.step === "lobby")
            this.setActivity(known.data);
        } catch {
          // (no storage: the lobby's own default)
        }
        return;
      case "peer-joined":
      case "peer-updated":
        if (s.phase !== "in-room") return;
        this.set({ ...s, peers: [...s.peers.filter((p) => p.role !== msg.peer.role), msg.peer] });
        if (msg.type === "peer-joined") {
          this.emit({ type: "peer-joined", peer: msg.peer, takeover: msg.takeover === true });
        }
        return;
      case "booth": {
        if (s.phase !== "in-room") return;
        // Your clicked colour stays until the room has it (or your partner has it: then it's not yours).
        const mine = msg.booth.colours[s.you.role];
        const partner = msg.booth.colours[s.you.role === "host" ? "guest" : "host"];
        const wishDone =
          s.colourWish !== null &&
          this.pendingColour === null &&
          (mine === s.colourWish || partner === s.colourWish);
        this.set({
          ...s,
          booth: msg.booth,
          colourWish: wishDone ? null : s.colourWish,
          // The least-delayed message tells the clock best: a late one can't shift the countdown (#17 P13).
          clockOffset: Math.max(s.clockOffset, msg.at - this.deps.now()),
          boothChangedBy: msg.by,
          boothChange:
            msg.booth.step !== s.booth.step
              ? goesBack(s.booth.step, msg.booth.step)
                ? "back"
                : "step"
              : msg.booth.layout !== s.booth.layout
                ? "layout"
                : msg.booth.left !== s.booth.left
                  ? "sides"
                  : msg.booth.frame !== s.booth.frame
                    ? "frame"
                    : "ready",
        });
        if (this.pendingColour === null) this.rememberRoomColour(msg.booth, s.you.role);
        return;
      }
      case "peer-left":
        if (s.phase !== "in-room") return;
        this.set({ ...s, peers: s.peers.filter((p) => p.role !== msg.role) });
        this.emit({ type: "peer-left", role: msg.role });
        return;
      case "signal":
        if (s.phase === "in-room") this.signalListeners.forEach((fn) => fn(msg.signal, msg.from));
        return;
      case "error":
        // A colour the room didn't take (your partner's, too quick, or not in the lobby): back to the room's
        // (#20 P14). A name it refused (the activity started first): back to the room's name (P10).
        // #84 P2: a pick, layout, style, game settings or colour refused as too quick goes again by itself (no notice).
        const retried =
          msg.code === "rate-limited" &&
          (msg.about === "colour"
            ? this.retryRefusedColour()
            : msg.about === "activity"
              ? this.retryRefusedPaced("pick")
              : msg.about === "layout" ||
                  msg.about === "frame" ||
                  msg.about === "settings" ||
                  msg.about === "time"
                ? this.retryRefusedPaced(msg.about)
                : false);
        if (msg.about === "colour" && !retried && this.pendingColour === null)
          this.dropColourWish();
        if (msg.about === "name") this.dropRefusedName();
        else if (msg.code === "rate-limited" && msg.about === undefined) this.retryRefusedName();
        if (s.phase === "in-room" && msg.code !== "bad-message" && !retried)
          this.showNotice(msg.message);
        return;
    }
  }

  private onClose(code: number, reason = "") {
    // A direct reconnect that never got in: the next try checks the code, to learn the real reason.
    if (this.lastAttemptDirect && !this.welcomed) this.reconnectViaCheck = true;
    this.lastAttemptDirect = false;
    this.socket = null;
    this.stopPings();
    if (this.welcomeTimer !== null) this.deps.clearTimer(this.welcomeTimer);
    this.welcomeTimer = null;
    if (this.state.phase === "ended") return;
    if (code === CLOSE_CODES.roomNotFound) {
      forgetRoom(this.code);
      return this.end("failed", { ok: false, problem: "room-not-found" });
    }
    if (code === CLOSE_CODES.roomBusy) {
      // (#40 P1) the reason ends with the seconds until the room opens again; your seat key is kept.
      const seconds = Number(/(\d+)\s*$/.exec(reason)?.[1]);
      return this.end("room-busy", {
        ok: false,
        problem: "room-busy",
        ...(Number.isFinite(seconds) ? { retryAfterSeconds: seconds } : {}),
      });
    }
    const final = FINAL_CLOSES[code];
    if (final) {
      if (final !== "replaced" && final !== "too-busy") forgetRoom(this.code);
      if (final === "seat-taken" && !this.everJoined) {
        return this.end("failed", { ok: false, problem: "room-full" });
      }
      return this.end(final);
    }
    this.scheduleReconnect();
  }

  /** The device says it lost internet: don't wait for the ping watchdog, show "Reconnecting…" now. */
  private onOffline() {
    if (this.socket) this.drop();
  }

  /** Back online: reconnect straight away instead of waiting out the current delay. */
  private onOnline() {
    if (this.destroyed || (!this.waitingForOnline && this.retryTimer === null)) return;
    this.waitingForOnline = false;
    if (this.retryTimer !== null) this.deps.clearTimer(this.retryTimer);
    this.retryTimer = null;
    this.reconnectNow();
  }

  private scheduleReconnect() {
    if (this.destroyed) return;
    if (this.state.phase === "in-room") this.set({ ...this.state, reconnecting: true });
    if (!this.deps.isOnline()) {
      this.waitingForOnline = true; // wait for "online" without using up attempts
      return;
    }
    const delay = RECONNECT_DELAYS_MS[this.attempt];
    if (delay === undefined) return this.end("unreachable");
    this.attempt++;
    this.retryTimer = this.deps.setTimer(
      () => {
        this.retryTimer = null;
        this.reconnectNow();
      },
      Math.round(delay * (0.7 + 0.6 * this.deps.random())),
    ); // ±30%
  }

  /** Queues a message for the room (paced); false if there's no open connection to send it on. */
  private send(msg: ClientMessage): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return false;
    if (this.pacedFor !== socket) {
      // A new connection: the room gives it a fresh allowance; anything waiting for the old one is dropped.
      this.pacedFor = socket;
      this.tokens = PACE_BURST;
      this.tokensAt = this.deps.now();
      this.queue = [];
      this.nameQueued = false;
      this.forgetQueued();
      if (this.paceTimer !== null) this.deps.clearTimer(this.paceTimer);
      this.paceTimer = null;
    }
    this.queue.push(JSON.stringify(msg));
    this.flush();
    return true;
  }

  private flush() {
    const socket = this.socket;
    if (!socket || socket !== this.pacedFor || socket.readyState !== 1) {
      this.queue = [];
      this.nameQueued = false;
      this.forgetQueued();
      return;
    }
    const now = this.deps.now();
    this.tokens = Math.min(
      PACE_BURST,
      this.tokens + ((now - this.tokensAt) * PACE_PER_SECOND) / 1000,
    );
    this.tokensAt = now;
    while (this.queue.length && this.tokens >= 1) {
      const data = this.queue.shift()!;
      socket.send(data);
      this.tokens -= 1;
      if (data.startsWith('{"type":"set-name"')) this.nameLeft();
      // #84: the paced changes' gaps start now, when they really leave.
      else if (data.startsWith('{"type":"set-colour"')) this.colourLeft();
      else {
        const kind = PACED_TYPES.find(([prefix]) => data.startsWith(prefix))?.[1];
        if (kind) this.pacedLeft(kind);
      }
    }
    if (this.queue.length && this.paceTimer === null) {
      const wait = Math.ceil(((1 - this.tokens) * 1000) / PACE_PER_SECOND);
      this.paceTimer = this.deps.setTimer(() => {
        this.paceTimer = null;
        this.flush();
      }, wait);
    }
  }

  private startPings() {
    this.stopPings();
    let last = this.deps.now();
    const tick = () => {
      this.pingTimer = null;
      if (this.missedPongs >= MISSED_PONGS_LIMIT) return this.drop(); // silently dead: reconnect
      // #84 P1 (M2): this page's timers slept (a phone in a pocket) for as long as the room waits before it treats a
      // seat as gone quiet: reconnect, so the room hears from you (and starts anything you both agreed to meanwhile).
      const now = this.deps.now();
      if (now - last >= LIMITS.staleSeatMs) return this.drop();
      last = now;
      if (this.socket?.readyState === 1) this.socket.send("ping");
      this.missedPongs++;
      if (this.state.phase === "in-room") touchSeatKey(this.code); // still here: keep the key fresh
      this.pingTimer = this.deps.setTimer(tick, PING_INTERVAL_MS);
    };
    this.pingTimer = this.deps.setTimer(tick, PING_INTERVAL_MS);
  }

  /** #84: the send queue was emptied (a new or lost connection): nothing paced is on its way any more. */
  private forgetQueued() {
    this.colourQueued = false;
    for (const p of Object.values(this.paced)) p.queued = false;
  }

  /** Treat the current connection as dropped (it went silent or never let us in) and reconnect. */
  private drop() {
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    try {
      socket.close(4000, "No response");
    } catch {
      // already closing
    }
    this.onClose(1006);
  }

  private stopPings() {
    if (this.pingTimer !== null) this.deps.clearTimer(this.pingTimer);
    this.pingTimer = null;
  }

  private showNotice(message: string) {
    const s = this.state;
    if (s.phase !== "in-room") return;
    this.set({ ...s, notice: message });
    if (this.noticeTimer !== null) this.deps.clearTimer(this.noticeTimer);
    this.noticeTimer = this.deps.setTimer(() => {
      this.noticeTimer = null;
      const now = this.state;
      if (now.phase === "in-room") this.set({ ...now, notice: null });
    }, 6000);
  }

  private stopSocket() {
    const socket = this.socket;
    this.socket = null;
    this.stopPings();
    if (socket && socket.readyState <= 1) socket.close(1000, "Done");
  }

  private end(reason: EndReason, failure?: Failure) {
    this.clearTimers();
    this.stopSocket();
    this.set({ phase: "ended", reason, ...(failure ? { failure } : {}) });
  }

  private clearTimers() {
    for (const t of [
      this.retryTimer,
      this.noticeTimer,
      this.welcomeTimer,
      this.nameTimer,
      this.colourTimer,
    ]) {
      if (t !== null) this.deps.clearTimer(t);
    }
    this.retryTimer = null;
    this.noticeTimer = null;
    this.welcomeTimer = null;
    this.nameTimer = null;
    this.colourTimer = null;
    this.pendingColour = null;
    this.stopPings();
  }

  /** The colour the room gives you is the one to remember (#20 P16), unless you've just clicked another. */
  private rememberRoomColour(booth: BoothState, role: Role) {
    const s = this.state;
    const mine = booth.colours[role];
    if (mine && !(s.phase === "in-room" && s.colourWish)) this.deps.saveColour(mine);
  }

  private emit(event: RoomEvent) {
    this.eventListeners.forEach((fn) => fn(event));
  }

  private set(next: RoomState) {
    const prev = this.state;
    this.state = next;
    this.stats.update(prev, next);
    this.listeners.forEach((fn) => fn());
  }
}

/** Back to an earlier step (Go again, from Done to Layout, is a new round: moving on). */
function goesBack(from: BoothState["step"], to: BoothState["step"]): boolean {
  if (from === "done") return false;
  const order = ["lobby", ...STEPS] as readonly string[];
  return order.indexOf(to) < order.indexOf(from);
}
