/**
 * #75 P3, P4: the game clock. A real room's game clock is the real clock. Only the browser tests can ask for a fast
 * one, and the realtime server honours that only when it's a test server on this machine (E2E_FAST_CLOCK=true, reached
 * at a loopback address: see apps/realtime/src/clock.ts); production never runs one.
 *
 * A fast room's game time runs `speed` times faster than real time from `origin` (when the room was made), so every
 * game timer (the 3-2-1, the seconds to see or hear, the time to answer, a reveal's pause, a turn's 30 s) passes in
 * 1/speed of the real time, and both screens and the room still agree on every moment.
 */
export interface GameClock {
  speed: number;
  /** The real time (ms) the game clock starts from: the room's creation. */
  origin: number;
  /**
   * #85 P15: a test room's short Stacked game (2 rounds, so the browser tests' smoke reaches who won quickly). Only ever
   * on a fast room, asked for and honoured exactly as the fast clock is; absent: 10 rounds, as every real game.
   */
  stackedRounds?: number;
}

/**
 * The speeds a room can run at: real, or the tests' fast clock: the fastest that holds (#75 Decision 3). 8× didn't: on
 * CI's iPhone a click waits 1–2 s for the page to draw, and a 30 s turn was 3.75 s.
 */
export const FAST_CLOCK_SPEED = 4;
export const CLOCK_SPEEDS: readonly number[] = [1, FAST_CLOCK_SPEED];

/** #85 P15: the only other Stacked game length a test room can ask for. */
export const STACKED_SHORT_ROUNDS = 2;

/** The short game's count, if that's what was asked; anything else (0, 3, "2", 2.5): undefined, a 10-round game. */
export function allowedStackedRounds(asked: unknown): number | undefined {
  return asked === STACKED_SHORT_ROUNDS ? STACKED_SHORT_ROUNDS : undefined;
}

/** Real speed. */
export const REAL_CLOCK: GameClock = { speed: 1, origin: 0 };

/** The speed asked for, if it's one of the allowed ones; anything else (0, -1, 1000, "fast", 4.5): real speed. */
export function allowedSpeed(asked: unknown): number {
  return typeof asked === "number" && CLOCK_SPEEDS.includes(asked) ? asked : 1;
}

/** A clock as sent by the room, checked: an allowed speed and a finite origin, else real speed. */
export function checkedClock(clock: unknown): GameClock {
  if (typeof clock !== "object" || clock === null) return REAL_CLOCK;
  const { speed, origin, stackedRounds } = clock as {
    speed?: unknown;
    origin?: unknown;
    stackedRounds?: unknown;
  };
  const s = allowedSpeed(speed);
  if (s === 1 || typeof origin !== "number" || !Number.isFinite(origin)) return REAL_CLOCK;
  const rounds = allowedStackedRounds(stackedRounds);
  return rounds === undefined ? { speed: s, origin } : { speed: s, origin, stackedRounds: rounds };
}

/** The game time at real time `real`. */
export function gameTime(clock: GameClock, real: number): number {
  return clock.speed === 1 ? real : clock.origin + (real - clock.origin) * clock.speed;
}

/** The real time at game time `game` (for the room's alarms). */
export function realTime(clock: GameClock, game: number): number {
  return clock.speed === 1 ? game : clock.origin + (game - clock.origin) / clock.speed;
}
