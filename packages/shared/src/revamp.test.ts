import { describe, expect, it } from "vitest";
import { BoothStateSchema, DEFAULT_BOOTH } from "./booth";
import { LIMITS } from "./limits";
import { ROLL_MS, activityAvailable, activityRules, rollActivity } from "./lobby";
import { parseClientMessage } from "./messages";

/** #30 the new look: the room's new messages (tests written from docs/specs/30-ui-revamp.md before the code). */
const msg = (m: unknown) => parseClientMessage(JSON.stringify(m));

describe("#30 P11: your local time, as a UTC offset in minutes", () => {
  it("whole minutes from -720 (UTC-12) to +840 (UTC+14), or null (hidden)", () => {
    for (const offset of [-720, -210, 0, 330, 540, 840, null]) {
      expect(msg({ type: "set-time", offset }), String(offset)).not.toBeNull();
    }
  });

  it("attack: outside the range, not whole minutes, or not a number: not a message", () => {
    for (const offset of [-721, 841, 30.5, "540", "Asia/Seoul", undefined, 1e9]) {
      expect(msg({ type: "set-time", offset }), String(offset)).toBeNull();
    }
  });

  it("the hello can carry it too (sent when you join)", () => {
    expect(msg({ type: "hello", name: "Alex", offset: 540 })).toMatchObject({ offset: 540 });
    expect(msg({ type: "hello", name: "Alex", offset: null })).not.toBeNull();
    expect(msg({ type: "hello", name: "Alex", offset: 900 })).toBeNull();
  });

  it("the room keeps one per seat, none to start with", () => {
    expect(DEFAULT_BOOTH.times).toEqual({ host: null, guest: null });
  });

  it("cost: at most one change per 250 ms (like your colour)", () => {
    expect(LIMITS.timeChangeGapMs).toBe(250);
  });
});

describe("#30 P15: each of you picks", () => {
  it("each seat has its own pick, both the Photobooth to start", () => {
    expect(DEFAULT_BOOTH.picks).toEqual({ host: "photobooth", guest: "photobooth" });
  });

  it("an older saved room without picks still loads (both on the Photobooth)", () => {
    const old: Record<string, unknown> = { ...DEFAULT_BOOTH };
    delete old.picks;
    delete old.times;
    delete old.roll;
    const parsed = BoothStateSchema.parse(old);
    expect(parsed.picks).toEqual({ host: "photobooth", guest: "photobooth" });
    expect(parsed.times).toEqual({ host: null, guest: null });
    expect(parsed.roll).toBeNull();
  });

  it("cost: at most one pick change per 250 ms, each person's own", () => {
    expect(LIMITS.pickChangeGapMs).toBe(250);
  });
});

describe("#30 P17: Random", () => {
  const seq = (...xs: number[]) => {
    let i = 0;
    return () => xs[i++ % xs.length]!;
  };

  it("a roll message has nothing else in it but the open tab (the room chooses, not the browser; changed by #67 P4)", () => {
    expect(msg({ type: "roll" })).not.toBeNull();
    expect(msg({ type: "roll", activity: "draw" })).toEqual({ type: "roll", tab: "all" });
  });

  it("lands only on an available activity", () => {
    const available = ["photobooth", "draw", "word-chain"] as const;
    for (const r of [0, 0.2, 0.49, 0.5, 0.75, 0.999]) {
      expect(available).toContain(rollActivity([...available], "colour-match", seq(r)));
    }
  });

  it("not the one you're both on, when there's another", () => {
    for (const r of [0, 0.3, 0.6, 0.999]) {
      expect(rollActivity(["photobooth", "draw", "word-chain"], "draw", seq(r))).not.toBe("draw");
    }
  });

  it("every other available one can come up", () => {
    const seen = new Set(
      [0, 0.25, 0.5, 0.75, 0.99].map((r) =>
        rollActivity(["photobooth", "draw", "word-chain"], "photobooth", seq(r)),
      ),
    );
    expect([...seen].sort()).toEqual(["draw", "word-chain"]);
  });

  it("boundary: exactly 2 available: always the other one", () => {
    for (const r of [0, 0.5, 0.999]) {
      expect(rollActivity(["photobooth", "draw"], "photobooth", seq(r))).toBe("draw");
    }
  });

  it("boundary: 1 available (today): no roll", () => {
    expect(rollActivity(["photobooth"], "photobooth", seq(0.5))).toBeNull();
    expect(rollActivity([], "photobooth", seq(0.5))).toBeNull();
  });

  it("the roll plays for about 2.5 s; one per room every 3 s", () => {
    expect(ROLL_MS).toBe(2500);
    expect(LIMITS.rollGapMs).toBe(3000);
  });

  it("the room has no roll to start with", () => {
    expect(DEFAULT_BOOTH.roll).toBeNull();
  });
});

describe("#30 P17: what's available (Random's choices; today only the Photobooth)", () => {
  it("the Photobooth, Colour Match, Suit Yourself, Dialed In, Stacked and Doodle can be started today (changed by #58, #62, #66, #73, #83)", () => {
    expect(activityRules.availableIds()).toEqual([
      "photobooth",
      "colour-match",
      "suit-yourself",
      "dialed-in",
      "stacked",
      "draw",
    ]);
    expect(activityAvailable("photobooth")).toBe(true);
    expect(activityAvailable("colour-match")).toBe(true);
    expect(activityAvailable("suit-yourself")).toBe(true);
    expect(activityAvailable("dialed-in")).toBe(true);
    expect(activityAvailable("stacked")).toBe(true);
    expect(activityAvailable("draw")).toBe(true);
    expect(activityAvailable("word-chain")).toBe(false);
  });
});
