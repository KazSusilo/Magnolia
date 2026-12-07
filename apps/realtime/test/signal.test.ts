import { env, runInDurableObject } from "cloudflare:test";
import { CLOSE_CODES, LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Room } from "../src/room";
/** (#20: pairs stay in the lobby here; budgets and signals are the same on every step.) */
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
    const { host, guest } = await roomWithHost({ guest: true, lobby: true });
    host.send({ type: "signal", signal: offer });
    expect(await guest.next("signal")).toEqual({ type: "signal", from: "host", signal: offer });
    guest.send({ type: "signal", signal: answer });
    expect(await host.next("signal")).toEqual({ type: "signal", from: "guest", signal: answer });
  });

  it("network-path candidates, the end-of-candidates marker and camera/mic state are passed on too", async () => {
    const { host, guest } = await roomWithHost({ guest: true, lobby: true });
    for (const signal of [
      candidate,
      { kind: "candidate", session: "sessionAAA1", candidate: null },
      { kind: "media", session: "sessionAAA1", camera: false, mic: true },
      { kind: "media", session: "sessionAAA1", camera: true, mic: false, hasMic: false },
    ]) {
      host.send({ type: "signal", signal });
      expect((await guest.next("signal")).signal).toEqual(signal);
    }
  });

  it("is never echoed back to the sender", async () => {
    const { host, guest } = await roomWithHost({ guest: true, lobby: true });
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
      const { host, guest } = await roomWithHost({ guest: true, lobby: true });
      host.send({ type: "signal", signal });
      expect(await host.next("error")).toMatchObject({ code: "bad-message" });
      await settle();
      expect(guest.messages.some((m) => m.type === "signal")).toBe(false);
    });
  }

  it("extra fields smuggled into a message are dropped before it's passed on", async () => {
    const { host, guest } = await roomWithHost({ guest: true, lobby: true });
    host.send({
      type: "signal",
      signal: { ...offer, evil: "<script>", description: { ...offer.description, x: 1 } },
      extra: 1,
    });
    const got = await guest.next("signal");
    expect(got).toEqual({ type: "signal", from: "host", signal: offer });
  });

  it("you can't pretend a message came from your partner", async () => {
    const { host, guest } = await roomWithHost({ guest: true, lobby: true });
    host.send({ type: "signal", from: "guest", signal: offer });
    expect((await guest.next("signal")).from).toBe("host");
  });

  it("passing messages on never calls storage at all: no writes, no alarms (a separate free-tier limit)", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true, lobby: true });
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
    const { code, host, guest } = await roomWithHost({ guest: true, lobby: true });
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

describe("the per-seat budgets: 1,000 messages and 120 wake-ups an hour (black-box, tests written before the fix)", () => {
  /**
   * Sends `count` setup messages from the seated person in `seat`, `gapMs` apart on a pretend clock. With
   * `unload`, each message goes to a brand-new Room object on the same storage and connections: what
   * Cloudflare does when a quiet room is unloaded from memory (after ~10 s). Returns how many were accepted
   * before that seat was disconnected.
   */
  async function send(
    code: string,
    seat: number,
    count: number,
    { gapMs, unload = false, startAt }: { gapMs: number; unload?: boolean; startAt?: number },
  ) {
    let now = startAt ?? Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      return await runInDurableObject(roomStub(code), async (instance, state) => {
        let room: Room = instance;
        for (let i = 0; i < count; i++) {
          now += gapMs;
          if (unload) room = new Room(state, env);
          const ws = state.getWebSockets().find((w) => {
            const a = w.deserializeAttachment() as { state: string; seat?: number };
            return a.state === "seated" && a.seat === seat;
          });
          if (!ws) return i;
          await room.webSocketMessage(ws, JSON.stringify({ type: "signal", signal: candidate }));
        }
        return count;
      });
    } finally {
      clock.mockRestore();
    }
  }
  const GUEST = 1;
  const HOUR = 60 * 60 * 1000;

  it("message 1,000 is fine; message 1,001 disconnects that seat; the partner is unaffected", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true, lobby: true });
    expect(await send(code, GUEST, 1000, { gapMs: 100 })).toBe(1000);
    await settle();
    expect(guest.closed).toBeNull();
    await send(code, GUEST, 1, { gapMs: 100, startAt: Date.now() + 100_000 });
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
    expect(host.closed).toBeNull();
    expect(await host.next("peer-left")).toMatchObject({ role: "guest" });
  });

  it("the message budget survives the room being unloaded from memory between messages", async () => {
    const { code, guest } = await roomWithHost({ guest: true, lobby: true });
    expect(await send(code, GUEST, 1001, { gapMs: 100, unload: true })).toBe(1001);
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
  });

  it("wake-up 120 is fine; wake-up 121 disconnects that seat", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true, lobby: true });
    expect(await send(code, GUEST, 120, { gapMs: 11_000 })).toBe(120);
    await settle();
    expect(guest.closed).toBeNull();
    await send(code, GUEST, 1, { gapMs: 11_000, startAt: Date.now() + 120 * 11_000 });
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
    expect(host.closed).toBeNull();
  });

  it("the slow-drip attack: one message every 11 s, with the room unloaded in between, is still stopped at 121", async () => {
    const { code, guest } = await roomWithHost({ guest: true, lobby: true });
    expect(await send(code, GUEST, 121, { gapMs: 11_000, unload: true })).toBe(121);
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
  });

  it("a burst of messages close together counts as one wake-up", async () => {
    const { code, guest } = await roomWithHost({ guest: true, lobby: true });
    const start = Date.now();
    await send(code, GUEST, 120, { gapMs: 11_000, startAt: start }); // at the wake-up limit…
    await send(code, GUEST, 30, { gapMs: 200, startAt: start + 120 * 11_000 }); // …but the room is awake
    await settle();
    expect(guest.closed).toBeNull();
  });

  it("every kind of message counts, even malformed ones (they cost us the same to receive)", async () => {
    const { code, guest } = await roomWithHost({ guest: true, lobby: true });
    await send(code, GUEST, 1000, { gapMs: 100 });
    guest.send("{not json");
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
  });

  it("reconnecting to the same seat doesn't reset it (even if the room is unloaded meanwhile)", async () => {
    const { code, guestKey, guest } = await roomWithHost({ guest: true, lobby: true });
    await send(code, GUEST, 1000, { gapMs: 100 });
    guest.ws.close(1001, "trying to reset");
    await guest.waitForClose();
    const again = await joined(code, person(), { seatKey: guestKey });
    await again.next("welcome"); // back in the same seat…
    await send(code, GUEST, 1, { gapMs: 100, unload: true, startAt: Date.now() + 100_000 });
    expect((await again.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
  });

  it("…but both budgets start fresh after an hour", async () => {
    const { code, guest } = await roomWithHost({ guest: true, lobby: true });
    const start = Date.now();
    await send(code, GUEST, 1000, { gapMs: 100, startAt: start });
    expect(await send(code, GUEST, 5, { gapMs: 100, startAt: start + HOUR + 1000 })).toBe(5);
    await settle();
    expect(guest.closed).toBeNull();
  });

  it("#11 P24: the hourly budget belongs to the seat, not the key: a new device with no key in the emptied seat is still over it", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true, lobby: true });
    expect(await send(code, GUEST, 1000, { gapMs: 100 })).toBe(1000);
    guest.send({ type: "leave" });
    await guest.waitForClose();
    await host.next("peer-left");
    // A different device, no seat key: it takes the empty guest seat with a brand-new key.
    const stranger = await joined(code, person(), { name: "New" });
    const welcome = await stranger.next("welcome");
    expect(welcome.you.role).toBe("guest");
    expect(welcome.seatKey).toBeDefined();
    stranger.send({ type: "signal", signal: candidate }); // message 1,001 for this seat
    expect((await stranger.waitForClose()).code).toBe(4029);
    expect(host.closed).toBeNull();
  });

  it("#11 P24: a wake-up is a gap over 10 s: 121 messages 9.9 s apart stay connected", async () => {
    const { code, guest } = await roomWithHost({ guest: true, lobby: true });
    expect(await send(code, GUEST, 121, { gapMs: 9_900 })).toBe(121); // just under the 10 s gap
    await settle();
    expect(guest.closed).toBeNull();
  });

  it("#11 P24: …but 10.5 s apart, message 120 is fine and the 121st closes the seat", async () => {
    const { code, guest } = await roomWithHost({ guest: true, lobby: true });
    const start = Date.now();
    expect(await send(code, GUEST, 120, { gapMs: 10_500, startAt: start })).toBe(120);
    await settle();
    expect(guest.closed).toBeNull();
    await send(code, GUEST, 1, { gapMs: 10_500, startAt: start + 120 * 10_500 });
    expect((await guest.waitForClose()).code).toBe(4029);
  });

  it("well under budget, a normal call's setup traffic goes through untouched", async () => {
    const { host, guest } = await roomWithHost({ guest: true, lobby: true });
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
