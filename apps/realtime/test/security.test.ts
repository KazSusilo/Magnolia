import {
  env,
  listDurableObjectIds,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { CLOSE_CODES, LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashIdentity } from "../src/identity";
import { verifyTurnstile } from "../src/turnstile";
import {
  ORIGIN,
  call,
  check,
  createRoom,
  join,
  joined,
  mockTurnstile,
  newIp,
  newRoom,
  roomWithHost,
  person,
} from "./helpers";

beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("who can call the API (origin check)", () => {
  it.each([
    ["another website", "https://evil.example"],
    ["no origin (a script)", null],
    ["a lookalike", `${ORIGIN}.evil.example`],
  ])("refuses %s", async (_label, origin) => {
    const who = person();
    const create = await call("/rooms", {
      origin,
      ip: who.ip,
      body: { deviceId: who.deviceId, turnstileToken: "t" },
    });
    expect(create.status).toBe(403);
    expect(await create.json()).toMatchObject({ error: "forbidden-origin" });

    const code = await newRoom();
    expect((await join(code, person(), { origin })).res.status).toBe(403);

    const checked = await call(`/rooms/${code}/check`, {
      origin,
      ip: who.ip,
      body: { deviceId: who.deviceId },
    });
    expect(checked.status).toBe(403);
  });

  it("answers the browser's pre-flight check only for our website", async () => {
    const ok = await call("/rooms", { method: "OPTIONS" });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);

    const evil = await call("/rooms", { method: "OPTIONS", origin: "https://evil.example" });
    expect(evil.status).toBe(403);
    expect(evil.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("responses aren't cacheable and say what they are", async () => {
    const res = await check("ZZZZZZ", person());
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("unknown paths are 404s", async () => {
    expect((await call("/admin")).status).toBe(404);
    expect((await call("/rooms/ABCDEF/delete", { body: {} })).status).toBe(404);
  });
});

describe("fails closed when misconfigured", () => {
  it("refuses everything if the hash salt or Turnstile secret is missing", async () => {
    const { default: worker } = await import("../src/index");
    for (const missing of ["IP_HASH_SALT", "TURNSTILE_SECRET_KEY"] as const) {
      const res = await worker.fetch(
        new Request("http://realtime.test/rooms", {
          method: "POST",
          headers: { Origin: ORIGIN },
          body: "{}",
        }),
        { ...env, [missing]: "" },
      );
      expect(res.status).toBe(503);
    }
  });

  it("refuses every origin if no origins are configured", async () => {
    const { default: worker } = await import("../src/index");
    const res = await worker.fetch(
      new Request("http://realtime.test/rooms", {
        method: "POST",
        headers: { Origin: ORIGIN },
        body: "{}",
      }),
      { ...env, ALLOWED_ORIGINS: "" },
    );
    expect(res.status).toBe(403);
  });

  it("Turnstile verification treats network errors and odd replies as failures", async () => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("network down"));
    expect(await verifyTurnstile("s", "t", "1.2.3.4")).toBe(false);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ success: "yes" }));
    expect(await verifyTurnstile("s", "t", "1.2.3.4")).toBe(false);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("error", { status: 500 }));
    expect(await verifyTurnstile("s", "t", "1.2.3.4")).toBe(false);
  });
});

describe("privacy", () => {
  it("rate-limit storage never contains a raw IP address or device ID", async () => {
    const ip = `198.51.100.${Math.floor(Math.random() * 200)}`;
    const who = person(ip);
    await createRoom(who);
    await check("ZZZZZZ", who);

    const expectedName = `ip:${await hashIdentity(env.IP_HASH_SALT, "ip", ip)}`;
    const ids = await listDurableObjectIds(env.LIMITER);
    const target = ids.find((id) => id.equals(env.LIMITER.idFromName(expectedName)));
    expect(target).toBeDefined();

    for (const id of ids) {
      const stored = await runInDurableObject(env.LIMITER.get(id), async (_obj, state) =>
        JSON.stringify([...(await state.storage.list()).entries()]),
      );
      expect(stored).not.toContain(ip);
      expect(stored).not.toContain(who.deviceId);
    }
  });

  it("hashes are salted: the same IP gives a different hash with a different salt", async () => {
    expect(await hashIdentity("a", "ip", "1.2.3.4")).not.toBe(
      await hashIdentity("b", "ip", "1.2.3.4"),
    );
    expect(await hashIdentity("a", "ip", "1.2.3.4")).not.toBe(
      await hashIdentity("a", "device", "1.2.3.4"),
    );
  });
});

describe("defense in depth: the room checks for itself", () => {
  it("a room that was never created refuses a direct join, even if the front door were bypassed", async () => {
    const stub = env.ROOMS.get(env.ROOMS.idFromName("NEVERMADE"));
    const res = await stub.fetch("http://room/", { headers: { Upgrade: "websocket" } });
    expect(res.status).toBe(404);
    expect(res.webSocket).toBeNull();
  });

  it("a full room refuses a direct join (both seats plus the one waiting slot taken)", async () => {
    const { code } = await roomWithHost({ guest: true });
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    const waiting = await stub.fetch("http://room/", { headers: { Upgrade: "websocket" } });
    expect(waiting.status).toBe(101); // one newcomer may connect and say hello (then gets turned away)
    waiting.webSocket!.accept();
    const res = await stub.fetch("http://room/", { headers: { Upgrade: "websocket" } });
    expect(res.status).toBe(409);
  });

  it("creating an existing room again is refused (codes can't be hijacked)", async () => {
    const code = await newRoom();
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    expect(await stub.create(2, "attacker-hash")).toBe(false);
  });

  it("room size is capped at 4 even if asked for more", async () => {
    const stub = env.ROOMS.get(env.ROOMS.idFromName("BIGROOM"));
    expect(await stub.create(1000, "hash")).toBe(true);
    const max = await runInDurableObject(
      stub,
      async (_obj, state) =>
        (await state.storage.get<{ maxParticipants: number }>("meta"))!.maxParticipants,
    );
    expect(max).toBe(LIMITS.absoluteMaxParticipants);
  });
});

describe("room lifetimes", () => {
  async function rewindRoom(code: string, ms: number) {
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    await runInDurableObject(stub, async (_obj, state) => {
      const meta = (await state.storage.get<{ createdAt: number; emptySince: number | null }>(
        "meta",
      ))!;
      await state.storage.put("meta", {
        ...meta,
        createdAt: meta.createdAt - ms,
        emptySince: meta.emptySince === null ? null : meta.emptySince - ms,
      });
    });
    return stub;
  }

  it("an empty room closes after 10 minutes (old links are told it ended)", async () => {
    const code = await newRoom();
    const stub = await rewindRoom(code, LIMITS.emptyRoomTtlMs + 1000);
    await runDurableObjectAlarm(stub);
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-ended" });
  });

  it("an empty room is still there before 10 minutes (refresh / reconnect window)", async () => {
    const code = await newRoom();
    const stub = await rewindRoom(code, LIMITS.emptyRoomTtlMs - 60_000);
    await runDurableObjectAlarm(stub);
    expect((await check(code, person())).status).toBe(200);
  });

  it("a room with people in it isn't removed for being empty", async () => {
    const code = await newRoom();
    const a = await joined(code, person());
    await a.next("welcome");
    const stub = await rewindRoom(code, LIMITS.emptyRoomTtlMs + 1000);
    await runDurableObjectAlarm(stub);
    expect(a.closed).toBeNull();
    expect((await check(code, person())).status).toBe(200);
  });

  it("closes everyone's connection after 8 hours and removes the room", async () => {
    const code = await newRoom();
    const a = await joined(code, person());
    await a.next("welcome");
    const stub = await rewindRoom(code, LIMITS.maxSessionMs + 1000);
    await runDurableObjectAlarm(stub);
    expect((await a.waitForClose()).code).toBe(CLOSE_CODES.sessionEnded);
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-ended" });
  });

  it("after both people leave, the room disappears 10 minutes later", async () => {
    const { code, host: a, guest: b } = await roomWithHost({ guest: true });
    a.ws.close(1000, "bye");
    b.ws.close(1001, "tab closed");

    // Wait until the room has noticed it's empty.
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    for (let i = 0; i < 50; i++) {
      const emptySince = await runInDurableObject(
        stub,
        async (_obj, state) =>
          (await state.storage.get<{ emptySince: number | null }>("meta"))?.emptySince ?? null,
      );
      if (emptySince !== null) break;
      await new Promise((r) => setTimeout(r, 20));
    }

    expect((await check(code, person())).status).toBe(200); // still there right after (reconnect window)
    await rewindRoom(code, LIMITS.emptyRoomTtlMs + 1000);
    await runDurableObjectAlarm(stub);
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-ended" });
  });

  it("the 15-minute wrong-code block really lifts: after it, the same device can join again", async () => {
    const code = await newRoom();
    const who = person();
    for (let i = 0; i < LIMITS.wrongCodesPerDevice; i++) await check("ZZZZZZ", who);
    expect((await check(code, who)).status).toBe(429);

    // Jump the device's block to "15 minutes later".
    const hash = await hashIdentity(env.IP_HASH_SALT, "device", who.deviceId);
    await runInDurableObject(
      env.LIMITER.get(env.LIMITER.idFromName(`device:${hash}`)),
      async (_obj, state) => {
        const guesses = (await state.storage.get<{ blockedUntil?: number }>("wrong-codes"))!;
        await state.storage.put("wrong-codes", { ...guesses, blockedUntil: Date.now() - 1 });
      },
    );

    expect((await check(code, who)).status).toBe(200);
    expect(await (await check("ZZZZZZ", who)).json()).toMatchObject({ attemptsLeft: 4 }); // a fresh 5
  });

  it("limiter counters clean themselves up after they expire", async () => {
    const ip = newIp();
    await check("ZZZZZZ", person(ip));
    const name = `ip:${await hashIdentity(env.IP_HASH_SALT, "ip", ip)}`;
    const stub = env.LIMITER.get(env.LIMITER.idFromName(name));
    await runInDurableObject(stub, async (_obj, state) => {
      for (const [key, value] of await state.storage.list<{ resetAt: number }>()) {
        await state.storage.put(key, { ...value, resetAt: 0 });
      }
    });
    await runDurableObjectAlarm(stub);
    const left = await runInDurableObject(
      stub,
      async (_obj, state) => (await state.storage.list()).size,
    );
    expect(left).toBe(0);
  });
});
