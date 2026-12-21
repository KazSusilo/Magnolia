import { env, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { hashIdentity, ipBucket } from "../src/identity";
import { generateDeviceId, parseServerMessage, type ServerMessage } from "@magnolia/shared";
import { expect, vi } from "vitest";
import { SITEVERIFY_URL } from "../src/turnstile";
import { stackedJob, stackedWork, type StackedDifficulty } from "@magnolia/shared";
import { STACKED_SET } from "@magnolia/shared/stacked-set";

export const BASE = "http://realtime.test";
export const ORIGIN = "http://127.0.0.1:3000"; // allowed in vitest.config.ts

let ipCounter = 0;
/** A fresh fake IP address, so tests don't share rate-limit buckets. */
export const newIp = () =>
  `203.0.113.${(ipCounter = (ipCounter + 1) % 250) + 1}-${crypto.randomUUID()}`;

/** A person: their own device and IP. */
export function person(ip = newIp()) {
  return { deviceId: generateDeviceId(), ip };
}
export type Person = ReturnType<typeof person>;

interface CallOptions {
  ip?: string;
  origin?: string | null;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/** Calls the Worker like a browser on our website would (override origin/ip to simulate others). */
export function call(path: string, opts: CallOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
  if (opts.ip) headers["CF-Connecting-IP"] = opts.ip;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  return exports.default.fetch(`${BASE}${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body:
      opts.body === undefined
        ? undefined
        : typeof opts.body === "string"
          ? opts.body
          : JSON.stringify(opts.body),
  });
}

/**
 * #48: Cloudflare's in-memory limits with their real numbers (see vitest.config.ts: in the other tests they're roomy),
 * e.g. `realLimits("FLOOD", "CHECKS")`, or a stand-in that answers `success` (or the first `n` times).
 */
export function realLimits(...names: string[]): Record<string, RateLimit> {
  const all = env as unknown as Record<string, RateLimit | undefined>;
  return Object.fromEntries(names.map((n) => [n, all[`${n}_REAL`]!]));
}
export function fakeLimit(allowed: number): RateLimit & { keys: string[] } {
  const keys: string[] = [];
  const counts = new Map<string, number>();
  return {
    keys,
    async limit({ key }: { key: string }) {
      keys.push(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: counts.get(key)! <= allowed };
    },
  };
}

/**
 * Counts each Limiter method called (gate, useRejoinPass…) by a request: swap `limiters.ns` in as LIMITER.
 */
export function countingLimiters() {
  const calls: string[] = [];
  const real = env.LIMITER;
  const ns = {
    idFromName: (name: string) => real.idFromName(name),
    get: (id: DurableObjectId) => {
      const stub = real.get(id);
      return new Proxy(stub, {
        get(target, prop) {
          const value = (target as unknown as Record<string | symbol, unknown>)[prop];
          if (typeof value !== "function") return value;
          return (...args: unknown[]) => {
            calls.push(String(prop));
            // (Reflect.apply: on a Cloudflare stub, `.apply` would be taken for a method of the object.)
            return Reflect.apply(value as (...a: unknown[]) => unknown, target, args);
          };
        },
      });
    },
  } as unknown as Env["LIMITER"];
  return { calls, ns };
}

/** Like `call`, with some of the Worker's bindings swapped (e.g. `realLimits(...)`, a counting LIMITER). */
export async function callWith(
  overrides: Partial<Record<string, unknown>>,
  path: string,
  opts: CallOptions = {},
): Promise<Response> {
  const { default: worker } = await import("../src/index");
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
  if (opts.ip) headers["CF-Connecting-IP"] = opts.ip;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  const request = new Request(`${BASE}${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body:
      opts.body === undefined
        ? undefined
        : typeof opts.body === "string"
          ? opts.body
          : JSON.stringify(opts.body),
  });
  return worker.fetch(
    request as Request<unknown, IncomingRequestCfProperties>,
    {
      ...env,
      ...overrides,
    } as Env,
  );
}

/**
 * Pretends a network has already used `count` of a limit this window (e.g. 2,000 rooms), so tests of
 * high limits don't need thousands of requests.
 */
export async function fillIpCounter(ip: string, name: "rooms" | "code-checks", count: number) {
  const hash = await hashIdentity(env.IP_HASH_SALT, "ip", ipBucket(ip));
  const stub = env.LIMITER.get(env.LIMITER.idFromName(`ip:${hash}`));
  await runInDurableObject(stub, async (_obj, state) => {
    await state.storage.put(name, { count, resetAt: Date.now() + 60 * 60 * 1000 });
  });
}

/**
 * #40 P2 allows at most 30 code checks a minute per network: a pretend clock that moves 2.5 s on each `tick()`, for
 * tests that make dozens of checks from one network. (Restored by `vi.restoreAllMocks()`.)
 */
export function pacedClock() {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  return {
    tick(ms = 2500) {
      now += ms;
    },
  };
}

/** Makes Turnstile's verification endpoint answer `success` (no real network calls in tests). */
export function mockTurnstile(success = true) {
  const realFetch = globalThis.fetch;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    // (#44 P6: solved on our own site, the tests' 127.0.0.1.)
    if (url === SITEVERIFY_URL) return Response.json({ success, hostname: "127.0.0.1" });
    return realFetch(input, init);
  });
}

export async function createRoom(who: Person, token = "valid-token"): Promise<Response> {
  return call("/rooms", { ip: who.ip, body: { deviceId: who.deviceId, turnstileToken: token } });
}

/** Creates a room and returns its code and host key (fails the test if creation fails). */
export async function newRoomWithKey(
  who: Person = person(),
): Promise<{ code: string; hostKey: string }> {
  const res = await createRoom(who);
  expect(res.status).toBe(201);
  const body = (await res.json()) as { code: string; seatKey: string };
  return { code: body.code, hostKey: body.seatKey };
}

/** Creates a room and returns just its code. */
export async function newRoom(who: Person = person()): Promise<string> {
  return (await newRoomWithKey(who)).code;
}

export function check(code: string, who: Person, turnstileToken?: string) {
  return call(`/rooms/${code}/check`, {
    ip: who.ip,
    body: { deviceId: who.deviceId, ...(turnstileToken ? { turnstileToken } : {}) },
  });
}

/** A check from a browser that holds a seat key for the booth (a reload: since #48 P2 the website says so). */
export function checkBack(code: string, who: Person, turnstileToken?: string) {
  return call(`/rooms/${code}/check`, {
    ip: who.ip,
    body: { deviceId: who.deviceId, rejoin: true, ...(turnstileToken ? { turnstileToken } : {}) },
  });
}

/** `createRoom` and `check` with some of the Worker's bindings swapped (e.g. `{ BOT_FAILS: fakeLimit(10) }`). */
export function createRoomVia(over: Record<string, unknown>, who: Person, token = "valid-token") {
  return callWith(over, "/rooms", {
    ip: who.ip,
    body: { deviceId: who.deviceId, turnstileToken: token },
  });
}
export function checkVia(
  over: Record<string, unknown>,
  code: string,
  who: Person,
  turnstileToken?: string,
) {
  return callWith(over, `/rooms/${code}/check`, {
    ip: who.ip,
    body: { deviceId: who.deviceId, ...(turnstileToken ? { turnstileToken } : {}) },
  });
}

interface JoinOptions {
  origin?: string | null;
  /** Some of the Worker's bindings swapped (e.g. `{ REJOINS: fakeLimit(20) }`). */
  overrides?: Record<string, unknown>;
  /** The hello sent right after connecting (like the website does). `false` sends nothing. */
  hello?: { name?: string; seatKey?: string; colour?: string; offset?: number | null } | false;
}

/** Opens the room's WebSocket, says hello, and collects everything the server sends. */
export async function join(code: string, who: Person, opts: JoinOptions = {}) {
  const path = `/rooms/${code}/ws?device=${who.deviceId}`;
  const how = { ip: who.ip, origin: opts.origin, headers: { Upgrade: "websocket" } };
  const res = opts.overrides ? await callWith(opts.overrides, path, how) : await call(path, how);
  if (res.status !== 101 || !res.webSocket) return { res, socket: null };

  const ws = res.webSocket;
  const messages: ServerMessage[] = [];
  const raw: string[] = [];
  const waiters: Array<() => void> = [];
  let closed: { code: number; reason: string } | null = null;
  const wake = () => waiters.splice(0).forEach((fn) => fn());

  ws.addEventListener("message", (event) => {
    if (typeof event.data === "string") raw.push(event.data);
    const msg = parseServerMessage(event.data);
    if (msg) messages.push(msg);
    wake();
  });
  ws.addEventListener("close", (event) => {
    closed = { code: event.code, reason: event.reason };
    wake();
  });
  ws.accept();

  const socket = {
    ws,
    messages,
    get closed() {
      return closed;
    },
    send: (msg: unknown) => ws.send(typeof msg === "string" ? msg : JSON.stringify(msg)),
    /** Resolves once the server sends exactly `text` (for non-JSON frames like "pong"). */
    async nextRaw(text: string): Promise<void> {
      for (;;) {
        const i = raw.indexOf(text);
        if (i >= 0) {
          raw.splice(i, 1);
          return;
        }
        if (closed) throw new Error(`Socket closed before "${text}"`);
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
    /** Resolves with the next message of `type` (removing it from the queue). */
    async next<T extends ServerMessage["type"]>(
      type: T,
    ): Promise<Extract<ServerMessage, { type: T }>> {
      for (;;) {
        const i = messages.findIndex((m) => m.type === type);
        if (i >= 0) return messages.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>;
        if (closed) throw new Error(`Socket closed (${closed.code}) before a "${type}" message`);
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
    /** Resolves once the server closes the socket. */
    async waitForClose() {
      while (!closed) await new Promise<void>((resolve) => waiters.push(resolve));
      return closed as { code: number; reason: string };
    },
  };
  if (opts.hello !== false) {
    const hello = opts.hello ?? {};
    socket.send({
      type: "hello",
      name: hello.name ?? "",
      ...(hello.seatKey ? { seatKey: hello.seatKey } : {}),
      ...(hello.colour ? { colour: hello.colour } : {}),
      ...(hello.offset !== undefined ? { offset: hello.offset } : {}),
    });
  }
  return { res, socket };
}

/** Joins and fails the test unless the connection was accepted. */
export async function joined(code: string, who: Person, hello?: JoinOptions["hello"]) {
  const { res, socket } = await join(code, who, { hello });
  expect(res.status).toBe(101);
  return socket!;
}

type Socket = Awaited<ReturnType<typeof joined>>;
interface HostRoom {
  code: string;
  /** The host's seat key. */
  hostKey: string;
  hostPerson: Person;
  host: Socket;
}
export interface PairRoom extends HostRoom {
  /** The guest's seat key (given on their first join). */
  guestKey: string;
  guestPerson: Person;
  guest: Socket;
}

/**
 * Creates a room and seats its host (with the key) and optionally a guest. A pair then both press Ready in the
 * lobby for the Photobooth (#20 P3), so they're on its Layout step, unless `lobby: true` (they stay in the lobby).
 */
export async function roomWithHost(opts: {
  guest: true;
  hostName?: string;
  lobby?: boolean;
}): Promise<PairRoom>;
export async function roomWithHost(opts?: { guest?: false; hostName?: string }): Promise<HostRoom>;
export async function roomWithHost(
  opts: { guest?: boolean; hostName?: string; lobby?: boolean } = {},
): Promise<HostRoom | PairRoom> {
  const hostPerson = person();
  const { code, hostKey } = await newRoomWithKey(hostPerson);
  const host = await joined(code, hostPerson, { seatKey: hostKey, name: opts.hostName ?? "Alex" });
  expect((await host.next("welcome")).you.role).toBe("host");
  if (!opts.guest) return { code, hostKey, hostPerson, host };
  const guestPerson = person();
  const guest = await joined(code, guestPerson, { name: "Sam" });
  const welcome = await guest.next("welcome");
  expect(welcome.you.role).toBe("guest");
  await host.next("peer-joined");
  const room = { code, hostKey, hostPerson, host, guestKey: welcome.seatKey!, guestPerson, guest };
  if (!opts.lobby) await startPhotobooth(room);
  return room;
}

/**
 * Both pick `layout` on Layout (#30 P33: each of you picks; the card's layout changes once you both picked the same).
 * Resolves once both have been told the card's layout is `layout`. (Not for the layout the card already has.)
 */
export async function bothPickLayout(room: Pick<PairRoom, "host" | "guest">, layout: string) {
  room.host.send({ type: "set-layout", layout } as never);
  room.guest.send({ type: "set-layout", layout } as never);
  for (const who of [room.host, room.guest]) {
    for (;;) if ((await who.next("booth")).booth.layout === layout) break;
  }
}

/** The same on Style (#30 P38): both pick `frame`; resolves once both have been told the card's frame is `frame`. */
export async function bothPickFrame(room: Pick<PairRoom, "host" | "guest">, frame: string) {
  room.host.send({ type: "set-frame", frame } as never);
  room.guest.send({ type: "set-frame", frame } as never);
  for (const who of [room.host, room.guest]) {
    for (;;) if ((await who.next("booth")).booth.frame === frame) break;
  }
}

/** Both press Ready in the lobby for the Photobooth (#20 P3); resolves once both are on its Layout step. */
export async function startPhotobooth(room: Pick<PairRoom, "host" | "guest">) {
  for (const who of [room.host, room.guest]) {
    who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "photobooth" });
  }
  for (const who of [room.host, room.guest]) {
    for (;;) if ((await who.next("booth")).booth.step === "layout") break;
  }
}

/** The building's record at its largest (P11): every field full, and a 5 × 5 pile half built. */
export function worstMaker() {
  const longest = (l: StackedDifficulty) =>
    STACKED_SET[l].flat().reduce((x, y) => (y.length > x.length ? y : x), "");
  let job = stackedJob("hard", 9, 0xffffffff);
  for (let i = 0; i < 6 && job.state === "building"; i++) job = stackedWork(job, 1);
  return {
    v: Number.MAX_SAFE_INTEGER,
    first: { easy: longest("easy"), normal: longest("normal"), hard: longest("hard") },
    game: { level: "hard", piles: Array(10).fill(longest("hard")) },
    job,
    repeats: 3,
    inFlight: 2,
    hour: { slices: 1000, resetAt: Number.MAX_SAFE_INTEGER },
    recent: Array(30).fill("zzzzzzz"),
    lastSlice: { checks: 12, size: 5 },
  };
}
