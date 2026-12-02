import { LIMITS, isValidRoomCode } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, check, createRoom, mockTurnstile, newIp, newRoom, person } from "./helpers";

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

  it("IP backstop: one network can't exceed 100 rooms a day, however many devices it fakes", async () => {
    const ip = newIp();
    let created = 0;
    for (let i = 0; i < LIMITS.roomsCreatedPerIpPerDay; i++) {
      if ((await createRoom(person(ip))).status === 201) created++;
    }
    expect(created).toBe(LIMITS.roomsCreatedPerIpPerDay);
    expect((await createRoom(person(ip))).status).toBe(429);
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

  it("IP backstop: one network can't make more than 50 wrong guesses per window, even with new devices", async () => {
    const ip = newIp();
    let notFound = 0;
    for (let i = 0; i < LIMITS.wrongCodesPerIpPerWindow; i++) {
      if ((await check("ZZZZZZ", person(ip))).status === 404) notFound++;
    }
    expect(notFound).toBe(LIMITS.wrongCodesPerIpPerWindow);
    const res = await check("ZZZZZZ", person(ip));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "too-many-attempts" });
  });

  it("a burst of 120 simultaneous guesses from one IP can't get more than 50 answers", async () => {
    const ip = newIp();
    const results = await Promise.all(
      Array.from({ length: 120 }, (_, i) =>
        check(`ZZZ${"ABCDEFGHJK"[i % 10]}${"MNPQRSTUVW"[Math.floor(i / 10) % 10]}Z`, person(ip)),
      ),
    );
    const answered = results.filter((r) => r.status === 404).length;
    const refused = results.filter((r) => r.status === 429).length;
    expect(answered).toBe(LIMITS.wrongCodesPerIpPerWindow);
    expect(refused).toBe(120 - LIMITS.wrongCodesPerIpPerWindow);
  });

  it("correct codes don't use up a network's wrong-code budget", async () => {
    const ip = newIp();
    const code = await newRoom();
    for (let i = 0; i < LIMITS.wrongCodesPerIpPerWindow + 10; i++) {
      expect((await check(code, person(ip))).status).toBe(200);
    }
    expect((await check("ZZZZZZ", person(ip))).status).toBe(404);
  });

  it("IPv6: rotating addresses inside one /64 shares one wrong-code budget", async () => {
    const prefix = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}:1`;
    let answered = 0;
    for (let i = 0; i < LIMITS.wrongCodesPerIpPerWindow; i++) {
      const res = await check("ZZZZZZ", person(`${prefix}::${(i + 1).toString(16)}`));
      if (res.status === 404) answered++;
    }
    expect(answered).toBe(LIMITS.wrongCodesPerIpPerWindow);
    expect((await check("ZZZZZZ", person(`${prefix}:ffff:ffff:ffff:ffff`))).status).toBe(429);
    // A different home (another /64) is unaffected.
    expect((await check("ZZZZZZ", person(`${prefix.slice(0, -1)}2::1`))).status).toBe(404);
  });

  it("rejects a check without a valid device ID", async () => {
    const res = await call("/rooms/ABCDEF/check", { ip: newIp(), body: { deviceId: "x" } });
    expect(res.status).toBe(400);
  });
});
