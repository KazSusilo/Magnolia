import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // (Tests that time themselves allow for coverage's slower code: CI runs only with it, about 4 times slower.)
    env: { MAGNOLIA_COVERAGE: process.argv.includes("--coverage") ? "1" : "" },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/index.ts", "src/test/**"],
      reporter: ["text", "json-summary", "html"],
      // Minimums: CI fails if coverage drops below these. Raise them as coverage improves.
      thresholds: { lines: 92, statements: 92, functions: 95, branches: 75 },
    },
  },
});
