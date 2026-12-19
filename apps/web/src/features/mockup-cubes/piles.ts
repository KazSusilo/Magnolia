// MOCKUP (exp/cube-count-mockups): random piles of cubes from random numbers. A pile is a grid of stacks (each spot a
// height); every cube sits on the floor or on another cube, so the count is exact: the heights added up, the hidden
// ones included. The same seed always makes the same pile (how both screens would see the same one).

export interface Pile {
  /** heights[y][x]: how many cubes stand on that spot (y is front to back, x left to right). */
  heights: number[][];
  /** Spots whose top cube hops (it's still part of the count). */
  topHoppers: Array<[number, number]>;
  /** Single cubes hopping on the floor, apart from the stacks (height 1 spots). */
  floorHoppers: Array<[number, number]>;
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

/** Each round a little harder: a bigger floor, taller stacks, a shorter look, hoppers later on. */
export interface Round {
  size: number;
  maxHeight: number;
  /** How long you see it (ms). */
  showMs: number;
  topHoppers: number;
  floorHoppers: number;
}
export const ROUNDS: Round[] = [
  { size: 3, maxHeight: 2, showMs: 3000, topHoppers: 0, floorHoppers: 0 },
  { size: 3, maxHeight: 3, showMs: 2800, topHoppers: 0, floorHoppers: 0 },
  { size: 3, maxHeight: 3, showMs: 2600, topHoppers: 0, floorHoppers: 1 },
  { size: 4, maxHeight: 2, showMs: 2400, topHoppers: 1, floorHoppers: 0 },
  { size: 4, maxHeight: 3, showMs: 2200, topHoppers: 1, floorHoppers: 1 },
  { size: 4, maxHeight: 3, showMs: 2000, topHoppers: 1, floorHoppers: 1 },
  { size: 4, maxHeight: 4, showMs: 1800, topHoppers: 2, floorHoppers: 1 },
  { size: 4, maxHeight: 4, showMs: 1600, topHoppers: 2, floorHoppers: 2 },
  { size: 5, maxHeight: 3, showMs: 1400, topHoppers: 2, floorHoppers: 2 },
  { size: 5, maxHeight: 4, showMs: 1200, topHoppers: 3, floorHoppers: 2 },
];

export function makePile(seed: number, round: Round): Pile {
  const r = rng(seed);
  const n = round.size;
  // Taller at the back so the front hides less and the back hides more: cubes behind tall stacks you can't see.
  const heights = Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => {
      if (r() < 0.32) return 0;
      const back = 1 - (x + y) / (2 * (n - 1) || 1);
      return Math.max(1, Math.min(round.maxHeight, Math.round(r() * round.maxHeight * (0.35 + back * 0.75))));
    }),
  );
  const spots = (ok: (h: number) => boolean) => {
    const out: Array<[number, number]> = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (ok(heights[y]![x]!)) out.push([x, y]);
    // (A random few, without repeats.)
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  const floorHoppers = spots((h) => h === 0).slice(0, round.floorHoppers);
  for (const [x, y] of floorHoppers) heights[y]![x] = 1;
  const taken = new Set(floorHoppers.map(([x, y]) => `${x},${y}`));
  const topHoppers = spots((h) => h >= 2)
    .filter(([x, y]) => !taken.has(`${x},${y}`))
    .slice(0, round.topHoppers);
  const count = heights.flat().reduce((a, b) => a + b, 0);
  return { heights, topHoppers, floorHoppers, count };
}

/** How many cubes can't be seen at all from the front (each one counted only by working it out). */
export function hiddenCount(p: Pile): number {
  const n = p.heights.length;
  const seen = new Set<string>();
  // A cube's top is seen if nothing in front of it on its line of sight is as tall; its sides if the spot in front
  // (to the right or towards you) is lower. Close enough for the mockup: a cube is hidden if it isn't the top of its
  // stack and both neighbours in front of it stand at least as high.
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const h = p.heights[y]![x]!;
      for (let z = 0; z < h; z++) {
        const top = z === h - 1;
        const right = x + 1 < n ? p.heights[y]![x + 1]! : 0;
        const front = y + 1 < n ? p.heights[y + 1]![x]! : 0;
        if (top || right <= z || front <= z) seen.add(`${x},${y},${z}`);
      }
    }
  return p.count - seen.size;
}
