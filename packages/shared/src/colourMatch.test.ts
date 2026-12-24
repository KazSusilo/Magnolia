import { describe, expect, it } from "vitest";
import {
  ClientMessageSchema,
  activityAvailable,
  largeTextShade,
  previewActivities,
  ColourSettingsSchema,
  DEFAULT_COLOUR_SETTINGS,
  HsbSchema,
  ciede2000,
  colourMatchFor,
  colourScore,
  newColourMatch,
  hex,
  hsbToRgb,
  matchOutcome,
  matchTotals,
  pointsToWin,
  randomColour,
  rgbToLab,
  roundPoint,
  roundPhase,
} from "./index";

/** #55 Colour Match: the shared rules (tests written from docs/specs/55-colour-match.md before the code). */

describe("#55 P1: the settings", () => {
  it("allows exactly see 1/3/5 s, answer 10/20/30 s or no limit, best of 3/5/7", () => {
    for (const see of [1, 3, 5])
      for (const answer of [10, 20, 30, null])
        for (const bestOf of [3, 5, 7])
          expect(ColourSettingsSchema.safeParse({ see, answer, bestOf }).success).toBe(true);
  });
  it.each([
    { see: 2, answer: null, bestOf: 3 },
    { see: 0, answer: null, bestOf: 3 },
    { see: 5, answer: 15, bestOf: 3 },
    { see: 5, answer: 0, bestOf: 3 },
    { see: 5, answer: null, bestOf: 4 },
    { see: 5, answer: null, bestOf: 1 },
    { see: 5, answer: null, bestOf: 9 },
    { see: "5", answer: null, bestOf: 3 },
    { see: 5, bestOf: 3 },
    { see: 5.5, answer: null, bestOf: 3 },
  ])("refuses anything else: %j", (s) => {
    expect(ColourSettingsSchema.safeParse(s).success).toBe(false);
  });
  it("defaults to 5 s, no limit, best of 5 (#59 P11)", () => {
    // #59 P11: best of 5 by default (was best of 3).
    expect(DEFAULT_COLOUR_SETTINGS).toEqual({ see: 5, answer: null, bestOf: 5 });
  });
});

describe("#55 P2: the colour", () => {
  it("is hue 0-359, saturation 30-100, brightness 30-100, whole numbers", () => {
    expect(randomColour(() => 0)).toEqual({ h: 0, s: 30, b: 30 });
    expect(randomColour(() => 0.999999)).toEqual({ h: 359, s: 100, b: 100 });
    for (let i = 0; i < 2000; i++) {
      const c = randomColour(Math.random);
      expect(Number.isInteger(c.h) && Number.isInteger(c.s) && Number.isInteger(c.b)).toBe(true);
      expect(c.h).toBeGreaterThanOrEqual(0);
      expect(c.h).toBeLessThanOrEqual(359);
      expect(c.s).toBeGreaterThanOrEqual(30);
      expect(c.s).toBeLessThanOrEqual(100);
      expect(c.b).toBeGreaterThanOrEqual(30);
      expect(c.b).toBeLessThanOrEqual(100);
    }
  });
  it("is spread over the whole range (each part from its own random number)", () => {
    const seen = { h: new Set<number>(), s: new Set<number>(), b: new Set<number>() };
    for (let i = 0; i < 5000; i++) {
      const c = randomColour(Math.random);
      seen.h.add(c.h);
      seen.s.add(c.s);
      seen.b.add(c.b);
    }
    expect(seen.h.size).toBeGreaterThan(340);
    expect(seen.s.size).toBe(71);
    expect(seen.b.size).toBe(71);
    // Three numbers per colour, not one reused (hue and brightness would move together).
    let n = 0;
    const r = () => [0.1, 0.5, 0.9][n++ % 3]!;
    expect(randomColour(r)).toEqual({ h: 36, s: 65, b: 93 });
  });
});

describe("#55 P3: a guess", () => {
  it("is whole numbers: hue 0-359, saturation and brightness 0-100", () => {
    expect(HsbSchema.safeParse({ h: 0, s: 0, b: 0 }).success).toBe(true);
    expect(HsbSchema.safeParse({ h: 359, s: 100, b: 100 }).success).toBe(true);
    for (const bad of [
      { h: 360, s: 50, b: 50 },
      { h: -1, s: 50, b: 50 },
      { h: 10, s: 101, b: 50 },
      { h: 10, s: 50, b: -1 },
      { h: 10.5, s: 50, b: 50 },
      { h: 10, s: 50 },
      { h: "10", s: 50, b: 50 },
      null,
    ])
      expect(HsbSchema.safeParse(bad).success).toBe(false);
  });
});

describe("#55 P4b: hex codes", () => {
  it.each([
    [{ h: 0, s: 100, b: 100 }, "#FF0000"],
    [{ h: 120, s: 100, b: 100 }, "#00FF00"],
    [{ h: 240, s: 100, b: 100 }, "#0000FF"],
    [{ h: 60, s: 100, b: 100 }, "#FFFF00"],
    [{ h: 0, s: 0, b: 100 }, "#FFFFFF"],
    [{ h: 0, s: 0, b: 0 }, "#000000"],
    [{ h: 210, s: 50, b: 80 }, "#6699CC"],
    [{ h: 240, s: 100, b: 50 }, "#000080"],
  ])("%j is %s (capitals)", (c, code) => {
    expect(hex(c)).toBe(code);
  });
  it("comes from the same numbers as the score", () => {
    expect(hsbToRgb({ h: 210, s: 50, b: 80 })).toEqual([102, 153, 204]);
  });
});

describe("#55 P4: the colour difference (CIEDE2000)", () => {
  // Published reference pairs: Sharma, Wu and Dalal (2005), "The CIEDE2000 color-difference formula", table 1.
  const pairs: Array<[number, number, number, number, number, number, number]> = [
    [50, 2.6772, -79.7751, 50, 0, -82.7485, 2.0425],
    [50, 3.1571, -77.2803, 50, 0, -82.7485, 2.8615],
    [50, 2.8361, -74.02, 50, 0, -82.7485, 3.4412],
    [50, -1.3802, -84.2814, 50, 0, -82.7485, 1.0],
    [50, 0, 0, 50, -1, 2, 2.3669],
    [50, -1, 2, 50, 0, 0, 2.3669],
    [50, 2.49, -0.001, 50, -2.49, 0.0009, 7.1792],
    [50, 2.49, -0.001, 50, -2.49, 0.0011, 7.2195],
    [50, -0.001, 2.49, 50, 0.0009, -2.49, 4.8045],
    [50, -0.001, 2.49, 50, 0.0011, -2.49, 4.7461],
    [50, 2.5, 0, 50, 0, -2.5, 4.3065],
    [50, 2.5, 0, 73, 25, -18, 27.1492],
    [50, 2.5, 0, 61, -5, 29, 22.8977],
    [50, 2.5, 0, 56, -27, -3, 31.903],
    [50, 2.5, 0, 58, 24, 15, 19.4535],
    [50, 2.5, 0, 50, 3.1736, 0.5854, 1.0],
    [60.2574, -34.0099, 36.2677, 60.4626, -34.1751, 39.4387, 1.2644],
    [63.0109, -31.0961, -5.8663, 62.8187, -29.7946, -4.0864, 1.263],
    [61.2901, 3.7196, -5.3901, 61.4292, 2.248, -4.962, 1.8731],
    [35.0831, -44.1164, 3.7933, 35.0232, -40.0716, 1.5901, 1.8645],
    [22.7233, 20.0904, -46.694, 23.0331, 14.973, -42.5619, 2.0373],
    [36.4612, 47.858, 18.3852, 36.2715, 50.5065, 21.2231, 1.4146],
    [90.8027, -2.0831, 1.441, 91.1528, -1.6435, 0.0447, 1.4441],
    [90.9257, -0.5406, -0.9208, 88.6381, -0.8985, -0.7239, 1.5381],
    [6.7747, -0.2908, -2.4247, 5.8714, -0.0985, -2.2286, 0.6377],
    [2.0776, 0.0795, -1.135, 0.9033, -0.0636, -0.5514, 0.9082],
  ];
  it.each(pairs)("(%f, %f, %f) vs (%f, %f, %f) is %f", (L1, a1, b1, L2, a2, b2, dE) => {
    expect(ciede2000({ L: L1, a: a1, b: b1 }, { L: L2, a: a2, b: b2 })).toBeCloseTo(dE, 4);
  });
  it("is 0 for the same colour", () => {
    expect(ciede2000({ L: 40, a: 10, b: -20 }, { L: 40, a: 10, b: -20 })).toBe(0);
  });
  it("uses the standard Lab space (sRGB, D65 white)", () => {
    const white = rgbToLab([255, 255, 255]);
    expect(white.L).toBeCloseTo(100, 2);
    expect(white.a).toBeCloseTo(0, 2);
    expect(white.b).toBeCloseTo(0, 2);
    const red = rgbToLab([255, 0, 0]);
    expect(red.L).toBeCloseTo(53.24, 1);
    expect(red.a).toBeCloseTo(80.09, 1);
    expect(red.b).toBeCloseTo(67.2, 1);
    const black = rgbToLab([0, 0, 0]);
    expect(black.L).toBeCloseTo(0, 3);
  });
});

describe("#55 P4: the score", () => {
  it("is 100 for the same colour", () => {
    expect(colourScore({ h: 200, s: 60, b: 70 }, { h: 200, s: 60, b: 70 })).toBe(100);
  });
  it("is 100 − 2 × difference, to one decimal", () => {
    const target = { h: 210, s: 50, b: 80 };
    const guess = { h: 214, s: 55, b: 76 };
    const dE = ciede2000(rgbToLab(hsbToRgb(target)), rgbToLab(hsbToRgb(guess)));
    expect(dE).toBeGreaterThan(1);
    expect(colourScore(target, guess)).toBe(Math.round((100 - 2 * dE) * 10) / 10);
    // (One decimal, never more.)
    expect(String(colourScore(target, guess))).toMatch(/^\d{1,3}(\.\d)?$/);
  });
  it("is never below 0", () => {
    expect(colourScore({ h: 0, s: 0, b: 100 }, { h: 0, s: 0, b: 0 })).toBe(0);
    expect(colourScore({ h: 0, s: 100, b: 100 }, { h: 180, s: 100, b: 30 })).toBe(0);
  });
  it("is 0 for no answer (a stuck tab at time's up)", () => {
    expect(colourScore({ h: 0, s: 100, b: 100 }, null)).toBe(0);
  });
  it("is closer to 100 for a closer guess", () => {
    const t = { h: 120, s: 60, b: 60 };
    const near = colourScore(t, { h: 123, s: 60, b: 60 });
    const far = colourScore(t, { h: 140, s: 60, b: 60 });
    expect(near).toBeGreaterThan(far);
    expect(near).toBeLessThan(100);
  });
});

describe("#55 P4: the round's point", () => {
  it("goes to the closer guess", () => {
    expect(roundPoint({ host: 82.7, guest: 82.6 })).toBe("host");
    expect(roundPoint({ host: 10, guest: 90.1 })).toBe("guest");
  });
  it("is a point each when equal to one decimal", () => {
    expect(roundPoint({ host: 82.6, guest: 82.6 })).toBe("both");
    expect(roundPoint({ host: 0.1, guest: 0.1 })).toBe("both");
  });
  it("#59 P10: a tie at 0.0 gets nobody the point", () => {
    expect(roundPoint({ host: 0, guest: 0 })).toBe("none");
    expect(roundPoint({ host: 0, guest: 0 }, { host: true, guest: true })).toBe("none");
  });
});

describe("#55 P5: rounds and the end", () => {
  it("is first to 2, 3 or 4", () => {
    expect(pointsToWin(3)).toBe(2);
    expect(pointsToWin(5)).toBe(3);
    expect(pointsToWin(7)).toBe(4);
  });
  it("counts the points (a tie: one each)", () => {
    expect(matchTotals(["host", "both", "guest", "host"])).toEqual({ host: 3, guest: 2 });
    expect(matchTotals([])).toEqual({ host: 0, guest: 0 });
  });
  it("ends the moment someone gets there", () => {
    expect(matchOutcome([], 3)).toBeNull();
    expect(matchOutcome(["host"], 3)).toBeNull();
    expect(matchOutcome(["host", "host"], 3)).toBe("host");
    expect(matchOutcome(["host", "guest"], 3)).toBeNull();
    expect(matchOutcome(["host", "guest", "guest"], 3)).toBe("guest");
    expect(matchOutcome(["host", "both"], 3)).toBe("host");
    expect(matchOutcome(["guest", "guest", "host", "host"], 5)).toBeNull();
    expect(matchOutcome(["guest", "guest", "host", "host", "guest"], 5)).toBe("guest");
    expect(matchOutcome(["host", "host", "host"], 7)).toBeNull();
    expect(matchOutcome(["host", "host", "host", "host"], 7)).toBe("host");
  });
  it("is a draw when you both get there on the same round", () => {
    expect(matchOutcome(["both", "both"], 3)).toBe("draw");
    expect(matchOutcome(["host", "guest", "both"], 3)).toBe("draw");
    expect(matchOutcome(["host", "guest", "host", "guest", "both"], 5)).toBe("draw");
    expect(matchOutcome(["both", "both", "both", "both"], 7)).toBe("draw");
  });
});

describe("#55 P2, P3: the round's clock", () => {
  const round = (startedAt: number, pausedAt: number | null = null) => ({ startedAt, pausedAt });
  it("shows the colour for the agreed time, then matching", () => {
    const s = { see: 3 as const, answer: 10 as const, bestOf: 3 as const };
    expect(roundPhase(round(1000), s, 1000)).toEqual({ phase: "see", endsAt: 4000 });
    expect(roundPhase(round(1000), s, 3999)).toEqual({ phase: "see", endsAt: 4000 });
    expect(roundPhase(round(1000), s, 4000)).toEqual({ phase: "match", endsAt: 14000 });
    expect(roundPhase(round(1000), s, 20000)).toEqual({ phase: "match", endsAt: 14000 });
  });
  it("has no end with no limit", () => {
    const s = { see: 1 as const, answer: null, bestOf: 3 as const };
    expect(roundPhase(round(0), s, 5000)).toEqual({ phase: "match", endsAt: null });
  });
  it("stands still while someone is away (P7)", () => {
    const s = { see: 5 as const, answer: 10 as const, bestOf: 3 as const };
    // Paused 2 s into the colour: still the colour, however long they're away.
    expect(roundPhase(round(0, 2000), s, 60_000)).toEqual({ phase: "see", endsAt: 5000 });
  });
});

describe("#55 P3: what each of you is told", () => {
  const c = { h: 10, s: 20, b: 30 };
  const playing = (guesses: { host: typeof c | null; guest: typeof c | null }) => ({
    ...newColourMatch(),
    screen: "round" as const,
    round: {
      startedAt: 0,
      pausedAt: null,
      target: c,
      locked: { host: guesses.host !== null, guest: guesses.guest !== null },
      guesses,
    },
  });
  it("your partner's guess is hidden from you; your own isn't", () => {
    const m = playing({ host: c, guest: null });
    expect(colourMatchFor(m, "guest").round!.guesses).toEqual({ host: null, guest: null });
    expect(colourMatchFor(m, "guest").round!.locked.host).toBe(true);
    expect(colourMatchFor(m, "host").round!.guesses).toEqual({ host: c, guest: null });
  });
  it("both in: still hidden until the room scores them (the round becomes a played round)", () => {
    const m = playing({ host: c, guest: c });
    expect(colourMatchFor(m, "host").round!.guesses.guest).toBeNull();
    expect(colourMatchFor(m, "guest").round!.guesses.host).toBeNull();
  });
});

describe("#57: no answer, and never more than N rounds (the owner, after part 1)", () => {
  it("no answer never gets the point; neither answered: nobody does", () => {
    expect(roundPoint({ host: 0, guest: 0 }, { host: false, guest: true })).toBe("guest");
    expect(roundPoint({ host: 0, guest: 0 }, { host: true, guest: false })).toBe("host");
    expect(roundPoint({ host: 0, guest: 0 }, { host: false, guest: false })).toBe("none");
    expect(roundPoint({ host: 50, guest: 50 }, { host: true, guest: true })).toBe("both");
  });
  it("nobody's point counts for nobody", () => {
    expect(matchTotals(["none", "host", "none"])).toEqual({ host: 1, guest: 0 });
  });
  it("after round N it's over: more points wins, the same is a draw", () => {
    expect(matchOutcome(["none", "none"], 3)).toBeNull();
    expect(matchOutcome(["none", "none", "none"], 3)).toBe("draw");
    expect(matchOutcome(["host", "none", "none"], 3)).toBe("host");
    expect(matchOutcome(["host", "guest", "none"], 3)).toBe("draw");
    expect(matchOutcome(["none", "guest", "none", "none", "none"], 5)).toBe("guest");
    expect(matchOutcome(["none", "guest", "none", "none"], 5)).toBeNull();
    expect(matchOutcome(Array(7).fill("none"), 7)).toBe("draw");
  });
  it("a guess may be no answer (null) on the wire", () => {
    expect(
      ClientMessageSchema.safeParse({ type: "colour-lock", round: 0, guess: null }).success,
    ).toBe(true);
  });
});

describe("#57: trying it before it's finished (local only)", () => {
  it("reads a comma-separated list, ignoring unknown names and spaces", () => {
    expect(previewActivities("colour-match")).toEqual(["colour-match"]);
    expect(previewActivities(" colour-match , nope,draw")).toEqual(["colour-match", "draw"]);
    expect(previewActivities("")).toEqual([]);
    expect(previewActivities(undefined)).toEqual([]);
  });
  it("only what's listed is switched on (changed by #58: Colour Match is live; #83: Doodle too, so Word Chain is the one not yet)", () => {
    expect(activityAvailable("word-chain")).toBe(false);
    expect(activityAvailable("word-chain", ["word-chain"])).toBe(true);
    expect(activityAvailable("word-chain", ["colour-match"])).toBe(false);
  });
});

describe("#57: a score in its person's colour (big text on white)", () => {
  it("the camera's colour when it reads (3:1 or more), else its darker shade", () => {
    expect(largeTextShade({ colour: "#e8579c", ink: "#b3264f" })).toBe("#e8579c"); // Pink, 3.35:1
    expect(largeTextShade({ colour: "#2f62d6", ink: "#1e4bb0" })).toBe("#2f62d6"); // Blue
    expect(largeTextShade({ colour: "#a78bfa", ink: "#6d28d9" })).toBe("#6d28d9"); // Violet, 2.72:1
    expect(largeTextShade({ colour: "#a3e635", ink: "#4d7c0f" })).toBe("#4d7c0f"); // Lime
  });
});
