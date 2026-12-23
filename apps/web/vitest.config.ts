import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // (Tests that time themselves allow for coverage's slower code: CI runs only with it, about 4 times slower.)
    env: { MAGNOLIA_COVERAGE: process.argv.includes("--coverage") ? "1" : "" },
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
