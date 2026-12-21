/**
 * Stacked (#74): the room's live piles. A fair pile for a round, built from a seed in small pieces of work the room
 * can put down and pick up again (it keeps the job in its records between wake-ups, as JSON), so no wake-up does
 * more than a few checks of the five fairness rules (the free plan stops a wake-up at about 10 ms of computer time;
 * inside Cloudflare's runtime the clock stands still while code runs, so the work is counted in checks, not timed).
 * docs/specs/74-stacked-random.md has the promises.
 *
 * Two fixes over #68's generator (`makePile`, kept for the page's picture):
 * - the count is picked first, evenly from the round's range (or how many are missing, for a pattern), then a pile is
 *   built with exactly that many (P1, P2): #68's dents stopped at the range's minimum about half the time;
 * - each try starts from a staircase within `near` cubes of that count (3), so few dents are needed (P5, P12).
 */
import {
  STACKED_LEVELS,
  encodePile,
  fairPlaces,
  looksRight,
  pileCount,
  unknowable,
  type StackedBall,
  type StackedDifficulty,
  type StackedPile,
  type StackedRoundRule,
} from "./stackedPiles";

/** P5: the most checks one slice (one wake-up) may do, by the pile's size: about 3 ms on a laptop each. */
export const STACKED_SLICE_CHECKS: Readonly<Record<number, number>> = { 3: 12, 4: 4, 5: 2 };
/** P5: a pile that isn't built after this many checks is given up (its round takes a bank pile). */
export const STACKED_MAX_CHECKS = 400;
/** P5, P12: each try starts from a staircase within this many cubes of the count. */
export const STACKED_NEAR = 3;
/** How many staircases one check's worth of work may try (each is a few microseconds: no rule is run). */
const STAIRCASES_PER_CHECK = 500;

/** P5: a slice's checks for a round's pile. */
export const stackedSliceChecks = (size: number) => STACKED_SLICE_CHECKS[size] ?? 1;

/** A pile being built: everything it needs to carry on, as plain JSON (the room keeps it in its records). */
export interface StackedJob {
  level: StackedDifficulty;
  index: number;
  state: "building" | "done" | "failed";
  /** The random numbers' state (mulberry32: one 32-bit number). Never sent (P8). */
  rng: number;
  /** The count it must have (a random round), or how many are missing (a pattern). */
  target: number;
  checks: number;
  maxChecks: number;
  near: number;
  /** The pile so far (a random round's staircase being dented; a pattern's block with its gaps so far). */
  heights: number[][] | null;
  /** Where it can stand: a random round's from its last check; a pattern's block's, then the one picked (`at`). */
  places: Array<[number, number]> | null;
  at: [number, number] | null;
  /** A random round: dents tried on this staircase. A pattern: the spots in the order they're tried, and how far. */
  tries: number;
  order: number[] | null;
  made: number;
  pile?: StackedPile;
}

function ruleOf(level: StackedDifficulty, index: number): StackedRoundRule {
  const rule = STACKED_LEVELS[level][index];
  if (!rule) throw new Error(`No round ${index + 1} in ${level}`);
  return rule;
}

/** The next random number in [0, 1) (mulberry32, as #68's `rng`), moving the job's state on. */
function random(job: StackedJob): number {
  const a = (job.rng + 0x6d2b79f5) >>> 0;
  job.rng = a;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(job: StackedJob, xs: readonly T[]) => xs[Math.floor(random(job) * xs.length)]!;

/**
 * A new job for a round's pile, from a seed (the room's: secure and new for every pile, P4). Its count (or how many
 * are missing) is picked first, evenly (P1, P2). `maxChecks` and `near` are for the tests and the measurements only.
 */
export function stackedJob(
  level: StackedDifficulty,
  index: number,
  seed: number,
  opts: { maxChecks?: number; near?: number } = {},
): StackedJob {
  const rule = ruleOf(level, index);
  const job: StackedJob = {
    level,
    index,
    state: "building",
    rng: seed >>> 0,
    target: 0,
    checks: 0,
    maxChecks: opts.maxChecks ?? STACKED_MAX_CHECKS,
    near: opts.near ?? STACKED_NEAR,
    heights: null,
    places: null,
    at: null,
    tries: 0,
    order: null,
    made: 0,
  };
  const [lo, hi] = rule.pattern
    ? [rule.pattern.minGaps, rule.pattern.maxGaps]
    : [rule.min!, rule.max!];
  job.target = lo + Math.floor(random(job) * (hi - lo + 1));
  return job;
}

const total = (h: number[][]) => pileCount({ heights: h });

/** #68's staircase: from the back corner, each stack as tall as the shorter of the two behind it, or a little less. */
function staircase(job: StackedJob, n: number, maxH: number, drop: number): number[][] {
  const h = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const cap = Math.min(y ? h[y - 1]![x]! : maxH, x ? h[y]![x - 1]! : maxH);
      h[y]![x] = Math.max(0, cap - (random(job) < drop ? 1 : 0) - (random(job) < drop / 4 ? 1 : 0));
    }
  return h;
}

/** Rules 1-5 for a random round's pile: where it can stand, or null if it's unfair. One check. */
function fairOf(job: StackedJob, h: number[][]): Array<[number, number]> | null {
  job.checks++;
  if (!looksRight(h)) return null;
  const places = fairPlaces(h);
  return places.length ? places : null;
}

/** Done: where it stands and its balls (#68's: on the floor where there's room, else on stacks; one a spot). */
function finish(job: StackedJob, rule: StackedRoundRule, h: number[][], at: [number, number]) {
  const spots = h.flatMap((row, y) => row.map((z, x) => ({ x, y, z })));
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(random(job) * (i + 1));
    [spots[i], spots[j]] = [spots[j]!, spots[i]!];
  }
  const floor = spots.filter((s) => s.z === 0);
  const tops = spots.filter((s) => s.z > 0);
  const balls: StackedBall[] = [...floor.slice(0, Math.ceil(rule.balls / 2)), ...tops].slice(
    0,
    rule.balls,
  );
  job.pile = { heights: h, at, balls };
  job.state = "done";
  job.heights = null;
  job.places = null;
  job.order = null;
}

/** One step of a random round: at most one check. */
function stepRange(job: StackedJob, rule: StackedRoundRule) {
  const n = rule.size;
  if (!job.heights) {
    // A staircase within `near` cubes of the count (cheap: no rule is run), then its first check.
    for (let k = 0; k < STAIRCASES_PER_CHECK; k++) {
      const h = staircase(job, n, rule.maxHeight!, 0.1 + random(job) * 0.35);
      const t = total(h);
      if (t < job.target || t > job.target + job.near) continue;
      const places = fairOf(job, h);
      if (!places) return;
      job.heights = h;
      job.places = places;
      job.tries = 0;
      if (t === job.target) finish(job, rule, h, pick(job, places));
      return;
    }
    job.checks++; // (none near enough: that much trying counts as a check)
    return;
  }
  const h = job.heights;
  if (job.tries >= 4 * n * n) {
    job.heights = null; // (stuck: a new staircase)
    return;
  }
  job.tries++;
  const filled: number[] = [];
  for (let k = 0; k < n * n; k++) if (h[Math.floor(k / n)]![k % n]! > 0) filled.push(k);
  const k = pick(job, filled);
  const [x, y] = [k % n, Math.floor(k / n)];
  h[y]![x]!--;
  const places = fairOf(job, h);
  if (!places) {
    h[y]![x]!++;
    return;
  }
  job.places = places;
  if (total(h) === job.target) finish(job, rule, h, pick(job, places));
}

/** One step of a pattern round: at most one check. */
function stepPattern(job: StackedJob, rule: StackedRoundRule) {
  const n = rule.size;
  const { layers } = rule.pattern!;
  const full = () => Array.from({ length: n }, () => Array.from({ length: n }, () => layers));
  if (!job.places) {
    job.checks++;
    const places = fairPlaces(full());
    if (!places.length) job.state = "failed";
    else job.places = places;
    return;
  }
  if (!job.order) {
    // A new try: where it stands, and the order the spots are tried in.
    job.at = pick(job, job.places);
    job.heights = full();
    const order = Array.from({ length: n * n }, (_, k) => k);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random(job) * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    job.order = order;
    job.tries = 0;
    job.made = 0;
  }
  const h = job.heights!;
  const k = job.order[job.tries++]!;
  const [x, y] = [k % n, Math.floor(k / n)];
  h[y]![x] = layers - 1;
  job.checks++;
  if (!looksRight(h) || unknowable(h, job.at!)) h[y]![x] = layers;
  else job.made++;
  if (job.made === job.target) finish(job, rule, h, job.at!);
  else if (job.tries >= n * n) job.order = null; // (they didn't all fit: again, a new order)
}

/**
 * P5: carries on building for at most `checks` checks (one slice), and returns the job as it then is. The job it was
 * given is left as it was (the room keeps that until the new one is saved). Past its check limit it's given up.
 */
export function stackedWork(given: StackedJob, checks: number): StackedJob {
  const job = structuredClone(given);
  if (job.state !== "building") return job;
  const rule = ruleOf(job.level, job.index);
  const stop = job.checks + checks;
  while (job.state === "building" && job.checks < stop) {
    if (rule.pattern) stepPattern(job, rule);
    else stepRange(job, rule);
  }
  if (job.state === "building" && job.checks >= job.maxChecks) job.state = "failed";
  if (job.state === "failed") {
    job.heights = null;
    job.places = null;
    job.order = null;
  }
  return job;
}

/** A round's pile built straight through (the bank's script, the tests). */
export function stackedBuild(
  level: StackedDifficulty,
  index: number,
  seed: number,
  opts: { maxChecks?: number; near?: number } = {},
): StackedJob {
  return stackedWork(stackedJob(level, index, seed, opts), Number.MAX_SAFE_INTEGER);
}

/** P10: the most slices (building alarms) a room does in an hour; past it, rounds take the bank. */
export const STACKED_SLICES_PER_HOUR = 1000;
/** P4: how many of the last piles shown a room remembers (its last 3 games). */
export const STACKED_RECENT = 30;
/** P5: a slice found started this many times and never finished (cut off) gives its pile up. */
export const STACKED_CUT_OFFS = 2;
/** P4: a pile built that many times over and still one shown lately gives up too (the bank, not one of those). */
export const STACKED_REPEATS = 3;

/** P4: a short fingerprint of a pile (its heights, where it stands, its balls), for "not shown lately". */
export function stackedFingerprint(p: StackedPile): string {
  return stackedCodeFingerprint(encodePile(p));
}

/** The same, from a pile in the set's format (`encodePile`). */
export function stackedCodeFingerprint(code: string): string {
  let h = 0x811c9dc5;
  for (const c of code) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 0).toString(36);
}
