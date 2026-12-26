import { describe, expect, it } from "vitest";
import {
  FAIR_SEEN,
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
  type StackedPile,
} from "./index";
import { STACKED_SET, stackedPile } from "./stackedSet";

/**
 * (#85 P2: the sweep over every pile of the set, all 3,000, is stackedSet.bank.test.ts: it runs without coverage,
 * where it's 12× faster; the rules and the format stay here, covered.)
 *
 * #68 P3: the piles are fair, you can always count them (tests written from docs/specs/68-stacked.md before the
 * code). Every pile of the fixed set, all 3,000, against the five rules, its round's range or pattern, and its balls;
 * the rules themselves against the owner's own known-bad piles (the mockup's proof page). Numbers: 100 piles a round,
 * 10 rounds, 3 levels; a stack's top shows at least 20%; the floor is 5 × 5.
 */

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

describe("#68 P3: a pile of the set, by its level, round and number (#85 P2: covered here; the 3,000 in the bank test)", () => {
  it("is that round's pile, decoded, and fits the round's rule", () => {
    const rule = STACKED_LEVELS.normal[4]!;
    const p = stackedPile("normal", 4, 37);
    expect(p).toEqual(decodePile(STACKED_SET.normal[4]![37]!, rule));
    expect(looksRight(p.heights)).toBe(true);
    expect(unknowable(p.heights, p.at)).toBe(false);
  });
});
