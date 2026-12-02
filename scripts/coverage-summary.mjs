// Prints a Markdown table of test coverage for every package (run after `pnpm test:coverage`).
// In CI the output is added to the job summary, so coverage shows up on each PR's checks page.
import { existsSync, readFileSync } from "node:fs";

const PACKAGES = [
  ["Realtime server", "apps/realtime"],
  ["Shared", "packages/shared"],
  ["Website", "apps/web"],
];

const pct = (metric) => `${metric.pct.toFixed(1)}%`;
const rows = [];

for (const [name, dir] of PACKAGES) {
  const file = `${dir}/coverage/coverage-summary.json`;
  if (!existsSync(file)) {
    rows.push(`| ${name} | n/a | n/a | n/a | n/a |`);
    continue;
  }
  const { total } = JSON.parse(readFileSync(file, "utf8"));
  rows.push(
    `| ${name} | ${pct(total.lines)} | ${pct(total.branches)} | ${pct(total.functions)} | ${pct(total.statements)} |`,
  );
}

console.log(
  [
    "### Test coverage",
    "",
    "| Package | Lines | Branches | Functions | Statements |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "Minimums are set in each package's `vitest.config.ts`. Full per-file reports are in the `coverage` artifact.",
  ].join("\n"),
);
