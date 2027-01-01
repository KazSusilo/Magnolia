import { readFileSync } from "node:fs";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/**
 * #48: Cloudflare's in-memory limits (`ratelimits` in wrangler.jsonc) count per clock minute on the real clock, which
 * the tests' pretend clocks can't move. So in the tests each one is roomy (tests that make hundreds of requests from
 * one pretend address aren't stopped by it), and a copy with the real numbers, read from wrangler.jsonc itself, is
 * there as `<NAME>_REAL` for the tests of those limits (they swap it in: `callWith` in test/helpers.ts).
 */
const wrangler = JSON.parse(
  readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,(\s*[}\]])/g, "$1"),
) as {
  ratelimits?: Array<{
    name: string;
    namespace_id: string;
    simple: { limit: number; period: 10 | 60 };
  }>;
};
const ratelimits: Record<
  string,
  { namespace_id: string; simple: { limit: number; period: 10 | 60 } }
> = {};
for (const r of wrangler.ratelimits ?? []) {
  ratelimits[r.name] = {
    namespace_id: `${r.namespace_id}0`,
    simple: { limit: 1_000_000, period: 60 },
  };
  ratelimits[`${r.name}_REAL`] = { namespace_id: r.namespace_id, simple: r.simple };
}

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
          // #52 P9: a pretend key for the server's private stats (the tests catch what would be sent).
          POSTHOG_SERVER_KEY: "phc_test_server_key",
          // #57: off in the tests, whatever a local .dev.vars says (it's switched on there to try games early).
          PREVIEW_ACTIVITIES: "",
        },
        ratelimits,
      },
    }),
  ],
  test: {
    // #85 P3: on CI, how many test workers each package may use (the machine's 4 CPUs shared: ci.yml); else vitest's own.
    ...(process.env.MAGNOLIA_VITEST_WORKERS
      ? { maxWorkers: Number(process.env.MAGNOLIA_VITEST_WORKERS) }
      : {}),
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
