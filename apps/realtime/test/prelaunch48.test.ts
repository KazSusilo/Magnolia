import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import wranglerText from "../wrangler.jsonc?raw";
import { hashIdentity } from "../src/identity";
import { Room } from "../src/room";
import {
  callWith,
  check,
  countingLimiters,
  createRoom,
  fakeLimit,
  join,
  joined,
  mockTurnstile,
  newIp,
  person,
  realLimits,
  roomWithHost,
  type Person,
} from "./helpers";

/**
 * #48: pre-launch fixes (tests written from docs/specs/48-prelaunch-fixes.md before the code). Every number is the
 * spec's, written out. Cloudflare's in-memory limits are roomy in the other tests; here the real ones (read from
 * wrangler.jsonc) or a stand-in are swapped in (`realLimits`, `fakeLimit`).
 */
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

const wrangler = JSON.parse(
  wranglerText.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"),
) as {
  ratelimits?: Array<{
    name: string;
    namespace_id: string;
    simple: { limit: number; period: number };
  }>;
  env?: {
    staging?: { ratelimits?: Array<{ name: string; simple: { limit: number; period: number } }> };
  };
};
const setting = (name: string) => wrangler.ratelimits?.find((r) => r.name === name)?.simple;

async function limiterOf(kind: "ip" | "device", value: string) {
  const hash = await hashIdentity(env.IP_HASH_SALT, kind, value);
  return env.LIMITER.get(env.LIMITER.idFromName(`${kind}:${hash}`));
}
async function storedText(stub: DurableObjectStub) {
  return runInDurableObject(stub, async (_o, state) =>
    JSON.stringify([...(await state.storage.list()).entries()]),
  );
}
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
/** A network's code-check counter, as if it had used `count` of its 10 minutes and `day` of its day. */
async function fillChecks(ip: string, count: number, day?: number) {
  const stub = await limiterOf("ip", ip);
  await runInDurableObject(stub, async (_o, state) => {
    await state.storage.put("code-checks", {
      count,
      resetAt: Date.now() + 10 * MIN,
      ...(day !== undefined ? { day: { count: day, resetAt: Date.now() + 20 * HOUR } } : {}),
    });
  });
}

const checkWith = (over: Record<string, unknown>, code: string, who: Person, extra = {}) =>
  callWith(over, `/rooms/${code}/check`, {
    ip: who.ip,
    body: { deviceId: who.deviceId, ...extra },
  });
const createWith = (over: Record<string, unknown>, who: Person, token = "valid-token") =>
  callWith(over, "/rooms", { ip: who.ip, body: { deviceId: who.deviceId, turnstileToken: token } });

beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("#48 P1: a made-up bot-check answer writes nothing", () => {
  it("is counted in Cloudflare's memory: 10 a minute per network, 200 a minute per IPv6 /48", () => {
    expect(setting("BOT_FAILS")).toEqual({ limit: 10, period: 60 });
    expect(setting("BOT_FAILS_WIDE")).toEqual({ limit: 200, period: 60 });
  });

  it("10 fake answers in a minute from one network, each with a new device ID: nothing written anywhere", async () => {
    mockTurnstile(false);
    const ip = newIp();
    const net = await limiterOf("ip", ip);
    const writes = await countWrites(net);
    const devices: Person[] = [];
    for (let i = 0; i < 10; i++) {
      const who = person(ip);
      devices.push(who);
      const res = await createWith(realLimits("BOT_FAILS", "BOT_FAILS_WIDE"), who, "fake");
      expect(await res.json()).toMatchObject({ error: "bot-check-failed" });
    }
    expect(writes).toEqual([]);
    for (const who of devices) {
      expect(await storedText(await limiterOf("device", who.deviceId))).toBe("[]");
    }
  });

  it("the 11th in a minute stops the network (one row), and more fake answers meanwhile write nothing", async () => {
    mockTurnstile(false);
    const ip = newIp();
    const over = { BOT_FAILS: fakeLimit(10) };
    for (let i = 0; i < 10; i++) await createWith(over, person(ip), "fake");
    const net = await limiterOf("ip", ip);
    const writes = await countWrites(net);
    await createWith(over, person(ip), "fake"); // the 11th
    expect(writes.filter((w) => w.startsWith("put:"))).toEqual(["put:bot-fails"]);
    writes.length = 0;
    for (let i = 0; i < 20; i++) {
      const res = await createWith(over, person(ip), "fake");
      expect(res.status).toBe(429);
      expect(await res.json()).toMatchObject({ error: "too-many-attempts" });
    }
    expect(writes).toEqual([]);
  });

  it("…a stopped network still lets a real pass through (a campus, a phone carrier)", async () => {
    const turnstile = mockTurnstile(false);
    const ip = newIp();
    const over = { BOT_FAILS: fakeLimit(10) };
    for (let i = 0; i < 11; i++) await createWith(over, person(ip), "fake");
    turnstile.mockImplementation(async () =>
      Response.json({ success: true, hostname: "127.0.0.1" }),
    );
    expect((await createWith(over, person(ip))).status).toBe(201);
  });

  it("the per-device stop is gone: 5 failures from one device, then a real pass on any network works", async () => {
    const turnstile = mockTurnstile(false);
    const me = person();
    for (let i = 0; i < 5; i++) await createRoom(me, "fake");
    turnstile.mockImplementation(async () =>
      Response.json({ success: true, hostname: "127.0.0.1" }),
    );
    expect((await createRoom(me)).status).toBe(201);
    expect((await createRoom({ ...me, ip: newIp() })).status).toBe(201);
  });

  it("…and nobody can stop you everywhere with your device ID: their fake answers don't stop you", async () => {
    const turnstile = mockTurnstile(false);
    const me = person();
    for (let i = 0; i < 10; i++) await createRoom({ deviceId: me.deviceId, ip: newIp() }, "fake");
    turnstile.mockImplementation(async () =>
      Response.json({ success: true, hostname: "127.0.0.1" }),
    );
    expect((await createRoom(me)).status).toBe(201);
  });
});

describe("#48 P2: cheap refusals first", () => {
  it("code checks (and connections without a pass) are counted in memory too: 30 a minute, 600 per IPv6 /48", () => {
    expect(setting("CHECKS")).toEqual({ limit: 30, period: 60 });
    expect(setting("CHECKS_WIDE")).toEqual({ limit: 600, period: 60 });
  });

  it("the 30th check in a minute is answered, the 31st refused (429)", async () => {
    const ip = newIp();
    const over = realLimits("CHECKS", "CHECKS_WIDE");
    for (let i = 0; i < 30; i++) {
      expect((await checkWith(over, "ZZZZZZ", person(ip))).status).toBe(404);
    }
    const res = await checkWith(over, "ZZZZZZ", person(ip));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "too-many-attempts" });
  });

  it("a check refused for the minute touches no counter object (Cloudflare's memory says no first)", async () => {
    const limiters = countingLimiters();
    const res = await checkWith({ CHECKS: fakeLimit(0), LIMITER: limiters.ns }, "ZZZZZZ", person());
    expect(res.status).toBe(429);
    expect(limiters.calls).toEqual([]);
  });

  it("…and so does a connection without a pass", async () => {
    const limiters = countingLimiters();
    const who = person();
    const res = await callWith(
      { CHECKS: fakeLimit(0), LIMITER: limiters.ns },
      `/rooms/ZZZZZZ/ws?device=${who.deviceId}`,
      { ip: who.ip, headers: { Upgrade: "websocket" } },
    );
    expect(res.status).toBe(429);
    // (Only the device's own join pass and rejoin pass are looked at first: they're how a couple gets back in.)
    expect(limiters.calls.filter((c) => c === "gate")).toEqual([]);
  });

  it("a stranger's check doesn't look up a rejoin pass (only when the website says it holds a seat)", async () => {
    const limiters = countingLimiters();
    expect((await checkWith({ LIMITER: limiters.ns }, "ZZZZZZ", person())).status).toBe(404);
    expect(limiters.calls).not.toContain("useRejoinPass");
    expect(limiters.calls).not.toContain("hasRejoinPass");
  });

  it("…nor the device's bot-check stop (gone, P1): an IPv4 check is one counter call, plus the wrong code", async () => {
    const limiters = countingLimiters();
    expect((await checkWith({ LIMITER: limiters.ns }, "ZZZZZZ", person())).status).toBe(404);
    expect(limiters.calls).toEqual(["gate", "recordWrongCode"]);
  });

  it("(review) IPv6, rotating /64s in a floor that's over its limit: refused, and nothing written for the household", async () => {
    const p = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}`;
    const floor = await limiterOf("ip", `${p}:100::/56`);
    await runInDurableObject(floor, async (_o, state) => {
      await state.storage.put("code-checks", { count: 800, resetAt: Date.now() + 10 * MIN });
    });
    for (let i = 1; i <= 5; i++) {
      // (Households 1i1 sit in floor 100::/56.)
      const res = await check("ZZZZZZ", person(`${p}:1${i}1::1`));
      expect(res.status).toBe(429);
      expect(await storedText(await limiterOf("ip", `${p}:1${i}1::/64`))).toBe("[]");
    }
  });

  it("(review) …and a building stopped for fake bot-check answers: more fake answers from fresh /64s write nothing", async () => {
    mockTurnstile(false);
    const p = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}`;
    const building = await limiterOf("ip", `${p}::/48`);
    await runInDurableObject(building, async (_o, state) => {
      await state.storage.put("bot-fails", { blockedUntil: Date.now() + 10 * MIN });
    });
    for (let i = 1; i <= 5; i++) {
      const res = await createRoom(person(`${p}:${i}::1`), "fake");
      expect(res.status).toBe(429);
      expect(await storedText(await limiterOf("ip", `${p}:${i}::/64`))).toBe("[]");
    }
  });
});

describe("#48 P3: tighter flood limits", () => {
  it("60 a minute per address, 300 per IPv6 /48 (staging the same)", () => {
    expect(setting("FLOOD")).toEqual({ limit: 60, period: 60 });
    expect(setting("FLOOD_WIDE")).toEqual({ limit: 300, period: 60 });
    const staging = wrangler.env?.staging?.ratelimits ?? [];
    for (const r of wrangler.ratelimits ?? []) {
      expect(staging.find((s) => s.name === r.name)?.simple).toEqual(r.simple);
    }
  });
});

describe("#48 P4: rejoin passes can't be farmed", () => {
  it("counted in memory: 20 a minute per device per booth", () => {
    expect(setting("REJOINS")).toEqual({ limit: 20, period: 60 });
  });

  it("a reload into your own booth writes nothing", async () => {
    const { code, guestPerson } = await roomWithHost({ guest: true });
    const device = await limiterOf("device", guestPerson.deviceId);
    const writes = await countWrites(device);
    for (let i = 0; i < 5; i++) {
      const res = await checkWith({}, code, guestPerson, { rejoin: true });
      expect(res.status).toBe(200);
    }
    expect(writes).toEqual([]);
  });

  it("the 21st rejoin in a minute does a normal check instead (counted, and still let in)", async () => {
    const { code, guestPerson } = await roomWithHost({ guest: true });
    const over = realLimits("REJOINS");
    const net = await limiterOf("ip", guestPerson.ip);
    const before = await storedText(net);
    for (let i = 0; i < 20; i++) {
      expect((await checkWith(over, code, guestPerson, { rejoin: true })).status).toBe(200);
    }
    expect(await storedText(net)).toBe(before); // 20 rejoins: not counted against the network
    // (The booth is full, so the normal check says so; the website then connects with its seat key.)
    await checkWith(over, code, guestPerson, { rejoin: true });
    expect(await storedText(net)).not.toBe(before);
  });

  it("when someone takes your seat over, your old device's rejoin pass ends", async () => {
    const { code, host, guest, guestPerson } = await roomWithHost({ guest: true });
    guest.ws.close(1001, "gone");
    await host.next("peer-left");
    await joined(code, person(), { name: "Stranger" }); // no key: takes the guest seat over
    await host.next("peer-joined");
    const device = await limiterOf("device", guestPerson.deviceId);
    await expect.poll(async () => await storedText(device)).not.toContain(`rejoin:${code}`);
  });
});

describe("#48 P5: the daily cap on code checks works, and doesn't lock out a phone network", () => {
  it("the 500th check of the day needs nothing extra", async () => {
    const ip = newIp();
    await fillChecks(ip, 0, 499);
    expect((await check("ZZZZZZ", person(ip))).status).toBe(404);
  });

  it("the 501st asks for the bot check (not refused); with a pass it's answered", async () => {
    const ip = newIp();
    await fillChecks(ip, 0, 500);
    expect(await (await check("ZZZZZZ", person(ip))).json()).toMatchObject({
      error: "challenge-required",
    });
    expect((await check("ZZZZZZ", person(ip), "valid-token")).status).toBe(404);
  });

  it("the day keeps counting across 10-minute windows (it used to start again every 10 minutes)", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const ip = newIp();
    await fillChecks(ip, 0, 495);
    for (let i = 0; i < 5; i++) await check("ZZZZZZ", person(ip)); // 500 today
    now += 11 * MIN; // a new 10-minute window, same day
    expect(await (await check("ZZZZZZ", person(ip))).json()).toMatchObject({
      error: "challenge-required",
    });
  });
});

describe("#48 P6: a stranger can't close your booth", () => {
  let now = 0;
  beforeEach(() => {
    now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
  });

  it("strangers checking your code every 10 s for an hour, from many networks: you're both still in", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    for (let i = 0; i < 360; i++) {
      now += 10_000;
      await check(code, person());
    }
    // (A closed socket fails here: no pong.)
    host.send("ping");
    await host.nextRaw("pong");
    guest.send("ping");
    await guest.nextRaw("pong");
  }, 60_000);

  it("a full booth answers 30 strangers' checks an hour; the 31st is told busy; after the hour, again", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    for (let i = 0; i < 30; i++) {
      now += 1000;
      expect(await (await check(code, person())).json()).toMatchObject({ error: "room-full" });
    }
    now += 1000;
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-busy" });
    now += HOUR;
    // (Both still there an hour later on the pretend clock: each says something, so neither seat looks gone.)
    for (const [who, name] of [
      [host, "Alex"],
      [guest, "Sam"],
    ] as const) {
      who.send({ type: "set-name", name });
    }
    await new Promise((r) => setTimeout(r, 50));
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-full" });
  });

  it("while a seat is free, your partner can always join, however many strangers checked first", async () => {
    const { code } = await roomWithHost();
    for (let i = 0; i < 40; i++) {
      now += 1000;
      await check(code, person());
    }
    const partner = person();
    expect((await check(code, partner)).status).toBe(200);
    const sam = await joined(code, partner, { name: "Sam" });
    expect((await sam.next("welcome")).you.role).toBe("guest");
  });
});

describe("#48 P6 (review): strangers through the front door's WebSocket, and a room that leaves memory", () => {
  let now = 0;
  beforeEach(() => {
    now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
  });
  /** The couple's awake time this hour, as their connections hold it. */
  async function couplesHourMs(code: string) {
    return runInDurableObject(env.ROOMS.get(env.ROOMS.idFromName(code)), async (_o, state) => {
      const seated = state
        .getWebSockets()
        .map(
          (w) => w.deserializeAttachment() as { state: string; usage?: { hour: { ms: number } } },
        )
        .filter((a) => a.state === "seated");
      return Math.max(...seated.map((a) => a.usage?.hour.ms ?? 0));
    });
  }

  it("30 strangers connecting without a pass and saying hello to a full booth: the couple's time isn't touched", async () => {
    const { code } = await roomWithHost({ guest: true });
    const before = await couplesHourMs(code);
    // (2 s apart: 30 of them stay inside the 90 s after which a silent couple's seats would look gone.)
    for (let i = 0; i < 30; i++) {
      now += 2_000;
      const { socket } = await join(code, person(), { hello: { name: "Stranger" } });
      if (socket) expect((await socket.waitForClose()).reason).toBe("Room is full");
    }
    expect(await couplesHourMs(code)).toBe(before);
  });

  it("the 30-an-hour count survives the room leaving memory (a quiet call)", async () => {
    const { code } = await roomWithHost({ guest: true });
    for (let i = 0; i < 30; i++) {
      now += 1000;
      await check(code, person());
    }
    const answer = await runInDurableObject(
      env.ROOMS.get(env.ROOMS.idFromName(code)),
      async (_o, state) => new Room(state, env).status({ visitor: true }),
    );
    expect(answer).toBe("busy");
  });

  it("the couple's own wait isn't lengthened by strangers' hour (review: busyFor)", async () => {
    const { code } = await roomWithHost({ guest: true });
    for (let i = 0; i < 31; i++) {
      now += 1000;
      await check(code, person());
    }
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    expect(await stub.busyFor()).toBe(0); // (the couple isn't busy)
    expect(await stub.busyFor({ visitor: true })).toBeGreaterThan(50 * MIN);
  });
});
