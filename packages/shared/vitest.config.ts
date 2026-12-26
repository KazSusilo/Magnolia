import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // #85 P3: on CI, how many test workers each package may use (the machine's 4 CPUs shared: ci.yml); else vitest's own.
    ...(process.env.MAGNOLIA_VITEST_WORKERS
      ? { maxWorkers: Number(process.env.MAGNOLIA_VITEST_WORKERS) }
      : {}),
    include: ["src/**/*.test.ts"],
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
