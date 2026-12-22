import { describe, expect, it } from "vitest";
import { DoodleMeter } from "./index";

/**
 * #80 P12: limits on the channel, both ways (tests written from docs/specs/80-doodle.md before the code). Live: 20
 * messages and 120 points a second; 20 finished actions a second; a catch-up 1 per connection and 4 an hour;
 * requests 1 a second. Exactly at a limit is fine, one over is held back (yours) or counted (theirs), past twice it
 * is cut off for the rest of the connection; after the window it's fine again.
 */

function meter() {
  let t = 1_000_000;
  const m = new DoodleMeter({ now: () => t });
  return {
    m,
    at: (ms: number) => {
      t = 1_000_000 + ms;
    },
  };
}

/** n arrivals of one kind, returning the last answer. */
function arrive(m: DoodleMeter, kind: Parameters<DoodleMeter["arrived"]>[0], times: number, n = 1) {
  let last = "";
  for (let i = 0; i < times; i++) last = m.arrived(kind, n);
  return last;
}

describe("#80 P12: what arrives from your partner", () => {
  it.each([
    ["live", 20],
    ["action", 20],
    ["request", 1],
  ] as const)(
    "%s: %i a second is fine, one over is counted, past twice is cut off",
    (kind, limit) => {
      const { m } = meter();
      expect(arrive(m, kind, limit)).toBe("ok");
      expect(m.arrived(kind)).toBe("over");
      expect(arrive(m, kind, limit - 1)).toBe(limit === 1 ? "" : "over"); // now exactly 2×
      expect(m.isCut()).toBe(false);
      expect(m.arrived(kind)).toBe("cut");
      expect(m.isCut()).toBe(true);
    },
  );

  it("live: 20 messages at 0 ms; the 21st at 999 ms is over; at 1,000 ms it's fine again", () => {
    const { m, at } = meter();
    expect(arrive(m, "live", 20)).toBe("ok");
    at(999);
    expect(m.arrived("live")).toBe("over");
    at(1000);
    // The 20 from 0 ms have left the window; the one at 999 ms is still in it.
    expect(arrive(m, "live", 19)).toBe("ok");
    expect(m.arrived("live")).toBe("over");
  });

  it("points: 120 a second is fine, 121 is over, 241 is cut off", () => {
    const { m } = meter();
    expect(m.arrived("points", 120)).toBe("ok");
    expect(m.arrived("points", 1)).toBe("over");
    expect(m.arrived("points", 119)).toBe("over"); // 240: exactly 2×
    expect(m.arrived("points", 1)).toBe("cut");
  });

  it("points: after the window, 120 more are fine", () => {
    const { m, at } = meter();
    expect(m.arrived("points", 120)).toBe("ok");
    at(1000);
    expect(m.arrived("points", 120)).toBe("ok");
    expect(m.arrived("points", 1)).toBe("over");
  });

  it("catch-ups: 1 per connection; a 2nd is over, a 3rd is cut off", () => {
    const { m } = meter();
    m.opened();
    expect(m.arrived("catchUp")).toBe("ok");
    expect(m.arrived("catchUp")).toBe("over");
    expect(m.arrived("catchUp")).toBe("cut");
  });

  it("catch-ups: 4 an hour across connections; the 5th is over, the 9th is cut off, an hour later fine", () => {
    const { m, at } = meter();
    for (let i = 0; i < 4; i++) {
      at(i * 60_000);
      m.opened();
      expect(m.arrived("catchUp")).toBe("ok");
    }
    for (let i = 4; i < 8; i++) {
      at(i * 60_000);
      m.opened();
      expect(m.arrived("catchUp")).toBe("over");
    }
    at(8 * 60_000);
    m.opened();
    expect(m.arrived("catchUp")).toBe("cut");
    // An hour after the first ones, they've left the window (the 9 between 0 and 8 minutes go one by one).
    at(8 * 60_000 + 3_600_000);
    m.opened();
    expect(m.arrived("catchUp")).toBe("ok");
  });

  it("once cut off, everything from that partner is cut until the next connection", () => {
    const { m, at } = meter();
    arrive(m, "live", 41);
    expect(m.isCut()).toBe(true);
    at(60_000);
    expect(m.arrived("action")).toBe("cut");
    expect(m.arrived("live")).toBe("cut");
    m.opened();
    expect(m.isCut()).toBe(false);
    expect(m.arrived("live")).toBe("ok");
  });

  it("boundary: one over stays 'over' (not cut) right up to exactly 2×", () => {
    const { m } = meter();
    const answers = Array.from({ length: 40 }, () => m.arrived("action"));
    expect(answers.slice(0, 20).every((a) => a === "ok")).toBe(true);
    expect(answers.slice(20).every((a) => a === "over")).toBe(true);
  });
});

describe("#80 P12: what you send (held back, never cut)", () => {
  it.each([
    ["live", 20],
    ["action", 20],
    ["request", 1],
  ] as const)("%s: %i a second may go; the next waits; after the window it may", (kind, limit) => {
    const { m, at } = meter();
    for (let i = 0; i < limit; i++) expect(m.canSend(kind)).toBe(true);
    expect(m.canSend(kind)).toBe(false);
    // A refused one isn't counted: still refused at 999 ms, fine at 1,000 ms.
    at(999);
    expect(m.canSend(kind)).toBe(false);
    at(1000);
    expect(m.canSend(kind)).toBe(true);
  });

  it("points: 120 a second; a batch that would go over waits", () => {
    const { m, at } = meter();
    expect(m.canSend("points", 100)).toBe(true);
    expect(m.canSend("points", 21)).toBe(false);
    expect(m.canSend("points", 20)).toBe(true);
    expect(m.canSend("points", 1)).toBe(false);
    at(1000);
    expect(m.canSend("points", 120)).toBe(true);
  });

  it("catch-ups: 1 per connection, 4 an hour", () => {
    const { m, at } = meter();
    m.opened();
    expect(m.canSend("catchUp")).toBe(true);
    expect(m.canSend("catchUp")).toBe(false);
    for (let i = 1; i < 4; i++) {
      at(i * 1000);
      m.opened();
      expect(m.canSend("catchUp")).toBe(true);
    }
    at(5000);
    m.opened();
    expect(m.canSend("catchUp")).toBe(false);
    at(3_600_000);
    m.opened();
    expect(m.canSend("catchUp")).toBe(true);
  });

  it("your own sending and your partner's arrivals are counted apart", () => {
    const { m } = meter();
    for (let i = 0; i < 20; i++) m.canSend("live");
    expect(m.arrived("live")).toBe("ok");
    expect(m.canSend("live")).toBe(false);
  });

  it("negative: a nonsense count is never allowed to send", () => {
    const { m } = meter();
    expect(m.canSend("points", -5)).toBe(false);
    expect(m.canSend("points", Number.NaN)).toBe(false);
  });
});

describe("#80 review: the points in finished actions are metered too", () => {
  it("20,000 points in 10 s is fine, one over is counted, past 40,000 is cut off", () => {
    const { m } = meter();
    expect(arrive(m, "actionPoints", 4, 5000)).toBe("ok");
    expect(m.arrived("actionPoints", 1)).toBe("over");
    expect(m.arrived("actionPoints", 19_999)).toBe("over"); // exactly 2×
    expect(m.isCut()).toBe(false);
    expect(m.arrived("actionPoints", 1)).toBe("cut");
  });

  it("after its 10 s window it's fine again", () => {
    const { m, at } = meter();
    expect(arrive(m, "actionPoints", 6, 5000)).toBe("over");
    at(9_999);
    expect(m.arrived("actionPoints", 5000)).toBe("over");
    at(20_000);
    expect(m.arrived("actionPoints", 20_000)).toBe("ok");
  });

  it("sending: 20,000 points in 10 s, then held back", () => {
    const { m, at } = meter();
    expect(m.canSend("actionPoints", 20_000)).toBe(true);
    expect(m.canSend("actionPoints", 1)).toBe(false);
    at(10_000);
    expect(m.canSend("actionPoints", 5000)).toBe(true);
  });

  it("canSendAll: all or nothing (a held-back action doesn't use up its points)", () => {
    const { m } = meter();
    for (let i = 0; i < 20; i++) expect(m.canSendAll([["action", 1]])).toBe(true);
    expect(
      m.canSendAll([
        ["actionPoints", 5000],
        ["action", 1],
      ]),
    ).toBe(false);
    // Its points weren't counted: 20,000 still go once an action may.
    expect(m.canSend("actionPoints", 20_000)).toBe(true);
    expect(m.canSendAll([["points", -1]])).toBe(false);
  });
});
