/**
 * Stacked (#68 P3): makes the fixed pile set, src/stackedSet.ts, ahead of time (the room never makes piles: the free
 * plan allows about 10 ms of computer time a message). For each round of each level it runs the mockup's generator
 * from seed after seed and keeps a pile only if it passes all five fairness rules, lands in its round's range (or has
 * all its pattern's gaps) and has its round's balls; 100 different piles a round where there are that many, else the
 * different ones there are, repeated in the order they came. The same seeds always make the same set.
 *
 * Run from the repository's root: node packages/shared/scripts/make-stacked-piles.ts, then pnpm format.
 */
import { writeFileSync } from "node:fs";
import {
  STACKED_LEVELS,
  STACKED_FLOOR,
  encodePile,
  looksRight,
  makePile,
  pileCount,
  unknowable,
  type StackedDifficulty,
  type StackedPile,
  type StackedRoundRule,
} from "../src/stackedPiles.ts";

const PER_ROUND = 100;
/** How many seeds to try for a round before settling for repeats. */
const TRIES = 4000;
const LEVELS: StackedDifficulty[] = ["easy", "normal", "hard"];

/** Every check the set's test makes. */
function fits(p: StackedPile, rule: StackedRoundRule): boolean {
  const h = p.heights;
  const count = pileCount(p);
  if (p.at[0] + rule.size > STACKED_FLOOR || p.at[1] + rule.size > STACKED_FLOOR) return false;
  if (!looksRight(h) || unknowable(h, p.at)) return false;
  if (rule.pattern) {
    const { layers, gaps } = rule.pattern;
    if (h.flat().filter((x) => x === layers - 1).length !== gaps) return false;
    if (h.flat().some((x) => x !== layers && x !== layers - 1)) return false;
  } else {
    if (count < rule.min! || count > rule.max! || Math.max(...h.flat()) > rule.maxHeight!)
      return false;
  }
  if (p.balls.length !== rule.balls) return false;
  return new Set(p.balls.map((b) => `${b.x},${b.y}`)).size === p.balls.length;
}

const out: Record<string, string[][]> = {};
const report: string[] = [];
const started = performance.now();
LEVELS.forEach((lv, li) => {
  out[lv] = STACKED_LEVELS[lv].map((rule, i) => {
    const fair: string[] = [];
    const distinct = new Set<string>();
    let tried = 0;
    for (let k = 0; k < TRIES && distinct.size < PER_ROUND; k++) {
      tried++;
      const p = makePile(68_000_000 + li * 1_000_000 + i * 10_000 + k, rule);
      if (!fits(p, rule)) continue;
      const code = encodePile(p);
      fair.push(code);
      distinct.add(code);
    }
    // 100 different ones, else every different one in the order they came, again and again.
    const kept = distinct.size >= PER_ROUND ? [...distinct].slice(0, PER_ROUND) : [];
    if (!kept.length) {
      const order = [...distinct];
      for (let j = 0; j < PER_ROUND; j++) kept.push(order[j % order.length]!);
    }
    report.push(
      `${lv} round ${i + 1}: ${distinct.size >= PER_ROUND ? 100 : distinct.size} different (${tried} seeds, ${fair.length} fair)`,
    );
    return kept;
  });
});

const body = LEVELS.map(
  (lv) =>
    `  ${lv}: [\n${out[lv]!.map((r) => `    [\n${r.map((c) => `      "${c}",`).join("\n")}\n    ],`).join("\n")}\n  ],`,
).join("\n");
const file = `// Made by packages/shared/scripts/make-stacked-piles.ts: don't edit by hand (run it again instead).
import { STACKED_LEVELS, decodePile, type StackedDifficulty, type StackedPile } from "./stackedPiles";

/**
 * Stacked (#68 P3): the fixed pile set, made ahead of time by scripts/make-stacked-piles.ts and checked pile by
 * pile by stackedSet.test.ts against the five fairness rules. 100 piles for each round of each level (3,000), each in
 * the set's format (see \`decodePile\`). The room picks one at random per round; it never makes piles itself (the free
 * plan allows about 10 ms of computer time a message).
 *
 * Only the room imports this (\`@magnolia/shared/stacked-set\`), so the website never carries the set.
 */
export const STACKED_SET: Record<StackedDifficulty, readonly (readonly string[])[]> = {
${body}
};

/** A pile of the set: \`level\`'s round \`index\` (0 = the first), pile \`id\` (0-99). */
export function stackedPile(level: StackedDifficulty, index: number, id: number): StackedPile {
  return decodePile(STACKED_SET[level][index]![id]!, STACKED_LEVELS[level][index]!);
}
`;
writeFileSync(new URL("../src/stackedSet.ts", import.meta.url), file);
console.log(report.join("\n"));
console.log(`Made in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
