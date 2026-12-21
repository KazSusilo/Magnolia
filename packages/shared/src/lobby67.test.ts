import { describe, expect, it } from "vitest";
import { BoothStateSchema, DEFAULT_BOOTH } from "./booth";
import { LIMITS } from "./limits";
import { ROOM_ACTIVITIES, rollActivity } from "./lobby";
import { parseClientMessage } from "./messages";

/**
 * #67 the lobby: Versus and Co-op, Random in the open tab (tests written from docs/specs/67-lobby-versus-coop.md
 * before the code). The spec's numbers, never the code's constants.
 */
const msg = (m: unknown) => parseClientMessage(JSON.stringify(m));
/** Each roll's random number, in turn. */
const seq =
  (...xs: number[]) =>
  () =>
    xs.shift() ?? 0;
const LIVE = ["photobooth", "colour-match", "suit-yourself", "dialed-in"] as const;
const SAMPLES = [0, 0.1, 0.34, 0.5, 0.67, 0.9, 0.999];

describe("P5: the room's list gains each activity's group", () => {
  it("Versus (play): Colour Match, Suit Yourself, Dialed In, Stacked; Co-op (make): Photobooth, Doodle (draw)", () => {
    const group = Object.fromEntries(
      ROOM_ACTIVITIES.map((a) => [a.id, (a as { group?: string }).group]),
    );
    expect(group).toMatchObject({
      photobooth: "make",
      "colour-match": "play",
      "suit-yourself": "play",
      "dialed-in": "play",
      stacked: "play",
      draw: "make",
    });
  });

  it("every activity has one of the three groups", () => {
    for (const a of ROOM_ACTIVITIES)
      expect(["make", "play", "time"], a.id).toContain((a as { group?: string }).group);
  });
});

describe("P4: Random picks within the open tab", () => {
  it("Versus: always one of Colour Match, Suit Yourself, Dialed In, never the one you're on", () => {
    for (const r of SAMPLES) {
      const got = rollActivity([...LIVE], "colour-match", seq(r), "play");
      expect(["suit-yourself", "dialed-in"], String(r)).toContain(got);
    }
  });

  it("Versus from a Co-op pick: any of the three Versus ones (all three can come up)", () => {
    const seen = new Set(SAMPLES.map((r) => rollActivity([...LIVE], "photobooth", seq(r), "play")));
    expect([...seen].sort()).toEqual(["colour-match", "dialed-in", "suit-yourself"]);
  });

  it("boundary: one available in the tab (Co-op: Photobooth): it lands on it, even when you're both on it", () => {
    for (const r of SAMPLES) {
      expect(rollActivity([...LIVE], "photobooth", seq(r), "make")).toBe("photobooth");
      expect(rollActivity([...LIVE], "dialed-in", seq(r), "make")).toBe("photobooth");
    }
  });

  it("boundary: none available in the tab: nothing (null)", () => {
    expect(rollActivity(["colour-match", "suit-yourself"], "colour-match", seq(0.5), "make")).toBe(
      null,
    );
    // Spend time: nothing in it at all.
    expect(rollActivity([...LIVE], "photobooth", seq(0.5), "time")).toBeNull();
  });

  it("All: from all of them, as today (not the current one)", () => {
    const seen = new Set(SAMPLES.map((r) => rollActivity([...LIVE], "photobooth", seq(r), "all")));
    expect([...seen].sort()).toEqual(["colour-match", "dialed-in", "suit-yourself"]);
    // (No tab said: All.)
    for (const r of SAMPLES)
      expect(rollActivity([...LIVE], "photobooth", seq(r))).not.toBe("photobooth");
  });

  it("boundary: fewer than 2 available overall: nothing, in any tab (#30 P17: Random isn't shown)", () => {
    for (const tab of ["all", "make", "play"] as const)
      expect(rollActivity(["photobooth"], "photobooth", seq(0.5), tab), tab).toBeNull();
  });
});

describe("P4: the roll message says the open tab", () => {
  it("All or a group's name", () => {
    for (const tab of ["all", "make", "play", "time"])
      expect(msg({ type: "roll", tab }), tab).toMatchObject({ type: "roll", tab });
  });

  it("attack: a tab that isn't one of the groups (or its shown name, or not a string): not a message", () => {
    for (const tab of [
      "Versus",
      "Co-op",
      "ALL",
      "",
      "photobooth",
      1,
      null,
      { all: 1 },
      "x".repeat(5000),
    ])
      expect(msg({ type: "roll", tab }), String(tab)).toBeNull();
  });

  it("no tab (an older page): All", () => {
    expect(msg({ type: "roll" })).toMatchObject({ type: "roll", tab: "all" });
  });

  it("the room's roll keeps the tab, so both screens go to it; an older saved roll is All's", () => {
    const b = BoothStateSchema.parse({
      ...DEFAULT_BOOTH,
      roll: { activity: "photobooth", at: 1, tab: "make" },
    });
    expect(b.roll).toEqual({ activity: "photobooth", at: 1, tab: "make" });
    const old = BoothStateSchema.parse({
      ...DEFAULT_BOOTH,
      roll: { activity: "photobooth", at: 1 },
    });
    expect(old.roll).toEqual({ activity: "photobooth", at: 1, tab: "all" });
    expect(() =>
      BoothStateSchema.parse({
        ...DEFAULT_BOOTH,
        roll: { activity: "photobooth", at: 1, tab: "x" },
      }),
    ).toThrow();
  });

  it("cost: still one roll per room every 3 s", () => {
    expect(LIMITS.rollGapMs).toBe(3000);
  });
});
