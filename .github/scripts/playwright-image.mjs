// #34 P1: the browser tests run in Playwright's own image (see ci.yml). Its version must match the project's
// @playwright/test, or the tests would run with browsers built for another version. Fails the run if they differ.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const workflow = process.argv[2] ?? ".github/workflows/ci.yml";
const images = new Set(
  [...readFileSync(workflow, "utf8").matchAll(/mcr\.microsoft\.com\/playwright:v([\d.]+)-/g)].map(
    (m) => m[1],
  ),
);
const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const installed = require("@playwright/test/package.json").version;

if (images.size !== 1 || !images.has(installed)) {
  console.error(
    `Playwright's image (${[...images].join(", ") || "none"}) doesn't match @playwright/test ${installed}. ` +
      `Set every "mcr.microsoft.com/playwright:v…-noble" in ${workflow} to v${installed}.`,
  );
  process.exit(1);
}
console.log(`Playwright's image matches @playwright/test ${installed}.`);
