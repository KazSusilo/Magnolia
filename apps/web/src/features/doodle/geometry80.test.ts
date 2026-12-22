import { describe, expect, it } from "vitest";
import { geometry } from "./geometry";

/**
 * #80 P2: the layout, as the mockup's `geometry`. The inputs are the room's main area (the window less the room's
 * padding, the glass bar and the gap under it) and the toolbar's measured size; every number here is the spec's
 * (240–420 column, 16 gap, camera height = min(column × 4/3, (height − bar − 32) / 2), at least 80; a phone's cameras
 * at least 110 tall), worked out by hand.
 */

// The main area at each of the spec's three window sizes: the room's padding (32 each side from 640 px, 16 below),
// the bar's top padding 12, its bottom 20, the glass bar about 70 tall and the 24 (computer) or 16 (phone) under it.
const DESK = { W: 1280 - 64, H: 800 - 12 - 20 - 70 - 24 }; // 1216 × 674
const D1200 = { W: 1200 - 64, H: 800 - 12 - 20 - 70 - 24 }; // 1136 × 674
const PHONE = { W: 390 - 32, H: 844 - 12 - 20 - 76 - 16 }; // 358 × 720
const DESK_BAR = { w: 300, h: 150 };
const PHONE_BAR = { w: 358, h: 84 };

describe("P2: the layout on a computer (1,024 px and up)", () => {
  it("1280 × 800: the page 4:3 as tall as it can be, the column what's left (between 240 and 420), the cameras' height from the formula", () => {
    const g = geometry("stack", DESK.W, DESK.H, DESK_BAR);
    expect(g.ph).toBeCloseTo(674, 5);
    expect(g.pw).toBeCloseTo((674 * 4) / 3, 5); // 898.67
    expect(g.col).toBeCloseTo(1216 - (674 * 4) / 3 - 16, 5); // 301.33
    expect(g.col).toBeGreaterThanOrEqual(240);
    expect(g.col).toBeLessThanOrEqual(420);
    // min(301.33 × 4/3 = 401.8, (674 − 150 − 32) / 2 = 246) = 246
    expect(g.camH).toBeCloseTo(246, 5);
    expect(g.camW).toBeCloseTo(g.col, 5); // min(col, 246 × 4/3 = 328)
    expect(g.centre).toBeCloseTo(1216 - g.col - 16, 5);
  });

  it("1200 × 800: the column would be under 240, so it's 240 and the page shrinks to fit (still 4:3)", () => {
    const g = geometry("stack", D1200.W, D1200.H, DESK_BAR);
    expect(g.col).toBe(240);
    expect(g.pw).toBeCloseTo(1136 - 240 - 16, 5); // 880
    expect(g.ph).toBeCloseTo(660, 5);
    expect(g.pw / g.ph).toBeCloseTo(4 / 3, 9);
    // min(240 × 4/3 = 320, (674 − 150 − 32) / 2 = 246)
    expect(g.camH).toBeCloseTo(246, 5);
    expect(g.camW).toBe(240);
  });

  it("a very wide window: the column stops at 420", () => {
    const g = geometry("stack", 2000, 674, DESK_BAR);
    expect(g.col).toBe(420);
    expect(g.pw).toBeCloseTo((674 * 4) / 3, 5);
    // min(420 × 4/3 = 560, 246) = 246; the camera's width min(420, 328)
    expect(g.camH).toBeCloseTo(246, 5);
    expect(g.camW).toBeCloseTo(328, 5);
  });

  it("a tall window: the camera is at most column × 4/3", () => {
    const g = geometry("stack", 1216, 1400, DESK_BAR);
    // ph 1400 → pw 1866 → column 1216 − 1866 − 16 < 240 → 240, the page 960 × 720
    expect(g.col).toBe(240);
    expect(g.camH).toBeCloseTo(320, 5);
  });

  it("a short window: the camera is never under 80 tall", () => {
    const g = geometry("stack", 1216, 300, DESK_BAR);
    // (300 − 150 − 32) / 2 = 59 → 80
    expect(g.camH).toBe(80);
  });

  it("no scrolling at 1280 × 800 and 1200 × 800: the page fits beside the column, the cameras and toolbar fit under each other", () => {
    for (const { W, H } of [DESK, D1200]) {
      const g = geometry("stack", W, H, DESK_BAR);
      expect(g.col + 16 + g.pw).toBeLessThanOrEqual(W + 1e-9);
      expect(g.ph).toBeLessThanOrEqual(H);
      expect(2 * g.camH + 2 * 16 + DESK_BAR.h).toBeLessThanOrEqual(H);
    }
  });
});

describe("P2: the layout on a phone", () => {
  it("390 × 844: the page full width, the two cameras side by side, as tall as (width − 12) / 2 × 4/3 allows", () => {
    const g = geometry("phone", PHONE.W, PHONE.H, PHONE_BAR);
    expect(g.pw).toBe(358);
    expect(g.ph).toBeCloseTo(358 * 0.75, 5); // 268.5
    // min(720 − 84 − 268.5 − 24 = 343.5, (358 − 12) / 2 × 4/3 = 230.67)
    expect(g.camH).toBeCloseTo(((358 - 12) / 2) * (4 / 3), 5);
    expect(g.camH).toBeGreaterThanOrEqual(110);
    expect(g.camW).toBeCloseTo((g.camH * 3) / 4, 5);
    // Side by side with the 12 gap, and everything under each other fits (no scrolling).
    expect(2 * g.camW + 12).toBeLessThanOrEqual(358 + 1e-9);
    expect(g.camH + 12 + PHONE_BAR.h + 12 + g.ph).toBeLessThanOrEqual(PHONE.H);
  });

  it("a short phone: the cameras stay 110 tall and the page shrinks (still 4:3)", () => {
    const g = geometry("phone", 358, 480, PHONE_BAR);
    // 480 − 84 − 268.5 − 24 = 103.5 < 110 → 110; the page 480 − 84 − 110 − 24 = 262 tall, 349.33 wide
    expect(g.camH).toBe(110);
    expect(g.ph).toBeCloseTo(262, 5);
    expect(g.pw).toBeCloseTo((262 * 4) / 3, 5);
    expect(g.camW).toBeCloseTo(82.5, 5);
  });

  it("a short, narrow phone: the page is never wider than the screen", () => {
    const g = geometry("phone", 300, 1000, PHONE_BAR);
    expect(g.pw).toBe(300);
    expect(g.ph).toBe(225);
  });
});
