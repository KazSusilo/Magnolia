import { env, runInDurableObject } from "cloudflare:test";
import { LIMITS, isValidRoomCode } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashIdentity } from "../src/identity";
import {
  call,
  check,
  checkVia,
  createRoom,
  fakeLimit,
  fillIpCounter,
  mockTurnstile,
  newIp,
  newRoom,
  pacedClock,
  person,
} from "./helpers";

beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("health", () => {
  it("reports ok without needing an origin", async () => {
    const res = await call("/health", { origin: null });
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("creating rooms", () => {
  it("returns a valid 6-character code", async () => {
    const res = await createRoom(person());
    expect(res.status).toBe(201);
    const { code } = (await res.json()) as { code: string };
    expect(isValidRoomCode(code)).toBe(true);
  });

  it("gives every room a different code, even when created at the same moment", async () => {
    const codes = await Promise.all(Array.from({ length: 20 }, () => newRoom()));
    expect(new Set(codes).size).toBe(20);
  });

  it("refuses when the bot check fails, without counting against the device", async () => {
    vi.restoreAllMocks();
    mockTurnstile(false);
    const who = person();
    const res = await createRoom(who);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "bot-check-failed" });
  });

  it("refuses an empty bot-check token", async () => {
    const res = await createRoom(person(), "");
    expect(res.status).toBe(403);
  });

  it("allows 30 rooms per device per day, refuses the 31st, and doesn't affect other devices", async () => {
    const who = person();
    for (let i = 0; i < LIMITS.roomsCreatedPerDevicePerDay; i++) {
      expect((await createRoom(who)).status).toBe(201);
    }
    const res = await createRoom(who);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "too-many-rooms" });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);

    // Someone else on the same network is unaffected.
    expect((await createRoom(person(who.ip))).status).toBe(201);
  });

  it("IP backstop: one network can't exceed 2,000 rooms a day, however many devices it fakes", async () => {
    const ip = newIp();
    await fillIpCounter(ip, "rooms", LIMITS.roomsCreatedPerIpPerDay - 1);
    expect((await createRoom(person(ip))).status).toBe(201); // the 2,000th
    const res = await createRoom(person(ip));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "too-many-rooms" });
  });

  it("a big shared network can create many rooms without anyone being blocked", async () => {
    const ip = newIp();
    const results = await Promise.all(Array.from({ length: 150 }, () => createRoom(person(ip))));
    expect(results.every((r) => r.status === 201)).toBe(true);
  });

  it("if two rooms draw the same code, the second gets a different one", async () => {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const real = crypto.getRandomValues.bind(crypto) as (array: ArrayBufferView) => ArrayBufferView;
    let calls = 0;
    const fake = (array: ArrayBufferView): ArrayBufferView => {
      // The first two code draws return identical bytes (a forced collision), then back to real randomness.
      if (array instanceof Uint8Array && array.length === 6 && calls++ < 2) {
        array.set(bytes);
        return array;
      }
      return real(array);
    };
    vi.spyOn(crypto, "getRandomValues").mockImplementation(fake as typeof crypto.getRandomValues);
    const first = await newRoom();
    const second = await newRoom();
    expect(calls).toBeGreaterThanOrEqual(3); // the collision really happened and was retried
    expect(second).not.toBe(first);
  });

  it.each([
    ["no body", undefined],
    ["not JSON", "{oops"],
    ["missing device ID", { turnstileToken: "t" }],
    ["malformed device ID", { deviceId: "<script>", turnstileToken: "t" }],
    ["huge body", { deviceId: "a".repeat(32), turnstileToken: "t".repeat(10_000) }],
  ])("rejects a bad request: %s", async (_label, body) => {
    const res = await call("/rooms", { method: "POST", ip: newIp(), body });
    expect(res.status).toBe(400);
  });
});

describe("checking codes", () => {
  it("says a created room is open", async () => {
    const code = await newRoom();
    const res = await check(code, person());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "open" });
  });

  it("accepts the code typed with a dash or in lowercase", async () => {
    const code = await newRoom();
    const typed = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase();
    expect((await check(encodeURIComponent(typed), person())).status).toBe(200);
  });

  it("rejects a badly formatted code without counting it as a guess", async () => {
    const who = person();
    expect((await check("NOPE0", who)).status).toBe(400);
    // The next real wrong guess is still the first one.
    expect(await (await check("ZZZZZZ", who)).json()).toMatchObject({ attemptsLeft: 4 });
  });

  it("5 wrong codes: attempts left 4, 3, 2, 1, then blocked", async () => {
    const who = person();
    const left: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await check("ZZZZZZ", who);
      expect(res.status).toBe(404);
      const body = (await res.json()) as { error: string; attemptsLeft: number };
      expect(body.error).toBe("room-not-found");
      left.push(body.attemptsLeft);
    }
    expect(left).toEqual([4, 3, 2, 1]);

    const fifth = await check("ZZZZZZ", who);
    expect(fifth.status).toBe(429);
    const body = (await fifth.json()) as { error: string; retryAfterSeconds: number };
    expect(body.error).toBe("too-many-attempts");
    expect(body.retryAfterSeconds).toBe(LIMITS.wrongCodeBlockMs / 1000);
  });

  it("a correct code is still refused while blocked (no bypass)", async () => {
    const code = await newRoom();
    const who = person();
    for (let i = 0; i < LIMITS.wrongCodesPerDevice; i++) await check("ZZZZZZ", who);
    expect((await check(code, who)).status).toBe(429);
  });

  it("one person's wrong guesses don't block someone else on the same network", async () => {
    const code = await newRoom();
    const guesser = person();
    for (let i = 0; i < LIMITS.wrongCodesPerDevice; i++) await check("ZZZZZZ", guesser);
    expect((await check(code, person(guesser.ip))).status).toBe(200);
  });

  describe("busy networks: allow → challenge → block", () => {
    const SOFT = LIMITS.codeChecksPerIpBeforeChallenge;
    const HARD = LIMITS.codeChecksPerIpHardLimit;

    it("the first 50 wrong codes from a network need nothing extra (at most 30 a minute: #40 P2)", async () => {
      const ip = newIp();
      const clock = pacedClock();
      let notFound = 0;
      for (let i = 0; i < SOFT; i++) {
        clock.tick();
        if ((await check("ZZZZZZ", person(ip))).status === 404) notFound++;
      }
      expect(notFound).toBe(SOFT);
    });

    it("after that, a check without a human check gets 'challenge required' (not a block)", async () => {
      const ip = newIp();
      await fillIpCounter(ip, "code-checks", SOFT);
      const res = await check("ZZZZZZ", person(ip));
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: "challenge-required" });
    });

    it("…and passes with a valid human check, for wrong and right codes alike", async () => {
      const ip = newIp();
      const code = await newRoom();
      await fillIpCounter(ip, "code-checks", SOFT);
      expect((await check("ZZZZZZ", person(ip), "valid-token")).status).toBe(404);
      expect((await check(code, person(ip), "valid-token")).status).toBe(200);
    });

    it("a failed human check doesn't pass and doesn't use up the network's budget", async () => {
      vi.restoreAllMocks();
      mockTurnstile(false);
      const ip = newIp();
      await fillIpCounter(ip, "code-checks", HARD - 1); // one attempt left before the hard limit
      for (let i = 0; i < 10; i++) {
        expect(await (await check("ZZZZZZ", person(ip), "bad-token")).json()).toMatchObject({
          error: "challenge-required",
        });
      }
      vi.restoreAllMocks();
      mockTurnstile(true);
      // The 10 failed challenges didn't use the last attempt up.
      expect((await check("ZZZZZZ", person(ip), "valid-token")).status).toBe(404);
    });

    it("failed human checks count toward the network's failed-check cap", async () => {
      vi.restoreAllMocks();
      const turnstile = mockTurnstile(false);
      const ip = newIp();
      await fillIpCounter(ip, "code-checks", SOFT);
      // (#48 P1: counted in Cloudflare's memory, 10 a minute: here a stand-in for it.)
      const over = { BOT_FAILS: fakeLimit(10) };
      for (let i = 0; i <= 10; i++) {
        await checkVia(over, "ZZZZZZ", person(ip), "bad-token");
      }
      const res = await checkVia(over, "ZZZZZZ", person(ip), "bad-token");
      expect(res.status).toBe(429);
      // (changed by #40 review: Turnstile is still asked, so a real person on that network gets through)
      turnstile.mockImplementation(async () =>
        Response.json({ success: true, hostname: "127.0.0.1" }),
      );
      expect((await check("ZZZZZZ", person(ip), "valid-token")).status).toBe(404);
    });

    it("past 200 attempts the network is blocked, even with valid human checks", async () => {
      const ip = newIp();
      await fillIpCounter(ip, "code-checks", HARD);
      const res = await check("ZZZZZZ", person(ip), "valid-token");
      expect(res.status).toBe(429);
      expect(await res.json()).toMatchObject({ error: "too-many-attempts" });
    });

    it("a burst of 120 simultaneous guesses gets exactly 30 answers (#40 P2: 30 a minute); the rest wait", async () => {
      const ip = newIp();
      const results = await Promise.all(
        Array.from({ length: 120 }, (_, i) =>
          check(`ZZZ${"ABCDEFGHJK"[i % 10]}${"MNPQRSTUVW"[Math.floor(i / 10) % 10]}Z`, person(ip)),
        ),
      );
      expect(results.filter((r) => r.status === 404)).toHaveLength(30);
      expect(results.filter((r) => r.status === 429)).toHaveLength(90);
    });

    it("…and spread over minutes, exactly 50 answers before the human check", async () => {
      const ip = newIp();
      const clock = pacedClock();
      let answered = 0;
      for (let i = 0; i < SOFT + 5; i++) {
        clock.tick();
        if ((await check("ZZZZZZ", person(ip))).status === 404) answered++;
      }
      expect(answered).toBe(SOFT);
    });

    it("correct codes count too: a script can't hammer one known code for free", async () => {
      const ip = newIp();
      const code = await newRoom();
      const clock = pacedClock();
      for (let i = 0; i < SOFT; i++) {
        clock.tick();
        expect((await check(code, person(ip))).status).toBe(200);
      }
      const res = await check(code, person(ip));
      expect(await res.json()).toMatchObject({ error: "challenge-required" });
      expect((await check(code, person(ip), "valid-token")).status).toBe(200); // real people pass
    });

    it("…and past 200 even a known code is blocked for that network", async () => {
      const ip = newIp();
      const code = await newRoom();
      await fillIpCounter(ip, "code-checks", HARD);
      expect(await (await check(code, person(ip), "valid-token")).json()).toMatchObject({
        error: "too-many-attempts",
      });
    });

    it("…but one person's own wrong codes are still counted separately (5 each)", async () => {
      const ip = newIp();
      const code = await newRoom();
      for (let i = 0; i < 10; i++) await check(code, person(ip)); // others on the network
      const me = person(ip);
      expect(await (await check("ZZZZZZ", me)).json()).toMatchObject({
        attemptsLeft: LIMITS.wrongCodesPerDevice - 1,
      });
    });

    it("IPv6: rotating addresses inside one /64 shares one budget; another /64 is unaffected", async () => {
      const prefix = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}:1`;
      const clock = pacedClock();
      let answered = 0;
      for (let i = 0; i < SOFT; i++) {
        clock.tick();
        const res = await check("ZZZZZZ", person(`${prefix}::${(i + 1).toString(16)}`));
        if (res.status === 404) answered++;
      }
      expect(answered).toBe(SOFT);
      const rotated = await check("ZZZZZZ", person(`${prefix}:ffff:ffff:ffff:ffff`));
      expect(await rotated.json()).toMatchObject({ error: "challenge-required" });
      expect((await check("ZZZZZZ", person(`${prefix.slice(0, -1)}2::1`))).status).toBe(404);
    });
  });

  it("rejects a check without a valid device ID", async () => {
    const res = await call("/rooms/ABCDEF/check", { ip: newIp(), body: { deviceId: "x" } });
    expect(res.status).toBe(400);
  });
});

/** A device's or network's `rooms` count (0 if nothing stored or the window has passed). */
async function roomsCount(kind: "device" | "ip", value: string): Promise<number> {
  const hash = await hashIdentity(env.IP_HASH_SALT, kind, value);
  const stub = env.LIMITER.get(env.LIMITER.idFromName(`${kind}:${hash}`));
  return runInDurableObject(stub, async (_obj, state) => {
    const w = await state.storage.get<{ count: number; resetAt: number }>("rooms");
    return w && Date.now() < w.resetAt ? w.count : 0;
  });
}

describe("#11 room-creation counters and body size", () => {
  it("#11 P2: a failed bot check doesn't use up the room counters (4 failures: device and network still 0)", async () => {
    // (4, not 5: since #40 P2 the 5th failed bot check stops the device for 10 minutes.)
    vi.restoreAllMocks();
    mockTurnstile(false);
    const who = person();
    for (let i = 0; i < 4; i++) {
      const res = await createRoom(who);
      expect(res.status).toBe(403);
    }
    expect(await roomsCount("device", who.deviceId)).toBe(0);
    expect(await roomsCount("ip", who.ip)).toBe(0);
    // Sanity: a successful create does count, so the reader above isn't always 0.
    vi.restoreAllMocks();
    mockTurnstile(true);
    expect((await createRoom(who)).status).toBe(201);
    expect(await roomsCount("device", who.deviceId)).toBe(1);
    expect(await roomsCount("ip", who.ip)).toBe(1);
  });

  it("#11 P6: the 8 KB body cap: a valid create of exactly 8,192 bytes works; padded to 9 KB it gets 400", async () => {
    const who = person();
    const padded = (bytes: number) => {
      const build = (n: number) =>
        JSON.stringify({
          deviceId: who.deviceId,
          turnstileToken: "valid-token",
          pad: "p".repeat(n),
        });
      return build(bytes - build(0).length);
    };
    const exact = padded(8192);
    expect(exact.length).toBe(8192);
    expect((await call("/rooms", { ip: who.ip, body: exact })).status).toBe(201);
    const big = padded(8192 + 9 * 1024);
    const res = await call("/rooms", { ip: who.ip, body: big });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "bad-request" });
  });

  it("#11 P1: when all 5 code draws are taken: 503 try-again, and both rooms counters are given back", async () => {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const real = crypto.getRandomValues.bind(crypto) as (array: ArrayBufferView) => ArrayBufferView;
    let draws = 0;
    // Every room-code draw (6 bytes) returns the same bytes, so every draw is the same code.
    const fake = (array: ArrayBufferView): ArrayBufferView => {
      if (array instanceof Uint8Array && array.length === 6) {
        draws++;
        array.set(bytes);
        return array;
      }
      return real(array);
    };
    vi.spyOn(crypto, "getRandomValues").mockImplementation(fake as typeof crypto.getRandomValues);
    expect(await newRoom()).toHaveLength(6); // the one code, now taken
    expect(draws).toBe(1);

    const who = person();
    const res = await createRoom(who);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "try-again" });
    expect(draws).toBe(1 + 5); // tried exactly 5 codes
    expect(await roomsCount("device", who.deviceId)).toBe(0);
    expect(await roomsCount("ip", who.ip)).toBe(0);
  });
});
