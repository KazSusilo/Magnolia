// MOCKUP (exp/cube-count-mockups), round 2: random piles of cubes from random numbers, on a floor grid. A pile is a
// grid of stacks (each spot a height); every cube sits on the floor or on another cube, so the count is exact: the
// heights added up, the hidden ones included. The same seed always makes the same pile (both screens see the same).
//
// Three difficulties, 10 rounds each. Some rounds are "patterns": a full block with a few missing, flashed for a
// second or less, so you count what's missing and work it out (a 5×5 floor less 3 is 22). Bouncing balls are only
// a distraction: they don't count.

export interface Ball {
  x: number;
  y: number;
  /** The height it bounces on (0 the floor, else the top of a stack). */
  z: number;
}
export interface Pile {
  /** heights[y][x]: how many cubes stand on that spot (y is back to front, x left to right). */
  heights: number[][];
  balls: Ball[];
  count: number;
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Show = "appear" | "fly";
export interface Round {
  /** The floor grid is size × size. */
  size: number;
  /** "appear": shown in place for `ms`, then gone. "fly": crosses the window in `ms`, from fully off one side to
   * fully off the other; you answer once it's out. */
  show: Show;
  ms: number;
  balls: number;
  /** A random pile: the tallest stack, and the count it must land in. */
  maxHeight?: number;
  min?: number;
  max?: number;
  /** A pattern: `layers` full layers with `gaps` missing from the top layer. */
  pattern?: { layers: number; gaps: number };
}
export type Difficulty = "easy" | "normal" | "hard";

const A = "appear" as const;
const F = "fly" as const;
export const LEVELS: Record<Difficulty, Round[]> = {
  // Up to 14 cubes, 3×3 and 4×4 floors, a ball only at the end.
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
  // Up to 24 cubes, up to 5×5, balls from round 7.
  normal: [
    { size: 3, show: A, ms: 2800, balls: 0, maxHeight: 2, min: 6, max: 9 },
    { size: 3, show: F, ms: 3200, balls: 0, maxHeight: 3, min: 8, max: 12 },
    { size: 4, show: A, ms: 2400, balls: 0, maxHeight: 2, min: 9, max: 13 },
    { size: 4, show: F, ms: 2800, balls: 0, maxHeight: 2, min: 10, max: 15 },
    { size: 4, show: A, ms: 2000, balls: 0, maxHeight: 3, min: 12, max: 17 },
    { size: 5, show: A, ms: 1000, balls: 0, pattern: { layers: 1, gaps: 3 } },
    { size: 4, show: F, ms: 2400, balls: 1, maxHeight: 3, min: 13, max: 19 },
    { size: 4, show: A, ms: 1600, balls: 2, maxHeight: 3, min: 14, max: 20 },
    { size: 5, show: A, ms: 700, balls: 0, pattern: { layers: 1, gaps: 4 } },
    { size: 5, show: F, ms: 2200, balls: 2, maxHeight: 3, min: 17, max: 24 },
  ],
  // Up to 37 cubes (the size of round 1's mockup), taller stacks, balls from round 5, patterns down to half a second.
  hard: [
    { size: 4, show: A, ms: 2400, balls: 0, maxHeight: 2, min: 9, max: 13 },
    { size: 4, show: F, ms: 2800, balls: 0, maxHeight: 3, min: 12, max: 17 },
    { size: 4, show: A, ms: 2000, balls: 0, maxHeight: 3, min: 14, max: 19 },
    { size: 4, show: A, ms: 1000, balls: 0, pattern: { layers: 2, gaps: 3 } },
    { size: 5, show: F, ms: 2400, balls: 1, maxHeight: 3, min: 18, max: 25 },
    { size: 5, show: A, ms: 1600, balls: 2, maxHeight: 3, min: 20, max: 27 },
    { size: 5, show: A, ms: 700, balls: 0, pattern: { layers: 1, gaps: 3 } },
    { size: 5, show: F, ms: 2000, balls: 3, maxHeight: 4, min: 24, max: 32 },
    { size: 4, show: A, ms: 500, balls: 0, pattern: { layers: 2, gaps: 4 } },
    { size: 5, show: A, ms: 1400, balls: 3, maxHeight: 4, min: 26, max: 37 },
  ],
};

function shuffled<T>(items: T[], r: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function randomHeights(r: () => number, n: number, maxH: number): number[][] {
  // Taller at the back, so cubes stand behind stacks where you can't see them.
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => {
      if (r() < 0.3) return 0;
      const back = 1 - (x + y) / (2 * (n - 1) || 1);
      return Math.max(1, Math.min(maxH, Math.round(r() * maxH * (0.4 + back * 0.8))));
    }),
  );
}

const total = (h: number[][]) => h.flat().reduce((a, b) => a + b, 0);

export function makePile(seed: number, round: Round): Pile {
  const r = rng(seed);
  const n = round.size;
  let heights: number[][];
  if (round.pattern) {
    const { layers, gaps } = round.pattern;
    heights = Array.from({ length: n }, () => Array.from({ length: n }, () => layers));
    const cells = shuffled(
      Array.from({ length: n * n }, (_, i) => [i % n, Math.floor(i / n)] as const),
      r,
    );
    for (const [x, y] of cells.slice(0, gaps)) heights[y]![x] = layers - 1;
  } else {
    // Try again until the count lands in the round's range (the same seed makes the same tries, so the same pile).
    heights = randomHeights(r, n, round.maxHeight!);
    for (let i = 0; i < 400 && (total(heights) < round.min! || total(heights) > round.max!); i++)
      heights = randomHeights(r, n, round.maxHeight!);
  }
  const spots = shuffled(
    heights.flatMap((row, y) => row.map((h, x) => ({ x, y, z: h }))),
    r,
  );
  // Balls on the floor where there's room, else on top of stacks; never two on one spot.
  const floor = spots.filter((s) => s.z === 0);
  const tops = spots.filter((s) => s.z > 0);
  const balls = [...floor.slice(0, Math.ceil(round.balls / 2)), ...tops].slice(0, round.balls);
  return { heights, balls, count: total(heights) };
}

/** How many cubes can't be seen at all from the front (each one counted only by working it out). An estimate. */
export function hiddenCount(p: Pile): number {
  const n = p.heights.length;
  let seen = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const h = p.heights[y]![x]!;
      for (let z = 0; z < h; z++) {
        const top = z === h - 1;
        const right = x + 1 < n ? p.heights[y]![x + 1]! : 0;
        const front = y + 1 < n ? p.heights[y + 1]![x]! : 0;
        if (top || right <= z || front <= z) seen++;
      }
    }
  return p.count - seen;
}
