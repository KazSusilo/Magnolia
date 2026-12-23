import { LIMITS } from "./limits";

/**
 * Doodle's limits on the channel, both ways (#80 P12). Each browser keeps to them when it sends (`canSend`) and
 * counts what arrives from its partner (`arrived`): past a limit is "over" (ignored), past twice any limit is "cut"
 * (stop listening to the partner's drawing for the rest of this connection). Pure: the time comes from `now`.
 *
 * What counts as what: a live stroke batch or a pointer message is one "live" (and its points are "points"); a
 * finished action is one "action" (and a stroke's points are "actionPoints", per 10 s); a whole page is one "catchUp"; a request (part 3) is one "request". Anything that
 * doesn't even parse should be counted as one "live", so a stream of garbage gets cut off too.
 */
export type DoodleMeterKind =
  "live" | "points" | "action" | "actionPoints" | "catchUp" | "request" | "heavy";
/** The kinds counted in sliding windows (the heavy allowance is a bucket: so much at once, then so much a minute). */
type WindowKind = Exclude<DoodleMeterKind, "heavy">;

const SECOND = 1000;
const HOUR = 60 * 60 * 1000;

/** Each kind's allowance: so many in a sliding window. */
const RULES: Record<WindowKind, { limit: number; windowMs: number }> = {
  live: { limit: LIMITS.doodleLiveMessagesPerSecond, windowMs: SECOND },
  points: { limit: LIMITS.doodleLivePointsPerSecond, windowMs: SECOND },
  action: { limit: LIMITS.doodleActionsPerSecond, windowMs: SECOND },
  actionPoints: {
    limit: LIMITS.doodleActionPointsPerWindow,
    windowMs: LIMITS.doodleActionPointsWindowMs,
  },
  catchUp: { limit: LIMITS.doodleCatchUpsPerHour, windowMs: HOUR },
  request: { limit: LIMITS.doodleRequestsPerSecond, windowMs: SECOND },
};
/** On top of 4 an hour, a whole page at most once each time the channel opens. */
const CATCH_UPS_PER_CONNECTION = 1;

/**
 * The heavy allowance (#82 P12): the bytes of areas and pictures, at most 4 MiB at once, then 1 MiB a minute (a
 * bucket that holds 4 MiB and fills again at 1 MiB a minute). `factor` 2 is the cut-off's twice.
 */
class Bucket {
  private tokens: number;
  private at: number;
  constructor(
    now: number,
    private readonly factor = 1,
  ) {
    this.tokens = this.cap();
    this.at = now;
  }
  private cap() {
    return LIMITS.doodleHeavyBurstBytes * this.factor;
  }
  private fill(now: number) {
    const rate = (LIMITS.doodleHeavyBytesPerMinute * this.factor) / 60_000;
    this.tokens = Math.min(this.cap(), this.tokens + Math.max(0, now - this.at) * rate);
    this.at = now;
  }
  /** Takes n if there's room (true); otherwise takes nothing (false). */
  take(now: number, n: number): boolean {
    this.fill(now);
    if (n > this.tokens) return false;
    this.tokens -= n;
    return true;
  }
  /** Takes n, as far as there's room (what arrived arrived). True if it all fitted. */
  drain(now: number, n: number): boolean {
    this.fill(now);
    const fits = n <= this.tokens;
    this.tokens = Math.max(0, this.tokens - n);
    return fits;
  }
}

/** A sliding window: what happened when, and how much. */
class Window {
  private events: { at: number; n: number }[] = [];
  /** The total still inside the window at `now`. */
  total(now: number, windowMs: number): number {
    while (this.events.length && now - this.events[0]!.at >= windowMs) this.events.shift();
    let sum = 0;
    for (const e of this.events) sum += e.n;
    return sum;
  }
  add(now: number, n: number) {
    this.events.push({ at: now, n });
  }
}

export class DoodleMeter {
  private readonly now: () => number;
  private readonly mine = new Map<WindowKind, Window>();
  private readonly theirs = new Map<WindowKind, Window>();
  /** Whole pages this connection (mine and theirs). */
  private myPagesNow = 0;
  private theirPagesNow = 0;
  private cut = false;
  private readonly myHeavy: Bucket;
  private readonly theirHeavy: Bucket;
  private readonly theirHeavyCut: Bucket;

  constructor({ now }: { now: () => number }) {
    this.now = now;
    this.myHeavy = new Bucket(now());
    this.theirHeavy = new Bucket(now());
    this.theirHeavyCut = new Bucket(now(), LIMITS.doodleCutOffFactor);
  }

  /** The channel (re)opened: a new connection, so a cut-off partner is listened to again, and 1 more page each. */
  opened() {
    this.cut = false;
    this.myPagesNow = 0;
    this.theirPagesNow = 0;
  }

  /** Whether the partner has been cut off on this connection. */
  isCut(): boolean {
    return this.cut;
  }

  /**
   * May I send this (n points, or 1 of anything else) now? True means yes, and it's counted as sent; false means
   * hold it back (and it isn't counted).
   */
  canSend(kind: DoodleMeterKind, n = 1): boolean {
    if (!Number.isFinite(n) || n < 0) return false;
    if (kind === "heavy") return this.myHeavy.take(this.now(), n);
    const { limit, windowMs } = RULES[kind];
    const w = windowOf(this.mine, kind);
    const now = this.now();
    if (w.total(now, windowMs) + n > limit) return false;
    if (kind === "catchUp" && this.myPagesNow + n > CATCH_UPS_PER_CONNECTION) return false;
    w.add(now, n);
    if (kind === "catchUp") this.myPagesNow += n;
    return true;
  }

  /** May I send all of these now? Only if every one fits; then all are counted, else none is. */
  canSendAll(items: ReadonlyArray<readonly [DoodleMeterKind, number]>): boolean {
    const now = this.now();
    for (const [kind, n] of items) {
      if (!Number.isFinite(n) || n < 0 || kind === "heavy") return false;
      const { limit, windowMs } = RULES[kind];
      if (windowOf(this.mine, kind).total(now, windowMs) + n > limit) return false;
      if (kind === "catchUp" && this.myPagesNow + n > CATCH_UPS_PER_CONNECTION) return false;
    }
    for (const [kind, n] of items) this.canSend(kind, n);
    return true;
  }

  /** Something arrived from my partner: fine, over the limit (ignore it), or past twice it (cut them off). */
  arrived(kind: DoodleMeterKind, n = 1): "ok" | "over" | "cut" {
    if (this.cut) return "cut";
    if (kind === "heavy") {
      const amount = Number.isFinite(n) && n >= 0 ? n : Infinity;
      const now = this.now();
      const fits = this.theirHeavy.drain(now, amount);
      if (!this.theirHeavyCut.drain(now, amount)) {
        this.cut = true;
        return "cut";
      }
      return fits ? "ok" : "over";
    }
    const { limit, windowMs } = RULES[kind];
    const w = windowOf(this.theirs, kind);
    const now = this.now();
    // A count that makes no sense counts as far too much.
    const amount = Number.isFinite(n) && n >= 0 ? n : Infinity;
    w.add(now, amount);
    let used = w.total(now, windowMs) / limit;
    if (kind === "catchUp") {
      this.theirPagesNow += amount;
      used = Math.max(used, this.theirPagesNow / CATCH_UPS_PER_CONNECTION);
    }
    if (used > LIMITS.doodleCutOffFactor) {
      this.cut = true;
      return "cut";
    }
    return used > 1 ? "over" : "ok";
  }
}

function windowOf(map: Map<WindowKind, Window>, kind: WindowKind): Window {
  let w = map.get(kind);
  if (!w) map.set(kind, (w = new Window()));
  return w;
}
