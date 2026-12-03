import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside a local copy of the real Workers runtime (Miniflare), including Durable Objects.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Test-only settings (CI has no .dev.vars). The Turnstile check is mocked in the tests.
      miniflare: {
        bindings: {
          ALLOWED_ORIGINS: "http://127.0.0.1:3000",
          IP_HASH_SALT: "test-salt",
          TURNSTILE_SECRET_KEY: "test-turnstile-secret",
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    coverage: {
      // The Workers runtime doesn't support V8 coverage, so this package uses Istanbul.
      provider: "istanbul",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.d.ts"],
      reporter: ["text", "json-summary", "html"],
      // Minimums: CI fails if coverage drops below these. Raise them as coverage improves.
      thresholds: { lines: 92, statements: 92, functions: 90, branches: 82 },
    },
  },
});
