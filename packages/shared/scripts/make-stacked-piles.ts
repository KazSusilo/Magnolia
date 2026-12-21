/**
 * Stacked: makes the bank, src/stackedSet.ts, ahead of time (#68 P3; #74 P7: the room builds its piles live, and the
 * bank is only a rare fallback). For each round of each level it builds piles with the room's own generator
 * (src/stackedMaker.ts) from seed after seed and keeps 100 different ones, each passing all five fairness rules
 * (its test checks them again). The same seeds always make the same bank.
 *
 * Run from the repository's root: npx tsx packages/shared/scripts/make-stacked-piles.ts, then pnpm format.
 */
import { writeFileSync } from "node:fs";
import { STACKED_LEVELS, encodePile, type StackedDifficulty } from "../src/stackedPiles.ts";
import { stackedBuild } from "../src/stackedMaker.ts";

const PER_ROUND = 100;
/** How many seeds to try for a round. */
const TRIES = 4000;
const LEVELS: StackedDifficulty[] = ["easy", "normal", "hard"];

const out: Record<string, string[][]> = {};
const report: string[] = [];
const started = performance.now();
LEVELS.forEach((lv, li) => {
  out[lv] = STACKED_LEVELS[lv].map((_rule, i) => {
    const distinct = new Set<string>();
    let tried = 0;
    for (let k = 0; k < TRIES && distinct.size < PER_ROUND; k++) {
      tried++;
      const job = stackedBuild(lv, i, 74_000_000 + li * 1_000_000 + i * 10_000 + k);
      if (job.state === "done") distinct.add(encodePile(job.pile!));
    }
    if (distinct.size < PER_ROUND) throw new Error(`${lv} round ${i + 1}: only ${distinct.size}`);
    report.push(`${lv} round ${i + 1}: 100 different (${tried} seeds)`);
    return [...distinct];
  });
});

const body = LEVELS.map(
  (lv) =>
    `  ${lv}: [\n${out[lv]!.map((r) => `    [\n${r.map((c) => `      "${c}",`).join("\n")}\n    ],`).join("\n")}\n  ],`,
).join("\n");
const file = `// Made by packages/shared/scripts/make-stacked-piles.ts: don't edit by hand (run it again instead).
import { STACKED_LEVELS, decodePile, type StackedDifficulty, type StackedPile } from "./stackedPiles";

/**
 * Stacked: the bank (#68 P3, #74 P7), made ahead of time by scripts/make-stacked-piles.ts and checked pile by pile by
 * stackedSet.test.ts against the five fairness rules. 100 different piles for each round of each level (3,000), each
 * in the set's format (see \`decodePile\`). The room builds its piles live (#74); a round takes one of these, at
 * random, only when its own wasn't built in time.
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
