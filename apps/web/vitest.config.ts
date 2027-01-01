import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // #85 P3: on CI, how many test workers each package may use (the machine's 4 CPUs shared: ci.yml); else vitest's own.
    ...(process.env.MAGNOLIA_VITEST_WORKERS
      ? { maxWorkers: Number(process.env.MAGNOLIA_VITEST_WORKERS) }
      : {}),
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // #85: the repo-wide checks run on their own, never cached (vitest.repo.config.ts, `test:repo`).
    exclude: ["src/repo/**", "**/node_modules/**"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        // Covered by the e2e tests instead (server components / fonts don't run in jsdom).
        "src/app/layout.tsx",
        "src/app/**/[[]*[]]/page.tsx",
        // Test helpers.
        "src/test/**",
      ],
      reporter: ["text", "json-summary", "html"],
      // Minimums: CI fails if coverage drops below these. Raise them as coverage improves.
      thresholds: { lines: 88, statements: 87, functions: 82, branches: 85 },
    },
  },
});
