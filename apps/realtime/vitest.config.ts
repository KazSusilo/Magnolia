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
          IP_HASH_SALT: "test-salt-0123456789abcdef0123456789abcdef",
          TURNSTILE_SECRET_KEY: "test-turnstile-secret",
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    // CI's machines run these about 4× slower than a laptop: a test making ~50 requests took 6 s there (1.5 s
    // here) against the 5 s default. 15 s still catches a real hang; the very heaviest tests set 30 s themselves.
    testTimeout: 15_000,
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
