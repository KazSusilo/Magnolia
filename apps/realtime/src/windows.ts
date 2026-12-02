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
