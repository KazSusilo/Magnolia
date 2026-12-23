import { describe, expect, it } from "vitest";
import { checkBuildEnv } from "./buildChecks";

const CLOUDFLARE = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** A real deploy's settings (#44). */
const REAL = {
  NEXT_PUBLIC_REALTIME_URL: "https://magnolia-realtime.example.workers.dev",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAbcdefghijklmno",
};

describe("#16 P1: a production build refuses the test-only human-check address", () => {
  it("a production build with a test-only script address fails, saying why", () => {
    expect(() =>
      checkBuildEnv(
        // (changed by #44 P8: with a real deploy's other settings, so it's this check that stops it)
        { ...REAL, NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: "http://127.0.0.1:3199/turnstile.js" },
        true,
      ),
    ).toThrow(/NEXT_PUBLIC_TURNSTILE_SCRIPT_URL/);
    expect(() =>
      checkBuildEnv(
        { ...REAL, NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: "https://evil.example/api.js" },
        true,
      ),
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

  it("a normal production build (not set, or Cloudflare's own address) is fine (changed by #44 P8: with its real settings)", () => {
    expect(() => checkBuildEnv(REAL, true)).not.toThrow();
    expect(() =>
      checkBuildEnv({ ...REAL, NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: CLOUDFLARE }, true),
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

describe("#44 P8: a real deploy can't carry test values", () => {
  it.each(["1x00000000000000000000AA", "2x00000000000000000000AB", "3x00000000000000000000FF"])(
    "Cloudflare's public test site key %s stops a production build, saying why",
    (key) => {
      expect(() => checkBuildEnv({ ...REAL, NEXT_PUBLIC_TURNSTILE_SITE_KEY: key }, true)).toThrow(
        /NEXT_PUBLIC_TURNSTILE_SITE_KEY/,
      );
    },
  );

  it.each([
    ["missing", undefined],
    ["http://", "http://magnolia-realtime.example.workers.dev"],
    ["not an address", "magnolia"],
  ])("a realtime server address that's %s stops it", (_what, url) => {
    expect(() => checkBuildEnv({ ...REAL, NEXT_PUBLIC_REALTIME_URL: url }, true)).toThrow(
      /NEXT_PUBLIC_REALTIME_URL/,
    );
  });

  it("a missing site key stops it", () => {
    expect(() =>
      checkBuildEnv({ ...REAL, NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined }, true),
    ).toThrow(/NEXT_PUBLIC_TURNSTILE_SITE_KEY/);
  });

  it("the browser tests' own build (local server, test key) and development aren't stopped", () => {
    const local = {
      NEXT_PUBLIC_REALTIME_URL: "http://127.0.0.1:8788",
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    };
    expect(() => checkBuildEnv({ ...local, MAGNOLIA_E2E: "1" }, true)).not.toThrow();
    expect(() => checkBuildEnv(local, false)).not.toThrow();
  });
});

describe("#75 P4: a real build can't follow a fast game clock", () => {
  it.each(["true", "1", "false"])(
    "a production build with NEXT_PUBLIC_FAST_CLOCK=%s fails, saying why",
    (value) => {
      expect(() => checkBuildEnv({ ...REAL, NEXT_PUBLIC_FAST_CLOCK: value }, true)).toThrow(
        /NEXT_PUBLIC_FAST_CLOCK/,
      );
    },
  );

  it("the browser tests' own build may set it", () => {
    expect(() =>
      checkBuildEnv({ NEXT_PUBLIC_FAST_CLOCK: "true", MAGNOLIA_E2E: "1" }, true),
    ).not.toThrow();
  });

  it("a real build without it is fine; development isn't checked", () => {
    expect(() => checkBuildEnv(REAL, true)).not.toThrow();
    expect(() => checkBuildEnv({ NEXT_PUBLIC_FAST_CLOCK: "true" }, false)).not.toThrow();
  });
});

describe("#80: a real build can't carry Doodle's test STUN stand-in or its test-only signal", () => {
  it.each([
    ["NEXT_PUBLIC_E2E_STUN_URL", "stun:127.0.0.1:3479"],
    ["NEXT_PUBLIC_E2E_STUN_URL", "stun:stun.example.com:3478"],
    ["NEXT_PUBLIC_E2E_SIGNALS", "1"],
    ["NEXT_PUBLIC_E2E_SIGNALS", "0"],
  ])("a production build with %s=%s fails, saying why", (name, value) => {
    expect(() => checkBuildEnv({ ...REAL, [name]: value }, true)).toThrow(new RegExp(name));
  });

  it("the browser tests' own build may set them; development isn't checked; a real build without them is fine", () => {
    const test = {
      NEXT_PUBLIC_E2E_STUN_URL: "stun:127.0.0.1:3479",
      NEXT_PUBLIC_E2E_SIGNALS: "1",
    };
    expect(() => checkBuildEnv({ ...test, MAGNOLIA_E2E: "1" }, true)).not.toThrow();
    expect(() => checkBuildEnv(test, false)).not.toThrow();
    expect(() => checkBuildEnv(REAL, true)).not.toThrow();
  });
});
