import { newStacked } from "@magnolia/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoom } from "./api";
import { askedStackedRounds, shownStackedRounds } from "./gameClock";

/**
 * #85 P15: the test-only 2-round Stacked game on the website (tests written from docs/specs/85-two-speed-ci.md before
 * the code). Only the browser tests' own build asks for it and follows it; a real build plays and shows 10 rounds,
 * whatever a page or a room says.
 */
type Asking = { __MAGNOLIA_STACKED_ROUNDS__?: unknown };
afterEach(() => {
  delete (window as Asking).__MAGNOLIA_STACKED_ROUNDS__;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
const short = { ...newStacked(), length: 2 as const };
const createBody = async (create: typeof createRoom) => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ code: "ABCDEF", seatKey: "k".repeat(43) }, { status: 201 }));
  await create("token");
  return JSON.parse(String(fetch.mock.calls[0]![1]!.body)) as Record<string, unknown>;
};

describe("#85 P15: a real build never plays a short game", () => {
  it("never asks for one, whatever the page says", async () => {
    (window as Asking).__MAGNOLIA_STACKED_ROUNDS__ = 2;
    expect(askedStackedRounds()).toBeUndefined();
    expect(await createBody(createRoom)).not.toHaveProperty("stackedRounds");
  });

  it("shows 10 rounds even when the room says 2", () => {
    expect(shownStackedRounds(short)).toBe(10);
    expect(shownStackedRounds(newStacked())).toBe(10);
  });
});

describe("#85 P15: the tests' own build", () => {
  it("asks only when the test set it to a number", () => {
    expect(askedStackedRounds(true)).toBeUndefined();
    (window as Asking).__MAGNOLIA_STACKED_ROUNDS__ = "2";
    expect(askedStackedRounds(true)).toBeUndefined();
    (window as Asking).__MAGNOLIA_STACKED_ROUNDS__ = 2;
    expect(askedStackedRounds(true)).toBe(2);
  });

  it("shows the room's count: 2 when it says 2, else 10", () => {
    expect(shownStackedRounds(short, true)).toBe(2);
    expect(shownStackedRounds(newStacked(), true)).toBe(10);
  });

  it("sends the ask when it makes a room", async () => {
    vi.stubEnv("NEXT_PUBLIC_FAST_CLOCK", "true");
    vi.resetModules();
    const { createRoom: create } = await import("./api");
    (window as Asking).__MAGNOLIA_STACKED_ROUNDS__ = 2;
    expect(await createBody(create)).toMatchObject({ stackedRounds: 2 });
  });
});
