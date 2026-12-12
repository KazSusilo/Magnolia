import {
  env,
  listDurableObjectIds,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { CLOSE_CODES, LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashIdentity } from "../src/identity";
import { SITEVERIFY_URL, siteverifyUrl, verifyTurnstile } from "../src/turnstile";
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
  newRoomWithKey,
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

  it("#17: a test stand-in for Turnstile's check is only used on this machine (http://127.0.0.1); anything else is Cloudflare's", () => {
    // (Tests point the check at a local stand-in, so they never wait on Cloudflare over the internet.)
    expect(siteverifyUrl("http://127.0.0.1:3199/siteverify", true)).toBe(
      "http://127.0.0.1:3199/siteverify",
    );
    // …and only with the local-testing switch on (production never sets it), whatever the address.
    expect(siteverifyUrl("http://127.0.0.1:3199/siteverify", false)).toBe(SITEVERIFY_URL);
    for (const other of [
      undefined,
      "",
      "https://evil.example/siteverify",
      "http://127.0.0.1.evil.example/siteverify",
      "http://10.0.0.5:3199/siteverify",
      "https://127.0.0.1:3199/siteverify",
      "not a url",
    ]) {
      expect(siteverifyUrl(other, true)).toBe(SITEVERIFY_URL);
    }
  });

  it("#17: …and the check really goes there (still failing closed on a bad reply)", async () => {
    vi.restoreAllMocks();
    const seen: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      seen.push(input instanceof Request ? input.url : String(input));
      return Response.json({ success: true });
    });
    const local = "http://127.0.0.1:3199/siteverify";
    expect(await verifyTurnstile("s", "t", "1.2.3.4", local)).toBe(true);
    expect(await verifyTurnstile("s", "t", "1.2.3.4")).toBe(true);
    expect(seen).toEqual([local, SITEVERIFY_URL]);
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

  it("a full room holds at most one newcomer saying hello (#40 P7: the next one replaces a silent one)", async () => {
    const { code } = await roomWithHost({ guest: true });
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    const waiting = await stub.fetch("http://room/", { headers: { Upgrade: "websocket" } });
    expect(waiting.status).toBe(101); // one newcomer may connect and say hello (then gets turned away)
    waiting.webSocket!.accept();
    const closed = new Promise<number>((r) =>
      waiting.webSocket!.addEventListener("close", (e) => r(e.code)),
    );
    const next = await stub.fetch("http://room/", { headers: { Upgrade: "websocket" } });
    expect(next.status).toBe(101);
    expect(await closed).toBe(CLOSE_CODES.helloTimedOut);
    const open = await runInDurableObject(
      stub,
      async (_o, state) =>
        state.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN).length,
    );
    expect(open).toBe(3); // the two seated, and one newcomer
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

  it("an empty room is still there before 10 minutes (reload / reconnect window)", async () => {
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

    // Jump the device's block to "15 minutes later". (Since #40 P8 it's kept per device and network: in the
    // network's counters, under the device's hash.)
    const hash = await hashIdentity(env.IP_HASH_SALT, "ip", who.ip);
    await runInDurableObject(
      env.LIMITER.get(env.LIMITER.idFromName(`ip:${hash}`)),
      async (_obj, state) => {
        const keys = [...(await state.storage.list()).keys()].filter((k) =>
          k.startsWith("wrong-codes:"),
        );
        expect(keys).toHaveLength(1);
        const guesses = (await state.storage.get<{ blockedUntil?: number }>(keys[0]!))!;
        await state.storage.put(keys[0]!, { ...guesses, blockedUntil: Date.now() - 1 });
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
    // Every expiry in the past (a counter's window and its minute, a wrong-code count, a block).
    const expired = (value: unknown): unknown =>
      value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([k, v]) => [
              k,
              k === "resetAt" || k === "blockedUntil" ? 0 : expired(v),
            ]),
          )
        : value;
    await runInDurableObject(stub, async (_obj, state) => {
      for (const [key, value] of await state.storage.list()) {
        await state.storage.put(key, expired(value));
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

describe("#11 extra fail-closed, privacy and Turnstile checks", () => {
  it("#11 P29: with the salt or the Turnstile secret missing, /rooms/:code/check and /rooms/:code/ws answer 503 too", async () => {
    const { default: worker } = await import("../src/index");
    const code = await newRoom();
    const who = person();
    for (const missing of ["IP_HASH_SALT", "TURNSTILE_SECRET_KEY"] as const) {
      const misconfigured = { ...env, [missing]: "" };
      const checkRes = await worker.fetch(
        new Request(`http://realtime.test/rooms/${code}/check`, {
          method: "POST",
          headers: {
            Origin: ORIGIN,
            "CF-Connecting-IP": who.ip,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ deviceId: who.deviceId }),
        }),
        misconfigured,
      );
      expect(checkRes.status).toBe(503);
      const wsRes = await worker.fetch(
        new Request(`http://realtime.test/rooms/${code}/ws?device=${who.deviceId}`, {
          headers: { Origin: ORIGIN, "CF-Connecting-IP": who.ip, Upgrade: "websocket" },
        }),
        misconfigured,
      );
      expect(wsRes.status).toBe(503);
    }
  });

  it("#11 P30: no names, raw device IDs or IPs in a booth's storage (keys or values), after both leave", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const hostPerson = {
      deviceId: `HostDevQuux${suffix}Zz`,
      ip: `192.0.2.${10 + Math.floor(Math.random() * 200)}`,
    };
    const guestPerson = {
      deviceId: `GuestDevQuux${suffix}Yy`,
      ip: `198.18.0.${10 + Math.floor(Math.random() * 200)}`,
    };
    const hostName = "Zebediah";
    const guestName = "Philomena";
    const { code, hostKey } = await newRoomWithKey(hostPerson);
    const host = await joined(code, hostPerson, { seatKey: hostKey, name: hostName });
    await host.next("welcome");
    const guest = await joined(code, guestPerson, { name: guestName });
    await guest.next("welcome");
    await host.next("peer-joined");
    // Do something that's kept with the booth (the layout and sides are saved when the last one leaves).
    // (#20: a colour, in the lobby; the names are in the booth too while you're here.)
    // (changed by #36 P3: Teal is gone, so Lime.)
    host.send({ type: "set-colour", colour: "lime" });
    for (;;) if ((await guest.next("booth")).booth.colours.host === "lime") break;
    guest.send({ type: "leave" });
    await guest.waitForClose();
    host.send({ type: "leave" });
    await host.waitForClose();
    await new Promise((r) => setTimeout(r, 50));

    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    const stored = await runInDurableObject(stub, async (_obj, state) =>
      JSON.stringify([...(await state.storage.list()).entries()]),
    );
    expect(stored).toContain('"booth"'); // the booth really was saved, so there was something to search
    for (const secret of [
      hostName,
      guestName,
      hostPerson.deviceId,
      guestPerson.deviceId,
      hostPerson.ip,
      guestPerson.ip,
    ]) {
      expect(stored).not.toContain(secret);
    }
  });

  it(
    "#11 P2: a Turnstile reply that never comes counts as a failed check (gives up after 5 s)",
    { timeout: 15_000 },
    async () => {
      vi.restoreAllMocks();
      let aborted = false;
      const realFetch = globalThis.fetch;
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url !== SITEVERIFY_URL) return realFetch(input, init);
        // Never answers; only gives up if the caller aborts.
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("timed out", "TimeoutError"));
          });
        });
      });
      const who = person();
      const started = Date.now();
      const res = await createRoom(who);
      const took = Date.now() - started;
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: "bot-check-failed" });
      expect(aborted).toBe(true);
      expect(took).toBeGreaterThanOrEqual(4_500);
      expect(took).toBeLessThan(7_000);
      // …and it counts toward the network's failed-check cap.
      const hash = await hashIdentity(env.IP_HASH_SALT, "ip", who.ip);
      const fails = await runInDurableObject(
        env.LIMITER.get(env.LIMITER.idFromName(`ip:${hash}`)),
        async (_obj, state) =>
          (await state.storage.get<{ failures?: { count: number } }>("bot-fails"))?.failures?.count,
      );
      expect(fails).toBe(1);
    },
  );
});
