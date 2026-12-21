/**
 * Stacked (#68): the piles. Ported from the owner's mockup (exp/cube-count-mockups, piles.ts): the ten rounds of
 * each level, the five fairness rules a pile must pass (P3), the generator that makes fair piles, and the compact
 * format the fixed pile set (./stackedSet.ts) is written in.
 *
 * This file imports nothing, so the set's generator script (scripts/make-stacked-piles.ts) can run it as it is.
 *
 * A pile is a grid of stacks: `heights[y][x]` cubes stand on each spot (y back to front, x left to right). Every cube
 * sits on the floor or on another cube, so the count is exact: the heights added up, the hidden ones included. The
 * grid stands somewhere on the same dotted 5 × 5 floor (`at`, its back corner). Balls only distract: they never count.
 */

/** A ball (P3): on the floor (z 0) or resting on a stack's top (z its height), in the pile's own grid. */
export interface StackedBall {
  x: number;
  y: number;
  /** The height it bounces on: 0 the floor, else the top of the stack on that spot. */
  z: number;
}

/** A pile as it's sent to the browsers and drawn (P3, P4). */
export interface StackedPile {
  /** heights[y][x]: how many cubes stand on that spot (y is back to front, x left to right); size × size. */
  heights: number[][];
  /** Where its back corner stands on the 5 × 5 floor: [x, y]. */
  at: [number, number];
  balls: StackedBall[];
}

export type StackedShow = "appear" | "fly";

/** One round of a level (P2). */
export interface StackedRoundRule {
  /** The pile's grid is size × size (3, 4 or 5). */
  size: number;
  /**
   * "appear": shown in place for `ms`, then gone. "fly": crosses the window in `ms`, from fully off the left to fully
   * off the right; gone once it's out.
   */
  show: StackedShow;
  ms: number;
  /** How many balls bounce on it (0-2). */
  balls: number;
  /** A random pile: its tallest stack, and the range its count lands in. */
  maxHeight?: number;
  min?: number;
  max?: number;
  /** A pattern: `layers` full layers with `gaps` missing from the top layer. */
  pattern?: { layers: number; gaps: number };
}

export type StackedDifficulty = "easy" | "normal" | "hard";

/** Every pile stands somewhere on a 5 × 5 floor (the owner: always the same floor, so a cube is always the same size). */
export const STACKED_FLOOR = 5;

const A = "appear" as const;
const F = "fly" as const;

/** P2: the ten rounds of each level, the mockup's table exactly (the owner, rounds 3-4). */
export const STACKED_LEVELS: Record<StackedDifficulty, readonly StackedRoundRule[]> = {
  // Up to 14 cubes, 3 × 3 and 4 × 4 piles, a ball only at the end.
  easy: [
    { size: 3, show: A, ms: 3000, balls: 0, maxHeight: 1, min: 4, max: 6 },
    { size: 3, show: A, ms: 3000, balls: 0, maxHeight: 2, min: 6, max: 9 },
    { size: 3, show: F, ms: 3400, balls: 0, maxHeight: 2, min: 6, max: 9 },
    { size: 3, show: A, ms: 2600, balls: 0, maxHeight: 2, min: 7, max: 10 },
    { size: 4, show: F, ms: 3200, balls: 0, maxHeight: 2, min: 8, max: 12 },
    { size: 4, show: A, ms: 1500, balls: 0, pattern: { layers: 1, gaps: 3 } },
    { size: 4, show: A, ms: 2200, balls: 0, maxHeight: 2, min: 9, max: 13 },
    { size: 4, show: F, ms: 2800, balls: 1, maxHeight: 2, min: 9, max: 14 },
    { size: 4, show: A, ms: 1000, balls: 0, pattern: { layers: 1, gaps: 2 } },
    { size: 4, show: A, ms: 1800, balls: 1, maxHeight: 2, min: 10, max: 14 },
  ],
  // Up to 18 cubes, balls from round 7.
  normal: [
    { size: 3, show: A, ms: 3000, balls: 0, maxHeight: 2, min: 6, max: 8 },
    { size: 3, show: F, ms: 3400, balls: 0, maxHeight: 2, min: 7, max: 10 },
    { size: 3, show: A, ms: 2600, balls: 0, maxHeight: 2, min: 8, max: 11 },
    { size: 4, show: F, ms: 3000, balls: 0, maxHeight: 2, min: 9, max: 12 },
    { size: 4, show: A, ms: 2400, balls: 0, maxHeight: 2, min: 10, max: 14 },
    { size: 4, show: A, ms: 1200, balls: 0, pattern: { layers: 1, gaps: 3 } },
    { size: 4, show: F, ms: 2800, balls: 1, maxHeight: 2, min: 11, max: 15 },
    { size: 4, show: A, ms: 2000, balls: 1, maxHeight: 3, min: 12, max: 16 },
    { size: 4, show: A, ms: 900, balls: 0, pattern: { layers: 1, gaps: 2 } },
    { size: 4, show: F, ms: 2600, balls: 2, maxHeight: 3, min: 13, max: 18 },
  ],
  // Up to 28 cubes, balls from round 5, flashes down to 0.6 s.
  hard: [
    { size: 3, show: A, ms: 2800, balls: 0, maxHeight: 2, min: 7, max: 10 },
    { size: 4, show: F, ms: 3000, balls: 0, maxHeight: 2, min: 10, max: 14 },
    { size: 4, show: A, ms: 2400, balls: 0, maxHeight: 3, min: 12, max: 16 },
    { size: 5, show: A, ms: 900, balls: 0, pattern: { layers: 1, gaps: 3 } },
    { size: 4, show: F, ms: 2800, balls: 1, maxHeight: 3, min: 13, max: 18 },
    { size: 5, show: A, ms: 2000, balls: 1, maxHeight: 3, min: 15, max: 20 },
    { size: 4, show: A, ms: 800, balls: 0, pattern: { layers: 2, gaps: 4 } },
    { size: 5, show: F, ms: 2400, balls: 2, maxHeight: 3, min: 17, max: 23 },
    { size: 5, show: A, ms: 600, balls: 0, pattern: { layers: 1, gaps: 4 } },
    { size: 5, show: A, ms: 1600, balls: 2, maxHeight: 4, min: 20, max: 28 },
  ],
};

/** How many cubes: the heights added up (the hidden ones included). Balls never count. */
export const pileCount = (p: { heights: number[][] }) =>
  p.heights.flat().reduce((a, b) => a + b, 0);

/**
 * The pile set's format (P3): one short string of digits per pile, for its round (so its size and ball count are
 * known): the heights row by row (back row first, each row left to right, one digit a spot), then `at` (x, y), then
 * each ball's spot (x, y). A ball's height is the stack's on its spot (0: the floor). A 4 × 4 pile with one ball is
 * 16 + 2 + 2 = 20 digits, e.g. "2211211011101000" + "10" + "32".
 */
export function encodePile(p: StackedPile): string {
  void p;
  throw new Error("not built yet (#68)");
}

/** Reads a pile back from the set's format; throws if it doesn't fit its round (the wrong length or a bad digit). */
export function decodePile(code: string, rule: StackedRoundRule): StackedPile {
  void code;
  void rule;
  throw new Error("not built yet (#68)");
}
