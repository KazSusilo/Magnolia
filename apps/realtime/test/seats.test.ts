import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { CLOSE_CODES, HostKeySchema, LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashIdentity } from "../src/identity";
import {
  check,
  createRoom,
  fillIpCounter,
  join,
  joined,
  mockTurnstile,
  newIp,
  newRoomWithKey,
  person,
  roomWithHost,
} from "./helpers";

beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

/** Moves a socket's timers back in time (for hello / knock timeouts). */
async function rewindSockets(code: string, ms: number) {
  await runInDurableObject(roomStub(code), async (_obj, state) => {
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { connectedAt: number; knockedAt?: number };
      ws.serializeAttachment({
        ...a,
        connectedAt: a.connectedAt - ms,
        ...(a.knockedAt ? { knockedAt: a.knockedAt - ms } : {}),
      });
    }
  });
}

describe("the host key", () => {
  it("creating a room returns a secret host key", async () => {
    const { hostKey } = await newRoomWithKey();
    expect(HostKeySchema.safeParse(hostKey).success).toBe(true);
  });

  it("the room never stores the key itself, only its hash", async () => {
    const { code, hostKey } = await newRoomWithKey();
    const stored = await runInDurableObject(roomStub(code), async (_obj, state) =>
      JSON.stringify([...(await state.storage.list()).entries()]),
    );
    expect(stored).not.toContain(hostKey);
  });

  it("someone with a leaked code who connects before the creator does NOT become host", async () => {
    const { code, hostKey } = await newRoomWithKey();
    const intruder = await joined(code, person());
    expect((await intruder.next("welcome")).you.role).toBe("guest");

    const creator = await joined(code, person(), { hostKey });
    expect((await creator.next("welcome")).you.role).toBe("host");
  });

  it("a wrong or someone else's host key counts as no key", async () => {
    const a = await newRoomWithKey();
    const b = await newRoomWithKey();
    const s = await joined(a.code, person(), { hostKey: b.hostKey });
    expect((await s.next("welcome")).you.role).toBe("guest");
  });

  it("joining as host from a second tab replaces the first tab's connection", async () => {
    const { code, hostKey, host, guest } = await roomWithHost({ guest: true });
    const secondTab = await joined(code, person(), { hostKey });
    expect((await secondTab.next("welcome")).you.role).toBe("host");
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.replaced);
    expect(guest.closed).toBeNull();
  });
});

describe("while the host is away", () => {
  it("the room stays open and the guest stays the guest (no promotion)", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "laptop died");
    expect(await guest.next("peer-left")).toMatchObject({ role: "host" });
    expect(guest.closed).toBeNull();
    expect((await check(code, person())).status).toBe(200);
  });

  it("a newcomer without the key can't take the host seat; they have to knock", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "laptop died");
    await guest.next("peer-left");

    const phone = await joined(code, person(), { name: "Alex" });
    await phone.next("waiting-for-approval");
    expect(await guest.next("knock")).toMatchObject({ name: "Alex" });
    expect(phone.messages.some((m) => m.type === "welcome")).toBe(false);
  });

  it("if the guest lets them in, they become host with a new key (the old key stops working)", async () => {
    const { code, hostKey: oldKey, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "laptop died");
    await guest.next("peer-left");

    const phone = await joined(code, person(), { name: "Alex" });
    await phone.next("waiting-for-approval");
    const { knockId } = await guest.next("knock");
    guest.send({ type: "knock-answer", knockId, allow: true });

    const welcome = await phone.next("welcome");
    expect(welcome.you.role).toBe("host");
    expect(HostKeySchema.safeParse(welcome.hostKey).success).toBe(true);
    expect(welcome.hostKey).not.toBe(oldKey);
    expect(await guest.next("knock-ended")).toMatchObject({ knockId });
    expect(await guest.next("peer-joined")).toMatchObject({ peer: { role: "host", name: "Alex" } });

    // The dead laptop's old key no longer makes anyone host.
    phone.ws.close(1001, "phone dropped too");
    await guest.next("peer-left");
    const laptop = await joined(code, person(), { hostKey: oldKey });
    await laptop.next("waiting-for-approval");
  });

  it("if the guest says no, the newcomer is turned away", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "dropped");
    await guest.next("peer-left");

    const stranger = await joined(code, person(), { name: "Not Alex" });
    const { knockId } = await guest.next("knock");
    guest.send({ type: "knock-answer", knockId, allow: false });
    expect((await stranger.waitForClose()).code).toBe(CLOSE_CODES.notLetIn);
  });

  it("after the guest says no, new knocks are refused for a minute (no pop-up spam)", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "dropped");
    await guest.next("peer-left");

    const pest = await joined(code, person());
    const { knockId } = await guest.next("knock");
    guest.send({ type: "knock-answer", knockId, allow: false });
    await pest.waitForClose();
    await guest.next("knock-ended");

    const again = await joined(code, person());
    expect((await again.waitForClose()).code).toBe(CLOSE_CODES.notLetIn);
    expect(guest.messages.some((m) => m.type === "knock")).toBe(false); // the guest wasn't bothered

    // A minute later, knocking works again (e.g. the real host finally arrives on their phone).
    await runInDurableObject(roomStub(code), async (_o, s) => {
      const meta = (await s.storage.get<Record<string, unknown>>("meta"))!;
      await s.storage.put("meta", { ...meta, knocksPausedUntil: Date.now() - 1 });
    });
    const later = await joined(code, person());
    await later.next("waiting-for-approval");
    await guest.next("knock");
  });

  it("only one person can knock at a time", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "dropped");
    await guest.next("peer-left");
    const first = await joined(code, person());
    await first.next("waiting-for-approval");
    const { socket: second } = await join(code, person());
    expect((await second!.waitForClose()).code).toBe(CLOSE_CODES.roomFull);
    expect(first.closed).toBeNull(); // the first knock is still waiting
  });

  it("an unanswered knock times out after a minute", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "dropped");
    await guest.next("peer-left");
    const knocker = await joined(code, person());
    const { knockId } = await guest.next("knock");

    await rewindSockets(code, LIMITS.knockTimeoutMs + 1000);
    await runDurableObjectAlarm(roomStub(code));
    expect((await knocker.waitForClose()).code).toBe(CLOSE_CODES.knockTimedOut);
    expect(await guest.next("knock-ended")).toMatchObject({ knockId });
  });

  it("if the real host comes back with their key while someone is knocking, the knock is cancelled", async () => {
    const { code, hostKey, hostPerson, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "dropped");
    await guest.next("peer-left");
    const knocker = await joined(code, person());
    const { knockId } = await guest.next("knock");

    const back = await joined(code, hostPerson, { hostKey });
    expect((await back.next("welcome")).you.role).toBe("host");
    expect((await knocker.waitForClose()).code).toBe(CLOSE_CODES.roomFull);
    expect(await guest.next("knock-ended")).toMatchObject({ knockId });
  });

  it("only the guest can answer a knock, and a knocker can't do anything else", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "dropped");
    await guest.next("peer-left");
    const knocker = await joined(code, person());
    const { knockId } = await guest.next("knock");

    knocker.send({ type: "knock-answer", knockId, allow: true }); // letting yourself in
    expect(await knocker.next("error")).toMatchObject({ code: "not-allowed" });
    knocker.send({ type: "refresh-room" });
    expect(await knocker.next("error")).toMatchObject({ code: "not-allowed" });

    guest.send({ type: "knock-answer", knockId: "doesnotexist1234", allow: true }); // wrong id: ignored
    await new Promise((r) => setTimeout(r, 50));
    expect(knocker.messages.some((m) => m.type === "welcome")).toBe(false);
  });
});

describe("Refresh room (remove everyone else and move to a new code)", () => {
  it("removes the guest, kills the old code, and moves the host to a new code with a new key", async () => {
    const { code, hostKey: oldKey, host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "refresh-room" });

    const moved = await host.next("room-moved");
    expect(moved.code).not.toBe(code);
    expect(moved.hostKey).not.toBe(oldKey);
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.moved);
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.removed);

    // The leaked code is dead…
    expect((await check(code, person())).status).toBe(404);
    // …and the host is the host of the new room, which an old-key holder isn't.
    const inNew = await joined(moved.code, person(), { hostKey: moved.hostKey });
    expect((await inNew.next("welcome")).you.role).toBe("host");
    const oldKeyHolder = await joined(moved.code, person(), { hostKey: oldKey });
    expect((await oldKeyHolder.next("welcome")).you.role).toBe("guest");
  });

  it("only the host can refresh the room", async () => {
    const { guest } = await roomWithHost({ guest: true });
    guest.send({ type: "refresh-room" });
    expect(await guest.next("error")).toMatchObject({ code: "not-allowed" });
    expect(guest.closed).toBeNull();
  });

  it("refreshing doesn't extend the 8-hour limit (the new room keeps the original start time)", async () => {
    const { code, host } = await roomWithHost();
    const before = await runInDurableObject(
      roomStub(code),
      async (_o, s) => (await s.storage.get<{ createdAt: number }>("meta"))!.createdAt,
    );
    host.send({ type: "refresh-room" });
    const moved = await host.next("room-moved");
    const after = await runInDurableObject(
      roomStub(moved.code),
      async (_o, s) => (await s.storage.get<{ createdAt: number }>("meta"))!.createdAt,
    );
    expect(after).toBe(before);
  });

  it(`can be used at most ${LIMITS.maxRoomRefreshes} times in a row`, async () => {
    let { code, hostKey } = await newRoomWithKey();
    for (let i = 0; i < LIMITS.maxRoomRefreshes; i++) {
      const host = await joined(code, person(), { hostKey });
      await host.next("welcome");
      host.send({ type: "refresh-room" });
      ({ code, hostKey } = await host.next("room-moved"));
    }
    const host = await joined(code, person(), { hostKey });
    await host.next("welcome");
    host.send({ type: "refresh-room" });
    expect(await host.next("error")).toMatchObject({ code: "rate-limited" });
  });
});

describe("connections that never say hello", () => {
  it("are closed after 10 seconds and don't hold a seat meanwhile", async () => {
    const { code } = await newRoomWithKey();
    const { socket: silent } = await join(code, person(), { hello: false });
    expect((await check(code, person())).status).toBe(200); // not counted as seated

    await rewindSockets(code, LIMITS.helloTimeoutMs + 1000);
    await runDurableObjectAlarm(roomStub(code));
    expect((await silent!.waitForClose()).code).toBe(CLOSE_CODES.helloTimedOut);
  });
});

describe("creating rooms: fairness and cost", () => {
  it("a device's room count isn't used up when the network limit refuses the room", async () => {
    const ip = newIp();
    const who = person(ip);
    await fillIpCounter(ip, "rooms", LIMITS.roomsCreatedPerIpPerDay);
    expect((await createRoom(who)).status).toBe(429);

    const hash = await hashIdentity(env.IP_HASH_SALT, "device", who.deviceId);
    const count = await runInDurableObject(
      env.LIMITER.get(env.LIMITER.idFromName(`device:${hash}`)),
      async (_o, s) => (await s.storage.get<{ count: number }>("rooms"))?.count ?? 0,
    );
    expect(count).toBe(0);
  });

  it(`after ${LIMITS.failedBotChecksPerIp} failed bot checks a network is refused without even calling Turnstile`, async () => {
    vi.restoreAllMocks();
    const turnstile = mockTurnstile(false);
    const ip = newIp();
    for (let i = 0; i < LIMITS.failedBotChecksPerIp; i++) {
      expect((await createRoom(person(ip), "fake")).status).toBe(403);
    }
    const calls = turnstile.mock.calls.length;
    const res = await createRoom(person(ip), "fake");
    expect(res.status).toBe(429);
    expect(turnstile.mock.calls.length).toBe(calls);
  });

  it("successful bot checks never count toward that cap", async () => {
    const ip = newIp();
    for (let i = 0; i < LIMITS.failedBotChecksPerIp + 5; i++) {
      expect((await createRoom(person(ip))).status).toBe(201);
    }
  });
});
