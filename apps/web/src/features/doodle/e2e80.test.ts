import { afterEach, describe, expect, it, vi } from "vitest";
import { doodleIceServers, e2eSignals, recordE2E, testStunUrl } from "./e2e";

/**
 * #80 (after a WebKit failure on CI): the browser tests' own STUN stand-in and the connection's test-only signal. Both
 * are build-time settings of the tests' preview build only; anything else is ignored (fail-closed), and a real build
 * refuses them (buildChecks.ts).
 */
afterEach(() => {
  vi.unstubAllEnvs();
  delete (window as { __doodleE2E?: unknown }).__doodleE2E;
});

describe("the test STUN address: a local stand-in only", () => {
  it("takes stun: on 127.0.0.1 with a port", () => {
    expect(testStunUrl("stun:127.0.0.1:3479")).toBe("stun:127.0.0.1:3479");
    expect(testStunUrl("stun:127.0.0.1:1024")).toBe("stun:127.0.0.1:1024");
    expect(testStunUrl("stun:127.0.0.1:65535")).toBe("stun:127.0.0.1:65535");
  });

  it.each([
    ["not set", undefined],
    ["empty", ""],
    ["another host", "stun:stun.example.com:3478"],
    ["another local-looking host", "stun:127.0.0.1.example.com:3479"],
    ["the whole network", "stun:0.0.0.0:3479"],
    ["localhost by name", "stun:localhost:3479"],
    ["a relay", "turn:127.0.0.1:3479"],
    ["no port", "stun:127.0.0.1"],
    ["a port under 1024", "stun:127.0.0.1:80"],
    ["a port over 65535", "stun:127.0.0.1:70000"],
    ["extra on the end", "stun:127.0.0.1:3479?transport=tcp"],
    ["spaces", " stun:127.0.0.1:3479"],
  ])("ignores %s", (_what, raw) => {
    expect(testStunUrl(raw)).toBeNull();
  });

  it("Doodle's ICE servers: Cloudflare's STUN, or only the stand-in when the tests' build sets it", () => {
    expect(doodleIceServers(null)).toEqual([{ urls: "stun:stun.cloudflare.com:3478" }]);
    expect(doodleIceServers("stun:127.0.0.1:3479")).toEqual([{ urls: "stun:127.0.0.1:3479" }]);
  });

  it("read from the build's NEXT_PUBLIC_E2E_STUN_URL", () => {
    expect(doodleIceServers()).toEqual([{ urls: "stun:stun.cloudflare.com:3478" }]);
    vi.stubEnv("NEXT_PUBLIC_E2E_STUN_URL", "stun:127.0.0.1:3479");
    expect(doodleIceServers()).toEqual([{ urls: "stun:127.0.0.1:3479" }]);
    vi.stubEnv("NEXT_PUBLIC_E2E_STUN_URL", "stun:stun.example.com:3478");
    expect(doodleIceServers()).toEqual([{ urls: "stun:stun.cloudflare.com:3478" }]);
  });
});

describe("the connection's test-only signal: off unless exactly 1", () => {
  it.each([undefined, "", "0", "true", "yes", " 1"])("off for %j", (raw) => {
    expect(e2eSignals(raw)).toBe(false);
  });

  it("on for 1, read from the build's NEXT_PUBLIC_E2E_SIGNALS", () => {
    expect(e2eSignals("1")).toBe(true);
    expect(e2eSignals()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_E2E_SIGNALS", "1");
    expect(e2eSignals()).toBe(true);
  });

  it("records nothing when off; when on, keeps at most the last 200 events", () => {
    recordE2E({ kind: "state", state: "connected" });
    expect((window as { __doodleE2E?: unknown }).__doodleE2E).toBeUndefined();
    vi.stubEnv("NEXT_PUBLIC_E2E_SIGNALS", "1");
    for (let i = 0; i < 250; i++) recordE2E({ kind: "state", state: `s${i}` });
    const log = (window as { __doodleE2E?: Array<{ state?: string }> }).__doodleE2E!;
    expect(log).toHaveLength(200);
    expect(log[0]!.state).toBe("s50");
    expect(log.at(-1)!.state).toBe("s249");
  });
});
