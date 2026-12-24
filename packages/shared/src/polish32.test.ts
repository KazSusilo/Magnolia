import { describe, expect, it } from "vitest";
import { BoothStateSchema, DEFAULT_BOOTH } from "./booth";
import { ROOM_ACTIVITIES } from "./lobby";
import { cardPlan } from "./style";

/** #32 (tests written from docs/specs/32-polish.md before the code). */

describe("#32 P2: four activities", () => {
  it("Photobooth, Colour Match and Suit Yourself (available), then Doodle, Word Chain (coming soon); no others (changed by #58, #59; #62: Suit Yourself live; #63: Dialed In fourth; #66: live; #68: Stacked fifth; #73: live; #83: Doodle live)", () => {
    expect(ROOM_ACTIVITIES.map((a) => [a.id, a.available])).toEqual([
      ["photobooth", true],
      ["colour-match", true],
      // #62: Suit Yourself, live.
      ["suit-yourself", true],
      // #63: Dialed In fourth; live since #66.
      ["dialed-in", true],
      // #68: Stacked fifth; live since #73.
      ["stacked", true],
      // #80: Doodle sixth; live since #83.
      ["draw", true],
      ["word-chain", false],
    ]);
  });
});

describe("#32 P12: the clash", () => {
  it("a new booth has no clash; a stored booth without one reads as none", () => {
    expect(DEFAULT_BOOTH.clash).toBe(false);
    const old: Partial<typeof DEFAULT_BOOTH> = { ...DEFAULT_BOOTH };
    delete old.clash;
    expect(BoothStateSchema.parse(old).clash).toBe(false);
  });
});

describe("#32 P31: Grid's gaps are half its edge", () => {
  it("edge 102 px, gaps 51 px, every photo exactly 1920 × 1080", () => {
    const plan = cardPlan("grid");
    expect(plan.border).toBe(102);
    expect(plan.photos[0]!.x).toBe(102);
    expect(plan.photos[0]!.y).toBe(102);
    // Between the two columns and the two rows: 51 px.
    expect(plan.photos[1]!.x - (plan.photos[0]!.x + plan.photos[0]!.w)).toBe(51);
    expect(plan.photos[2]!.y - (plan.photos[0]!.y + plan.photos[0]!.h)).toBe(51);
    for (const p of plan.photos) expect([p.w, p.h]).toEqual([1920, 1080]);
    // The right-hand edge is the same 102 px.
    expect(plan.width - (plan.photos[1]!.x + plan.photos[1]!.w)).toBe(102);
  });

  it("the other layouts keep gaps the same as their edge", () => {
    for (const id of ["4-cut", "2-cut"] as const) {
      const plan = cardPlan(id);
      expect(plan.photos[1]!.y - (plan.photos[0]!.y + plan.photos[0]!.h)).toBe(plan.border);
    }
  });
});

describe("#32 P37: Polaroid's band is shorter", () => {
  it("10% of the card's width (was 13%)", () => {
    const plan = cardPlan("polaroid");
    expect(plan.band.h).toBe(Math.floor(0.1 * plan.width));
    expect(plan.photos[0]!.w).toBe(1920);
  });
});
