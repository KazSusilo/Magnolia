import { DEFAULT_BOOTH } from "@magnolia/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeSocket } from "@/test/fakeSocket";
import { createRoom } from "./api";
import { RoomConnection } from "./connection";
import {
  FOLLOWS_FAST_CLOCK,
  askedClock,
  followClock,
  gameSpeed,
  realMs,
  roomGameNow,
} from "./gameClock";

/**
 * #75 P3, P4: the fast game clock on the website. Only the browser tests' own build follows a room's fast clock; a
 * real build shows real time whatever a room says (and a production build with the setting refuses to build:
 * buildChecks.test.ts).
 */
const FAST = 4;
afterEach(() => {
  followClock(undefined, false);
  delete (window as { __MAGNOLIA_FAST_CLOCK__?: unknown }).__MAGNOLIA_FAST_CLOCK__;
  vi.restoreAllMocks();
});

describe("#75 P4: a real build ignores a room's fast clock", () => {
  it("this (unit-test) build isn't the browser tests' own: it doesn't follow one", () => {
    expect(FOLLOWS_FAST_CLOCK).toBe(false);
  });

  it("a room saying 4×: a real build shows real time", () => {
    followClock({ speed: FAST, origin: 1_000 });
    expect(gameSpeed()).toBe(1);
    expect(roomGameNow(250, 10_000)).toBe(10_250);
    expect(realMs(3000)).toBe(3000);
  });

  it("…including through a real room connection's welcome", async () => {
    const conn = new RoomConnection("ABCDEF", {
      check: async () => ({ ok: true }),
      takeJoinPass: () => false,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
      getName: () => "Alex",
      setTimer: () => 0,
      clearTimer: () => {},
      random: () => 0.5,
      isOnline: () => true,
      watchNetwork: () => () => {},
    });
    conn.start();
    await new Promise((r) => setTimeout(r, 0));
    const ws = FakeSocket.latest();
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: { role: "host", name: "Alex" },
      peers: [],
      maxParticipants: 2,
      booth: DEFAULT_BOOTH,
      clock: { speed: FAST, origin: 1_000 },
    });
    expect(conn.getState().phase).toBe("in-room");
    expect(gameSpeed()).toBe(1);
    conn.destroy();
  });

  it("a real build never asks for a fast room, whatever the page says", async () => {
    (window as { __MAGNOLIA_FAST_CLOCK__?: unknown }).__MAGNOLIA_FAST_CLOCK__ = FAST;
    expect(askedClock()).toBeUndefined();
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        Response.json({ code: "ABCDEF", seatKey: "k".repeat(43) }, { status: 201 }),
      );
    await createRoom("token");
    const body = JSON.parse(String(fetch.mock.calls[0]![1]!.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("clock");
  });
});

describe("#75 P3: the tests' own build follows it", () => {
  it("4×: the room's game time, and the screen's own timers 4× shorter", () => {
    followClock({ speed: FAST, origin: 1_000 }, true);
    expect(gameSpeed()).toBe(FAST);
    // 1 s of the room's clock after its creation is 4 s of game time.
    expect(roomGameNow(0, 2_000)).toBe(1_000 + FAST * 1_000);
    expect(roomGameNow(500, 1_500)).toBe(1_000 + FAST * 1_000);
    expect(realMs(3000)).toBe(3000 / FAST);
  });

  it("asks for it only when the test set it (a number)", () => {
    expect(askedClock(true)).toBeUndefined();
    (window as { __MAGNOLIA_FAST_CLOCK__?: unknown }).__MAGNOLIA_FAST_CLOCK__ = "fast";
    expect(askedClock(true)).toBeUndefined();
    (window as { __MAGNOLIA_FAST_CLOCK__?: unknown }).__MAGNOLIA_FAST_CLOCK__ = FAST;
    expect(askedClock(true)).toBe(FAST);
  });

  it.each([1000, 8, 4.5, 0, -1, "fast", null])(
    "boundary: a room saying %j: real speed (only the allowed speeds)",
    (speed) => {
      followClock({ speed, origin: 1_000 }, true);
      expect(gameSpeed()).toBe(1);
    },
  );

  it("…through a real room connection's welcome (the tests' build), and real speed again in the next room", async () => {
    vi.stubEnv("NEXT_PUBLIC_FAST_CLOCK", "true");
    vi.resetModules();
    try {
      const { RoomConnection: Conn } = await import("./connection");
      const clock = await import("./gameClock");
      const { FakeSocket: Fake } = await import("@/test/fakeSocket");
      expect(clock.FOLLOWS_FAST_CLOCK).toBe(true);
      const welcomed = async (said: object) => {
        const conn = new Conn("ABCDEF", {
          check: async () => ({ ok: true }),
          takeJoinPass: () => false,
          createSocket: (url) => new Fake(url) as unknown as WebSocket,
          getName: () => "Alex",
          setTimer: () => 0,
          clearTimer: () => {},
          random: () => 0.5,
          isOnline: () => true,
          watchNetwork: () => () => {},
        });
        conn.start();
        await new Promise((r) => setTimeout(r, 0));
        const ws = Fake.latest();
        ws.serverOpen();
        ws.serverSend({
          type: "welcome",
          you: { role: "host", name: "Alex" },
          peers: [],
          maxParticipants: 2,
          booth: DEFAULT_BOOTH,
          ...said,
        });
        expect(conn.getState().phase).toBe("in-room");
        conn.destroy();
      };
      await welcomed({ clock: { speed: FAST, origin: 1_000 } });
      expect(clock.gameSpeed()).toBe(FAST);
      await welcomed({});
      expect(clock.gameSpeed()).toBe(1);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("a room saying nothing (a real room): real speed", () => {
    followClock(undefined, true);
    expect(gameSpeed()).toBe(1);
    expect(roomGameNow(250, 10_000)).toBe(10_250);
  });
});
