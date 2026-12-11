import { LAYOUTS, photoCount, type BoothState, type ShootRun } from "./booth";
import { emptyCard } from "./pick";
import { LIMITS } from "./limits";

/**
 * The shoot's timing rules (#17), shared by the room (the referee) and both browsers (the countdowns), so they
 * can't disagree. Times are on one clock (the room's; browsers convert theirs).
 */

/** The timer: with 1 by 1, from both pressing Take photo to the photo; automatic, between photos (3, 5 or 10 s). */
export function secondsPerPhoto(shoot: BoothState["shoot"]): number {
  return shoot.timer;
}

/** When photo `j` of a run (0 = its first) is taken: one timer after the start, then one timer apart. */
export function photoMoment(run: ShootRun, timerSeconds: number, j: number): number {
  return run.startedAt + (j + 1) * timerSeconds * 1000;
}

/** The moment of the next photo still to be taken (after `now`), or null (no run, or all taken). */
export function nextPhotoAt(b: BoothState, now: number): number | null {
  const run = b.shoot.run;
  if (!run) return null;
  for (let j = 0; j < run.count; j++) {
    const at = photoMoment(run, secondsPerPhoto(b.shoot), j);
    if (at > now) return at;
  }
  return null;
}

/** Photos of the run taken at least `grace` ms before `at` (the ones that count if it stops at `at`). */
function countedBy(b: BoothState, run: ShootRun, at: number, grace: number): number {
  let n = 0;
  while (n < run.count && at - photoMoment(run, secondsPerPhoto(b.shoot), n) >= grace) n++;
  return n;
}

/**
 * Ends the run at `at`: the photos taken at least `grace` before count (1 s unless said) (each with the sides at its moment), later
 * ones are dropped on both screens. Done once all the layout's photos are in.
 */
export function finishShoot(
  b: BoothState,
  at: number,
  grace: number = LIMITS.photoGraceMs,
): BoothState {
  const run = b.shoot.run;
  if (!run) return b;
  const n = countedBy(b, run, at, grace);
  const sides = Array.from({ length: n }, (_, j) => run.sides[j] ?? b.left);
  const photos = [...b.shoot.photos, ...sides];
  const done = photos.length >= photoCount(b.layout);
  return {
    ...b,
    // All in: straight to Pick (no retakes: the extra photos are the retakes; #17 P17).
    // Pick starts with an empty card (#18 P5).
    ...(done
      ? {
          step: "pick" as const,
          ready: { host: false, guest: false },
          pick: emptyCard(LAYOUTS.find((l) => l.id === b.layout)!.shots),
        }
      : {}),
    shoot: { ...b.shoot, photos, run: null, screen: done ? "done" : "shooting" },
  };
}

/** The booth as of `now`: a run whose last photo is 1 s old is over (worked out on demand, no timers). */
export function settleShoot(b: BoothState, now: number): BoothState {
  const run = b.shoot.run;
  if (!run) return b;
  const last = photoMoment(run, secondsPerPhoto(b.shoot), run.count - 1);
  return now - last >= LIMITS.photoGraceMs ? finishShoot(b, now) : b;
}

/** Starts a run now: Timed, all the photos still to take; 1 by 1, one. */
export function startRun(b: BoothState, now: number): BoothState {
  const left = photoCount(b.layout) - b.shoot.photos.length;
  const count = b.shoot.oneByOne ? 1 : left;
  return { ...b, shoot: { ...b.shoot, run: { startedAt: now, count, sides: [] }, stopped: null } };
}

/** Swap sides is refused in the last 1 s before a photo (nobody caught mid-move; both screens agree). */
export function canSwap(b: BoothState, now: number): boolean {
  const next = nextPhotoAt(b, now);
  return next === null || next - now >= LIMITS.swapLockMs;
}

/** Before a swap during a run: records who was on the left for the photos already taken. */
export function recordSides(b: BoothState, now: number): BoothState {
  const run = b.shoot.run;
  if (!run) return b;
  const sides = [...run.sides];
  while (
    sides.length < run.count &&
    photoMoment(run, secondsPerPhoto(b.shoot), sides.length) <= now
  ) {
    sides.push(b.left);
  }
  return { ...b, shoot: { ...b.shoot, run: { ...run, sides } } };
}

/** Stops the run at `at` (Stop, or a dropout): the photos that count are kept; nobody is ready; why is shown. */
export function stopShoot(
  b: BoothState,
  at: number,
  by: "host" | "guest",
  reason: NonNullable<BoothState["shoot"]["stopped"]>["reason"],
): BoothState {
  if (!b.shoot.run) return b;
  // Stop (or tapping a photo) keeps every photo whose moment has come, however recent: both browsers are there to
  // take their half, and one that hasn't yet takes it when the stop arrives (#34 P6). Leaving, a dropout or a
  // camera turned off keep the 1 s rule: that person's half may never come (#34 P7).
  const after = finishShoot(b, at, reason === "stop" ? 0 : LIMITS.photoGraceMs);
  // Before any photo, back to Get ready (the settings and Back again; #17 P19).
  const screen = after.shoot.photos.length === 0 ? "get-ready" : after.shoot.screen;
  return {
    ...after,
    ready: { host: false, guest: false },
    shoot: { ...after.shoot, screen, stopped: { by, reason } },
  };
}
