import { describe, expect, it } from "vitest";
import {
  FAIR_SEEN,
  STACKED_FLOOR,
  STACKED_LEVELS,
  ambiguous,
  apart,
  decodePile,
  encodePile,
  falseWall,
  looksRight,
  makePile,
  picture,
  pileCount,
  seen,
  unfairStacks,
  unknowable,
  type StackedDifficulty,
  type StackedPile,
} from "./index";
import { STACKED_SET, stackedPile } from "./stackedSet";

/**
 * #68 P3: the piles are fair, you can always count them (tests written from docs/specs/68-stacked.md before the
 * code). Every pile of the fixed set, all 3,000, against the five rules, its round's range or pattern, and its balls;
 * the rules themselves against the owner's own known-bad piles (the mockup's proof page). Numbers: 100 piles a round,
 * 10 rounds, 3 levels; a stack's top shows at least 20%; the floor is 5 × 5.
 */

const LEVELS: StackedDifficulty[] = ["easy", "normal", "hard"];

/** The owner's piles that fooled them (mockup rounds 6-10; CubesProof.tsx). */
// Easy round 3: "it should be 7, it says 6" (a stack of 2 at the back reads as 3 on the cube in front).
const OLD_R3 = [
  [2, 0, 1],
  [0, 0, 1],
  [0, 1, 1],
];
const ALT_R3 = [
  [0, 0, 1],
  [0, 3, 1],
  [0, 1, 1],
];
// Easy round 9: the "floating" cubes (a gap whose neighbours' sides line up into one taller stack).
const OLD_R9 = [
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 0],
  [0, 1, 1, 1],
];
// Normal rounds 3 and 8: "lifted" (separate clumps touching in the picture).
const OLD_N3 = [
  [2, 2, 0],
  [2, 0, 0],
  [1, 0, 1],
];
const OLD_N8 = [
  [0, 1, 0, 1],
  [0, 2, 0, 1],
  [3, 2, 0, 0],
  [1, 1, 0, 1],
];
// Normal round 5: a stack two high in front of a row that could be 4 or 5.
const OLD_N5 = [
  [1, 1, 1, 1, 1],
  [1, 1, 0, 1, 1],
  [0, 0, 0, 2, 0],
  [0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0],
];
const FULL_N5 = OLD_N5.map((row, y) => row.map((c, x) => (y === 1 && x === 2 ? 1 : c)));

const samePicture = (a: number[][], b: number[][]) => {
  const top = Math.max(...a.flat(), ...b.flat()) + 4;
  return picture(a, top, a.length + 4) === picture(b, top, b.length + 4);
};

describe("#68 P3: the five rules catch the owner's piles", () => {
  it("rule 1, every stack's top shows (20%): a lone cube shows all of itself; one buried behind a taller stack doesn't", () => {
    expect(FAIR_SEEN).toBe(0.2);
    expect(seen([[1]], 0, 0, 0)).toBe(1);
    // (The eye looks along (1, 1, 1): the cube at the back corner is right behind the stack of 2 in front of it.)
    const buried = [
      [1, 0, 0],
      [0, 2, 0],
      [0, 0, 0],
    ];
    expect(unfairStacks(buried)).toEqual([[0, 0]]);
    expect(looksRight(buried)).toBe(false);
  });
  it("rule 2, it can't be read as a different pile: Easy round 3 (6 cubes) has the picture of 7", () => {
    expect(samePicture(OLD_R3, ALT_R3)).toBe(true);
    expect(pileCount({ heights: OLD_R3 })).toBe(6);
    expect(pileCount({ heights: ALT_R3 })).toBe(7);
    expect(ambiguous(OLD_R3)).toBe(true);
    expect(looksRight(OLD_R3)).toBe(false);
  });
  it("rule 3, no false walls: Easy round 9's floating cubes", () => {
    expect(falseWall(OLD_R9)).toBe(true);
    // From its definition, each way round (mutation testing): a gap with a cube behind it on one side and beside
    // it on the other, lined up into one "wall".
    expect(
      falseWall([
        [1, 0, 0],
        [1, 1, 0],
        [0, 0, 0],
      ]),
    ).toBe(true);
    expect(
      falseWall([
        [1, 1, 0],
        [0, 1, 0],
        [0, 0, 0],
      ]),
    ).toBe(true);
    expect(looksRight(OLD_R9)).toBe(false);
  });
  it("rule 4, separate clumps never touch in the picture: Normal rounds 3 and 8", () => {
    expect(apart(OLD_N3)).toBe(false);
    expect(apart(OLD_N8)).toBe(false);
    expect(looksRight(OLD_N3)).toBe(false);
    expect(looksRight(OLD_N8)).toBe(false);
    // From its definition, at its edge (mutation testing): two lone cubes touch in the picture when each of
    // |dx−dy|, |dx−dz| and |dy−dz| is 2 or less. Here one of the three is exactly 2 each time.
    const lone = (x: number, y: number) =>
      Array.from({ length: 3 }, (_, j) =>
        Array.from({ length: 3 }, (_, i) => ((i === x && j === y) || (i === 0 && j === 0) ? 1 : 0)),
      );
    expect(apart(lone(2, 0))).toBe(false); // dx 2, dy 0: |dx−dy| = 2
    expect(apart(lone(1, 2))).toBe(false); // dx 1, dy 2: |dy−dz| = 2
    expect(apart(lone(2, 1))).toBe(false); // dx 2, dy 1: |dx−dz| = 2
    // …and one step further is a real gap: dx 3 is apart.
    expect(
      apart([
        [1, 0, 0, 1],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ]),
    ).toBe(true);
    // (One clump is always apart.)
    expect(
      apart([
        [1, 1],
        [1, 0],
      ]),
    ).toBe(true);
  });
  it("rule 5, nowhere a cube could hide unseen: Normal round 5 has the same picture with its gap filled", () => {
    expect(samePicture(OLD_N5, FULL_N5)).toBe(true);
    expect(unknowable(OLD_N5, [0, 0])).toBe(true);
  });
  it("and a plain fair pile passes all five", () => {
    const fair = [
      [2, 1, 1],
      [1, 1, 0],
      [1, 0, 0],
    ];
    expect(looksRight(fair)).toBe(true);
  });
});

describe("#68 P3: the pile set's format", () => {
  const rule = STACKED_LEVELS.normal[7]!; // 4 × 4, one ball
  const p: StackedPile = {
    heights: [
      [2, 2, 1, 1],
      [2, 1, 1, 0],
      [1, 1, 1, 0],
      [1, 0, 0, 0],
    ],
    at: [1, 0],
    balls: [{ x: 3, y: 2, z: 0 }],
  };
  it("a pile is its heights, where it stands and its balls' spots, in digits", () => {
    expect(encodePile(p)).toBe("2211211011101000" + "10" + "32");
    expect(decodePile("2211211011101000" + "10" + "32", rule)).toEqual(p);
  });
  it("a ball on a stack rests on its top", () => {
    expect(decodePile("2211211011101000" + "10" + "00", rule).balls).toEqual([
      { x: 0, y: 0, z: 2 },
    ]);
  });
  it.each([
    ["too short", "2211211011101000" + "10"],
    ["too long", "2211211011101000" + "10" + "321"],
    ["not a digit", "2211211011101x00" + "10" + "32"],
    ["off the floor", "2211211011101000" + "20" + "32"],
    ["a ball off the pile", "2211211011101000" + "10" + "42"],
  ])("refuses a pile that doesn't fit its round: %s", (_why, code) => {
    expect(() => decodePile(code, rule)).toThrow();
  });
});

describe("#68 P3: every pile in the set is fair (all 3,000; #74 P7: the bank, remade for the new table)", () => {
  it("100 piles for each round of each level, all different within a round (#74 P7)", () => {
    for (const lv of LEVELS) {
      expect(STACKED_SET[lv]).toHaveLength(10);
      for (const round of STACKED_SET[lv]) {
        expect(round).toHaveLength(100);
        expect(new Set(round).size).toBe(100);
      }
    }
  });

  describe.each(LEVELS)("%s", (lv) => {
    it.each(STACKED_LEVELS[lv].map((rule, i) => [i + 1, rule] as const))(
      "round %i: every pile passes the five rules, fits its round, its balls in place",
      (n, rule) => {
        const problems: string[] = [];
        STACKED_SET[lv][n - 1]!.forEach((_code, id) => {
          const p = stackedPile(lv, n - 1, id);
          const say = (why: string) => problems.push(`${lv} round ${n}, pile ${id}: ${why}`);
          const h = p.heights;
          const count = pileCount(p);
          // Its size, standing on the 5 × 5 floor.
          if (h.length !== rule.size || h.some((row) => row.length !== rule.size))
            say("wrong size");
          if (p.at[0] + rule.size > STACKED_FLOOR || p.at[1] + rule.size > STACKED_FLOOR)
            say("off the floor");
          // The five rules.
          if (unfairStacks(h).length) say("a stack's top doesn't show (rule 1)");
          if (ambiguous(h)) say("could be read as a different pile (rule 2)");
          if (falseWall(h)) say("a false wall (rule 3)");
          if (!apart(h)) say("clumps touch in the picture (rule 4)");
          if (unknowable(h, p.at)) say("a cube could hide (rule 5)");
          // Its range, or its pattern with all its gaps.
          if (rule.pattern) {
            // (#74 P2: how many are missing comes from the round's range.)
            const { layers, minGaps, maxGaps } = rule.pattern;
            const flat = h.flat();
            const gaps = flat.filter((x) => x === layers - 1).length;
            if (gaps < minGaps || gaps > maxGaps) say(`${gaps} missing, out of its range`);
            if (flat.some((x) => x !== layers && x !== layers - 1)) say("not its pattern");
            if (count !== rule.size * rule.size * layers - gaps) say("the pattern's count");
          } else {
            if (count < rule.min! || count > rule.max!) say(`${count} cubes, out of range`);
            if (Math.max(...h.flat()) > rule.maxHeight!) say("too tall");
          }
          // The balls: the round's number, one a spot, on the floor or a stack's top.
          if (p.balls.length !== rule.balls) say("the wrong number of balls");
          const spots = new Set(p.balls.map((b) => `${b.x},${b.y}`));
          if (spots.size !== p.balls.length) say("two balls on one spot");
          for (const b of p.balls) if (b.z !== h[b.y]![b.x]!) say("a ball floating or sunk");
        });
        expect(problems).toEqual([]);
      },
      // (A budget, not a check: 100 piles, the same work everywhere. #84: on CI, with the three packages' tests now
      // side by side on its 4 cores, a round took up to 7.2 s, over the 5 s default; at most 2.1 s when it ran first.)
      30_000,
    );
  });

  // (25 whole pictures a pile: too slow for all 3,000 under coverage on CI's machines (about 4× slower than a
  // laptop), so the first 10 of every round, 300 piles.)
  it.each(LEVELS)(
    "rule 5 again, the long way, for the first 10 piles of every %s round: one more cube on any spot of the floor changes the whole picture",
    (lv) => {
      const problems: string[] = [];
      STACKED_LEVELS[lv].forEach((_rule, i) => {
        for (let id = 0; id < 10; id++) {
          const p = stackedPile(lv, i, id);
          const floor = Array.from({ length: STACKED_FLOOR }, (_, y) =>
            Array.from(
              { length: STACKED_FLOOR },
              (_, x) => p.heights[y - p.at[1]]?.[x - p.at[0]] ?? 0,
            ),
          );
          // (The same frame for both pictures: as tall as the pile with a cube more, and a margin.)
          const top = Math.max(...floor.flat()) + 5;
          const span = STACKED_FLOOR + 4;
          const before = picture(floor, top, span);
          for (let y = 0; y < STACKED_FLOOR; y++)
            for (let x = 0; x < STACKED_FLOOR; x++) {
              floor[y]![x]!++;
              if (picture(floor, top, span) === before)
                problems.push(`${lv} round ${i + 1}, pile ${id}: a cube could hide at ${x},${y}`);
              floor[y]![x]!--;
            }
        }
      });
      expect(problems).toEqual([]);
    },
    60_000,
  );
});

describe("#68's generator, kept for the page's picture (#73)", () => {
  // (#74: the room and the bank use the new generator, ./stackedMaker.ts, tested in stackedMaker*.test.ts. The page's
  // picture still draws the mockup's own piles: Easy round 2's rule, seeds 7 to 11.)
  it("makes fair piles for Easy round 2, the same from the same seed", () => {
    const rule = STACKED_LEVELS.easy[1]!;
    for (let seed = 7; seed <= 11; seed++) {
      const p = makePile(seed, rule);
      expect(looksRight(p.heights)).toBe(true);
      expect(unknowable(p.heights, p.at)).toBe(false);
      expect(decodePile(encodePile(p), rule)).toEqual(p);
      expect(makePile(seed, rule)).toEqual(p);
    }
  });
});
