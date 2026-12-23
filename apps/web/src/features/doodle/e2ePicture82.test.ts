import { afterEach, describe, expect, it, vi } from "vitest";
import { exposePictureE2E } from "./e2e";
import { preparePicture } from "./picture";

/**
 * #82 P19: the browser tests run our real re-saving in a real page (e2e/doodlePicture82.spec.ts). It's reachable from
 * the page only in the tests' own build (NEXT_PUBLIC_E2E_SIGNALS exactly "1"; a real build refuses it,
 * buildChecks.ts): never in a real one.
 */

type W = { __doodlePictureE2E?: unknown };

afterEach(() => {
  delete (window as W).__doodlePictureE2E;
  vi.unstubAllEnvs();
});

describe("#82 P19: the re-saving, reachable only in the tests' build", () => {
  it("not there on import, without the signal (a real build)", async () => {
    vi.resetModules();
    await import("./e2e");
    expect((window as W).__doodlePictureE2E).toBeUndefined();
  });

  it.each([undefined, "", "0", "true", "yes", " 1"])("not there with the signal %j", (raw) => {
    vi.stubEnv("NEXT_PUBLIC_E2E_SIGNALS", raw as string);
    exposePictureE2E();
    expect((window as W).__doodlePictureE2E).toBeUndefined();
  });

  it("there with the signal exactly 1: our own preparePicture", () => {
    vi.stubEnv("NEXT_PUBLIC_E2E_SIGNALS", "1");
    exposePictureE2E();
    expect((window as W).__doodlePictureE2E).toMatchObject({ preparePicture });
  });

  it("there on import in the tests' build", async () => {
    vi.stubEnv("NEXT_PUBLIC_E2E_SIGNALS", "1");
    vi.resetModules();
    const fresh = await import("./picture");
    await import("./e2e");
    expect((window as W).__doodlePictureE2E).toMatchObject({
      preparePicture: fresh.preparePicture,
    });
  });
});
