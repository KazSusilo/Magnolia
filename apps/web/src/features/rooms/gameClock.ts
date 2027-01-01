import {
  checkedClock,
  gameTime,
  REAL_CLOCK,
  stackedRounds,
  type GameClock,
  type StackedState,
} from "@magnolia/shared";

/**
 * #75 P3, P4: the browser tests' fast game clock, on this side. Only the tests' own build follows a room's fast clock:
 * `NEXT_PUBLIC_FAST_CLOCK` is inlined when the site is built, set only by playwright.config.ts, and a production build
 * with it set refuses to build (buildChecks.ts). A real build shows real time whatever a room says.
 */
export const FOLLOWS_FAST_CLOCK = process.env.NEXT_PUBLIC_FAST_CLOCK === "true";

/** The clock of the room this page is in (one room at a time): real speed until a fast room says otherwise. */
let followed: GameClock = REAL_CLOCK;

/** The room's welcome: its game clock, if this build follows one (else real speed). */
export function followClock(clock: unknown, follows: boolean = FOLLOWS_FAST_CLOCK): GameClock {
  followed = follows ? checkedClock(clock) : REAL_CLOCK;
  return followed;
}

/** How many times faster than real the game clock runs (1 everywhere but the browser tests' fast rooms). */
export const gameSpeed = (): number => followed.speed;

/** The game time now, on the room's clock (this browser's clock plus `clockOffset`, at the room's speed). */
export function roomGameNow(clockOffset: number, local: number = Date.now()): number {
  return gameTime(followed, local + clockOffset);
}

/** A game duration (ms) as real time, for this browser's own timers and animations tied to the game. */
export const realMs = (gameMs: number): number => gameMs / followed.speed;

/**
 * The tests' ask for a fast room, when making one: only from the tests' own build, and only when the test set it
 * (`window.__MAGNOLIA_FAST_CLOCK__`, from an init script). The realtime server decides whether to honour it.
 */
export function askedClock(follows: boolean = FOLLOWS_FAST_CLOCK): number | undefined {
  if (!follows || typeof window === "undefined") return undefined;
  const asked = (window as { __MAGNOLIA_FAST_CLOCK__?: unknown }).__MAGNOLIA_FAST_CLOCK__;
  return typeof asked === "number" ? asked : undefined;
}

/**
 * #85 P15: the tests' ask for a 2-round Stacked game, when making a room: only from the tests' own build, and only
 * when the test set it to a number (`window.__MAGNOLIA_STACKED_ROUNDS__`). The realtime server decides whether to
 * honour it (only 2, only on the fast clock).
 */
export function askedStackedRounds(follows: boolean = FOLLOWS_FAST_CLOCK): number | undefined {
  if (!follows || typeof window === "undefined") return undefined;
  const asked = (window as { __MAGNOLIA_STACKED_ROUNDS__?: unknown }).__MAGNOLIA_STACKED_ROUNDS__;
  return typeof asked === "number" ? asked : undefined;
}

/** #85 P15: how many rounds this Stacked game has, on screen: the room's (2 in a test room's short game), only if this
 * build follows test rooms; a real build always shows 10. */
export function shownStackedRounds(
  g: Pick<StackedState, "length">,
  follows: boolean = FOLLOWS_FAST_CLOCK,
): number {
  return stackedRounds(g, follows);
}
