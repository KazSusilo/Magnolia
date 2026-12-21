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
  /**
   * A pattern: `layers` full layers with some missing from the top layer: how many, from `minGaps` to `maxGaps`, picked
   * evenly each game (#74 P2: so its answer is never fixed).
   */
  pattern?: { layers: number; minGaps: number; maxGaps: number };
}

export type StackedDifficulty = "easy" | "normal" | "hard";

/** Every pile stands somewhere on a 5 × 5 floor (the owner: always the same floor, so a cube is always the same size). */
export const STACKED_FLOOR = 5;

const A = "appear" as const;
const F = "fly" as const;

/**
 * P2: the ten rounds of each level, the mockup's table exactly (the owner, rounds 3-4); #74 (the owner): the pattern
 * rounds' missing cubes from a range, and Hard round 7 a 5 × 5 block one high (two high had only 5 fair piles).
 */
export const STACKED_LEVELS: Record<StackedDifficulty, readonly StackedRoundRule[]> = {
  // Up to 14 cubes, 3 × 3 and 4 × 4 piles, a ball only at the end.
  easy: [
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
  ],
  // Up to 18 cubes, balls from round 7.
  normal: [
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
  ],
  // Up to 28 cubes, balls from round 5, flashes down to 0.6 s.
  hard: [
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
  return (
    p.heights.map((row) => row.join("")).join("") +
    p.at.join("") +
    p.balls.map((b) => `${b.x}${b.y}`).join("")
  );
}

/** Reads a pile back from the set's format; throws if it doesn't fit its round (the wrong length or a bad digit). */
export function decodePile(code: string, rule: StackedRoundRule): StackedPile {
  const n = rule.size;
  if (code.length !== n * n + 2 + 2 * rule.balls || !/^[0-9]+$/.test(code))
    throw new Error(`Not a pile for this round: "${code}"`);
  const d = [...code].map(Number);
  const heights = Array.from({ length: n }, (_, y) => d.slice(y * n, y * n + n));
  const at: [number, number] = [d[n * n]!, d[n * n + 1]!];
  if (at[0] + n > STACKED_FLOOR || at[1] + n > STACKED_FLOOR) throw new Error("Off the floor");
  const balls: StackedBall[] = [];
  for (let i = 0; i < rule.balls; i++) {
    const [x, y] = [d[n * n + 2 + 2 * i]!, d[n * n + 3 + 2 * i]!];
    if (x >= n || y >= n) throw new Error("A ball off the pile");
    balls.push({ x, y, z: heights[y]![x]! });
  }
  return { heights, at, balls };
}

// --- The five rules (P3), as the mockup has them (the owner, rounds 3, 7, 8 and 10) ---

/** The mockup's random numbers from a seed (mulberry32): the same seed always makes the same pile. */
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

/**
 * How much of a cube you can see (0 to 1): points spread over its three faces towards you (the top, the right side,
 * the front side), each followed towards your eye; a point counts if no cube is in the way. Your eye looks along
 * (1, 1, 1) in grid steps, the way the pile is drawn.
 */
export function seen(heights: number[][], x: number, y: number, z: number): number {
  const n = heights.length;
  const solid = (i: number, j: number, k: number) =>
    i >= 0 && j >= 0 && i < n && j < n && k >= 0 && k < heights[j]![i]!;
  const maxH = Math.max(...heights.flat());
  const S = [0.1, 0.3, 0.5, 0.7, 0.9];
  let open = 0;
  let all = 0;
  const look = (px: number, py: number, pz: number) => {
    all++;
    for (let t = 0.02; px + t < n + 0.01 && py + t < n + 0.01 && pz + t < maxH + 0.01; t += 0.04)
      if (solid(Math.floor(px + t), Math.floor(py + t), Math.floor(pz + t))) return;
    open++;
  };
  for (const a of S)
    for (const b of S) {
      look(x + a, y + b, z + 1); // the top
      look(x + 1, y + a, z + b); // the right side
      look(x + a, y + 1, z + b); // the front side
    }
  return open / all;
}

/** Rule 1: a stack's top must show at least this much: you can see it's there (and so everything under it). */
export const FAIR_SEEN = 0.2;

/**
 * Rule 1 (the owner): every cube you can't see must be held up by one you can. So the top cube of every stack has to
 * show; a stack hidden all the way up could just as well not be there. The stacks that don't, as [x, y].
 */
export function unfairStacks(heights: number[][]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  heights.forEach((row, y) =>
    row.forEach((h, x) => {
      if (h > 0 && seen(heights, x, y, h - 1) < FAIR_SEEN) out.push([x, y]);
    }),
  );
  return out;
}

/** Along one line of sight (a little triangle of the picture): which face is nearest, or "f" for the floor. */
function nearestFace(h: number[][], a: number, b: number, top: number): string {
  const n = h.length;
  const solid = (x: number, y: number, z: number) =>
    x >= 0 && y >= 0 && x < n && y < n && z >= 0 && z < h[y]![x]!;
  const x0 = (a + b) / 2;
  const y0 = (b - a) / 2;
  // (Which face: whichever line it crossed to get in; the top if its height, else the right if x, else the left.)
  let px = Math.floor(x0 + top + 1);
  let pz = top + 1;
  for (let t = top + 1 - 1 / 6; t > -1 / 6; t -= 1 / 3) {
    const vx = Math.floor(x0 + t);
    const vy = Math.floor(y0 + t);
    const vz = Math.floor(t);
    if (vz < 0) break;
    if (solid(vx, vy, vz)) return vz !== pz ? "t" : vx !== px ? "r" : "l";
    px = vx;
    pz = vz;
  }
  return "f";
}

/** What you'd see: for every little triangle of the picture, which face (or the floor) is nearest. */
export function picture(h: number[][], top: number, span: number): string {
  let out = "";
  for (let i = -span; i <= span; i++)
    for (let j = -2 * top - 2; j <= 2 * span + 2; j++) {
      if ((((i - j) % 2) + 2) % 2) continue;
      for (const a of [i + 2 / 3, i + 4 / 3]) out += nearestFace(h, a, j, top);
    }
  return out;
}

/**
 * Rule 2 (the owner, round 6): in this view a cube one step back looks just like a cube one level up, so some piles
 * fool you (Easy round 3: a stack of 2 at the back whose foot hid behind the front cubes looked like a stack of 3 on
 * the cube in front: 7, not 6). Could the same picture be a different pile? Slide any stack towards you or away along
 * the way you look.
 */
export function ambiguous(h: number[][]): boolean {
  const n = h.length;
  const top = Math.max(...h.flat()) + 4;
  const span = n + 4;
  const me = picture(h, top, span);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const s = h[y]![x]!;
      if (!s) continue;
      for (const k of [-3, -2, -1, 1, 2, 3]) {
        const X = x + k;
        const Y = y + k;
        const H = s + k;
        if (X < 0 || Y < 0 || X >= n || Y >= n || H < 1) continue;
        const alt = h.map((r) => [...r]);
        alt[y]![x] = 0;
        alt[Y]![X] = Math.max(alt[Y]![X]!, H);
        if (picture(alt, top, span) === me) return true;
      }
    }
  return false;
}

/** Rule 3 (Easy round 9): a false wall: a gap whose two side faces line up into what looks like one taller stack. */
export function falseWall(h: number[][]): boolean {
  const n = h.length;
  const H = (x: number, y: number) => (x >= 0 && y >= 0 && x < n && y < n ? h[y]![x]! : 0);
  const top = Math.max(...h.flat());
  for (let z = 0; z < top; z++)
    for (let y = -1; y <= n; y++)
      for (let x = -1; x <= n; x++) {
        if (H(x, y) > z || H(x + 1, y + 1) > z) continue;
        if (H(x, y - 1) > z && H(x + 1, y) > z) return true;
        if (H(x - 1, y) > z && H(x, y + 1) > z) return true;
      }
  return false;
}

/**
 * Rule 4 (the owner, round 8: Normal rounds 3 and 8): two separate clumps of cubes whose corners touch in the picture
 * read as one piece, with part of it floating. Two cubes touch in this view exactly when all three of |dx−dy|,
 * |dx−dz| and |dy−dz| are 2 or less (the three directions the hexagon's edges face). So cubes from different clumps
 * (columns joined side to side) must never touch in the picture: a real gap must look like a gap.
 */
export function apart(h: number[][]): boolean {
  const n = h.length;
  // Label each column's clump.
  const comp = h.map((row) => row.map(() => -1));
  let clumps = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (h[y]![x]! === 0 || comp[y]![x]! !== -1) continue;
      const queue: Array<[number, number]> = [[x, y]];
      comp[y]![x] = clumps;
      while (queue.length) {
        const [cx, cy] = queue.pop()!;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const [nx, ny] = [cx + dx, cy + dy];
          if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
          if (h[ny]![nx]! > 0 && comp[ny]![nx]! === -1) {
            comp[ny]![nx] = clumps;
            queue.push([nx, ny]);
          }
        }
      }
      clumps++;
    }
  if (clumps <= 1) return true;
  // Every cube of every column, against every cube of another clump.
  const cubes: Array<[number, number, number, number]> = [];
  h.forEach((row, y) =>
    row.forEach((hh, x) => {
      for (let z = 0; z < hh; z++) cubes.push([x, y, z, comp[y]![x]!]);
    }),
  );
  for (const [x, y, z, c] of cubes)
    for (const [x2, y2, z2, c2] of cubes) {
      if (c2 <= c) continue;
      const [dx, dy, dz] = [x2 - x, y2 - y, z2 - z];
      if (Math.abs(dx - dy) <= 2 && Math.abs(dx - dz) <= 2 && Math.abs(dy - dz) <= 2) return false;
    }
  return true;
}

/**
 * Rule 5 (the owner, round 9: Normal rounds 3, 5 and 8): the picture must prove the count both ways. An empty spot
 * where a cube could hide without changing the picture (behind a wall, or behind a stack two high, so you'd never know
 * whether the row behind it is 4 or 5) is unfair. So: one more cube on top of any spot of the 5 × 5 floor must always
 * change the picture. True when it wouldn't somewhere (the pile, standing at `at`, is unknowable).
 */
export function unknowable(h: number[][], at: [number, number]): boolean {
  const F = Array.from({ length: STACKED_FLOOR }, (_, y) =>
    Array.from({ length: STACKED_FLOOR }, (_, x) => h[y - at[1]]?.[x - at[0]] ?? 0),
  );
  const top = Math.max(...F.flat()) + 2;
  for (let y = 0; y < STACKED_FLOOR; y++)
    for (let x = 0; x < STACKED_FLOOR; x++) {
      // (One more cube can only change the picture where it would be drawn: its own little hexagon.)
      const z = F[y]![x]!;
      const a0 = x - y;
      const b0 = x + y - 2 * z;
      let same = true;
      for (let i = a0 - 2; i <= a0 + 1 && same; i++)
        for (let j = b0 - 3; j <= b0 + 3 && same; j++) {
          if ((((i - j) % 2) + 2) % 2) continue;
          for (const a of [i + 2 / 3, i + 4 / 3]) {
            const before = nearestFace(F, a, j, top);
            F[y]![x]!++;
            const after = nearestFace(F, a, j, top);
            F[y]![x]!--;
            if (before !== after) {
              same = false;
              break;
            }
          }
        }
      if (same) return true;
    }
  return false;
}

/** Rules 1-4: every stack's top shows, the picture can't be a different pile, no false walls, real gaps show. */
export function looksRight(h: number[][]): boolean {
  return unfairStacks(h).length === 0 && !ambiguous(h) && !falseWall(h) && apart(h);
}

/** Rule 5: every place on the floor this pile could stand where no cube could hide. */
export function fairPlaces(h: number[][]): Array<[number, number]> {
  const room = STACKED_FLOOR - h.length;
  const out: Array<[number, number]> = [];
  for (let y = 0; y <= room; y++)
    for (let x = 0; x <= room; x++) if (!unknowable(h, [x, y])) out.push([x, y]);
  return out;
}

// --- #68's generator (the mockup's makePile): #74 kept it only for the page's picture (/stacked); the room and the
// bank use ./stackedMaker.ts ---

function shuffled<T>(items: T[], r: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** A staircase from the back corner: each stack as tall as the shorter of the two behind it, or a little less. */
function staircase(r: () => number, n: number, maxH: number, drop: number): number[][] {
  const h = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const cap = Math.min(y ? h[y - 1]![x]! : maxH, x ? h[y]![x - 1]! : maxH);
      h[y]![x] = Math.max(0, cap - (r() < drop ? 1 : 0) - (r() < drop / 4 ? 1 : 0));
    }
  return h;
}

const total = (h: number[][]) => pileCount({ heights: h });

/**
 * The mockup's pile for a round from a seed. Usually fair and in range, but not always (it gives up after a while and
 * keeps the closest): the set's script keeps only the piles that pass every check, as the tests do.
 */
export function makePile(seed: number, round: StackedRoundRule): StackedPile {
  const r = rng(seed);
  const n = round.size;
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
  let heights: number[][];
  // Where it stands on the floor matters too (a block two high anywhere but the back corner leaves a spot behind it
  // where a cube could hide): it stands only where no cube could, chosen at random from those.
  let at: [number, number] = [0, 0];
  if (round.pattern) {
    const { layers, minGaps: gaps } = round.pattern;
    // One gap at a time, kept only if the picture still looks right (a gap hidden behind the block would be unfair,
    // and one on the right or front edge makes a false wall); again with a new order if they didn't all fit.
    const full = () => Array.from({ length: n }, () => Array.from({ length: n }, () => layers));
    heights = full();
    const places = fairPlaces(full());
    for (let attempt = 0; attempt < 60 && places.length; attempt++) {
      at = pick(places);
      heights = full();
      let made = 0;
      for (const i of shuffled(
        Array.from({ length: n * n }, (_, k) => k),
        r,
      )) {
        if (made === gaps) break;
        const [x, y] = [i % n, Math.floor(i / n)];
        heights[y]![x] = layers - 1;
        if (!looksRight(heights) || unknowable(heights, at)) heights[y]![x] = layers;
        else made++;
      }
      if (made === gaps) break;
    }
  } else {
    // Built to be fair, not tried until it happens to be: a staircase first, every stack no taller than the ones
    // behind it (so every top shows, no false walls, no gap to hide in), then dents knocked into it at random, each
    // kept only if the picture still proves the count.
    const ok = (h: number[][]) => looksRight(h) && fairPlaces(h).length > 0;
    const miss = (h: number[][]) => Math.max(0, round.min! - total(h), total(h) - round.max!);
    let best: number[][] | null = null;
    heights = staircase(r, n, round.maxHeight!, 0.2);
    for (let i = 0; i < 2000; i++) {
      const h = staircase(r, n, round.maxHeight!, 0.1 + r() * 0.35);
      if (total(h) < round.min! || !ok(h)) continue;
      const dents = Math.floor(r() * n * n * 0.6);
      for (let d = 0; d < dents * 3 && total(h) > round.min!; d++) {
        const [x, y] = [Math.floor(r() * n), Math.floor(r() * n)];
        if (!h[y]![x]) continue;
        h[y]![x]!--;
        if (!ok(h)) h[y]![x]!++;
        else if (d >= dents) break;
      }
      // (If none lands in the range, the fair one closest to it.)
      if (!best || miss(h) < miss(best)) best = h;
      if (miss(h) === 0) break;
    }
    if (best) heights = best;
    const places = fairPlaces(heights);
    if (places.length) at = pick(places);
  }
  const spots = shuffled(
    heights.flatMap((row, y) => row.map((h, x) => ({ x, y, z: h }))),
    r,
  );
  // Balls on the floor where there's room, else on top of stacks; never two on one spot.
  const floor = spots.filter((s) => s.z === 0);
  const tops = spots.filter((s) => s.z > 0);
  const balls = [...floor.slice(0, Math.ceil(round.balls / 2)), ...tops].slice(0, round.balls);
  return { heights, at, balls };
}
