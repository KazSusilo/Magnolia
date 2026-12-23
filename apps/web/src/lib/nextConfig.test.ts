import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";

// (A production build writes public/_headers: not from a test.)
vi.mock("node:fs", () => ({ writeFileSync: vi.fn() }));
const { default: config } = await import("../../next.config");

/** A real deploy's settings (#44), as in buildChecks.test.ts. */
const REAL = {
  NEXT_PUBLIC_REALTIME_URL: "https://magnolia-realtime.example.workers.dev",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAbcdefghijklmno",
};
const E2E = ["NEXT_PUBLIC_E2E_SIGNALS", "NEXT_PUBLIC_E2E_STUN_URL"] as const;

function withEnv(env: Record<string, string>) {
  for (const k of ["MAGNOLIA_E2E", ...E2E]) vi.stubEnv(k, undefined);
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
}
afterEach(() => vi.unstubAllEnvs());

/**
 * #80 (after the review of the late changes): Doodle's test-only code (its connection signal and local STUN stand-in,
 * e2e.ts) ships switched off in a real build: both settings inlined empty, so the bundler drops that code.
 */
describe("#80: a real build inlines Doodle's test-only settings empty", () => {
  it("a production build: both are empty strings in `env`", () => {
    withEnv(REAL);
    const env = config(PHASE_PRODUCTION_BUILD).env ?? {};
    for (const k of E2E) expect(env[k]).toBe("");
  });

  it("the browser tests' own build keeps its values (not set in `env`)", () => {
    withEnv({ ...REAL, MAGNOLIA_E2E: "1", NEXT_PUBLIC_E2E_SIGNALS: "1" });
    const env = config(PHASE_PRODUCTION_BUILD).env ?? {};
    for (const k of E2E) expect(k in env).toBe(false);
  });

  it("development: not set either (pnpm dev reads .env.local as always)", () => {
    withEnv({});
    const env = config(PHASE_DEVELOPMENT_SERVER).env ?? {};
    for (const k of E2E) expect(k in env).toBe(false);
  });

  it("the guard still stands: a real build with either one set refuses to build", () => {
    for (const k of E2E) {
      withEnv({ ...REAL, [k]: "1" });
      expect(() => config(PHASE_PRODUCTION_BUILD)).toThrow(new RegExp(k));
    }
  });
});
