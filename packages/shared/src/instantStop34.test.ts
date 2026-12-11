import { describe, expect, it } from "vitest";
import { DEFAULT_BOOTH, type BoothState } from "./booth";
import { stopShoot } from "./shoot";

/** #34: Stop keeps every photo whose moment has come (written from docs/specs/34-instant-stop.md before the code). */
const shooting = (): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "shoot",
  layout: "4-cut",
  ready: { host: true, guest: true },
  shoot: {
    ...DEFAULT_BOOTH.shoot,
    timer: 10,
    oneByOne: false,
    screen: "shooting",
    photos: ["host"],
    // Photos at 10 s, 20 s, 30 s.
    run: { startedAt: 0, count: 3, sides: [] },
  },
});
const kept = (at: number, reason: "stop" | "camera-off" | "left" | "connection") =>
  stopShoot(shooting(), at, "guest", reason).shoot.photos.length;

describe("#34 P6: Stop keeps the newest photo, however recent", () => {
  it("exactly on its moment, 0.1 s and 0.999 s after: kept", () => {
    expect(kept(10_000, "stop")).toBe(2);
    expect(kept(10_100, "stop")).toBe(2);
    expect(kept(10_999, "stop")).toBe(2);
    expect(kept(20_050, "stop")).toBe(3);
  });

  it("1 ms before its moment: not kept (never taken)", () => {
    expect(kept(9_999, "stop")).toBe(1);
    expect(kept(19_999, "stop")).toBe(2);
  });

  it("still ends the run, clears both Readys and says who stopped", () => {
    const after = stopShoot(shooting(), 10_100, "guest", "stop");
    expect(after.shoot.run).toBeNull();
    expect(after.ready).toEqual({ host: false, guest: false });
    expect(after.shoot.stopped).toEqual({ by: "guest", reason: "stop" });
  });
});

describe("#34 P7: a dropout or a camera turned off keeps the 1 s rule", () => {
  for (const reason of ["left", "connection", "camera-off"] as const) {
    it(`${reason}: 0.9 s after a photo drops it; 1.0 s keeps it`, () => {
      expect(kept(10_900, reason)).toBe(1);
      expect(kept(11_000, reason)).toBe(2);
    });
  }
});
