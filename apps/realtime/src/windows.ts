/**
 * Pure rate-limit logic. No storage, no clock: callers pass `now`, so every boundary is unit-testable.
 */

/** A fixed window: `count` events since the window started; it resets at `resetAt`. */
export interface Window {
  count: number;
  resetAt: number;
}

export interface ConsumeResult {
  next: Window;
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

/** Records one event if under `limit` for the current window. */
export function consume(
  current: Window | undefined,
  now: number,
  limit: number,
  windowMs: number,
): ConsumeResult {
  const window =
    !current || now >= current.resetAt ? { count: 0, resetAt: now + windowMs } : current;
  if (window.count >= limit) {
    return { next: window, allowed: false, remaining: 0, retryAfterMs: window.resetAt - now };
  }
  const next = { count: window.count + 1, resetAt: window.resetAt };
  return { next, allowed: true, remaining: limit - next.count, retryAfterMs: 0 };
}

/** Gives back one event (e.g. a reserved guess that turned out to be a correct code). */
export function refund(current: Window | undefined, now: number): Window | undefined {
  if (!current || now >= current.resetAt || current.count === 0) return current;
  return { count: current.count - 1, resetAt: current.resetAt };
}

/** Wrong-room-code state for one device or IP. */
export interface GuessState {
  failures?: Window;
  blockedUntil?: number;
}

export interface GuessPolicy {
  /** Wrong codes allowed; reaching it triggers the block. */
  limit: number;
  windowMs: number;
  blockMs: number;
}

export interface GuessResult {
  next: GuessState;
  blocked: boolean;
  /** Wrong codes left before the block (0 when blocked). */
  attemptsLeft: number;
  retryAfterMs: number;
}

/** Milliseconds left on a block, or 0 if not blocked. */
export function blockedFor(state: GuessState | undefined, now: number): number {
  const until = state?.blockedUntil ?? 0;
  return until > now ? until - now : 0;
}

/**
 * Records a wrong code. With limit 5: wrong codes 1-4 leave 4, 3, 2, 1 attempts; the 5th blocks.
 * A correct code never resets the count (otherwise an attacker could interleave a code they own).
 */
export function recordWrongCode(
  state: GuessState | undefined,
  now: number,
  policy: GuessPolicy,
): GuessResult {
  const remainingBlock = blockedFor(state, now);
  if (remainingBlock > 0) {
    return { next: state ?? {}, blocked: true, attemptsLeft: 0, retryAfterMs: remainingBlock };
  }
  const { next: failures } = consume(
    state?.failures,
    now,
    Number.POSITIVE_INFINITY,
    policy.windowMs,
  );
  const attemptsLeft = Math.max(0, policy.limit - failures.count);
  if (attemptsLeft === 0) {
    return {
      next: { blockedUntil: now + policy.blockMs },
      blocked: true,
      attemptsLeft: 0,
      retryAfterMs: policy.blockMs,
    };
  }
  return { next: { failures }, blocked: false, attemptsLeft, retryAfterMs: 0 };
}

/** A window with a per-minute cap inside it (one stored row: #40 P2, P3). */
export interface RatedWindow extends Window {
  minute?: Window;
  day?: Window;
}

export interface GateRule {
  /** The counter's name. */
  name: string;
  /** Events per window (the long one), and its length. */
  limit: number;
  windowMs: number;
  /** Events per minute (0: no per-minute cap). */
  perMinute: number;
  /** Events per 24 hours, kept in the same row (undefined: no daily cap). */
  perDay?: number;
  /** From this many events in the window, a passed bot check is needed (undefined: never). */
  softAt?: number;
  /** Failure blocks to check first (e.g. a device's wrong codes), each a GuessState key: refused while blocked. */
  blocks?: string[];
  /**
   * Blocks that ask for a passed bot check instead of refusing (#40 P2, review: a network stopped for made-up bot
   * check answers still lets a real person through).
   */
  challengeBlocks?: string[];
}

export type GateAnswer =
  | { ok: true; next: RatedWindow }
  | { refused: "blocked"; key: string; retryAfterMs: number }
  | { refused: "window" | "minute" | "day"; retryAfterMs: number }
  | { needsBotCheck: true; blockedBy?: string; retryAfterMs?: number; day?: true };

/**
 * One check of a counter (#40): blocked → full window → full minute → needs a bot check → counted. Nothing is written
 * unless the answer is ok (the caller stores `next`).
 */
export function gate(
  current: RatedWindow | undefined,
  blocks: Record<string, GuessState | undefined>,
  now: number,
  rule: GateRule,
  botChecked: boolean,
): GateAnswer {
  for (const key of rule.blocks ?? []) {
    const ms = blockedFor(blocks[key], now);
    if (ms > 0) return { refused: "blocked", key, retryAfterMs: ms };
  }
  for (const key of rule.challengeBlocks ?? []) {
    const ms = blockedFor(blocks[key], now);
    if (ms > 0 && !botChecked) return { needsBotCheck: true, blockedBy: key, retryAfterMs: ms };
  }
  // (#48 P5: a new window keeps the minute and the day; they used to start again with it, so the day never filled.)
  const window: RatedWindow =
    !current || now >= current.resetAt
      ? {
          count: 0,
          resetAt: now + rule.windowMs,
          ...(current?.minute ? { minute: current.minute } : {}),
          ...(current?.day ? { day: current.day } : {}),
        }
      : current;
  if (window.count >= rule.limit) return { refused: "window", retryAfterMs: window.resetAt - now };
  const minute =
    !window.minute || now >= window.minute.resetAt
      ? { count: 0, resetAt: now + 60_000 }
      : window.minute;
  if (rule.perMinute > 0 && minute.count >= rule.perMinute) {
    return { refused: "minute", retryAfterMs: minute.resetAt - now };
  }
  const day =
    !window.day || now >= window.day.resetAt ? { count: 0, resetAt: now + 86_400_000 } : window.day;
  // #48 P5: past the day's checks, each needs a passed bot check (a phone network's other people still get in).
  if (rule.perDay !== undefined && day.count >= rule.perDay && !botChecked) {
    return { needsBotCheck: true, day: true };
  }
  if (rule.softAt !== undefined && window.count >= rule.softAt && !botChecked) {
    return { needsBotCheck: true };
  }
  return {
    ok: true,
    next: {
      count: window.count + 1,
      resetAt: window.resetAt,
      ...(rule.perMinute > 0
        ? { minute: { count: minute.count + 1, resetAt: minute.resetAt } }
        : {}),
      ...(rule.perDay !== undefined ? { day: { count: day.count + 1, resetAt: day.resetAt } } : {}),
    },
  };
}

/** Token bucket for message rate: `rate` tokens per second, holding at most `burst`. */
export interface Bucket {
  tokens: number;
  refilledAt: number;
}

export function takeToken(
  bucket: Bucket,
  now: number,
  rate: number,
  burst: number,
): { next: Bucket; allowed: boolean } {
  const elapsedSeconds = Math.max(0, now - bucket.refilledAt) / 1000;
  const tokens = Math.min(burst, bucket.tokens + elapsedSeconds * rate);
  if (tokens < 1) return { next: { tokens, refilledAt: now }, allowed: false };
  return { next: { tokens: tokens - 1, refilledAt: now }, allowed: true };
}
