import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { CLOSE_CODES, MAX_PHOTOS, generateDeviceId } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readJson } from "../src/http";
import { hashIdentity, networkBuckets } from "../src/identity";
import { Room } from "../src/room";
import { SITEVERIFY_URL } from "../src/turnstile";
import {
  call,
  check,
  checkBack,
  checkVia,
  createRoom,
  fakeLimit,
  join,
  joined,
  mockTurnstile,
  newIp,
  newRoom,
  newRoomWithKey,
  ORIGIN,
  person,
  type Person,
  roomWithHost,
} from "./helpers";

/**
 * #40: server limits that hold (tests written from docs/specs/40-server-limits.md before the code). Every number
 * here is the spec's, written out (never read from LIMITS).
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const settle = () => new Promise((r) => setTimeout(r, 50));
const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
const candidate = {
  kind: "candidate",
  session: "sessionAAA1",
  candidate: { candidate: "candidate:1 1 udp 1 192.0.2.1 5000 typ host", sdpMid: "0" },
};

/** A Limiter's stub by the bucket it counts (an IP, an IPv6 prefix like "2001:db8::/48", or a device ID). */
async function limiterOf(kind: "ip" | "device", value: string) {
  const hash = await hashIdentity(env.IP_HASH_SALT, kind, value);
  return env.LIMITER.get(env.LIMITER.idFromName(`${kind}:${hash}`));
}

/** Everything a Limiter has stored, as text (to compare before/after: "nothing written"). */
async function storedText(stub: DurableObjectStub) {
  return runInDurableObject(stub, async (_o, state) =>
    JSON.stringify([...(await state.storage.list()).entries()]),
  );
}

/** Counts a Durable Object's storage writes (put, delete, deleteAll, setAlarm) from now on. */
async function countWrites(stub: DurableObjectStub) {
  const writes: string[] = [];
  await runInDurableObject(stub, async (_i, state) => {
    const storage = state.storage as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const name of ["put", "delete", "deleteAll", "setAlarm"]) {
      const real = storage[name]!.bind(state.storage);
      storage[name] = (...args: unknown[]) => {
        writes.push(name === "put" || name === "delete" ? `${name}:${String(args[0])}` : name);
        return real(...args);
      };
    }
  });
  return writes;
}

/** Pretends a bucket has used `count` of a counter this window (plus, optionally, `minute` in the current minute). */
async function fill(
  kind: "ip" | "device",
  bucket: string,
  name: string,
  count: number,
  minute?: number,
  day?: number,
) {
  const stub = await limiterOf(kind, bucket);
  await runInDurableObject(stub, async (_o, state) => {
    await state.storage.put(name, {
      count,
      resetAt: Date.now() + HOUR,
      ...(minute !== undefined ? { minute: { count: minute, resetAt: Date.now() + MIN } } : {}),
      ...(day !== undefined ? { day: { count: day, resetAt: Date.now() + 20 * HOUR } } : {}),
    });
  });
}

let lines: Array<Record<string, unknown>> = [];
let raw: string[] = [];
/** Collects what the server logs (again after a `vi.restoreAllMocks()`). */
function captureLogs() {
  for (const level of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      const text = args.map(String).join(" ");
      raw.push(text);
      try {
        const parsed = JSON.parse(text) as unknown;
        if (parsed && typeof parsed === "object") lines.push(parsed as Record<string, unknown>);
      } catch {
        // not a log line of ours
      }
    });
  }
}
beforeEach(() => {
  mockTurnstile(true);
  lines = [];
  raw = [];
  captureLogs();
});
afterEach(() => {
  vi.restoreAllMocks();
});
const limitLines = (limit: string) => lines.filter((l) => l.event === "limit" && l.limit === limit);

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P1: rooms can't be kept awake by a drip (20 min an hour, 60 min a day)", () => {
  let now = 0;
  beforeEach(() => {
    now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
  });

  /**
   * Sends `count` messages from the seated person in `seat`, `gapMs` apart on the pretend clock (optionally with
   * the room unloaded from memory before each, as Cloudflare does to a quiet room). Returns how many were sent
   * before that seat's connection was gone.
   */
  async function drip(code: string, seat: number, count: number, gapMs: number, unload = false) {
    return runInDurableObject(roomStub(code), async (instance, state) => {
      let room: Room = instance;
      for (let i = 0; i < count; i++) {
        now += gapMs;
        if (unload) room = new Room(state, env);
        const ws = state.getWebSockets().find((w) => {
          const a = w.deserializeAttachment() as { state: string; seat?: number };
          return a.state === "seated" && a.seat === seat && w.readyState === WebSocket.OPEN;
        });
        if (!ws) return i;
        await room.webSocketMessage(ws, JSON.stringify({ type: "signal", signal: candidate }));
      }
      return count;
    });
  }

  it("a message every 9 s from someone alone: still open after 19.5 minutes, closed by 20.5 (room busy)", async () => {
    const { code, host } = await roomWithHost();
    expect(await drip(code, 0, 130, 9_000)).toBe(130); // ~19.5 min awake
    await settle();
    expect(host.closed).toBeNull();
    expect(await drip(code, 0, 10, 9_000)).toBeLessThan(10);
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.roomBusy);
  });

  it("…the same with the room unloaded from memory between messages", async () => {
    const { code, host } = await roomWithHost();
    expect(await drip(code, 0, 140, 9_000, true)).toBeLessThan(140);
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.roomBusy);
  });

  it("the room closes both of you, and says how long to wait (in the close reason)", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true, lobby: true });
    await drip(code, 1, 140, 9_000);
    const closed = await guest.waitForClose();
    expect(closed.code).toBe(CLOSE_CODES.roomBusy);
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.roomBusy);
    const seconds = Number(closed.reason.match(/\d+/)?.[0]);
    // The hour started at the first hello, ~20 min of 9 s messages ago: ~40 minutes to go.
    expect(seconds).toBeGreaterThan(39 * 60);
    expect(seconds).toBeLessThanOrEqual(41 * 60);
  });

  it("a burst counts its real length: 50 messages 10 ms apart at 19.6 minutes awake don't close the room", async () => {
    const { code, host } = await roomWithHost();
    expect(await drip(code, 0, 130, 9_000)).toBe(130);
    expect(await drip(code, 0, 40, 10)).toBe(40);
    await settle();
    expect(host.closed).toBeNull();
  });

  it("while busy, the room turns people away with how long to wait (room-busy), and isn't removed meanwhile", async () => {
    const { code, hostKey, hostPerson, host } = await roomWithHost();
    await drip(code, 0, 140, 9_000);
    await host.waitForClose();
    const res = await check(code, hostPerson);
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string; retryAfterSeconds: number };
    expect(body.error).toBe("room-busy");
    expect(body.retryAfterSeconds).toBeGreaterThan(30 * 60);
    const ws = await join(code, hostPerson, { hello: { seatKey: hostKey } });
    expect(ws.res.status).toBe(429);
    // 10 minutes later (past the usual 5-minute empty timeout) the room is still there to come back to.
    now += 10 * MIN;
    await runDurableObjectAlarm(roomStub(code));
    expect(await (await check(code, hostPerson)).json()).toMatchObject({ error: "room-busy" });
    // …and the room itself refuses, even if the front door were bypassed.
    const direct = await roomStub(code).fetch("http://room/", {
      headers: { Upgrade: "websocket" },
    });
    expect(direct.status).toBe(429);
  });

  it("boundary: each lone message counts 10 s (the hello too): hello + 119 more, 20 s apart, is exactly 20 minutes: open; the next closes", async () => {
    const { code, host } = await roomWithHost();
    expect(await drip(code, 0, 119, 20_000)).toBe(119);
    await settle();
    expect(host.closed).toBeNull();
    expect(await drip(code, 0, 1, 20_000)).toBe(1);
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.roomBusy);
  });

  it("an hour after it started counting, the room opens again; after 60 awake minutes the booth ends (it can't outlast its 8 hours)", async () => {
    const { code, hostKey, hostPerson, host } = await roomWithHost();
    const start = now;
    await drip(code, 0, 140, 9_000);
    await host.waitForClose();
    for (let hour = 1; hour <= 2; hour++) {
      now = start + hour * HOUR + 1000;
      const back = await joined(code, hostPerson, { seatKey: hostKey });
      await back.next("welcome");
      expect(await drip(code, 0, 140, 9_000)).toBeLessThan(140);
      // The third time is the 60th minute: the booth is over ("This room has ended", start a new one).
      expect((await back.waitForClose()).code).toBe(
        hour === 1 ? CLOSE_CODES.roomBusy : CLOSE_CODES.sessionEnded,
      );
    }
    expect(await (await check(code, hostPerson)).json()).toMatchObject({ error: "room-ended" });
    expect(lines.find((l) => l.event === "room-ended")).toMatchObject({ endedBy: "busy" });
  });

  it("visits count too (review), but (changed by #48 P6) only the couple's own: a reload every 12 s makes it busy after ~20 minutes", async () => {
    const { code, host, hostPerson } = await roomWithHost();
    let answer = "";
    let checks = 0;
    for (; checks < 140; checks++) {
      now += 12_000;
      answer =
        ((await (await checkBack(code, hostPerson)).json()) as { error?: string }).error ?? "open";
      if (answer === "room-busy") break;
    }
    expect(answer).toBe("room-busy");
    expect(checks).toBeGreaterThan(110); // ~20 minutes of 10 s each
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.roomBusy);
  });

  it("a normal date (bursts, quiet minutes) is untouched: 2 hours of 5 bursts of 20 messages every 10 minutes", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true, lobby: true });
    for (let i = 0; i < 12; i++) {
      now += 10 * MIN;
      expect(await drip(code, i % 2, 20, 300)).toBe(20);
    }
    await settle();
    expect(host.closed).toBeNull();
    expect(guest.closed).toBeNull();
  });

  it("logs the refusal once, for the room", async () => {
    const { code, host } = await roomWithHost();
    await drip(code, 0, 140, 9_000);
    await host.waitForClose();
    expect(limitLines("roomAwakeMsPerHour")).toEqual([
      { event: "limit", limit: "roomAwakeMsPerHour", scope: "room" },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P2: saying 'please do the bot check' is cheap, and repeat offenders are stopped", () => {
  it("past 50 checks, a check without a bot check is refused and writes nothing", async () => {
    const ip = newIp();
    await fill("ip", ip, "code-checks", 50);
    const net = await limiterOf("ip", ip);
    const writes = await countWrites(net);
    const people = Array.from({ length: 20 }, () => person(ip));
    const deviceWrites = await Promise.all(
      people.map(async (p) => countWrites(await limiterOf("device", p.deviceId))),
    );
    for (const p of people) {
      const res = await check("ZZZZZZ", p);
      expect(await res.json()).toMatchObject({ error: "challenge-required" });
    }
    expect(writes).toEqual([]);
    expect(deviceWrites.flat()).toEqual([]);
    expect((await check("ZZZZZZ", person(ip), "valid-token")).status).toBe(404); // a person passes
  });

  it("a missing bot check isn't counted as a failure: 150 of them don't stop the network", async () => {
    const ip = newIp();
    await fill("ip", ip, "code-checks", 50);
    for (let i = 0; i < 150; i++) await check("ZZZZZZ", person(ip));
    expect(await (await check("ZZZZZZ", person(ip))).json()).toMatchObject({
      error: "challenge-required",
    });
  });

  it("over the failed bot checks (changed by #48 P1: 10 a minute, in memory): no code checks or new rooms from it for 10 minutes", async () => {
    vi.restoreAllMocks();
    captureLogs();
    const turnstile = mockTurnstile(false);
    const ip = newIp();
    const over = { BOT_FAILS: fakeLimit(10) };
    await fill("ip", ip, "code-checks", 50);
    for (let i = 0; i < 10; i++) {
      expect(await (await checkVia(over, "ZZZZZZ", person(ip), "bad")).json()).toMatchObject({
        error: "challenge-required",
      });
    }
    await checkVia(over, "ZZZZZZ", person(ip), "bad"); // the 11th
    // Stopped for 10 minutes: every check and every new room needs a real bot-check pass, even under 50 checks…
    const net = await limiterOf("ip", ip);
    const writes = await countWrites(net);
    const res = await checkVia(over, "ZZZZZZ", person(ip), "bad");
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string; retryAfterSeconds: number };
    expect(body.error).toBe("too-many-attempts");
    expect(body.retryAfterSeconds).toBeGreaterThan(9 * 60);
    expect(body.retryAfterSeconds).toBeLessThanOrEqual(10 * 60);
    expect((await createRoom(person(ip), "bad")).status).toBe(429);
    expect(await (await check("ZZZZZZ", person(ip))).json()).toMatchObject({
      error: "challenge-required",
    });
    expect(writes).toEqual([]); // …and made-up answers meanwhile write nothing
    expect(limitLines("failedBotChecksPerNetworkPerMinute").length).toBeGreaterThan(0);
    // …but a real person on that network (a campus, a phone carrier) still gets through.
    turnstile.mockImplementation(async () =>
      Response.json({ success: true, hostname: "127.0.0.1" }),
    );
    expect((await check("ZZZZZZ", person(ip), "valid-token")).status).toBe(404);
    expect((await createRoom(person(ip))).status).toBe(201);
  });

  it("500 code checks a day per network (user, after the review): the 500th is fine; the 501st (changed by #48 P5) needs the bot check", async () => {
    const ip = newIp();
    await fill("ip", ip, "code-checks", 0, 0, 499);
    expect((await check("ZZZZZZ", person(ip))).status).toBe(404); // the 500th
    const res = await check("ZZZZZZ", person(ip));
    expect(await res.json()).toMatchObject({ error: "challenge-required" });
    expect((await check("ZZZZZZ", person(ip), "valid-token")).status).toBe(404);
    expect(limitLines("codeChecksPerNetworkPerDay")).toEqual([
      { event: "limit", limit: "codeChecksPerNetworkPerDay", scope: "network" },
    ]);
  });

  it("…an IPv6 floor gets 2,000 a day (4×), a building 10,000 (20×)", async () => {
    const p = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}`;
    // (Changed by #48 P5: past the day, the bot check is asked for.)
    await fill("ip", `${p}:100::/56`, "code-checks", 0, 0, 2000);
    expect(await (await check("ZZZZZZ", person(`${p}:1ab::1`))).json()).toMatchObject({
      error: "challenge-required",
    });
    await fill("ip", `${p}:200::/56`, "code-checks", 0, 0, 1999);
    expect((await check("ZZZZZZ", person(`${p}:2ab::1`))).status).toBe(404);
    const q = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}`;
    await fill("ip", `${q}::/48`, "code-checks", 0, 0, 10_000);
    expect(await (await check("ZZZZZZ", person(`${q}:3::1`))).json()).toMatchObject({
      error: "challenge-required",
    });
  });

  it("a reload or reconnect with a rejoin pass doesn't count toward the day's checks", async () => {
    const ip = newIp();
    const host = person(ip);
    const { code, hostKey } = await newRoomWithKey(host);
    const seated = await joined(code, host, { seatKey: hostKey });
    await seated.next("welcome");
    await fill("ip", ip, "code-checks", 0, 0, 500);
    expect((await checkBack(code, host)).status).toBe(200); // the reload: their rejoin pass
  });

  it("wrong-code checks from many devices set the network's cleanup alarm once, not every time (review)", async () => {
    const ip = newIp();
    await check("ZZZZZZ", person(ip));
    const writes = await countWrites(await limiterOf("ip", ip));
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    for (let i = 0; i < 10; i++) {
      now += 2500;
      await check("ZZZZZZ", person(ip));
    }
    expect(writes.filter((w) => w === "setAlarm")).toEqual([]);
  });

  it("99 failed bot checks from one network: not stopped yet", async () => {
    vi.restoreAllMocks();
    mockTurnstile(false);
    const ip = newIp();
    await fill("ip", ip, "code-checks", 50);
    for (let i = 0; i < 99; i++) await check("ZZZZZZ", person(ip), "bad");
    vi.restoreAllMocks();
    mockTurnstile(true);
    expect((await check("ZZZZZZ", person(ip), "valid-token")).status).toBe(404);
  });

  it("(changed by #48 P1: no per-device stop) 5 failed bot checks from one device: a real pass then works, on any network", async () => {
    vi.restoreAllMocks();
    captureLogs();
    mockTurnstile(false);
    const ip = newIp();
    await fill("ip", ip, "code-checks", 50);
    const me = person(ip);
    for (let i = 0; i < 5; i++) await check("ZZZZZZ", me, "bad");
    vi.restoreAllMocks();
    captureLogs();
    mockTurnstile(true);
    expect((await check("ZZZZZZ", me, "valid-token")).status).toBe(404);
    expect((await createRoom({ deviceId: me.deviceId, ip: newIp() })).status).toBe(201);
  });

  it("at most 30 code checks a minute per network: the 31st waits, the next minute is fine", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const ip = newIp();
    for (let i = 0; i < 30; i++) expect((await check("ZZZZZZ", person(ip))).status).toBe(404);
    const res = await check("ZZZZZZ", person(ip));
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string; retryAfterSeconds: number };
    expect(body.error).toBe("too-many-attempts");
    expect(body.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(limitLines("codeChecksPerNetworkPerMinute")).toEqual([
      { event: "limit", limit: "codeChecksPerNetworkPerMinute", scope: "network" },
    ]);
    now += 61_000;
    expect((await check("ZZZZZZ", person(ip))).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P3: daily caps, and junk costs nothing", () => {
  it("a connection to a made-up, badly formed code writes nothing", async () => {
    const ip = newIp();
    const net = await limiterOf("ip", ip);
    const before = await storedText(net);
    for (const code of ["!!!!!!", "AB", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"]) {
      expect((await join(code, person(ip))).res.status).toBe(400);
    }
    expect(await storedText(net)).toBe(before);
  });

  it("2,000 connections a day per network: the 2,000th is fine, the 2,001st waits hours", async () => {
    const ip = newIp();
    const code = await newRoom();
    await fill("ip", ip, "connections", 1999);
    const ok = await join(code, person(ip));
    expect(ok.res.status).toBe(101);
    ok.socket!.ws.close();
    const res = (await join(code, person(ip))).res;
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string; retryAfterSeconds: number };
    expect(body.error).toBe("too-many-connections");
    expect(body.retryAfterSeconds).toBeGreaterThan(60);
    expect(limitLines("connectionsPerNetworkPerDay").length).toBe(1);
  });

  it("30 connections a minute per network still holds", async () => {
    const ip = newIp();
    const code = await newRoom();
    await fill("ip", ip, "connections", 30, 30);
    const res = (await join(code, person(ip))).res;
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "too-many-connections" });
  });

  it("coming back with a pass isn't counted against the network (a check's pass, or a rejoin into your own booth)", async () => {
    const ip = newIp();
    const { code, hostKey } = await newRoomWithKey();
    await fill("ip", ip, "connections", 2000, 30); // the network is full for the day
    const checked = person(ip);
    expect((await check(code, checked)).status).toBe(200);
    const first = await join(code, checked);
    expect(first.res.status).toBe(101);
    await first.socket!.next("welcome");
    first.socket!.ws.close(1000, "blip");
    await first.socket!.waitForClose();
    // A Wi-Fi blip: back in with the rejoin pass, still not counted.
    expect((await join(code, checked)).res.status).toBe(101);
    // Someone without a pass is counted (and refused).
    expect((await join(code, person(ip), { hello: { seatKey: hostKey } })).res.status).toBe(429);
  });

  it("one seat sits down at most 60 times an hour: the 61st is closed, the partner isn't", async () => {
    const { code, hostKey, hostPerson, guest } = await roomWithHost({ guest: true, lobby: true });
    let seatings = 1;
    for (; seatings < 70; seatings++) {
      // (From the host's own device, on its rejoin pass: #48 P6 caps strangers' connections to a full booth.)
      const back = await join(code, hostPerson, { hello: { seatKey: hostKey } });
      expect(back.res.status).toBe(101);
      const socket = back.socket!;
      const first = await socket.next("welcome").then(
        () => "welcome" as const,
        () => socket.closed?.code,
      );
      if (first !== "welcome") {
        expect(first).toBe(CLOSE_CODES.tooManyMessages);
        break;
      }
    }
    expect(seatings).toBe(60);
    expect(guest.closed).toBeNull();
    expect(limitLines("seatingsPerSeatPerHour").length).toBe(1);
  });

  it("a reconnect while your partner is here saves no room details or budgets, and sets the alarm at most once", async () => {
    const { code, hostKey, hostPerson } = await roomWithHost({ guest: true, lobby: true });
    const writes: string[] = [];
    const before = await runInDurableObject(roomStub(code), async (_i, state) => ({
      meta: JSON.stringify(await state.storage.get("meta")),
      budgets: JSON.stringify(await state.storage.get("budgets")),
      alarm: await state.storage.getAlarm(),
    }));
    const setAlarms: number[] = [];
    await runInDurableObject(roomStub(code), async (_i, state) => {
      const real = state.storage.setAlarm.bind(state.storage);
      state.storage.setAlarm = (async (t: number | Date) => {
        setAlarms.push(Number(t));
        return real(t);
      }) as typeof state.storage.setAlarm;
      const realPut = state.storage.put.bind(state.storage) as (
        k: string,
        v: unknown,
      ) => Promise<void>;
      state.storage.put = (async (k: string, v: unknown) => {
        writes.push(`put:${k}`);
        return realPut(k, v);
      }) as typeof state.storage.put;
    });
    const back = await joined(code, hostPerson, { seatKey: hostKey });
    await back.next("welcome");
    await settle();
    expect(writes.filter((w) => w === "put:meta" || w === "put:budgets")).toEqual([]);
    expect(setAlarms.length).toBeLessThanOrEqual(1);
    const after = await runInDurableObject(roomStub(code), async (_i, state) => ({
      meta: JSON.stringify(await state.storage.get("meta")),
      budgets: JSON.stringify(await state.storage.get("budgets")),
    }));
    expect(after.meta).toBe(before.meta);
    expect(after.budgets).toBe(before.budgets);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P4: IPv6 can't make one person look like thousands", () => {
  it("each IPv6 address counts in its household (/64), floor (/56, 4×) and building (/48, 20×); IPv4 in one", () => {
    expect(networkBuckets("2001:db8:1:2a3:4:5:6:7")).toEqual([
      { bucket: "2001:db8:1:2a3::/64", scale: 1, scope: "network" },
      { bucket: "2001:db8:1:200::/56", scale: 4, scope: "floor" },
      { bucket: "2001:db8:1::/48", scale: 20, scope: "building" },
    ]);
    expect(networkBuckets("203.0.113.7")).toEqual([
      { bucket: "203.0.113.7", scale: 1, scope: "network" },
    ]);
    expect(networkBuckets("::ffff:203.0.113.7")).toEqual([
      { bucket: "203.0.113.7", scale: 1, scope: "network" },
    ]);
  });

  const prefix48 = () => `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}`;

  it("rotating households inside one floor: past 200 checks (4 × 50) a fresh household needs the bot check", async () => {
    const p = prefix48();
    await fill("ip", `${p}:100::/56`, "code-checks", 200);
    const fresh = person(`${p}:1ab::1`); // household 1ab is in floor 100
    expect(await (await check("ZZZZZZ", fresh)).json()).toMatchObject({
      error: "challenge-required",
    });
    expect((await check("ZZZZZZ", fresh, "valid-token")).status).toBe(404);
    expect((await check("ZZZZZZ", person(`${p}:2ab::1`))).status).toBe(404); // another floor is fine
  });

  it("…and inside one building: past 1,000 checks (20 × 50)", async () => {
    const p = prefix48();
    await fill("ip", `${p}::/48`, "code-checks", 1000);
    expect(await (await check("ZZZZZZ", person(`${p}:9cd::1`))).json()).toMatchObject({
      error: "challenge-required",
    });
  });

  it("rooms: a floor that made 8,000 today (4 × 2,000) can't make more", async () => {
    const p = prefix48();
    await fill("ip", `${p}:300::/56`, "rooms", 8000);
    expect(await (await createRoom(person(`${p}:301::1`))).json()).toMatchObject({
      error: "too-many-rooms",
    });
    expect((await createRoom(person(`${p}:401::1`))).status).toBe(201);
  });

  it("connections: a full building sends a pass-less connection to the bot check", async () => {
    const p = prefix48();
    const code = await newRoom();
    await fill("ip", `${p}::/48`, "connections", 0, 600);
    const res = (await join(code, person(`${p}:5::1`))).res;
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "challenge-required" });
    expect(lines.some((l) => l.event === "limit" && l.scope === "building")).toBe(true);
  });

  it("a household on its own, well under every limit, is unaffected", async () => {
    const who = person(`${prefix48()}:7::1`);
    expect((await createRoom(who)).status).toBe(201);
    expect((await check("ZZZZZZ", who)).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P5: the brake at 90% keeps dates going", () => {
  const ANALYTICS = "https://api.cloudflare.com/client/v4/graphql";
  const withToken = { ...env, CF_ANALYTICS_TOKEN: "test-token", CF_ACCOUNT_ID: "test-account" };
  type Figures = {
    workerRequests: number;
    objectRequests: number;
    gbSeconds: number;
    rowsWritten: number;
  };
  const low: Figures = {
    workerRequests: 1000,
    objectRequests: 1000,
    gbSeconds: 100,
    rowsWritten: 1000,
  };
  let figures: Figures | "fail" = low;
  let reads = 0;
  let now = 0;

  beforeEach(() => {
    vi.restoreAllMocks();
    captureLogs();
    figures = low;
    reads = 0;
    // A different pretend day for each test, so no test sees another's figures.
    now = Date.UTC(2030, 0, 1 + Math.floor(Math.random() * 3000), 12, 0, 0);
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === SITEVERIFY_URL) return Response.json({ success: true, hostname: "127.0.0.1" });
      if (url === ANALYTICS) {
        reads++;
        if (figures === "fail") return new Response("nope", { status: 500 });
        return Response.json(usageReply(figures));
      }
      return realFetch(input, init);
    });
  });

  /** Cloudflare's analytics answer, in the shape our query asks for (checked against the real API at the deploy). */
  function usageReply(f: Figures) {
    return {
      data: {
        viewer: {
          accounts: [
            {
              workers: [{ sum: { requests: f.workerRequests } }],
              objects: [{ sum: { requests: f.objectRequests } }],
              // Active time in microseconds, at 128 MB: 1 s = 0.125 GB-s.
              periodic: [
                { sum: { activeTime: (f.gbSeconds / 0.125) * 1e6, rowsWritten: f.rowsWritten } },
              ],
            },
          ],
        },
      },
    };
  }

  async function worker() {
    return (await import("../src/index")).default;
  }
  async function create(who: Person, e: Env = withToken) {
    return (await worker()).fetch(
      new Request("http://realtime.test/rooms", {
        method: "POST",
        headers: { Origin: ORIGIN, "CF-Connecting-IP": who.ip, "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: who.deviceId, turnstileToken: "t" }),
      }),
      e,
    );
  }
  async function checkWith(code: string, who: Person, rejoin = false) {
    return (await worker()).fetch(
      new Request(`http://realtime.test/rooms/${code}/check`, {
        method: "POST",
        headers: { Origin: ORIGIN, "CF-Connecting-IP": who.ip, "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: who.deviceId, ...(rejoin ? { rejoin: true } : {}) }),
      }),
      withToken,
    );
  }

  it("at 89.9% new rooms open; at 90% of the requests they're refused until 00:00 UTC", async () => {
    figures = { ...low, workerRequests: 89_900 };
    expect((await create(person())).status).toBe(201);
    now += 6 * MIN; // the next reading
    figures = { ...low, workerRequests: 90_000 };
    const res = await create(person());
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string; retryAfterSeconds: number };
    expect(body.error).toBe("busy-today");
    expect(body.retryAfterSeconds).toBe(12 * 3600 - 6 * 60); // until 00:00 UTC
    expect(limitLines("brakeAt").length).toBeGreaterThan(0);
    expect(limitLines("brakeAt")[0]).toMatchObject({ scope: "global" });
  });

  it.each([
    ["the server's requests", { objectRequests: 90_000 }],
    ["server time", { gbSeconds: 11_700 }],
    ["storage writes", { rowsWritten: 90_000 }],
  ])("90%% of %s brakes too", async (_what, over) => {
    figures = { ...low, ...over };
    expect(await (await create(person())).json()).toMatchObject({ error: "busy-today" });
  });

  it("new code checks are refused, but a date in progress carries on (messages, a reload, a reconnect)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true }); // made before the brake
    figures = { ...low, gbSeconds: 12_000 };
    // (Someone else checking it: it's a date in progress, so it isn't braked; it's just full.)
    expect(await (await checkWith(room.code, person())).json()).toMatchObject({
      error: "room-full",
    });
    // The host reloads: their check uses their rejoin pass.
    expect((await checkWith(room.code, room.hostPerson, true)).status).toBe(200);
    room.host.send({ type: "set-name", name: "Al" });
    expect((await room.guest.next("peer-updated")).peer.name).toBe("Al");
  });

  it("…and a guest joining their host, who's already waiting in the booth, gets in; an empty or made-up booth doesn't", async () => {
    const host = person();
    const { code, hostKey } = await newRoomWithKey(host); // (no token: no brake for the setup)
    const waiting = await joined(code, host, { seatKey: hostKey });
    await waiting.next("welcome");
    const empty = await newRoom();
    figures = { ...low, gbSeconds: 12_000 };
    expect((await checkWith(code, person())).status).toBe(200);
    expect(await (await checkWith(empty, person())).json()).toMatchObject({ error: "busy-today" });
    expect(await (await checkWith("ZZZZZZ", person())).json()).toMatchObject({
      error: "busy-today",
    });
  });

  it("reads the figures at most every 5 minutes", async () => {
    for (let i = 0; i < 5; i++) await create(person());
    expect(reads).toBe(1);
    now += 4 * MIN;
    await create(person());
    expect(reads).toBe(1);
    now += 2 * MIN;
    await create(person());
    expect(reads).toBe(2);
  });

  it("at 00:00 UTC it opens again, even before the next reading", async () => {
    now = Math.ceil(now / DAY) * DAY - 2 * MIN; // 23:58 UTC
    figures = { ...low, workerRequests: 95_000 };
    expect((await create(person())).status).toBe(503);
    now += 2 * MIN + 30_000; // 00:00:30, 2.5 minutes after the last reading
    figures = "fail"; // (and today's figures can't be read yet)
    expect((await create(person())).status).toBe(201);
  });

  it("if the figures can't be read, the brake stays as it was (on stays on, off stays off)", async () => {
    figures = { ...low, workerRequests: 95_000 };
    expect((await create(person())).status).toBe(503);
    figures = "fail";
    now += 6 * MIN;
    expect((await create(person())).status).toBe(503);

    now += DAY; // another day: off, then the figures fail
    figures = low;
    expect((await create(person())).status).toBe(201);
    figures = "fail";
    now += 6 * MIN;
    expect((await create(person())).status).toBe(201);
  });

  it("without the token (your laptop, tests) the brake is off and nothing is read", async () => {
    figures = { ...low, workerRequests: 99_000 };
    expect((await create(person(), env)).status).toBe(201);
    expect(reads).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P6: test values are refused on the real site", () => {
  const TEST_KEYS = [
    "1x0000000000000000000000000000000AA",
    "2x0000000000000000000000000000000AA",
    "3x0000000000000000000000000000000AA",
  ];
  const GOOD_SALT = "a-long-random-salt-0123456789abcdef0123456789";
  async function health(host: string, over: Partial<Env>) {
    const { default: worker } = await import("../src/index");
    return worker.fetch(
      new Request(`${host}/rooms`, {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: "{}",
      }),
      { ...env, IP_HASH_SALT: GOOD_SALT, TURNSTILE_SECRET_KEY: "real-looking-secret", ...over },
    );
  }

  it.each(TEST_KEYS)(
    "Cloudflare's public test key %s is refused on a real address",
    async (key) => {
      const res = await health("https://realtime.magnolia.example", { TURNSTILE_SECRET_KEY: key });
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ error: "not-configured" });
    },
  );

  it.each([
    ["shorter than 32 characters", "0123456789abcdef0123456789abcde"],
    ["the example one", "local-dev-salt-not-secret"],
  ])("a salt %s is refused on a real address", async (_what, salt) => {
    const res = await health("https://realtime.magnolia.example", { IP_HASH_SALT: salt });
    expect(res.status).toBe(503);
  });

  it("a 32-character salt and a real key are fine", async () => {
    const res = await health("https://realtime.magnolia.example", {
      IP_HASH_SALT: "0123456789abcdef0123456789abcdef",
    });
    expect(res.status).not.toBe(503);
  });

  it.each(["http://127.0.0.1:8787", "http://localhost:8787"])(
    "on your own machine (%s) the test key and example salt work",
    async (host) => {
      const res = await health(host, {
        TURNSTILE_SECRET_KEY: TEST_KEYS[0],
        IP_HASH_SALT: "local-dev-salt-not-secret",
      });
      expect(res.status).not.toBe(503);
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P7: a silent connection can't block your partner from coming back", () => {
  it("both seated, a stranger holds the waiting slot without saying hello: your partner, back with their key, gets in", async () => {
    const { code, hostKey, host, guest } = await roomWithHost({ guest: true, lobby: true });
    const squatter = await join(code, person(), { hello: false });
    expect(squatter.res.status).toBe(101);
    const back = await joined(code, person(), { seatKey: hostKey });
    expect((await back.next("welcome")).you.role).toBe("host");
    expect((await squatter.socket!.waitForClose()).code).toBe(CLOSE_CODES.helloTimedOut);
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.replaced);
    expect(guest.closed).toBeNull();
  });

  it("a direct connection to the room (bypassing the front door) also replaces a silent one", async () => {
    const { code } = await roomWithHost({ guest: true, lobby: true });
    const stub = roomStub(code);
    const first = await stub.fetch("http://room/", { headers: { Upgrade: "websocket" } });
    expect(first.status).toBe(101);
    first.webSocket!.accept();
    let closed = 0;
    first.webSocket!.addEventListener("close", (e) => (closed = e.code));
    const second = await stub.fetch("http://room/", { headers: { Upgrade: "websocket" } });
    expect(second.status).toBe(101);
    await settle();
    expect(closed).toBe(CLOSE_CODES.helloTimedOut);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P8: small fixes", () => {
  function streamOf(totalBytes: number, pulled: { chunks: number }) {
    const chunk = new TextEncoder().encode(" ".repeat(1024));
    let sent = 0;
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === 0) controller.enqueue(new TextEncoder().encode('{"a":1}'));
        pulled.chunks++;
        if (sent >= totalBytes) return controller.close();
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
  }

  it("a body with no size header is read with a hard stop at 8 KB (a 10 MB one isn't read to the end)", async () => {
    const pulled = { chunks: 0 };
    const big = new Request("http://x/", {
      method: "POST",
      body: streamOf(10 * 1024 * 1024, pulled),
    });
    expect(big.headers.get("Content-Length")).toBeNull();
    expect(await readJson(big)).toBeUndefined();
    expect(pulled.chunks).toBeLessThan(20);
    const small = new Request("http://x/", {
      method: "POST",
      body: streamOf(6 * 1024, { chunks: 0 }),
    });
    expect(await readJson(small)).toEqual({ a: 1 });
  });

  it("…and the API refuses it", async () => {
    const who = person();
    const res = await exportsFetch("/rooms", who, streamOf(10 * 1024 * 1024, { chunks: 0 }));
    expect(res.status).toBe(400);
  });

  async function exportsFetch(path: string, who: Person, body: ReadableStream) {
    const { exports } = await import("cloudflare:workers");
    return exports.default.fetch(`http://realtime.test${path}`, {
      method: "POST",
      headers: { Origin: ORIGIN, "CF-Connecting-IP": who.ip },
      body,
    });
  }

  it("a remembered colour the server doesn't know (Yellow, removed in #36) is ignored: you get the seat's colour", async () => {
    const { code } = await roomWithHost();
    const { res, socket } = await join(code, person(), {
      hello: { name: "Sam", colour: "yellow" },
    });
    expect(res.status).toBe(101);
    const welcome = await socket!.next("welcome");
    expect(welcome.you.role).toBe("guest");
    expect(welcome.booth.colours.guest).not.toBeNull();
    expect(welcome.booth.colours.guest).not.toBe("yellow");
  });

  it("someone taking over a seat doesn't inherit the previous person's local time", async () => {
    const { code, host } = await roomWithHost();
    const first = await joined(code, person(), { name: "Sam", offset: 120 });
    expect((await first.next("welcome")).booth.times.guest).toBe(120);
    first.send({ type: "leave" });
    await first.waitForClose();
    await host.next("peer-left");
    const stranger = await joined(code, person(), { name: "New" }); // an older browser: says no time
    const welcome = await stranger.next("welcome");
    expect(welcome.seatKey).toBeDefined(); // someone new in the seat
    expect(welcome.booth.times.guest).toBeNull();
  });

  it("wrong codes are counted per device and network: a stranger with your device ID can't lock you out from elsewhere", async () => {
    const deviceId = generateDeviceId();
    const stranger = { deviceId, ip: newIp() };
    for (let i = 0; i < 5; i++) await check("ZZZZZZ", stranger);
    expect(await (await check("ZZZZZZ", stranger)).json()).toMatchObject({
      error: "too-many-attempts",
    });
    const me = { deviceId, ip: newIp() };
    expect(await (await check("ZZZZZZ", me)).json()).toMatchObject({
      error: "room-not-found",
      attemptsLeft: 4,
    });
  });

  it("a lobby with the longest names stays well under Cloudflare's 2,048-byte connection record limit", async () => {
    const long = "😀".repeat(24); // the longest name, 4 bytes a character
    const room = await roomWithHost({ guest: true, lobby: true, hostName: long });
    room.guest.send({ type: "set-name", name: long });
    room.host.send({ type: "set-time", offset: -720 });
    room.guest.send({ type: "set-time", offset: 840 });
    await room.host.next("peer-updated");
    await settle();
    const sizes = await runInDurableObject(roomStub(room.code), async (_i, state) =>
      state
        .getWebSockets()
        .map(
          (ws) => new TextEncoder().encode(JSON.stringify(ws.deserializeAttachment())).byteLength,
        ),
    );
    // (Measured in JSON, a little bigger than Cloudflare's own encoding.) #59: Cloudflare's documented limit is now
    // 16,384 bytes (checked 2026-12-16); this stays under 2,000 anyway, inside the old 2,048 (the empty Suit Yourself
    // field took a lobby with the longest names from about 1,490 to 1,512).
    for (const size of sizes) expect(size).toBeLessThan(2000);
  });

  it("the worst case (every field at its largest) is accepted by Cloudflare's own 2,048-byte check (review)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    const big = 9_999_999_999_999;
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      const ws = state.getWebSockets().find((w) => w.readyState === WebSocket.OPEN)!;
      const a = ws.deserializeAttachment() as Record<string, unknown> & {
        booth: Record<string, unknown>;
      };
      const long = "😀".repeat(24);
      const worst = {
        ...a,
        device: "d".repeat(64),
        name: long,
        lastSeenAt: big,
        connectedAt: big,
        lastNameAt: big,
        bucket: { tokens: 49.999999999, refilledAt: big },
        budget: { count: 999_999, seatings: 999, resetAt: big },
        boothVersion: 999_999_999,
        boothChangedAt: Object.fromEntries(
          [
            "layout",
            "sides",
            "step",
            "frame",
            "activity",
            "colour-host",
            "colour-guest",
            "pick-host",
            "pick-guest",
            "layout-host",
            "layout-guest",
            "frame-host",
            "frame-guest",
            "time-host",
            "time-guest",
            "roll",
          ].map((k) => [k, big]),
        ),
        usage: {
          v: 999_999_999,
          lastAt: big,
          hour: { ms: big, resetAt: big },
          day: { ms: big, resetAt: big },
          busyUntil: big,
          messages: 999_999_999,
          awakeMs: big,
          writes: 999_999_999,
          reconnects: 999_999,
          seatsUsed: 15,
        },
        booth: {
          ...a.booth,
          names: { host: long, guest: long },
          times: { host: -720, guest: 840 },
          roll: { activity: "photobooth", at: big },
          date: "2030-12-31",
          pick: Array(4).fill(MAX_PHOTOS - 1),
          pickBy: Array(4).fill("guest"),
          newPerson: { host: true, guest: true },
          clash: true,
          choice: "lobby",
          shoot: {
            ...(a.booth.shoot as object),
            photos: Array(MAX_PHOTOS).fill("guest"),
            run: { startedAt: big, count: MAX_PHOTOS, sides: Array(MAX_PHOTOS).fill("guest") },
            stopped: { by: "guest", reason: "connection" },
          },
        },
      };
      expect(() => ws.serializeAttachment(worst)).not.toThrow();
      ws.serializeAttachment(a); // (put it back)
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("#40 P9, P10: log lines for tuning, with nothing personal in them", () => {
  it("a log line every time a limit says no, naming the limit and its scope", async () => {
    const who = person();
    for (let i = 0; i < 6; i++) await check("ZZZZZZ", who);
    expect(limitLines("wrongCodesPerDevice")[0]).toEqual({
      event: "limit",
      limit: "wrongCodesPerDevice",
      scope: "device",
    });
    const ip = newIp();
    await fill("ip", ip, "code-checks", 50);
    await check("ZZZZZZ", person(ip));
    expect(limitLines("codeChecksPerIpBeforeChallenge")[0]).toMatchObject({ scope: "network" });
    // (#84: the burst counted, not timed: the clock stands still for it, a year ahead, as join.test's flood.)
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2031, 5, 10, 12, 0, 0));
    const room = await roomWithHost({ guest: true, lobby: true });
    for (let i = 0; i < 60; i++) room.guest.send({ type: "signal", signal: candidate });
    await room.guest.waitForClose();
    expect(limitLines("messageBurst")[0]).toMatchObject({ scope: "seat" });
  });

  it("a summary line when a room ends: how long it was open and awake, messages, writes, reconnects, why", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const room = await roomWithHost({ guest: true, lobby: true });
    for (let i = 0; i < 10; i++) room.host.send({ type: "signal", signal: candidate });
    const step = <T>(label: string, p: Promise<T>) =>
      Promise.race([
        p,
        new Promise<T>((_, no) => setTimeout(() => no(new Error(`stuck at ${label}`)), 3000)),
      ]);
    for (let i = 0; i < 10; i++) await step("signal", room.guest.next("signal"));
    room.guest.send({ type: "leave" });
    await step("peer-left", room.host.next("peer-left"));
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey });
    await step("welcome", back.next("welcome"));
    back.send({ type: "leave" });
    room.host.send({ type: "leave" });
    await step("close", room.host.waitForClose());
    await settle();
    now += 6 * MIN;
    await runDurableObjectAlarm(roomStub(room.code));
    const ended = lines.filter((l) => l.event === "room-ended");
    expect(ended).toHaveLength(1);
    const line = ended[0]!;
    expect(Object.keys(line).sort()).toEqual(
      ["awakeSec", "endedBy", "event", "messages", "openMin", "reconnects", "writes"].sort(),
    );
    expect(line.endedBy).toBe("empty");
    expect(line.reconnects).toBe(1);
    expect(line.messages as number).toBeGreaterThanOrEqual(10 + 5); // the signals, 3 hellos, 2 leaves
    expect(line.writes as number).toBeGreaterThan(0);
    expect(line.openMin as number).toBeGreaterThanOrEqual(6);
    expect(typeof line.awakeSec).toBe("number");
  });

  it("…and after 8 hours: endedBy 8-hours", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const room = await roomWithHost();
    now += 8 * HOUR + 1000;
    await runDurableObjectAlarm(roomStub(room.code));
    expect(lines.find((l) => l.event === "room-ended")).toMatchObject({ endedBy: "8-hours" });
  });

  it("no line contains an IP, a device ID, a room code or a name", async () => {
    const ip = `198.51.100.${Math.floor(Math.random() * 200)}`;
    const who = person(ip);
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { code, hostKey } = await newRoomWithKey(who);
    const host = await joined(code, who, { seatKey: hostKey, name: "Persephone" });
    await host.next("welcome");
    for (let i = 0; i < 6; i++) await check("ZZZZZZ", who); // wrong codes, then the block
    for (let i = 0; i < 60; i++) host.send({ type: "signal", signal: candidate }); // too fast
    await host.waitForClose();
    now += 6 * MIN;
    await runDurableObjectAlarm(roomStub(code));
    expect(lines.length).toBeGreaterThan(2);
    for (const text of raw) {
      for (const secret of [ip, who.deviceId, code, "Persephone", hostKey]) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

// (Keep the helper import used: some suites need a fresh network.)
void call;
