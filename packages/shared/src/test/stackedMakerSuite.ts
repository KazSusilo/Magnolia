import { describe, expect, it } from "vitest";
import {
  STACKED_FLOOR,
  STACKED_LEVELS,
  STACKED_MAX_CHECKS,
  STACKED_SLICE_CHECKS,
  ambiguous,
  apart,
  falseWall,
  pileCount,
  stackedBuild,
  stackedFingerprint,
  stackedJob,
  stackedWork,
  unfairStacks,
  unknowable,
  type StackedDifficulty,
  type StackedJob,
  type StackedPile,
} from "../index";

/**
 * #74, the room's live piles (tests written from docs/specs/74-stacked-random.md before the code): 1,000 piles for
 * each round of a level, built the way the room builds them (in slices, each put down and picked up again as JSON,
 * as the room keeps it in its records), from fixed seeds so the statistics never flake. One file per level, so they
 * run side by side. The numbers are the spec's.
 */
export const PILES = 1000;

/** The spec's slice: at most 12 checks on a 3 × 3 pile, 4 on a 4 × 4, 2 on a 5 × 5 (P5). */
const SLICE: Record<number, number> = { 3: 12, 4: 4, 5: 2 };
/** P1, P12: the chi-square value's 99.9% line, by how many counts a round has. */
const CHI_LINE: Record<number, number> = { 3: 13.8, 4: 16.3, 5: 18.5, 6: 20.5, 7: 22.5, 9: 26.1 };
/** P6: the slices the room is sure to get in the quickest possible round (3.8 s). */
const SLICES_PER_ROUND = 7;

/**
 * These run without coverage (see package.json's test:coverage) but check 10,000 piles a level: CI's machines are
 * about 4× slower than the laptop, so each test gets 2 minutes.
 */
const HEAVY = 120_000;

/** A fixed, well-spread seed for pile `k` of a level's round `i`. */
export const seedFor = (level: StackedDifficulty, i: number, k: number) =>
  (Math.imul(k + 1, 2654435761) ^ Math.imul(i + 11, 40503) ^ (level.length * 7919)) >>> 0;

interface Built {
  pile: StackedPile;
  checks: number;
  slices: number;
  /** The most checks any one slice did. */
  most: number;
}

/** Builds pile `k` of round `i` in the room's slices, each picked up from JSON (as the room's records hold it). */
function build(level: StackedDifficulty, i: number, k: number): Built {
  const size = STACKED_LEVELS[level][i]!.size;
  let job: StackedJob = stackedJob(level, i, seedFor(level, i, k));
  let slices = 0;
  let most = 0;
  while (job.state === "building") {
    const before = job.checks;
    job = JSON.parse(JSON.stringify(stackedWork(job, SLICE[size]!))) as StackedJob;
    slices++;
    most = Math.max(most, job.checks - before);
    if (slices > 10_000) throw new Error("never finished");
  }
  if (job.state !== "done") throw new Error(`${level} round ${i + 1}, pile ${k}: gave up`);
  return { pile: job.pile!, checks: job.checks, slices, most };
}

/** What's wrong with a pile for its round (P3: the five rules, its range or pattern, its balls). */
export function problemsOf(level: StackedDifficulty, i: number, p: StackedPile): string[] {
  const rule = STACKED_LEVELS[level][i]!;
  const out: string[] = [];
  const h = p.heights;
  const count = pileCount(p);
  if (h.length !== rule.size || h.some((row) => row.length !== rule.size)) out.push("wrong size");
  if (p.at[0] + rule.size > STACKED_FLOOR || p.at[1] + rule.size > STACKED_FLOOR)
    out.push("off the floor");
  if (unfairStacks(h).length) out.push("rule 1");
  if (ambiguous(h)) out.push("rule 2");
  if (falseWall(h)) out.push("rule 3");
  if (!apart(h)) out.push("rule 4");
  if (unknowable(h, p.at)) out.push("rule 5");
  if (rule.pattern) {
    const { layers, minGaps, maxGaps } = rule.pattern;
    const flat = h.flat();
    const gaps = flat.filter((x) => x === layers - 1).length;
    if (gaps < minGaps || gaps > maxGaps) out.push(`${gaps} missing`);
    if (flat.some((x) => x !== layers && x !== layers - 1)) out.push("not its pattern");
  } else {
    if (count < rule.min! || count > rule.max!) out.push(`${count} cubes`);
    if (Math.max(...h.flat()) > rule.maxHeight!) out.push("too tall");
  }
  if (p.balls.length !== rule.balls) out.push("balls");
  if (new Set(p.balls.map((b) => `${b.x},${b.y}`)).size !== p.balls.length) out.push("two balls");
  for (const b of p.balls) if (b.z !== h[b.y]![b.x]!) out.push("a ball floating");
  return out;
}

/** The counts a round can have, smallest first. */
function countsOf(level: StackedDifficulty, i: number): number[] {
  const r = STACKED_LEVELS[level][i]!;
  const [lo, hi] = r.pattern
    ? [
        r.size * r.size * r.pattern.layers - r.pattern.maxGaps,
        r.size * r.size * r.pattern.layers - r.pattern.minGaps,
      ]
    : [r.min!, r.max!];
  return Array.from({ length: hi - lo + 1 }, (_, j) => lo + j);
}

/**
 * The whole suite for one level. `floors` are P12's: at least this many different piles in 1,000 for each round (90%
 * of what the spec measured, rounded down).
 */
export function makerSuite(level: StackedDifficulty, floors: readonly number[]) {
  // (Built once, used by every test below: 10,000 piles.)
  const built: Built[][] = STACKED_LEVELS[level].map((_r, i) =>
    Array.from({ length: PILES }, (_x, k) => build(level, i, k)),
  );

  describe(`#74 ${level}: 1,000 live piles a round`, () => {
    it.each(STACKED_LEVELS[level].map((_r, i) => i + 1))(
      "P3: round %i: every pile passes the five rules, fits its round, its balls in place",
      (n) => {
        const problems = built[n - 1]!.flatMap((b, k) =>
          problemsOf(level, n - 1, b.pile).map((why) => `pile ${k}: ${why}`),
        );
        expect(problems).toEqual([]);
      },
      HEAVY,
    );

    it.each(STACKED_LEVELS[level].map((_r, i) => i + 1))(
      "P1, P2, P12: round %i: every count in its range is as likely as any other (chi-square under its 99.9% line; each share 0.5×-1.5× even; both ends seen)",
      (n) => {
        const counts = countsOf(level, n - 1);
        const seen = new Map<number, number>(counts.map((c) => [c, 0]));
        for (const b of built[n - 1]!) {
          const c = pileCount(b.pile);
          expect(seen.has(c), `${c} cubes is out of range`).toBe(true);
          seen.set(c, seen.get(c)! + 1);
        }
        const even = PILES / counts.length;
        const chi = [...seen.values()].reduce((s, o) => s + (o - even) ** 2 / even, 0);
        expect(chi).toBeLessThan(CHI_LINE[counts.length]!);
        for (const [c, o] of seen) {
          expect(o, `${c} cubes`).toBeGreaterThanOrEqual(0.5 * even);
          expect(o, `${c} cubes`).toBeLessThanOrEqual(1.5 * even);
        }
      },
      HEAVY,
    );

    it.each(STACKED_LEVELS[level].map((_r, i) => i + 1))(
      "P4, P12: round %i: at least its floor of different piles in 1,000",
      (n) => {
        const different = new Set(built[n - 1]!.map((b) => stackedFingerprint(b.pile))).size;
        expect(different).toBeGreaterThanOrEqual(floors[n - 1]!);
      },
      HEAVY,
    );

    it(
      "P5: no slice does more than 12 / 4 / 2 checks (3 × 3 / 4 × 4 / 5 × 5); no pile needs 400",
      () => {
        expect(STACKED_SLICE_CHECKS).toEqual({ 3: 12, 4: 4, 5: 2 });
        expect(STACKED_MAX_CHECKS).toBe(400);
        STACKED_LEVELS[level].forEach((r, i) => {
          for (const b of built[i]!) {
            expect(b.most).toBeLessThanOrEqual(SLICE[r.size]!);
            expect(b.checks).toBeLessThan(400);
          }
        });
      },
      HEAVY,
    );

    it(
      "P5: stopped and picked up after every single check, a pile is the same as built straight through (30 seeds a round)",
      () => {
        STACKED_LEVELS[level].forEach((_r, i) => {
          for (let k = 0; k < 30; k++) {
            let job = stackedJob(level, i, seedFor(level, i, k));
            while (job.state === "building")
              job = JSON.parse(JSON.stringify(stackedWork(job, 1))) as StackedJob;
            const straight = stackedBuild(level, i, seedFor(level, i, k));
            expect(job.pile).toEqual(straight.pile);
            expect(job.pile).toEqual(built[i]![k]!.pile);
          }
        });
        // (Every check is a JSON round trip, so 30 a round; all 1,000 a round are built in slices, above.)
      },
      HEAVY,
    );

    it(
      "P6, P7: 1,000 games at the quickest pace, 7 slices a round: at most 10 of 10,000 rounds late (take the bank)",
      () => {
        let late = 0;
        for (let k = 0; k < PILES; k++) {
          // (Round 1's pile is built before the game; rounds 2-10 in order from Ready.)
          let done = 0;
          for (let i = 1; i < 10; i++) {
            done += built[i]![k]!.slices;
            if (done > SLICES_PER_ROUND * i) late++;
          }
        }
        expect(late).toBeLessThanOrEqual(10);
      },
      HEAVY,
    );
  });
}

/** The parts that don't need 10,000 piles. */
export function makerBasics() {
  // (Under coverage on CI these run several times slower than on the laptop.)
  describe("#74: the generator's basics", { timeout: HEAVY }, () => {
    it("P5: the work is resumable and never changes the job it was given (the room keeps the old one until saved)", () => {
      const job = stackedJob("hard", 9, 12345);
      const copy = JSON.parse(JSON.stringify(job)) as StackedJob;
      const after = stackedWork(job, 2);
      expect(job).toEqual(copy);
      expect(after.checks).toBeGreaterThan(0);
      expect(after.checks).toBeLessThanOrEqual(2);
    });
    it("P5: the check limit is 400 unless a test says otherwise", () => {
      expect(stackedJob("hard", 9, 1).maxChecks).toBe(400);
      expect(stackedJob("easy", 0, 1, { maxChecks: 3 }).maxChecks).toBe(3);
    });
    it("P5: a pile that isn't done within its check limit is given up (and never done after)", () => {
      // (A seed whose pile needs more than 3 checks, given only 3.)
      const seed = Array.from({ length: 200 }, (_x, k) => k).find(
        (k) => stackedBuild("hard", 9, k).checks > 3,
      )!;
      let job = stackedJob("hard", 9, seed, { maxChecks: 3 });
      for (let n = 0; n < 50 && job.state === "building"; n++) job = stackedWork(job, 2);
      expect(job.state).toBe("failed");
      expect(job.pile).toBeUndefined();
      expect(stackedWork(job, 2)).toEqual(job);
    });
    it("P4: the same seed makes the same pile; another seed (nearly always) another", () => {
      expect(stackedBuild("normal", 7, 1).pile).toEqual(stackedBuild("normal", 7, 1).pile);
      const many = new Set(
        Array.from({ length: 50 }, (_x, k) => stackedFingerprint(stackedBuild("hard", 9, k).pile!)),
      );
      expect(many.size).toBeGreaterThanOrEqual(48);
    });
    it("P4: a fingerprint is short and tells piles apart (where it stands and the balls too)", () => {
      const p: StackedPile = {
        heights: [
          [1, 1, 0],
          [1, 0, 0],
          [1, 0, 0],
        ],
        at: [0, 0],
        balls: [],
      };
      const f = stackedFingerprint(p);
      expect(f.length).toBeLessThanOrEqual(8);
      expect(stackedFingerprint({ ...p, at: [1, 0] })).not.toBe(f);
      expect(stackedFingerprint({ ...p, balls: [{ x: 1, y: 1, z: 0 }] })).not.toBe(f);
      expect(stackedFingerprint(JSON.parse(JSON.stringify(p)) as StackedPile)).toBe(f);
    });
    it("P3, P5: every round of every level, 3 piles each, built in slices: all five rules, its range or pattern, its balls (the 1,000-a-round runs are in stackedMaker.<level>.test.ts)", () => {
      for (const level of ["easy", "normal", "hard"] as const)
        STACKED_LEVELS[level].forEach((_r, i) => {
          for (let k = 0; k < 3; k++)
            expect(problemsOf(level, i, build(level, i, k).pile)).toEqual([]);
        });
    });
    it("a round that isn't in the table is refused", () => {
      expect(() => stackedJob("easy", 10, 1)).toThrow();
    });
  });
}
