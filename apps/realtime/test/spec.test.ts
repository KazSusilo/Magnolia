/**
 * Black-box tests written from the spec only (DESIGN.md, SECURITY.md, PR #11/#12/#13 descriptions,
 * packages/shared). They don't look at apps/realtime/src.
 *
 * Time control: `vi.useFakeTimers({ toFake: ["Date"] })` fakes Date.now() inside the Durable Objects too
 * (same isolate), and `runDurableObjectAlarm` fires a room's alarm on demand.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { env, runDurableObjectAlarm } from "cloudflare:test";
import { CLOSE_CODES, LIMITS, formatRoomCode } from "@magnolia/shared";
import {
  call,
  check,
  createRoom,
  fillIpCounter,
  join,
  joined,
  mockTurnstile,
  newIp,
  newRoom,
  newRoomWithKey,
  person,
  roomWithHost,
  type PairRoom,
  type Person,
} from "./helpers";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Fake clock (Date only; real timers keep working). */
function clock() {
  let now = Date.now();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  return {
    advance(ms: number) {
      now += ms;
      vi.setSystemTime(now);
    },
  };
}

async function fireAlarm(code: string) {
  const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
  return runDurableObjectAlarm(stub);
}

async function body(res: Response) {
  return (await res.json()) as {
    error?: string;
    attemptsLeft?: number;
    status?: string;
    code?: string;
    seatKey?: string;
  };
}

type Sock = Awaited<ReturnType<typeof joined>>;

/** Collects raw text frames (the helper's parsed messages drop unknown fields). */
function rawFrames(s: Sock) {
  const frames: string[] = [];
  s.ws.addEventListener("message", (e) => {
    if (typeof e.data === "string") frames.push(e.data);
  });
  return frames;
}

/** Welcome → role, otherwise the close code (or "refused" if the upgrade was refused). */
async function outcome(code: string, who: Person, hello?: { name?: string; seatKey?: string }) {
  const { res, socket } = await join(code, who, { hello });
  if (!socket) return { kind: "refused" as const, status: res.status, socket: null };
  try {
    const w = await socket.next("welcome");
    return { kind: "seated" as const, role: w.you.role, seatKey: w.seatKey, socket, welcome: w };
  } catch {
    return { kind: "closed" as const, close: socket.closed!.code, socket };
  }
}

const media = (session = "sessionAA", camera = true) => ({
  type: "signal",
  signal: { kind: "media", session, camera, mic: false },
});

/** A message the server answers (with an error), so the seat counts as heard-from at the fake "now". */
async function stayAlive(s: Sock) {
  s.send("{}");
  await s.next("error");
}

const tick = () => new Promise((r) => setTimeout(r, 30));

// ---------------------------------------------------------------------------------------------------------
describe("creating rooms", () => {
  it("device limit: the 30th room is allowed, the 31st refused; others on the network unaffected; resets after 24h", async () => {
    mockTurnstile();
    const c = clock();
    const p = person();
    for (let i = 0; i < LIMITS.roomsCreatedPerDevicePerDay; i++) {
      expect((await createRoom(p)).status).toBe(201);
    }
    const over = await createRoom(p);
    expect(over.status).toBe(429);
    expect((await body(over)).error).toBe("too-many-rooms");
    // Same network, another device: fine.
    expect((await createRoom(person(p.ip))).status).toBe(201);
    c.advance(24 * HOUR + MIN);
    expect((await createRoom(p)).status).toBe(201);
  });

  it("network backstop: room 2,000 allowed, 2,001 refused, and the refusal doesn't use the device's daily count", async () => {
    mockTurnstile();
    const p = person();
    // 29 rooms from the home network.
    for (let i = 0; i < 29; i++) expect((await createRoom(p)).status).toBe(201);
    const busyIp = newIp();
    await fillIpCounter(busyIp, "rooms", LIMITS.roomsCreatedPerIpPerDay - 1);
    expect((await createRoom(person(busyIp))).status).toBe(201); // the 2,000th
    const refused = await createRoom({ ...p, ip: busyIp }); // the 2,001st, by p's device
    expect(refused.status).toBe(429);
    expect((await body(refused)).error).toBe("too-many-rooms");
    // p's 30th room still available at home, then the 31st refused.
    expect((await createRoom(p)).status).toBe(201);
    expect((await createRoom(p)).status).toBe(429);
  });

  it("requires a passing human check: missing, empty, and failed tokens are refused", async () => {
    mockTurnstile(false);
    const p = person();
    const noToken = await call("/rooms", { ip: p.ip, body: { deviceId: p.deviceId } });
    expect(noToken.status).toBeGreaterThanOrEqual(400);
    const empty = await createRoom(p, "");
    expect(empty.status).toBeGreaterThanOrEqual(400);
    const failed = await createRoom(p);
    expect((await body(failed)).error).toBe("bot-check-failed");
  });

  it("after 20 failed bot checks per network, Turnstile isn't even called", async () => {
    const spy = mockTurnstile(false);
    const ip = newIp();
    for (let i = 0; i < LIMITS.failedBotChecksPerIp; i++) {
      expect((await body(await createRoom(person(ip)))).error).toBe("bot-check-failed");
    }
    const calls = spy.mock.calls.length;
    expect(calls).toBe(LIMITS.failedBotChecksPerIp);
    const res = await createRoom(person(ip));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(spy.mock.calls.length).toBe(calls);
  });

  it("refresh room counts toward the device's daily rooms", async () => {
    mockTurnstile();
    const { host, hostPerson } = await roomWithHost();
    host.send({ type: "refresh-room" });
    await host.next("room-moved");
    // 1 create + 1 refresh used; 28 more creates fit, the next is refused.
    for (let i = 0; i < 28; i++) expect((await createRoom(hostPerson)).status).toBe(201);
    expect((await createRoom(hostPerson)).status).toBe(429);
  });

  it("refuses other origins and missing origins on every endpoint", async () => {
    mockTurnstile();
    const p = person();
    const code = await newRoom();
    for (const origin of ["https://evil.example", "http://127.0.0.1:3000.evil.example", null]) {
      const a = await call("/rooms", {
        ip: p.ip,
        origin,
        body: { deviceId: p.deviceId, turnstileToken: "t" },
      });
      expect(a.status).toBe(403);
      const b = await call(`/rooms/${code}/check`, {
        ip: p.ip,
        origin,
        body: { deviceId: p.deviceId },
      });
      expect(b.status).toBe(403);
      const { res } = await join(code, p, { origin });
      expect(res.status).toBe(403);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("wrong codes per device", () => {
  it("4, 3, 2, 1 attempts left, the 5th blocks for 15 min; a correct code can't bypass; free after the block", async () => {
    mockTurnstile();
    const c = clock();
    const code = await newRoom();
    const g = person();
    const left: Array<number | undefined> = [];
    for (let i = 0; i < 4; i++) {
      const r = await check("ZZZZZZ", g);
      expect(r.status).toBe(404);
      left.push((await body(r)).attemptsLeft);
    }
    expect(left).toEqual([4, 3, 2, 1]);
    const fifth = await check("ZZZZZZ", g);
    expect(fifth.status).toBe(429);
    expect((await body(fifth)).error).toBe("too-many-attempts");
    // Correct code while blocked: still refused.
    const correct = await check(code, g);
    expect(correct.status).toBe(429);
    expect((await body(correct)).error).toBe("too-many-attempts");
    // Joining by link while blocked: refused too.
    const viaLink = await outcome(code, g);
    expect(viaLink.kind).not.toBe("seated");
    // Another device on the same network isn't blocked.
    expect((await check(code, person(g.ip))).status).toBe(200);

    c.advance(14 * MIN);
    expect((await check(code, g)).status).toBe(429);
    c.advance(LIMITS.wrongCodeBlockMs - 14 * MIN + 1000);
    expect((await check(code, g)).status).toBe(200);
    expect((await body(await check("ZZZZZZ", g))).attemptsLeft).toBe(4);
  });

  it("wrong codes are counted over a 15-minute window from the first wrong code", async () => {
    const c = clock();
    const g = person();
    for (let i = 0; i < 4; i++) await check("ZZZZZZ", g);
    c.advance(LIMITS.wrongCodeWindowMs + 1000);
    const r = await check("ZZZZZZ", g);
    expect(r.status).toBe(404);
    expect((await body(r)).attemptsLeft).toBe(4);
  });

  it("badly formatted codes are refused without counting; dashed/lowercase real codes work", async () => {
    mockTurnstile();
    const code = await newRoom();
    const g = person();
    for (const bad of ["abc", "ABCDEFG", "O0O0O0", "ABC!EF"]) {
      const r = await check(encodeURIComponent(bad), g);
      expect(r.status).toBe(400);
    }
    expect((await body(await check("ZZZZZZ", g))).attemptsLeft).toBe(4);
    expect((await check(formatRoomCode(code).toLowerCase(), g)).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("per-network code checks (50 free → challenge → 200 block)", () => {
  it("the 50th check is free, the 51st needs a human check, and the window resets after 10 min", async () => {
    mockTurnstile();
    const c = clock();
    const code = await newRoom();
    const ip = newIp();
    const p = person(ip);
    // Real codes count too.
    for (let i = 0; i < LIMITS.codeChecksPerIpBeforeChallenge; i++) {
      expect((await check(code, person(ip))).status).toBe(200);
    }
    const challenged = await check(code, p);
    expect((await body(challenged)).error).toBe("challenge-required");
    expect((await check(code, p, "valid-token")).status).toBe(200);
    c.advance(LIMITS.codeCheckIpWindowMs + 1000);
    expect((await check(code, p)).status).toBe(200);
  });

  it("checks 51–200 pass with a valid token; failed tokens don't use the allowance; 201+ blocked even with a token", async () => {
    const spy = mockTurnstile();
    const code = await newRoom();
    const ip = newIp();
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpHardLimit - 1);
    spy.mockRestore();
    const failing = mockTurnstile(false);
    const bad = await check(code, person(ip), "bad-token");
    expect(bad.status).not.toBe(200); // spec doesn't name the error for a failed challenge
    failing.mockRestore();
    mockTurnstile(true);
    expect((await check(code, person(ip), "valid-token")).status).toBe(200); // the 200th
    const over = await check(code, person(ip), "valid-token"); // the 201st
    expect(over.status).toBe(429);
    const err = (await body(over)).error;
    expect(err).not.toBe("challenge-required");
    expect(err).not.toBeUndefined();
  });

  it("a WebSocket join without a pass is counted like a check (can't guess around the challenge)", async () => {
    mockTurnstile();
    const code = await newRoom();
    const ip = newIp();
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    const o = await outcome(code, person(ip));
    expect(o.kind).not.toBe("seated");
  });

  it("a successful check gives a 2-minute join pass, then it expires", async () => {
    mockTurnstile();
    const c = clock();
    const code = await newRoom();
    const ip = newIp();
    const a = person(ip);
    const b = person(ip);
    expect((await check(code, a)).status).toBe(200);
    expect((await check(code, b)).status).toBe(200);
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    c.advance(LIMITS.joinPassMs - 1000);
    const withPass = await outcome(code, a);
    expect(withPass.kind).toBe("seated");
    c.advance(2000);
    const expired = await outcome(code, b);
    expect(expired.kind).not.toBe("seated");
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("seats", () => {
  it("max 2: a third person is turned away (check says full, joining is refused)", async () => {
    mockTurnstile();
    const { code } = await roomWithHost({ guest: true });
    const third = person();
    expect((await body(await check(code, third))).error).toBe("room-full");
    const o = await outcome(code, third);
    expect(o.kind).not.toBe("seated");
    if (o.kind === "closed") expect(o.close).toBe(CLOSE_CODES.roomFull);
  });

  it("max 2 under a race: 3 people joining at once → exactly one gets the guest seat", async () => {
    mockTurnstile();
    const { code } = await roomWithHost();
    const results = await Promise.all([person(), person(), person()].map((p) => outcome(code, p)));
    expect(results.filter((r) => r.kind === "seated")).toHaveLength(1);
  });

  it("creator's key → host, no new key sent; guest gets a 43-char key on first join", async () => {
    mockTurnstile();
    const hostPerson = person();
    const { code, hostKey } = await newRoomWithKey(hostPerson);
    expect(hostKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const h = await outcome(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    expect(h.kind === "seated" && h.role).toBe("host");
    expect(h.kind === "seated" && h.seatKey).toBeUndefined();
    const g = await outcome(code, person(), { name: "Sam" });
    expect(g.kind === "seated" && g.role).toBe("guest");
    expect(g.kind === "seated" && g.seatKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("before the creator arrives: first newcomer is guest, a second newcomer is turned away", async () => {
    mockTurnstile();
    const code = await newRoom();
    const first = await outcome(code, person());
    expect(first.kind === "seated" && first.role).toBe("guest");
    const second = await outcome(code, person());
    expect(second.kind).not.toBe("seated");
  });

  it("names are cleaned and capped at 24", async () => {
    mockTurnstile();
    const { code, host } = await roomWithHost();
    await outcome(code, person(), { name: "  Sam\u0007\u0000   " + "x".repeat(40) });
    const joinedMsg = await host.next("peer-joined");
    expect(joinedMsg.peer.name.startsWith("Sam x")).toBe(true);
    expect(Array.from(joinedMsg.peer.name).length).toBeLessThanOrEqual(24);
    expect(Array.from(joinedMsg.peer.name).every((ch) => ch.charCodeAt(0) >= 0x20)).toBe(true);
  });

  it("host drops and returns with the key → host again, no new key; guest is told", async () => {
    mockTurnstile();
    const { code, hostKey, hostPerson, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1000);
    expect((await guest.next("peer-left")).role).toBe("host");
    const back = await outcome(code, hostPerson, { seatKey: hostKey });
    expect(back.kind === "seated" && back.role).toBe("host");
    expect(back.kind === "seated" && back.seatKey).toBeUndefined();
  });

  it("returning with the key while the old connection looks alive replaces it (4010)", async () => {
    mockTurnstile();
    const { code, hostKey, hostPerson, host } = await roomWithHost({ guest: true });
    const back = await outcome(code, hostPerson, { seatKey: hostKey });
    expect(back.kind === "seated" && back.role).toBe("host");
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.replaced);
  });

  it("both drop, guest returns first → roles kept", async () => {
    mockTurnstile();
    const r = await roomWithHost({ guest: true });
    r.host.ws.close(1000);
    r.guest.ws.close(1000);
    await tick();
    const g = await outcome(r.code, r.guestPerson, { seatKey: r.guestKey });
    expect(g.kind === "seated" && g.role).toBe("guest");
    const h = await outcome(r.code, r.hostPerson, { seatKey: r.hostKey });
    expect(h.kind === "seated" && h.role).toBe("host");
  });

  it("host on a new device takes the empty host seat with a new key; the old key then can't kick it", async () => {
    mockTurnstile();
    const r = await roomWithHost({ guest: true });
    r.host.ws.close(1000);
    await r.guest.next("peer-left");
    const phone = await outcome(r.code, person());
    expect(phone.kind === "seated" && phone.role).toBe("host");
    expect(phone.kind === "seated" && phone.seatKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(phone.kind === "seated" && phone.seatKey).not.toBe(r.hostKey);
    const pj = await r.guest.next("peer-joined");
    expect(pj.takeover).toBe(true);
    const laptop = await outcome(r.code, r.hostPerson, { seatKey: r.hostKey });
    expect(laptop.kind).not.toBe("seated");
    await tick();
    expect(phone.socket!.closed).toBeNull();
  });

  it("a wrong or other room's key counts as no key (can't take an occupied seat)", async () => {
    mockTurnstile();
    const a = await roomWithHost({ guest: true });
    const b = await roomWithHost();
    const o = await outcome(a.code, person(), { seatKey: b.hostKey });
    expect(o.kind).not.toBe("seated");
    await tick();
    expect(a.host.closed).toBeNull();
    expect(a.guest.closed).toBeNull();
  });

  it("with nobody in the room, a keyless newcomer takes the guest seat first", async () => {
    mockTurnstile();
    const r = await roomWithHost({ guest: true });
    r.host.ws.close(1000);
    r.guest.ws.close(1000);
    await tick();
    const n = await outcome(r.code, person());
    expect(n.kind === "seated" && n.role).toBe("guest");
  });

  it("a seat silent for 90 s is freed when someone else joins (not at 89 s)", async () => {
    mockTurnstile();
    const c = clock();
    const r = await roomWithHost({ guest: true });
    c.advance(LIMITS.staleSeatMs - 1000);
    const early = await outcome(r.code, person());
    expect(early.kind).not.toBe("seated");
    c.advance(2000);
    const late = await outcome(r.code, person());
    expect(late.kind).toBe("seated");
  });

  it("hello only works once", async () => {
    mockTurnstile();
    const r = await roomWithHost({ guest: true });
    r.guest.send({ type: "hello", name: "Again" });
    r.guest.send({ type: "set-name", name: "x" }); // marker-ish; might be rate-limited
    await tick();
    await tick();
    expect(r.guest.messages.filter((m) => m.type === "welcome")).toHaveLength(0);
  });

  it("renaming right after joining works; a second rename within 1 s is refused; after 1 s allowed", async () => {
    mockTurnstile();
    const c = clock();
    const r = await roomWithHost({ guest: true });
    r.guest.send({ type: "set-name", name: "Sammy" });
    expect((await r.host.next("peer-updated")).peer.name).toBe("Sammy");
    r.guest.send({ type: "set-name", name: "Spam" });
    const err = await r.guest.next("error");
    expect(err.code).toBe("rate-limited");
    c.advance(LIMITS.nameChangeIntervalMs + 10);
    r.guest.send({ type: "set-name", name: "Later" });
    expect((await r.host.next("peer-updated")).peer.name).toBe("Later");
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("refresh room and retired codes (410)", () => {
  it("host refresh: guest removed (4013), host moved (4014), old code answers 410 room-refreshed without counting", async () => {
    mockTurnstile();
    const r = await roomWithHost({ guest: true });
    r.host.send({ type: "refresh-room" });
    const moved = await r.host.next("room-moved");
    expect(moved.code).not.toBe(r.code);
    expect((await r.host.waitForClose()).code).toBe(CLOSE_CODES.moved);
    expect((await r.guest.waitForClose()).code).toBe(CLOSE_CODES.removed);
    const g = person();
    for (let i = 0; i < 6; i++) {
      const res = await check(r.code, g);
      expect(res.status).toBe(410);
      expect((await body(res)).error).toBe("room-refreshed");
    }
    expect((await body(await check("ZZZZZZ", g))).attemptsLeft).toBe(4);
    // New code + new key; the old key doesn't work on it.
    const back = await outcome(moved.code, r.hostPerson, { seatKey: moved.seatKey });
    expect(back.kind === "seated" && back.role).toBe("host");
    back.socket!.ws.close(1000);
    await tick();
    const old = await outcome(moved.code, person(), { seatKey: r.hostKey });
    expect(old.kind === "seated" && old.role).not.toBe("host");
  });

  it("only the host can refresh", async () => {
    mockTurnstile();
    const r = await roomWithHost({ guest: true });
    r.guest.send({ type: "refresh-room" });
    expect((await r.guest.next("error")).code).toBe("not-allowed");
    expect((await check(r.code, person())).status).not.toBe(410);
  });

  it("max 5 refreshes per original room", async () => {
    mockTurnstile();
    const first = await roomWithHost();
    const { hostPerson } = first;
    let { code, hostKey } = first;
    for (let i = 0; i < LIMITS.maxRoomRefreshes; i++) {
      // (The first iteration replaces roomWithHost's connection, which is fine.)
      const h = await joined(code, hostPerson, { seatKey: hostKey });
      await h.next("welcome");
      h.send({ type: "refresh-room" });
      const moved = await h.next("room-moved");
      code = moved.code;
      hostKey = moved.seatKey;
      await h.waitForClose();
    }
    const host = await joined(code, hostPerson, { seatKey: hostKey });
    await host.next("welcome");
    host.send({ type: "refresh-room" });
    await host.next("error"); // spec gives no error code for the 6th refresh
    await tick();
    expect(host.closed).toBeNull();
    expect(host.messages.some((m) => m.type === "room-moved")).toBe(false);
  });

  it("8-hour session: still open at 7h59m, everyone closed (4008) at 8h; then 410 room-ended; note gone after 24h", async () => {
    mockTurnstile();
    const c = clock();
    const r = await roomWithHost({ guest: true });
    c.advance(LIMITS.maxSessionMs - MIN);
    await fireAlarm(r.code);
    await tick();
    expect(r.host.closed).toBeNull();
    expect(r.guest.closed).toBeNull();
    c.advance(MIN + 1000);
    await fireAlarm(r.code);
    expect((await r.host.waitForClose()).code).toBe(CLOSE_CODES.sessionEnded);
    expect((await r.guest.waitForClose()).code).toBe(CLOSE_CODES.sessionEnded);
    const g = person();
    const ended = await check(r.code, g);
    expect(ended.status).toBe(410);
    expect((await body(ended)).error).toBe("room-ended");
    c.advance(LIMITS.retiredCodeTtlMs + MIN);
    await fireAlarm(r.code);
    const gone = await check(r.code, g);
    expect(gone.status).toBe(404);
    expect((await body(gone)).attemptsLeft).toBe(4); // made-up codes count again
  });

  it("refresh keeps the original 8-hour clock", async () => {
    mockTurnstile();
    const c = clock();
    const r = await roomWithHost();
    c.advance(7 * HOUR);
    r.host.send({ type: "refresh-room" });
    const moved = await r.host.next("room-moved");
    const h = await joined(moved.code, r.hostPerson, { seatKey: moved.seatKey });
    await h.next("welcome");
    c.advance(HOUR + 1000);
    await fireAlarm(moved.code);
    expect((await h.waitForClose()).code).toBe(CLOSE_CODES.sessionEnded);
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("lifetimes", () => {
  it("an empty room is still there at 4m59s and gone after 5 min", async () => {
    mockTurnstile();
    const c = clock();
    const code = await newRoom();
    c.advance(LIMITS.emptyRoomTtlMs - 1000);
    await fireAlarm(code);
    expect((await check(code, person())).status).toBe(200);
    c.advance(2000);
    await fireAlarm(code);
    const res = await check(code, person());
    expect(res.status).toBe(410); // an emptied booth "ends" → room-ended note
  });

  it("an occupied room isn't closed after 5 min; it closes 5 min after both leave", async () => {
    mockTurnstile();
    const c = clock();
    const r = await roomWithHost({ guest: true });
    c.advance(LIMITS.emptyRoomTtlMs + MIN);
    await fireAlarm(r.code);
    await tick();
    expect(r.host.closed).toBeNull();
    r.host.send({ type: "leave" });
    r.guest.send({ type: "leave" });
    r.host.ws.close(1000);
    r.guest.ws.close(1000);
    await tick();
    c.advance(LIMITS.emptyRoomTtlMs - 1000);
    await fireAlarm(r.code);
    expect((await check(r.code, person())).status).toBe(200);
    c.advance(2000);
    await fireAlarm(r.code);
    expect((await check(r.code, person())).status).toBe(410);
  });

  it(
    "a connection that never says hello is closed (4015) after 10 s, not at 9 s",
    { timeout: 20000 },
    async () => {
      mockTurnstile();
      const c = clock();
      const code = await newRoom();
      const p = person();
      const { socket } = await join(code, p, { hello: false });
      c.advance(LIMITS.helloTimeoutMs - 1000);
      await fireAlarm(code);
      await tick();
      expect(socket!.closed).toBeNull();
      c.advance(2000);
      await fireAlarm(code);
      expect((await socket!.waitForClose()).code).toBe(CLOSE_CODES.helloTimedOut);
    },
  );

  it("before hello, junk or any other message closes with 4400", async () => {
    mockTurnstile();
    const code = await newRoom();
    for (const junk of [
      "not json",
      JSON.stringify({ type: "set-name", name: "x" }),
      JSON.stringify(media()),
      "{}",
    ]) {
      const { socket } = await join(code, person(), { hello: false });
      socket!.send(junk);
      expect((await socket!.waitForClose()).code).toBe(CLOSE_CODES.badMessage);
    }
  });

  it("keep-alive pings are answered", async () => {
    mockTurnstile();
    const r = await roomWithHost();
    r.host.send("ping");
    await r.host.nextRaw("pong");
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("signal relay", () => {
  it("relays to the partner only, from set by the server, never echoed, unknown fields stripped", async () => {
    mockTurnstile();
    const r = await roomWithHost({ guest: true });
    const guestRaw = rawFrames(r.guest);
    const hostRaw = rawFrames(r.host);
    r.host.send({
      type: "signal",
      from: "guest",
      evil: "top",
      signal: { kind: "media", session: "sessionAA", camera: true, mic: false, extra: "x" },
    });
    const got = await r.guest.next("signal");
    expect(got.from).toBe("host");
    const frame = guestRaw.find((f) => f.includes('"signal"'))!;
    const parsed = JSON.parse(frame);
    expect(parsed).toEqual({
      type: "signal",
      from: "host",
      signal: { kind: "media", session: "sessionAA", camera: true, mic: false },
    });
    // guest → host the other way, then verify the host never saw its own message
    r.guest.send(media("sessionBB"));
    const back = await r.host.next("signal");
    expect(back.from).toBe("guest");
    expect(back.signal.session).toBe("sessionBB");
    expect(hostRaw.filter((f) => f.includes("sessionAA"))).toHaveLength(0);
    expect(guestRaw.filter((f) => f.includes("sessionBB"))).toHaveLength(0);
  });

  it("strips extra fields in nested description/candidate objects", async () => {
    mockTurnstile();
    const r = await roomWithHost({ guest: true });
    const guestRaw = rawFrames(r.guest);
    r.host.send({
      type: "signal",
      signal: {
        kind: "candidate",
        session: "sessionAA",
        candidate: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0, sneaky: true },
      },
    });
    await r.guest.next("signal");
    expect(guestRaw.join("")).not.toContain("sneaky");
  });

  it("a signal with no partner seated goes nowhere and isn't queued for a later partner", async () => {
    mockTurnstile();
    const r = await roomWithHost();
    r.host.send(media("sessionOLD"));
    await tick();
    const g = await joined(r.code, person());
    const raw = rawFrames(g);
    await g.next("welcome");
    r.host.send(media("sessionNEW"));
    const s = await g.next("signal");
    expect(s.signal.session).toBe("sessionNEW");
    expect(raw.join("")).not.toContain("sessionOLD");
  });

  async function relayed(r: PairRoom, msg: unknown) {
    const marker = `mark${Math.random().toString(36).slice(2, 10)}`.replace(/[^A-Za-z0-9]/g, "");
    r.host.send(msg);
    r.host.send(media(marker));
    const s = await r.guest.next("signal");
    if (s.signal.session === marker) return false;
    await r.guest.next("signal"); // drain the marker
    return true;
  }

  it("size caps and format checks: sdp ≤ 12 KB, candidate ≤ 1 KB, session 8–32 alphanumerics", async () => {
    mockTurnstile();
    const r = (await roomWithHost({ guest: true })) as never as Parameters<typeof relayed>[0];
    const desc = (sdp: string, session = "sessionAA") => ({
      type: "signal",
      signal: { kind: "description", session, description: { type: "offer", sdp } },
    });
    const cand = (c: string) => ({
      type: "signal",
      signal: { kind: "candidate", session: "sessionAA", candidate: { candidate: c } },
    });
    expect(await relayed(r, desc("v".repeat(LIMITS.maxSdpBytes)))).toBe(true);
    expect(await relayed(r, desc("v".repeat(LIMITS.maxSdpBytes + 1)))).toBe(false);
    expect(await relayed(r, desc(""))).toBe(false);
    expect(await relayed(r, cand("c".repeat(LIMITS.maxCandidateLength)))).toBe(true);
    expect(await relayed(r, cand("c".repeat(LIMITS.maxCandidateLength + 1)))).toBe(false);
    expect(await relayed(r, desc("v", "a".repeat(8)))).toBe(true);
    expect(await relayed(r, desc("v", "a".repeat(7)))).toBe(false);
    expect(await relayed(r, desc("v", "a".repeat(32)))).toBe(true);
    expect(await relayed(r, desc("v", "a".repeat(33)))).toBe(false);
    expect(await relayed(r, desc("v", "abc-defgh"))).toBe(false);
    expect(
      await relayed(r, { type: "signal", signal: { kind: "media", session: "sessionAA" } }),
    ).toBe(false);
    expect(r.host.closed).toBeNull();
    expect(r.guest.closed).toBeNull();
  });

  it("a message over 16 KB is refused without breaking the room", async () => {
    mockTurnstile();
    const r = (await roomWithHost({ guest: true })) as never as Parameters<typeof relayed>[0];
    const huge = JSON.stringify({
      type: "signal",
      signal: {
        kind: "description",
        session: "sessionAA",
        description: { type: "offer", sdp: "v".repeat(LIMITS.maxSdpBytes) },
      },
      pad: "p".repeat(LIMITS.maxMessageBytes),
    });
    expect(await relayed(r, huge)).toBe(false);
    expect(r.guest.closed).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("budgets", () => {
  /** Sends `n` signals from `from`, paced at 20 per fake second, waiting for each to reach `to`. */
  async function sendPaced(c: ReturnType<typeof clock>, from: Sock, to: Sock, n: number) {
    for (let i = 0; i < n; i++) {
      if (i > 0 && i % 20 === 0) c.advance(1000);
      from.send(media(`sess${String(i).padStart(6, "0")}`));
      await to.next("signal");
    }
  }

  it("per-connection flood: a burst over 50 disconnects only the flooder (4029)", async () => {
    mockTurnstile();
    clock();
    const r = await roomWithHost({ guest: true });
    for (let i = 0; i < LIMITS.messageBurst + 20; i++)
      r.host.send(media(`flood${String(i).padStart(4, "0")}`));
    expect((await r.host.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
    expect(r.guest.closed).toBeNull();
    const received = r.guest.messages.filter((m) => m.type === "signal").length;
    expect(received).toBeLessThanOrEqual(LIMITS.messageBurst);
  });

  it(
    "1,000 messages per seat per hour: the 1,000th relays, the 1,001st closes (4029); survives reconnects; partner unaffected; resets after an hour",
    { timeout: 60000 },
    async () => {
      mockTurnstile();
      const c = clock();
      const r = await roomWithHost({ guest: true });
      await sendPaced(c, r.host, r.guest, 600);
      // Reconnect the host seat with its key: budget carries over.
      r.host.ws.close(1000);
      await tick();
      c.advance(1000);
      const h2 = await joined(r.code, r.hostPerson, { seatKey: r.hostKey });
      await h2.next("welcome");
      await sendPaced(c, h2, r.guest, LIMITS.seatMessagesPerHour - 600);
      expect(h2.closed).toBeNull();
      c.advance(1000);
      h2.send(media("overbudget1"));
      expect((await h2.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
      expect(r.guest.closed).toBeNull();
      // Partner's own budget is untouched.
      r.guest.send(media("guestStillOk"));
      // Reconnect again: still over budget.
      c.advance(1000);
      const h3 = await joined(r.code, r.hostPerson, { seatKey: r.hostKey });
      await h3.next("welcome");
      h3.send(media("overbudget2"));
      expect((await h3.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
      // An hour later the budget is back. (The guest speaks first so it isn't freed as a silent seat:
      // keep-alive timestamps come from the real clock, not the fake one.)
      c.advance(HOUR + MIN);
      await stayAlive(r.guest);
      const h4 = await joined(r.code, r.hostPerson, { seatKey: r.hostKey });
      await h4.next("welcome");
      h4.send(media("afterReset"));
      expect((await r.guest.next("signal")).signal.session).not.toBe("overbudget1");
      await tick();
      expect(h4.closed).toBeNull();
    },
  );

  // Spec ambiguity (category b): the server counts a seat's FIRST message of the hour as a wake-up (its budget
  // starts with lastAt = 0), even right after hello. So wake #1 is "wake0000" below.
  it(
    "120 wake-ups per seat per hour: the 120th is fine, the 121st closes (4029); survives reconnects; resets after an hour",
    { timeout: 60000 },
    async () => {
      mockTurnstile();
      const c = clock();
      const r = await roomWithHost({ guest: true });
      r.host.send(media("wake0000"));
      await r.guest.next("signal");
      for (let i = 1; i <= 60; i++) {
        c.advance(LIMITS.wakeGapMs + 1000);
        r.host.send(media(`wake${String(i).padStart(4, "0")}`));
        await r.guest.next("signal");
      }
      r.host.ws.close(1000);
      await tick();
      await stayAlive(r.guest);
      const h2 = await joined(r.code, r.hostPerson, { seatKey: r.hostKey });
      await h2.next("welcome");
      h2.send(media("burstnotwake")); // within the gap of the hello: not a wake
      await r.guest.next("signal");
      // wake0000 already counted as wake #1 (see the note above), so 119 gap-separated messages make 120.
      for (let i = 61; i < LIMITS.seatWakesPerHour; i++) {
        c.advance(LIMITS.wakeGapMs + 1000);
        h2.send(media(`wake${String(i).padStart(4, "0")}`));
        await Promise.race([r.guest.next("signal"), h2.waitForClose()]);
        expect(h2.closed).toBeNull();
      }
      expect(h2.closed).toBeNull();
      c.advance(LIMITS.wakeGapMs + 1000);
      h2.send(media("wake0120")); // the 121st wake
      expect((await h2.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
      expect(r.guest.closed).toBeNull();
      c.advance(HOUR + MIN);
      await stayAlive(r.guest);
      const h3 = await joined(r.code, r.hostPerson, { seatKey: r.hostKey });
      await h3.next("welcome");
      c.advance(LIMITS.wakeGapMs + 1000);
      h3.send(media("wakeAfterReset"));
      expect((await r.guest.next("signal")).signal.session).toBe("wakeAfterReset");
    },
  );

  it("31 connections per network per minute: the 31st is refused; allowed again after a minute", async () => {
    mockTurnstile();
    const c = clock();
    const code = await newRoom();
    const ip = newIp();
    const statuses: number[] = [];
    for (let i = 0; i < LIMITS.connectionsPerIpPerMinute; i++) {
      const { res, socket } = await join(code, person(ip));
      statuses.push(res.status);
      socket?.ws.close(1000);
    }
    expect(statuses.every((s) => s !== 429)).toBe(true);
    const { res } = await join(code, person(ip));
    expect(res.status).toBe(429);
    expect((await body(res)).error).toBe("too-many-connections");
    c.advance(MIN + 1000);
    const later = await join(code, person(ip));
    expect(later.res.status).not.toBe(429);
  });
});
