import { describe, expect, it } from "vitest";
import { checkBuildEnv } from "./buildChecks";

const CLOUDFLARE = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

describe("#16 P1: a production build refuses the test-only human-check address", () => {
  it("a production build with a test-only script address fails, saying why", () => {
    expect(() =>
      checkBuildEnv(
        { NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: "http://127.0.0.1:3199/turnstile.js" },
        true,
      ),
    ).toThrow(/NEXT_PUBLIC_TURNSTILE_SCRIPT_URL/);
    expect(() =>
      checkBuildEnv({ NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: "https://evil.example/api.js" }, true),
    ).toThrow();
  });

  it("the browser tests' own build may use it", () => {
    expect(() =>
      checkBuildEnv(
        {
          NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: "http://127.0.0.1:3199/turnstile.js",
          MAGNOLIA_E2E: "1",
        },
        true,
      ),
    ).not.toThrow();
  });

  it("a normal production build (not set, or Cloudflare's own address) is fine", () => {
    expect(() => checkBuildEnv({}, true)).not.toThrow();
    expect(() =>
      checkBuildEnv({ NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: CLOUDFLARE }, true),
    ).not.toThrow();
  });

  it("development (pnpm dev) isn't checked", () => {
    expect(() =>
      checkBuildEnv(
        { NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: "http://127.0.0.1:3199/turnstile.js" },
        false,
      ),
    ).not.toThrow();
  });
});
