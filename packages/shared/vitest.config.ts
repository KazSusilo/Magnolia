import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/index.ts"],
      reporter: ["text", "json-summary", "html"],
      // Minimums: CI fails if coverage drops below these. Raise them as coverage improves.
      thresholds: { lines: 85, statements: 85, functions: 90, branches: 70 },
    },
  },
});
