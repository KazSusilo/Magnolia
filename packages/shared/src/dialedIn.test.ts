import { describe, expect, it } from "vitest";
import {
  BoothStateSchema,
  ClientMessageSchema,
  DEFAULT_BOOTH,
  DEFAULT_DIALED_SETTINGS,
  DialedSettingsSchema,
  ROOM_ACTIVITIES,
  activityAvailable,
  centsOff,
  dialedInFor,
  dialedMaxRounds,
  dialedOutcome,
  dialedPhase,
  newDialedIn,
  pitchPoint,
  pitchScore,
  randomNote,
  rollableActivities,
} from "./index";

/**
 * #63 Dialed In: the shared rules (tests written from docs/specs/63-dialed-in.md before the code). The numbers are
 * the spec's own: 1/3/5 s, 10/20/30 s or no limit, first to 3 or 5; 150-1,200 Hz; notes 166-1,082 Hz; 100 within
 * 10 cents, 0 at 1,200; 3 s of 3-2-1; at most 5 or 9 rounds.
 */

const up = (hz: number, cents: number) => hz * Math.pow(2, cents / 1200);

describe("#63 P1: the settings", () => {
  it("allows exactly hear 1/3/5 s, answer 10/20/30 s or no limit, first to 3 or 5", () => {
    for (const hear of [1, 3, 5])
      for (const answer of [10, 20, 30, null])
        for (const firstTo of [3, 5])
          expect(DialedSettingsSchema.safeParse({ hear, answer, firstTo }).success).toBe(true);
  });
  it.each([
    { hear: 2, answer: 20, firstTo: 3 },
    { hear: 0, answer: 20, firstTo: 3 },
    { hear: 3, answer: 15, firstTo: 3 },
    { hear: 3, answer: 0, firstTo: 3 },
    { hear: 3, answer: 20, firstTo: 4 },
    { hear: 3, answer: 20, firstTo: 7 },
    { hear: 3, answer: 20, firstTo: 1 },
    { hear: "3", answer: 20, firstTo: 3 },
    { hear: 3, firstTo: 3 },
    { hear: 3.5, answer: 20, firstTo: 3 },
  ])("refuses anything else: %j", (s) => {
    expect(DialedSettingsSchema.safeParse(s).success).toBe(false);
  });
  it("defaults to 3 s, 20 s, first to 3", () => {
    expect(DEFAULT_DIALED_SETTINGS).toEqual({ hear: 3, answer: 20, firstTo: 3 });
  });
  it("a new match: the settings screen, the defaults picked for both, no rounds", () => {
    const m = newDialedIn();
    expect(m.screen).toBe("settings");
    expect(m.picks).toEqual({
      host: { hear: 3, answer: 20, firstTo: 3 },
      guest: { hear: 3, answer: 20, firstTo: 3 },
    });
    expect(m.round).toBeNull();
    expect(m.rounds).toEqual([]);
  });
  it("Again keeps the last settings for both", () => {
    const s = { hear: 1, answer: null, firstTo: 5 } as const;
    expect(newDialedIn(s).picks).toEqual({ host: s, guest: s });
  });
});

describe("#63 P2: the note", () => {
  it("is between 166 and 1,082 Hz (the middle 90% of 150-1,200 on the ear's scale)", () => {
    expect(randomNote(() => 0)).toBeCloseTo(166.4, 0);
    expect(randomNote(() => 0.999999)).toBeCloseTo(1081.5, 0);
    for (let i = 0; i < 2000; i++) {
      const n = randomNote(Math.random);
      expect(n).toBeGreaterThanOrEqual(166);
      expect(n).toBeLessThanOrEqual(1082);
    }
  });
  it("is spread evenly to the ear: the middle of the range is 150 × 8^0.5 (about 424 Hz), not 675", () => {
    expect(randomNote(() => 0.5)).toBeCloseTo(424.3, 0);
    // Half of many notes fall below 424 Hz.
    let below = 0;
    for (let i = 0; i < 4000; i++) if (randomNote(Math.random) < 424.26) below++;
    expect(below / 4000).toBeGreaterThan(0.45);
    expect(below / 4000).toBeLessThan(0.55);
  });
  it("its moments, on the room's clock: 3 s of 3-2-1, then the note for `hear`, then matching for `answer`", () => {
    const s = { hear: 3, answer: 20, firstTo: 3 } as const;
    const r = { startedAt: 10_000, pausedAt: null };
    expect(dialedPhase(r, s, 10_000)).toEqual({ phase: "ready", endsAt: 13_000 });
    expect(dialedPhase(r, s, 12_999)).toEqual({ phase: "ready", endsAt: 13_000 });
    expect(dialedPhase(r, s, 13_000)).toEqual({ phase: "listen", endsAt: 16_000 });
    expect(dialedPhase(r, s, 15_999)).toEqual({ phase: "listen", endsAt: 16_000 });
    expect(dialedPhase(r, s, 16_000)).toEqual({ phase: "match", endsAt: 36_000 });
    expect(dialedPhase(r, { ...s, answer: null }, 99_000)).toEqual({
      phase: "match",
      endsAt: null,
    });
    expect(dialedPhase(r, { ...s, hear: 1 }, 14_000)).toEqual({ phase: "match", endsAt: 34_000 });
  });
  it("stands still while someone is away (P8)", () => {
    const s = { hear: 5, answer: 10, firstTo: 3 } as const;
    expect(dialedPhase({ startedAt: 0, pausedAt: 4_000 }, s, 999_999)).toEqual({
      phase: "listen",
      endsAt: 8_000,
    });
  });
});

describe("#63 P4: scoring", () => {
  it("cents: 100 a semitone, 1,200 an octave, + is high", () => {
    expect(centsOff(880, 440)).toBeCloseTo(1200, 6);
    expect(centsOff(220, 440)).toBeCloseTo(-1200, 6);
    expect(centsOff(up(440, 100), 440)).toBeCloseTo(100, 6);
  });
  it("within 10 cents scores 100 (both directions), exactly at 10 too", () => {
    expect(pitchScore(440, 440)).toBe(100);
    expect(pitchScore(440, up(440, 9.9))).toBe(100);
    expect(pitchScore(440, up(440, -9.9))).toBe(100);
    expect(pitchScore(440, up(440, 10))).toBe(100);
    expect(pitchScore(440, up(440, -10))).toBe(100);
  });
  it("just beyond 10 cents is below 100 once it shows at one decimal (99.9 from about 10.6 cents)", () => {
    // 10.2 cents: 99.98…, which is 100.0 at one decimal (the mockup's rounding).
    expect(pitchScore(440, up(440, 10.2))).toBe(100);
    expect(pitchScore(440, up(440, 10.7))).toBe(99.9);
    expect(pitchScore(440, up(440, -10.7))).toBe(99.9);
  });
  it("then a straight line to 0 at an octave: 100 × (1 − (cents − 10) ÷ 1,190), one decimal", () => {
    // A semitone: 100 × (1 − 90/1190) = 92.44…
    expect(pitchScore(440, up(440, 100))).toBe(92.4);
    expect(pitchScore(440, up(440, -100))).toBe(92.4);
    // A few semitones (300 cents): 75.63…
    expect(pitchScore(440, up(440, 300))).toBe(75.6);
    // Half an octave (600 cents): 50.42…
    expect(pitchScore(440, up(440, 600))).toBe(50.4);
    expect(pitchScore(440, up(440, -600))).toBe(50.4);
    // 1,000 cents: 16.81…
    expect(pitchScore(440, up(440, 1000))).toBe(16.8);
  });
  it("an octave off, or more, is 0 (never below)", () => {
    expect(pitchScore(440, 880)).toBe(0);
    expect(pitchScore(440, 220)).toBe(0);
    expect(pitchScore(166.4, 1200)).toBe(0);
    expect(pitchScore(1081.5, 150)).toBe(0);
  });
  it("one decimal, 0 to 100, everywhere on the dial", () => {
    for (let i = 0; i < 2000; i++) {
      const s = pitchScore(randomNote(Math.random), 150 + Math.random() * 1050);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(100);
      expect(Math.round(s * 10) / 10).toBe(s);
    }
  });
  it("no answer scores 0", () => {
    expect(pitchScore(440, null)).toBe(0);
  });
});

describe("#63 P5: who gets the point", () => {
  const t = 440;
  it("the higher score", () => {
    expect(pitchPoint(t, { host: up(t, 50), guest: up(t, 300) })).toBe("host");
    expect(pitchPoint(t, { host: up(t, -400), guest: up(t, 120) })).toBe("guest");
  });
  it("two 100s: whoever was really closer (the owner, round 14)", () => {
    expect(pitchPoint(t, { host: up(t, 2), guest: up(t, -8) })).toBe("host");
    expect(pitchPoint(t, { host: up(t, 9), guest: up(t, -3) })).toBe("guest");
  });
  it("equal scores to one decimal: the closer in cents (to one decimal) gets it", () => {
    // 200.00 and 200.03 cents both score 84.0; 200.0 is closer.
    expect(pitchScore(t, up(t, 200))).toBe(pitchScore(t, up(t, -200.03)));
    expect(pitchPoint(t, { host: up(t, -200.3), guest: up(t, 200) })).toBe("guest");
  });
  it("exactly as close (to a tenth of a cent): a point each, above or below", () => {
    expect(pitchPoint(t, { host: up(t, 5), guest: up(t, -5) })).toBe("both");
    expect(pitchPoint(t, { host: up(t, 300), guest: up(t, -300) })).toBe("both");
    expect(pitchPoint(t, { host: t, guest: t })).toBe("both");
  });
  it("both 0 (two complete misses): nobody", () => {
    expect(pitchPoint(t, { host: 880, guest: 220 })).toBe("none");
    expect(pitchPoint(t, { host: 1200, guest: 150 })).toBe("none");
  });
  it("no answer: the other gets it if they scored; nobody answered: nobody", () => {
    expect(pitchPoint(t, { host: null, guest: up(t, 700) })).toBe("guest");
    expect(pitchPoint(t, { host: up(t, 30), guest: null })).toBe("host");
    expect(pitchPoint(t, { host: null, guest: null })).toBe("none");
    // An answer an octave off (0) against no answer (0): nobody.
    expect(pitchPoint(t, { host: 880, guest: null })).toBe("none");
  });
});

describe("#63 P6: rounds and the end", () => {
  it("first to 3 or 5", () => {
    expect(dialedOutcome(["host", "host"], 3)).toBeNull();
    expect(dialedOutcome(["host", "guest", "host", "host"], 3)).toBe("host");
    expect(dialedOutcome(["guest", "guest", "guest"], 3)).toBe("guest");
    expect(dialedOutcome(["guest", "guest", "guest"], 5)).toBeNull();
    expect(dialedOutcome(["guest", "guest", "guest", "host", "guest", "guest"], 5)).toBe("guest");
  });
  it("both getting there on the same round (a point each): a draw", () => {
    expect(dialedOutcome(["host", "guest", "host", "guest", "both"], 3)).toBe("draw");
    expect(dialedOutcome(["both", "both", "both"], 3)).toBe("draw");
  });
  it("at most 5 rounds (first to 3) or 9 (first to 5)", () => {
    expect(dialedMaxRounds(3)).toBe(5);
    expect(dialedMaxRounds(5)).toBe(9);
  });
  it("after the last round: more points wins, the same is a draw", () => {
    expect(dialedOutcome(["none", "none", "none", "none"], 3)).toBeNull();
    expect(dialedOutcome(["none", "none", "none", "none", "none"], 3)).toBe("draw");
    expect(dialedOutcome(["host", "none", "none", "none", "none"], 3)).toBe("host");
    expect(dialedOutcome(["host", "guest", "guest", "none", "none"], 3)).toBe("guest");
    const eight = ["host", "guest", "none", "none", "none", "none", "none", "none"] as const;
    expect(dialedOutcome([...eight], 5)).toBeNull();
    expect(dialedOutcome([...eight, "none"], 5)).toBe("draw");
    expect(dialedOutcome([...eight, "host"], 5)).toBe("host");
  });
});

describe("#63 P3: guesses stay hidden", () => {
  it("you're told your own guess, never your partner's, until the round is scored", () => {
    const m = {
      ...newDialedIn(),
      screen: "round" as const,
      round: {
        startedAt: 0,
        pausedAt: null,
        target: 440,
        locked: { host: true, guest: true },
        guesses: { host: 300, guest: 500 },
      },
    };
    expect(dialedInFor(m, "host").round!.guesses).toEqual({ host: 300, guest: null });
    expect(dialedInFor(m, "guest").round!.guesses).toEqual({ host: null, guest: 500 });
    expect(dialedInFor(m, "guest").round!.locked).toEqual({ host: true, guest: true });
  });
});

describe("#63: the messages", () => {
  it("settings: only the listed values", () => {
    expect(
      ClientMessageSchema.safeParse({
        type: "set-dialed-settings",
        hear: 5,
        answer: null,
        firstTo: 5,
      }).success,
    ).toBe(true);
    expect(
      ClientMessageSchema.safeParse({
        type: "set-dialed-settings",
        hear: 4,
        answer: null,
        firstTo: 5,
      }).success,
    ).toBe(false);
  });
  it.each([150, 1200, 440, 333.33, null])("a lock-in of %s Hz is allowed", (guess) => {
    expect(ClientMessageSchema.safeParse({ type: "dialed-lock", round: 0, guess }).success).toBe(
      true,
    );
  });
  it.each([149.99, 1200.01, 0, -440, Number.NaN, Infinity, "440", undefined])(
    "attack: a lock-in of %s is refused",
    (guess) => {
      expect(ClientMessageSchema.safeParse({ type: "dialed-lock", round: 0, guess }).success).toBe(
        false,
      );
    },
  );
  it("attack: a lock-in for a round past the longest match (9) is refused", () => {
    expect(
      ClientMessageSchema.safeParse({ type: "dialed-lock", round: 8, guess: 440 }).success,
    ).toBe(true);
    expect(
      ClientMessageSchema.safeParse({ type: "dialed-lock", round: 9, guess: 440 }).success,
    ).toBe(false);
    expect(
      ClientMessageSchema.safeParse({ type: "dialed-lock", round: -1, guess: 440 }).success,
    ).toBe(false);
  });
  it("Ready on the settings screen names the settings you saw", () => {
    expect(
      ClientMessageSchema.safeParse({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        dialedIn: { hear: 3, answer: 20, firstTo: 3 },
      }),
    ).toMatchObject({ success: true, data: { dialedIn: { hear: 3, answer: 20, firstTo: 3 } } });
    // (A Next round in a first to 5 can be for round 8: the 8th reveal's.)
    expect(
      ClientMessageSchema.safeParse({ type: "set-ready", ready: true, layout: "4-cut", round: 7 })
        .success,
    ).toBe(true);
  });
});

describe("#63: in the booth and the lobby", () => {
  it("a booth has no Dialed In state unless you're in it, and older saved booths still read", () => {
    expect((DEFAULT_BOOTH as unknown as { dialedIn: unknown }).dialedIn).toBeNull();
    const old = { ...DEFAULT_BOOTH } as Record<string, unknown>;
    delete old.dialedIn;
    expect(BoothStateSchema.safeParse(old).success).toBe(true);
    expect(
      BoothStateSchema.safeParse({ ...DEFAULT_BOOTH, step: "dialed-in", dialedIn: newDialedIn() })
        .success,
    ).toBe(true);
  });
  it("Coming soon until part 3: listed after Suit Yourself, not startable, and not on Random", () => {
    const ids = ROOM_ACTIVITIES.map((a) => a.id) as string[];
    expect(ids.indexOf("dialed-in")).toBe(ids.indexOf("suit-yourself") + 1);
    expect(activityAvailable("dialed-in" as never)).toBe(false);
    expect(rollableActivities()).not.toContain("dialed-in");
  });
  it("switched on early (the preview switch): startable and on Random", () => {
    expect(activityAvailable("dialed-in" as never, ["dialed-in" as never])).toBe(true);
    expect(rollableActivities(["dialed-in" as never])).toContain("dialed-in");
  });
});
