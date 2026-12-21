import { describe, expect, it } from "vitest";
import {
  BoothStateSchema,
  ClientMessageSchema,
  DEFAULT_BOOTH,
  DEFAULT_STACKED_SETTINGS,
  ROOM_ACTIVITIES,
  STACKED_LEVELS,
  StackedSettingsSchema,
  activityAvailable,
  newStacked,
  previewActivities,
  rollableActivities,
  sameStackedSettings,
  stackedFor,
  stackedGameTotals,
  stackedKeptMs,
  stackedOutcome,
  stackedPhase,
  stackedRoundWon,
  stackedRule,
  stackedSeconds,
  stackedTallest,
  stackedTimes,
  stackedTotalMs,
  type StackedState,
} from "./index";

/**
 * #68 Stacked: the shared rules (tests written from docs/specs/68-stacked.md before the code). The numbers are the
 * spec's own and the mockup's table: Easy / Normal / Hard, Normal by default; 10 rounds; 3 s of 3-2-1; counts 0-99;
 * 60 s then locked in; the browser's time kept unless under 0 or over what the room saw + 1 s; 5 s a cube off; ties
 * to one decimal.
 */

describe("#68 P1: the settings", () => {
  it.each(["easy", "normal", "hard"])("allows %s", (level) => {
    expect(StackedSettingsSchema.safeParse({ level }).success).toBe(true);
  });
  it.each([
    { level: "Easy" },
    { level: "medium" },
    { level: "expert" },
    { level: 1 },
    { level: null },
    { level: "" },
    {},
  ])("attack: refuses anything else: %j", (s) => {
    expect(StackedSettingsSchema.safeParse(s).success).toBe(false);
  });
  it("defaults to Normal", () => {
    expect(DEFAULT_STACKED_SETTINGS).toEqual({ level: "normal" });
  });
  it("a new game: the settings screen, Normal picked for both, no rounds, nothing playing", () => {
    const g = newStacked();
    expect(g.screen).toBe("settings");
    expect(g.picks).toEqual({ host: { level: "normal" }, guest: { level: "normal" } });
    expect(g.settings).toEqual({ level: "normal" });
    expect(g.round).toBeNull();
    expect(g.rounds).toEqual([]);
  });
  it("Again (P8) keeps the last level for both", () => {
    expect(newStacked({ level: "hard" }).picks).toEqual({
      host: { level: "hard" },
      guest: { level: "hard" },
    });
  });
  it("the same level is the same; a different one, or none, isn't", () => {
    expect(sameStackedSettings({ level: "easy" }, { level: "easy" })).toBe(true);
    expect(sameStackedSettings({ level: "easy" }, { level: "hard" })).toBe(false);
    expect(sameStackedSettings({ level: "easy" }, undefined)).toBe(false);
  });
});

describe("#68 P2: ten rounds per level, the mockup's table exactly (#74 P2: the pattern rounds' missing cubes from a range; Hard 7 a 5 × 5 one high)", () => {
  const A = "appear";
  const F = "fly";
  it("Easy", () => {
    expect(STACKED_LEVELS.easy).toEqual([
      { size: 3, show: A, ms: 3000, balls: 0, maxHeight: 1, min: 4, max: 6 },
      { size: 3, show: A, ms: 3000, balls: 0, maxHeight: 2, min: 6, max: 9 },
      { size: 3, show: F, ms: 3400, balls: 0, maxHeight: 2, min: 6, max: 9 },
      { size: 3, show: A, ms: 2600, balls: 0, maxHeight: 2, min: 7, max: 10 },
      { size: 4, show: F, ms: 3200, balls: 0, maxHeight: 2, min: 8, max: 12 },
      { size: 4, show: A, ms: 1500, balls: 0, pattern: { layers: 1, minGaps: 2, maxGaps: 4 } },
      { size: 4, show: A, ms: 2200, balls: 0, maxHeight: 2, min: 9, max: 13 },
      { size: 4, show: F, ms: 2800, balls: 1, maxHeight: 2, min: 9, max: 14 },
      { size: 4, show: A, ms: 1000, balls: 0, pattern: { layers: 1, minGaps: 2, maxGaps: 5 } },
      { size: 4, show: A, ms: 1800, balls: 1, maxHeight: 2, min: 10, max: 14 },
    ]);
  });
  it("Normal", () => {
    expect(STACKED_LEVELS.normal).toEqual([
      { size: 3, show: A, ms: 3000, balls: 0, maxHeight: 2, min: 6, max: 8 },
      { size: 3, show: F, ms: 3400, balls: 0, maxHeight: 2, min: 7, max: 10 },
      { size: 3, show: A, ms: 2600, balls: 0, maxHeight: 2, min: 8, max: 11 },
      { size: 4, show: F, ms: 3000, balls: 0, maxHeight: 2, min: 9, max: 12 },
      { size: 4, show: A, ms: 2400, balls: 0, maxHeight: 2, min: 10, max: 14 },
      { size: 4, show: A, ms: 1200, balls: 0, pattern: { layers: 1, minGaps: 2, maxGaps: 5 } },
      { size: 4, show: F, ms: 2800, balls: 1, maxHeight: 2, min: 11, max: 15 },
      { size: 4, show: A, ms: 2000, balls: 1, maxHeight: 3, min: 12, max: 16 },
      { size: 4, show: A, ms: 900, balls: 0, pattern: { layers: 1, minGaps: 2, maxGaps: 5 } },
      { size: 4, show: F, ms: 2600, balls: 2, maxHeight: 3, min: 13, max: 18 },
    ]);
  });
  it("Hard", () => {
    expect(STACKED_LEVELS.hard).toEqual([
      { size: 3, show: A, ms: 2800, balls: 0, maxHeight: 2, min: 7, max: 10 },
      { size: 4, show: F, ms: 3000, balls: 0, maxHeight: 2, min: 10, max: 14 },
      { size: 4, show: A, ms: 2400, balls: 0, maxHeight: 3, min: 12, max: 16 },
      { size: 5, show: A, ms: 900, balls: 0, pattern: { layers: 1, minGaps: 2, maxGaps: 5 } },
      { size: 4, show: F, ms: 2800, balls: 1, maxHeight: 3, min: 13, max: 18 },
      { size: 5, show: A, ms: 2000, balls: 1, maxHeight: 3, min: 15, max: 20 },
      { size: 5, show: A, ms: 800, balls: 0, pattern: { layers: 1, minGaps: 3, maxGaps: 5 } },
      { size: 5, show: F, ms: 2400, balls: 2, maxHeight: 3, min: 17, max: 23 },
      { size: 5, show: A, ms: 600, balls: 0, pattern: { layers: 1, minGaps: 3, maxGaps: 5 } },
      { size: 5, show: A, ms: 1600, balls: 2, maxHeight: 4, min: 20, max: 28 },
    ]);
  });
  it("easy up to 14 cubes, normal up to 18, hard up to 28; the shortest look 0.6 s, hard round 9", () => {
    const most = (lv: "easy" | "normal" | "hard") =>
      Math.max(
        ...STACKED_LEVELS[lv].map((r) =>
          r.pattern ? r.size * r.size * r.pattern.layers - r.pattern.minGaps : r.max!,
        ),
      );
    expect([most("easy"), most("normal"), most("hard")]).toEqual([14, 18, 28]);
    const all = Object.values(STACKED_LEVELS).flat();
    expect(Math.min(...all.map((r) => r.ms))).toBe(600);
    expect(STACKED_LEVELS.hard[8]!.ms).toBe(600);
  });
  it("a round of a level, by its index (0 = the first); none past the 10th", () => {
    expect(stackedRule("hard", 8)).toEqual({
      size: 5,
      show: "appear",
      ms: 600,
      balls: 0,
      pattern: { layers: 1, minGaps: 3, maxGaps: 5 },
    });
    expect(() => stackedRule("easy", 10)).toThrow();
    expect(() => stackedRule("easy", -1)).toThrow();
  });
  it("one cube size all game: the level's tallest stack (easy 2, normal 3, hard 4)", () => {
    expect(stackedTallest("easy")).toBe(2);
    expect(stackedTallest("normal")).toBe(3);
    expect(stackedTallest("hard")).toBe(4);
  });
});

describe("#68 P4, P5: a round's moments, on the room's clock", () => {
  it("3 s of 3-2-1, then the pile for its time, then counting for 60 s", () => {
    // Easy round 1 shows for 3 s; Hard round 9 for 0.6 s; Normal round 2 flies across in 3.4 s.
    expect(stackedTimes({ startedAt: 1000 }, "easy", 0)).toEqual({
      readyEnds: 4000,
      goneAt: 7000,
      autoAt: 67_000,
    });
    expect(stackedTimes({ startedAt: 0 }, "hard", 8)).toEqual({
      readyEnds: 3000,
      goneAt: 3600,
      autoAt: 63_600,
    });
    expect(stackedTimes({ startedAt: 0 }, "normal", 1).goneAt).toBe(6400);
  });
  it("the phase: the 3-2-1, the pile showing, counting (until the 60 s)", () => {
    const r = { startedAt: 0, pausedAt: null };
    expect(stackedPhase(r, "easy", 0, 0)).toEqual({ phase: "ready", endsAt: 3000 });
    expect(stackedPhase(r, "easy", 0, 2999)).toEqual({ phase: "ready", endsAt: 3000 });
    expect(stackedPhase(r, "easy", 0, 3000)).toEqual({ phase: "show", endsAt: 6000 });
    expect(stackedPhase(r, "easy", 0, 5999)).toEqual({ phase: "show", endsAt: 6000 });
    expect(stackedPhase(r, "easy", 0, 6000)).toEqual({ phase: "count", endsAt: 66_000 });
    expect(stackedPhase(r, "easy", 0, 500_000)).toEqual({ phase: "count", endsAt: 66_000 });
  });
  it("stands still while someone is away (P9)", () => {
    const r = { startedAt: 0, pausedAt: 1500 };
    expect(stackedPhase(r, "easy", 0, 99_000)).toEqual({ phase: "ready", endsAt: 3000 });
  });
});

describe("#68 P5: your time, checked by the room", () => {
  it("the browser's own is kept (to the ms) when it's 0 to what the room saw + 1 s", () => {
    expect(stackedKeptMs(2500, 3000)).toBe(2500);
    expect(stackedKeptMs(2500.4, 3000)).toBe(2500);
    expect(stackedKeptMs(0, 3000)).toBe(0);
    // (Exactly at the limit: the room saw 3 s, the browser says 4 s.)
    expect(stackedKeptMs(4000, 3000)).toBe(4000);
  });
  it("attack: under 0 or more than the room saw + 1 s: the room keeps its own", () => {
    expect(stackedKeptMs(-1, 3000)).toBe(3000);
    expect(stackedKeptMs(-50_000, 3000)).toBe(3000);
    expect(stackedKeptMs(4001, 3000)).toBe(3000);
    expect(stackedKeptMs(999_999, 3000)).toBe(3000);
  });
  it("never more than 60 s, the room's own or the browser's", () => {
    expect(stackedKeptMs(60_400, 60_000)).toBe(60_000);
    expect(stackedKeptMs(-1, 75_000)).toBe(60_000);
  });
  it("a lock-in just before the room's pile was gone (the clocks differ): the room saw 0, not less", () => {
    expect(stackedKeptMs(300, -400)).toBe(300);
    expect(stackedKeptMs(1200, -400)).toBe(0);
  });
});

describe("#68 P6: scoring", () => {
  it("your time + 5 s for every cube off (the spec's sketch: + 5 s × 2 = 10 s)", () => {
    expect(stackedTotalMs(14, 14, 3400)).toBe(3400);
    expect(stackedTotalMs(16, 14, 3400)).toBe(13_400);
    expect(stackedTotalMs(13, 14, 3100)).toBe(8100);
    expect(stackedTotalMs(0, 28, 60_000)).toBe(200_000);
  });
  it("shown to one decimal: 12.3 s", () => {
    expect(stackedSeconds(12_345)).toBe(12.3);
    expect(stackedSeconds(12_349)).toBe(12.3);
    expect(stackedSeconds(12_350)).toBe(12.4);
    expect(stackedSeconds(0)).toBe(0);
    expect(stackedSeconds(200_000)).toBe(200);
  });
  it("the round: the lower total glows", () => {
    expect(stackedRoundWon({ host: 3400, guest: 13_400 })).toBe("host");
    expect(stackedRoundWon({ host: 8100, guest: 4200 })).toBe("guest");
    // (12.349 and 12.350: 12.3 and 12.4 as shown.)
    expect(stackedRoundWon({ host: 12_349, guest: 12_350 })).toBe("host");
  });
  it("a round tie, equal to one decimal as shown: both glow (the owner's fix: the mockup glowed only you)", () => {
    expect(stackedRoundWon({ host: 5000, guest: 5000 })).toBe("both");
    expect(stackedRoundWon({ host: 12_340, guest: 12_300 })).toBe("both");
  });
  const r = (host: number, guest: number) => ({ totals: { host, guest } });
  it("the game: the 10 rounds added up; lowest wins", () => {
    const rounds = [r(3400, 13_400), ...Array(9).fill(r(2000, 2000))];
    expect(stackedGameTotals(rounds)).toEqual({ host: 21_400, guest: 31_400 });
    expect(stackedOutcome(rounds)).toBe("host");
    expect(stackedOutcome([r(9000, 1000), ...Array(9).fill(r(2000, 2000))])).toBe("guest");
  });
  it("a game tie, equal to one decimal as shown: Draw", () => {
    expect(stackedOutcome(Array(10).fill(r(2000, 2000)))).toBe("draw");
    // (20.04 s and 20.00 s: both 20.0 as shown.)
    expect(stackedOutcome([r(2040, 2000), ...Array(9).fill(r(2000, 2000))])).toBe("draw");
    expect(stackedOutcome([r(2050, 2000), ...Array(9).fill(r(2000, 2000))])).toBe("guest");
  });
  it("not over until the 10th round", () => {
    expect(stackedOutcome([])).toBeNull();
    expect(stackedOutcome(Array(9).fill(r(1000, 9000)))).toBeNull();
  });
});

describe("#68 P5: counts stay hidden", () => {
  const pile = {
    heights: [
      [1, 1, 1],
      [1, 1, 0],
      [1, 0, 0],
    ],
    at: [0, 0] as [number, number],
    balls: [],
  };
  const playing = (counts: { host: number | null; guest: number | null }): StackedState => ({
    ...newStacked(),
    screen: "round",
    round: {
      startedAt: 0,
      pausedAt: null,
      from: "live" as const,
      pile,
      locked: { host: counts.host !== null, guest: counts.guest !== null },
      counts,
      ms: { host: counts.host === null ? null : 2100, guest: counts.guest === null ? null : 3300 },
      auto: { host: false, guest: false },
    },
  });
  it("you're told your own count and time, never your partner's, until the round is scored", () => {
    const g = playing({ host: 6, guest: 7 });
    expect(stackedFor(g, "host").round!.counts).toEqual({ host: 6, guest: null });
    expect(stackedFor(g, "host").round!.ms).toEqual({ host: 2100, guest: null });
    expect(stackedFor(g, "guest").round!.counts).toEqual({ host: null, guest: 7 });
    expect(stackedFor(g, "guest").round!.ms).toEqual({ host: null, guest: 3300 });
    // (That they locked in isn't hidden: "Partner locked in".)
    expect(stackedFor(g, "guest").round!.locked).toEqual({ host: true, guest: true });
  });
  it("the pile itself is the same for both", () => {
    const g = playing({ host: null, guest: 5 });
    expect(stackedFor(g, "host").round!.pile).toEqual(pile);
    expect(stackedFor(g, "guest").round!.pile).toEqual(pile);
  });
  it("nothing to hide outside a round", () => {
    const g = newStacked();
    expect(stackedFor(g, "host")).toEqual(g);
  });
});

describe("#68: the messages", () => {
  const ok = (m: unknown) => ClientMessageSchema.safeParse(m).success;
  it("P1: the level: only the listed values", () => {
    expect(ok({ type: "set-stacked-settings", level: "hard" })).toBe(true);
    expect(ok({ type: "set-stacked-settings", level: "insane" })).toBe(false);
    expect(ok({ type: "set-stacked-settings" })).toBe(false);
  });
  it("P1: Ready on the settings screen names the level you saw", () => {
    expect(
      ok({ type: "set-ready", ready: true, layout: "4-cut", stacked: { level: "easy" } }),
    ).toBe(true);
    expect(ok({ type: "set-ready", ready: true, layout: "4-cut", stacked: { level: "x" } })).toBe(
      false,
    );
  });
  it("P7: Next names the round whose reveal you saw: 0 to 9", () => {
    expect(ok({ type: "set-ready", ready: true, layout: "4-cut", round: 9 })).toBe(true);
    expect(ok({ type: "set-ready", ready: true, layout: "4-cut", round: 10 })).toBe(false);
  });
  it("P5: a lock-in: the round (0-9), a whole count 0-99, the browser's time (whole ms)", () => {
    expect(ok({ type: "stacked-lock", round: 0, count: 0, ms: 2500 })).toBe(true);
    expect(ok({ type: "stacked-lock", round: 9, count: 99, ms: 60_000 })).toBe(true);
    // (Any time reaches the room, which checks it and rounds it: P5; the review, a stopwatch's fractions.)
    expect(ok({ type: "stacked-lock", round: 9, count: 99, ms: -5 })).toBe(true);
    expect(ok({ type: "stacked-lock", round: 9, count: 99, ms: 2345.6 })).toBe(true);
  });
  it.each([
    { round: 0, count: -1, ms: 1 },
    { round: 0, count: 100, ms: 1 },
    { round: 0, count: 1.5, ms: 1 },
    { round: 0, count: "3", ms: 1 },
    { round: 0, count: null, ms: 1 },
    { round: 0, ms: 1 },
    { round: 10, count: 3, ms: 1 },
    { round: -1, count: 3, ms: 1 },
    { round: 0, count: 3, ms: "1" },
    { round: 0, count: 3, ms: null },
    { round: 0, count: 3 },
  ])("attack: refuses a bad lock-in: %j", (m) => {
    expect(ok({ type: "stacked-lock", ...m })).toBe(false);
  });
});

describe("#68: in the booth and the lobby", () => {
  it("a booth has no Stacked state unless you're in it, and older saved booths still read", () => {
    expect(DEFAULT_BOOTH.stacked).toBeNull();
    const { stacked: _gone, ...older } = DEFAULT_BOOTH;
    void _gone;
    expect(BoothStateSchema.parse(older).stacked).toBeNull();
    expect(
      BoothStateSchema.safeParse({ ...DEFAULT_BOOTH, step: "stacked", stacked: newStacked() })
        .success,
    ).toBe(true);
  });
  it("live since #73 (#68 P17; Coming soon until part 3): listed after Dialed In, startable and on Random", () => {
    const ids = ROOM_ACTIVITIES.map((a) => a.id as string);
    expect(ids.indexOf("stacked")).toBe(ids.indexOf("dialed-in") + 1);
    expect(ROOM_ACTIVITIES.find((a) => a.id === "stacked")!.available).toBe(true);
    expect(activityAvailable("stacked")).toBe(true);
    expect(rollableActivities()).toContain("stacked");
  });
  it("switched on early (PREVIEW_ACTIVITIES=stacked, before #73): still startable and on Random", () => {
    const preview = previewActivities("stacked");
    expect(preview).toEqual(["stacked"]);
    expect(activityAvailable("stacked", preview)).toBe(true);
    expect(rollableActivities(preview)).toContain("stacked");
  });
});
