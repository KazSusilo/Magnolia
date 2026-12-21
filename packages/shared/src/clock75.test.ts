import { describe, expect, it } from "vitest";
import { allowedSpeed, checkedClock, gameTime, realTime } from "./clock";

/** #75 P3: the speeds a room can run at (the spec's literal numbers: real, and the tests' 4×: 8× was too fast for CI's iPhone). */
const FAST = 4;

describe("#75 P3: the game clock's speed", () => {
  it("only the allowed speeds are taken: real and the fast clock", () => {
    expect(allowedSpeed(1)).toBe(1);
    expect(allowedSpeed(FAST)).toBe(FAST);
  });

  it.each([0, -1, 1000, "fast", 4.5, 2, 8, NaN, Infinity, null, undefined, {}, [FAST], `${FAST}`])(
    "boundary: anything else (%s) is real speed",
    (asked) => {
      expect(allowedSpeed(asked)).toBe(1);
    },
  );

  it("a clock from the room is checked: an allowed speed and a real origin, else real speed", () => {
    expect(checkedClock({ speed: FAST, origin: 1000 })).toEqual({ speed: FAST, origin: 1000 });
    expect(checkedClock({ speed: 1000, origin: 1000 }).speed).toBe(1);
    expect(checkedClock({ speed: FAST, origin: "x" }).speed).toBe(1);
    expect(checkedClock({ speed: FAST, origin: Infinity }).speed).toBe(1);
    expect(checkedClock(null).speed).toBe(1);
    expect(checkedClock(undefined).speed).toBe(1);
    expect(checkedClock("fast").speed).toBe(1);
  });
});

describe("#75 P3: game time and real time", () => {
  it("real speed: game time is real time", () => {
    expect(gameTime({ speed: 1, origin: 5 }, 12_345)).toBe(12_345);
    expect(realTime({ speed: 1, origin: 5 }, 12_345)).toBe(12_345);
  });

  it("fast: a game second passes in 1/speed of a real second, from the room's creation", () => {
    const clock = { speed: FAST, origin: 1_000_000 };
    expect(gameTime(clock, 1_000_000)).toBe(1_000_000);
    expect(gameTime(clock, 1_001_000)).toBe(1_000_000 + FAST * 1000);
    // The other way (the room's alarms): 10 s of game time is 10/speed s of real time.
    expect(realTime(clock, 1_000_000 + 10_000)).toBe(1_000_000 + 10_000 / FAST);
    expect(realTime(clock, gameTime(clock, 1_234_567))).toBeCloseTo(1_234_567, 6);
  });
});
