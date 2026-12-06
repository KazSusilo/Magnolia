import { describe, expect, it } from "vitest";
import { DEFAULT_BOOTH, type BoothState } from "./booth";
import {
  canSwap,
  finishShoot,
  nextPhotoAt,
  photoMoment,
  recordSides,
  settleShoot,
  startRun,
  stopShoot,
} from "./shoot";

/**
 * #17's timing rules, shared by the room (the referee) and both browsers (the countdowns), so they can't
 * disagree. Numbers are the spec's, written out.
 */
const shooting = (over: Partial<BoothState["shoot"]> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "shoot",
  // (Automatic, 10 s, unless a test says otherwise; a new booth starts on 1 by 1, 3 s.)
  shoot: { ...DEFAULT_BOOTH.shoot, timer: 10, oneByOne: false, screen: "shooting", ...over },
});

describe("#17 P11: when each photo is taken", () => {
  it("one timer after the start, then one timer apart: 10 s → 10, 20, 30 s…", () => {
    const run = { startedAt: 1_000, count: 6, sides: [] };
    expect([0, 1, 2, 5].map((j) => photoMoment(run, 10, j))).toEqual([
      11_000, 21_000, 31_000, 61_000,
    ]);
    expect([0, 1, 2].map((j) => photoMoment(run, 3, j))).toEqual([4_000, 7_000, 10_000]);
    expect(photoMoment(run, 5, 1)).toBe(11_000);
  });

  it("a 6-photo shoot at 10 s takes 60 s; the next photo's moment, then none", () => {
    const b = shooting({ run: { startedAt: 0, count: 6, sides: [] } });
    expect(nextPhotoAt(b, 0)).toBe(10_000);
    expect(nextPhotoAt(b, 10_000)).toBe(20_000); // (at the moment itself, that photo is taken)
    expect(nextPhotoAt(b, 59_999)).toBe(60_000);
    expect(nextPhotoAt(b, 60_000)).toBeNull();
  });
});

describe("#17 P21: which photos count when it stops", () => {
  const b = shooting({ photos: ["host"], run: { startedAt: 0, count: 5, sides: [] } });

  it("a photo counts if the stop came at least 1 s after it (1.0 s: counts; 0.9 s: doesn't)", () => {
    expect(finishShoot(b, 11_000).shoot.photos).toHaveLength(2); // photo at 10 s, stop at 11.0 s
    expect(finishShoot(b, 10_900).shoot.photos).toHaveLength(1); // stop at 10.9 s
    expect(finishShoot(b, 9_000).shoot.photos).toHaveLength(1); // before any
    expect(finishShoot(b, 31_000).shoot.photos).toHaveLength(4);
  });

  it("stopping ends the run; you stay on the shoot screen", () => {
    const after = finishShoot(b, 11_000);
    expect(after.shoot.run).toBeNull();
    expect(after.shoot.screen).toBe("shooting");
  });

  it("each photo keeps who was on the left at its moment (recorded at swaps), else the sides now", () => {
    const swapped = shooting({ run: { startedAt: 0, count: 3, sides: ["guest"] }, photos: [] });
    expect(finishShoot({ ...swapped, left: "host" }, 31_000).shoot.photos).toEqual([
      "guest",
      "host",
      "host",
    ]);
  });

  it("the last photo taken: done (all 6), 1 s after the last moment, without anyone asking", () => {
    const run = shooting({ run: { startedAt: 0, count: 6, sides: [] } });
    expect(settleShoot(run, 60_999).shoot.run).not.toBeNull(); // (still within the last photo's 1 s)
    const done = settleShoot(run, 61_000);
    expect(done.shoot).toMatchObject({ run: null, screen: "done", stopped: null });
    expect(done.step).toBe("pick"); // (#17 P17: straight to Pick)
    expect(done.shoot.photos).toHaveLength(6);
  });

  it("1 by 1: a run of one, one timer after Take photo (3 s); then back to waiting", () => {
    const one = shooting({
      oneByOne: true,
      timer: 3,
      photos: ["host"],
      run: { startedAt: 0, count: 1, sides: [] },
    });
    expect(nextPhotoAt(one, 0)).toBe(3_000);
    expect(settleShoot(one, 3_999).shoot.run).not.toBeNull();
    expect(settleShoot(one, 4_000).shoot).toMatchObject({ run: null, screen: "shooting" });
    expect(settleShoot(one, 4_000).shoot.photos).toHaveLength(2);
  });
});

describe("#17 P18: Swap sides, except in the last 1 s before a photo", () => {
  const b = shooting({ run: { startedAt: 0, count: 6, sides: [] } });

  it("1.1 s and 1.0 s before: allowed; 0.9 s and 0.1 s before: refused", () => {
    expect(canSwap(b, 8_900)).toBe(true);
    expect(canSwap(b, 9_000)).toBe(true);
    expect(canSwap(b, 9_100)).toBe(false);
    expect(canSwap(b, 9_900)).toBe(false);
  });

  it("right after a photo, and with no run (Get ready, between 1 by 1 photos): allowed", () => {
    expect(canSwap(b, 10_000)).toBe(true);
    expect(canSwap(shooting(), 9_900)).toBe(true);
  });
});

describe("#17 starting a run", () => {
  it("Timed: all the photos still to take; 1 by 1: one", () => {
    const b = shooting({ photos: ["host", "host"] }); // 4-cut: 6 photos, 2 taken
    expect(startRun(b, 5_000).shoot.run).toEqual({ startedAt: 5_000, count: 4, sides: [] });
    const one = shooting({ oneByOne: true });
    expect(startRun(one, 5_000).shoot.run).toEqual({ startedAt: 5_000, count: 1, sides: [] });
  });
});

describe("#17 P18, P19: recording sides at a swap; Stop", () => {
  it("a swap records who was on the left for the photos already taken (at or before now)", () => {
    const b = shooting({ run: { startedAt: 0, count: 4, sides: [] } });
    expect(recordSides(b, 9_999).shoot.run?.sides).toEqual([]);
    expect(recordSides(b, 10_000).shoot.run?.sides).toEqual(["host"]);
    expect(recordSides({ ...b, left: "guest" }, 25_000).shoot.run?.sides).toEqual([
      "guest",
      "guest",
    ]);
    expect(recordSides(shooting(), 25_000)).toEqual(shooting()); // (no run: nothing to record)
  });

  it("Stop keeps the photos that count, clears both Readys, and says who and why", () => {
    const b = {
      ...shooting({ run: { startedAt: 0, count: 6, sides: [] } }),
      ready: { host: true, guest: true },
    };
    const after = stopShoot(b, 21_000, "guest", "camera-off");
    expect(after.shoot).toMatchObject({
      photos: ["host", "host"],
      run: null,
      stopped: { by: "guest", reason: "camera-off" },
    });
    expect(after.ready).toEqual({ host: false, guest: false });
    expect(stopShoot(shooting(), 21_000, "guest", "stop")).toEqual(shooting()); // (nothing running)
  });
});
