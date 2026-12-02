import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside a local copy of the real Workers runtime (Miniflare), including Durable Objects.
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
  test: {
    include: ["test/**/*.test.ts"],
    coverage: {
      // The Workers runtime doesn't support V8 coverage, so this package uses Istanbul.
      provider: "istanbul",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.d.ts"],
      reporter: ["text", "json-summary", "html"],
      // Minimums: CI fails if coverage drops below these. Raise them as coverage improves.
      thresholds: { lines: 90, statements: 90, functions: 85, branches: 80 },
    },
  },
});
