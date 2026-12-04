import { env, runInDurableObject } from "cloudflare:test";
import { CLOSE_CODES, LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Room } from "../src/room";
import { join, joined, mockTurnstile, newRoom, person, roomWithHost } from "./helpers";

beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
const offer = {
  kind: "description",
  session: "sessionAAA1",
  description: { type: "offer", sdp: "v=0\r\no=- 1 2 IN IP4 0.0.0.0\r\n" },
};
const answer = {
  kind: "description",
  session: "sessionBBB2",
  description: { type: "answer", sdp: "v=0\r\n" },
};
const candidate = {
  kind: "candidate",
  session: "sessionAAA1",
  candidate: {
    candidate: "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host",
    sdpMid: "0",
    sdpMLineIndex: 0,
  },
};
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("video setup messages: the normal path", () => {
  it("the host's offer reaches the guest (marked as from the host), and the answer comes back", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "signal", signal: offer });
    expect(await guest.next("signal")).toEqual({ type: "signal", from: "host", signal: offer });
    guest.send({ type: "signal", signal: answer });
    expect(await host.next("signal")).toEqual({ type: "signal", from: "guest", signal: answer });
  });

  it("network-path candidates, the end-of-candidates marker and camera/mic state are passed on too", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    for (const signal of [
      candidate,
      { kind: "candidate", session: "sessionAAA1", candidate: null },
      { kind: "media", session: "sessionAAA1", camera: false, mic: true },
    ]) {
      host.send({ type: "signal", signal });
      expect((await guest.next("signal")).signal).toEqual(signal);
    }
  });

  it("is never echoed back to the sender", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "signal", signal: offer });
    await guest.next("signal");
    await settle();
    expect(host.messages.some((m) => m.type === "signal")).toBe(false);
  });

  it("with nobody else in the booth it simply goes nowhere (no error, nothing stored)", async () => {
    const { host } = await roomWithHost();
    host.send({ type: "signal", signal: offer });
    await settle();
    expect(host.messages.filter((m) => m.type === "signal" || m.type === "error")).toEqual([]);
  });
});

describe("video setup messages: abuse", () => {
  it("someone who hasn't said hello (no seat) can't send any: they're disconnected", async () => {
    const code = await newRoom();
    const { socket } = await join(code, person(), { hello: false });
    socket!.send({ type: "signal", signal: offer });
    expect((await socket!.waitForClose()).code).toBe(CLOSE_CODES.badMessage);
  });

  const bad: Array<[string, unknown]> = [
    [
      "an oversized offer",
      {
        kind: "description",
        session: "sessionAAA1",
        description: { type: "offer", sdp: "x".repeat(LIMITS.maxSdpBytes + 1) },
      },
    ],
    [
      "an empty offer",
      { kind: "description", session: "sessionAAA1", description: { type: "offer", sdp: "" } },
    ],
    [
      "a made-up description type",
      {
        kind: "description",
        session: "sessionAAA1",
        description: { type: "rollback-everything", sdp: "v=0" },
      },
    ],
    [
      "an overlong candidate",
      {
        kind: "candidate",
        session: "sessionAAA1",
        candidate: { candidate: "c".repeat(LIMITS.maxCandidateLength + 1) },
      },
    ],
    [
      "an impossible line index",
      {
        kind: "candidate",
        session: "sessionAAA1",
        candidate: { candidate: "c", sdpMLineIndex: 99 },
      },
    ],
    ["a made-up kind", { kind: "run-this", code: "alert(1)" }],
    [
      "camera state that isn't true/false",
      { kind: "media", session: "sessionAAA1", camera: "yes", mic: false },
    ],
    ["nothing at all", undefined],
  ];
  for (const [what, signal] of bad) {
    it(`${what} is refused and never reaches the partner`, async () => {
      const { host, guest } = await roomWithHost({ guest: true });
      host.send({ type: "signal", signal });
      expect(await host.next("error")).toMatchObject({ code: "bad-message" });
      await settle();
      expect(guest.messages.some((m) => m.type === "signal")).toBe(false);
    });
  }

  it("extra fields smuggled into a message are dropped before it's passed on", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({
      type: "signal",
      signal: { ...offer, evil: "<script>", description: { ...offer.description, x: 1 } },
      extra: 1,
    });
    const got = await guest.next("signal");
    expect(got).toEqual({ type: "signal", from: "host", signal: offer });
  });

  it("you can't pretend a message came from your partner", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "signal", from: "guest", signal: offer });
    expect((await guest.next("signal")).from).toBe("host");
  });

  it("passing messages on never calls storage at all: no writes, no alarms (a separate free-tier limit)", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    const calls: string[] = [];
    await runInDurableObject(roomStub(code), async (_o, state) => {
      for (const m of ["put", "delete", "deleteAll", "setAlarm"] as const) {
        const original = state.storage[m].bind(state.storage) as (...a: unknown[]) => unknown;
        (state.storage as unknown as Record<string, unknown>)[m] = (...a: unknown[]) => {
          calls.push(m);
          return original(...a);
        };
      }
    });
    for (let i = 0; i < 30; i++) host.send({ type: "signal", signal: candidate });
    for (let i = 0; i < 30; i++) await guest.next("signal");
    expect(calls).toEqual([]);
  });

  it("…and the stored room is byte-for-byte the same afterwards", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    const snapshot = () =>
      runInDurableObject(roomStub(code), async (_o, s) =>
        JSON.stringify([...(await s.storage.list()).entries()]),
      );
    const before = await snapshot();
    for (let i = 0; i < 30; i++) host.send({ type: "signal", signal: candidate });
    for (let i = 0; i < 30; i++) await guest.next("signal");
    expect(await snapshot()).toBe(before);
  });
});

describe(`the per-seat message budget (${LIMITS.seatMessagesPerHour} an hour)`, () => {
  /** Pretends this seat has already sent `count` messages this hour. */
  async function useBudget(code: string, seat: number, count: number) {
    await runInDurableObject(roomStub(code), async (room) => {
      (
        room as unknown as {
          seatBudgets: Map<
            number,
            { count: number; wakes: number; lastAt: number; resetAt: number }
          >;
        }
      ).seatBudgets.set(seat, {
        count,
        wakes: 0,
        lastAt: Date.now(),
        resetAt: Date.now() + 60 * 60 * 1000,
      });
    });
  }

  it("a seat that uses up its budget is disconnected; the partner is unaffected", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    await useBudget(code, 1, LIMITS.seatMessagesPerHour);
    guest.send({ type: "signal", signal: candidate });
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
    expect(host.closed).toBeNull();
    expect(await host.next("peer-left")).toMatchObject({ role: "guest" });
    host.send({ type: "set-name", name: "Still fine" }); // the host's own budget is separate
    await settle();
    expect(host.closed).toBeNull();
  });

  it("every kind of message counts, even malformed ones (they cost us the same to receive)", async () => {
    const { code, guest } = await roomWithHost({ guest: true });
    await useBudget(code, 1, LIMITS.seatMessagesPerHour);
    guest.send("{not json");
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
  });

  it("reconnecting to the same seat doesn't reset it", async () => {
    const { code, guestKey, guest } = await roomWithHost({ guest: true });
    await useBudget(code, 1, LIMITS.seatMessagesPerHour);
    guest.ws.close(1001, "trying to reset");
    await guest.waitForClose();
    const again = await joined(code, person(), { seatKey: guestKey });
    await again.next("welcome"); // back in the same seat…
    again.send({ type: "signal", signal: candidate }); // …and its very next message is still over budget
    expect((await again.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
  });

  it("…but it does start fresh after an hour", async () => {
    const { code, guest, host } = await roomWithHost({ guest: true });
    await runInDurableObject(roomStub(code), async (room) => {
      (
        room as unknown as {
          seatBudgets: Map<
            number,
            { count: number; wakes: number; lastAt: number; resetAt: number }
          >;
        }
      ).seatBudgets.set(1, {
        count: LIMITS.seatMessagesPerHour,
        wakes: 0,
        lastAt: 0,
        resetAt: Date.now() - 1,
      });
    });
    guest.send({ type: "signal", signal: candidate });
    expect((await host.next("signal")).from).toBe("guest");
  });

  it(`waking the room up too often (${LIMITS.seatWakesPerHour} times an hour) disconnects that seat (server time is the tightest free limit)`, async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    await runInDurableObject(roomStub(code), async (room) => {
      (room as unknown as { seatBudgets: Map<number, unknown> }).seatBudgets.set(1, {
        count: 10,
        wakes: LIMITS.seatWakesPerHour,
        lastAt: Date.now() - LIMITS.wakeGapMs - 1000, // the last message was a while ago: this one wakes the room
        resetAt: Date.now() + 60 * 60 * 1000,
      });
    });
    guest.send({ type: "signal", signal: candidate });
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
    expect(host.closed).toBeNull();
  });

  it("…but a burst of messages close together counts as one wake-up", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    await runInDurableObject(roomStub(code), async (room) => {
      (room as unknown as { seatBudgets: Map<number, unknown> }).seatBudgets.set(1, {
        count: 10,
        wakes: LIMITS.seatWakesPerHour, // at the limit…
        lastAt: Date.now(), // …but the room is already awake
        resetAt: Date.now() + 60 * 60 * 1000,
      });
    });
    for (let i = 0; i < 10; i++) guest.send({ type: "signal", signal: candidate });
    for (let i = 0; i < 10; i++) await host.next("signal");
    expect(guest.closed).toBeNull();
  });

  it("well under budget, a normal call's setup traffic goes through untouched", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "signal", signal: offer });
    guest.send({ type: "signal", signal: answer });
    for (let i = 0; i < 20; i++) {
      host.send({ type: "signal", signal: candidate });
      guest.send({ type: "signal", signal: candidate });
    }
    for (let i = 0; i < 21; i++) await guest.next("signal");
    for (let i = 0; i < 21; i++) await host.next("signal");
    expect(host.closed).toBeNull();
    expect(guest.closed).toBeNull();
  });
});

// Room is imported for its type only (keeps the private-field cast honest if the class is renamed).
export type _Room = Room;
