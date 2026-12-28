import { describe, expect, it } from "vitest";
import { allowedStackedRounds, checkedClock } from "./clock";
import { newStacked, stackedOutcome, stackedRounds } from "./stacked";

/**
 * #85 P15: a test-only 2-round Stacked game (tests written from docs/specs/85-two-speed-ci.md before the code). A fast
 * test room can ask for it; 2 is the only other count; anything else (and every real room) plays 10.
 */
const round = (host: number, guest: number) => ({ totals: { host, guest } });

describe("#85 P15: the round count a test room may ask for", () => {
  it("positive: 2 is taken", () => {
    expect(allowedStackedRounds(2)).toBe(2);
  });

  it.each([0, 1, 3, 10, 11, -2, 2.5, "2", NaN, Infinity, null, undefined, {}, [2]])(
    "boundary: anything else (%j) is not: the game is 10 rounds",
    (asked) => {
      expect(allowedStackedRounds(asked)).toBeUndefined();
    },
  );

  it("a clock from the room keeps a 2-round game only with the fast clock, and only 2", () => {
    expect(checkedClock({ speed: 4, origin: 1000, stackedRounds: 2 })).toEqual({
      speed: 4,
      origin: 1000,
      stackedRounds: 2,
    });
    expect(checkedClock({ speed: 4, origin: 1000, stackedRounds: 3 })).toEqual({
      speed: 4,
      origin: 1000,
    });
    expect(checkedClock({ speed: 4, origin: 1000, stackedRounds: "2" })).toEqual({
      speed: 4,
      origin: 1000,
    });
    // Real speed: no test room, so no short game either.
    expect(checkedClock({ speed: 1, origin: 1000, stackedRounds: 2 })).toEqual({
      speed: 1,
      origin: 0,
    });
  });
});

describe("#85 P15: a game's length", () => {
  it("a game is 10 rounds unless the room says 2; a build that doesn't follow test rooms always shows 10", () => {
    const real = newStacked();
    const short = { ...newStacked(), length: 2 as const };
    expect(stackedRounds(real, true)).toBe(10);
    expect(stackedRounds(short, true)).toBe(2);
    expect(stackedRounds(short, false)).toBe(10);
    expect(stackedRounds({ ...newStacked(), length: 3 } as never, true)).toBe(10);
  });

  it("who won comes after the game's last round: 10, or 2 in a short game", () => {
    const two = [round(1000, 2000), round(1000, 2000)];
    expect(stackedOutcome(two)).toBeNull();
    expect(stackedOutcome(two, 2)).toBe("host");
    expect(stackedOutcome(two.slice(0, 1), 2)).toBeNull();
    expect(stackedOutcome(Array.from({ length: 10 }, () => round(3000, 2000)))).toBe("guest");
  });
});
