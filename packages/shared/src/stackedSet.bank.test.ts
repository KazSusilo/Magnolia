import { describe, expect, it } from "vitest";
import {
  STACKED_FLOOR,
  STACKED_LEVELS,
  ambiguous,
  apart,
  falseWall,
  picture,
  pileCount,
  unfairStacks,
  unknowable,
  type StackedDifficulty,
} from "./index";
import { STACKED_SET, stackedPile } from "./stackedSet";

/**
 * #68 P3, #74 P7: every pile of the fixed set, all 3,000, against the five rules, its round's range or pattern, and
 * its balls (moved from stackedSet.test.ts by #85 P2, unchanged). A heavy test: it runs without coverage
 * (`test:heavy`), where it's about 12× faster; the rules themselves are tested, covered, in stackedSet.test.ts.
 */

const LEVELS: StackedDifficulty[] = ["easy", "normal", "hard"];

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
