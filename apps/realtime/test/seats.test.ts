import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { CLOSE_CODES, LIMITS, SeatKeySchema } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashIdentity } from "../src/identity";
import {
  check,
  createRoom,
  createRoomVia,
  fakeLimit,
  fillIpCounter,
  join,
  joined,
  mockTurnstile,
  newIp,
  newRoom,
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

/** Moves every connection's start time back (for the hello timeout). */
async function rewindSockets(code: string, ms: number) {
  await runInDurableObject(roomStub(code), async (_obj, state) => {
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { connectedAt: number };
      ws.serializeAttachment({ ...a, connectedAt: a.connectedAt - ms });
    }
  });
}

const storedRoom = (code: string) =>
  runInDurableObject(roomStub(code), async (_obj, state) =>
    JSON.stringify([...(await state.storage.list()).entries()]),
  );

describe("seat keys", () => {
  it("creating a room returns the host's secret seat key", async () => {
    const { hostKey } = await newRoomWithKey();
    expect(SeatKeySchema.safeParse(hostKey).success).toBe(true);
  });

  it("the guest gets their own seat key when they first join", async () => {
    const { hostKey, guestKey } = await roomWithHost({ guest: true });
    expect(SeatKeySchema.safeParse(guestKey).success).toBe(true);
    expect(guestKey).not.toBe(hostKey);
  });

  it("someone coming back with their key isn't sent a new one", async () => {
    const { code, hostKey, host } = await roomWithHost();
    host.ws.close(1001, "dropped");
    const back = await joined(code, person(), { seatKey: hostKey });
    expect((await back.next("welcome")).seatKey).toBeUndefined();
  });

  it("the room never stores the keys themselves, only their hashes", async () => {
    const { code, hostKey, guestKey } = await roomWithHost({ guest: true });
    const stored = await storedRoom(code);
    expect(stored).not.toContain(hostKey);
    expect(stored).not.toContain(guestKey);
  });

  it("someone with a leaked code who connects before the creator gets the guest seat, not the host seat", async () => {
    const { code, hostKey } = await newRoomWithKey();
    const early = await joined(code, person());
    expect((await early.next("welcome")).you.role).toBe("guest");

    const creator = await joined(code, person(), { seatKey: hostKey });
    expect((await creator.next("welcome")).you.role).toBe("host");
  });

  it("until the creator first arrives, the host seat is only for their key (a second newcomer is turned away)", async () => {
    const { code, hostKey } = await newRoomWithKey();
    const early = await joined(code, person());
    await early.next("welcome");
    const { socket: second } = await join(code, person());
    expect((await second!.waitForClose()).code).toBe(CLOSE_CODES.roomFull);

    const creator = await joined(code, person(), { seatKey: hostKey });
    expect((await creator.next("welcome")).you.role).toBe("host");
  });

  it("a wrong key, or another room's key, counts as no key", async () => {
    const a = await newRoomWithKey();
    const b = await newRoomWithKey();
    const s = await joined(a.code, person(), { seatKey: b.hostKey });
    const welcome = await s.next("welcome");
    expect(welcome.you.role).toBe("guest");
    expect(welcome.seatKey).toBeDefined(); // treated as a newcomer: given a fresh key
  });

  it("joining from a second tab with the host's key replaces the first tab", async () => {
    const { code, hostKey, host, guest } = await roomWithHost({ guest: true });
    const secondTab = await joined(code, person(), { seatKey: hostKey });
    expect((await secondTab.next("welcome")).you.role).toBe("host");
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.replaced);
    expect(guest.closed).toBeNull();
  });

  it("the same works for the guest (back with their key while the old connection still looks alive)", async () => {
    const { code, guestKey, host, guest } = await roomWithHost({ guest: true });
    const back = await joined(code, person(), { seatKey: guestKey });
    expect((await back.next("welcome")).you.role).toBe("guest");
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.replaced);
    expect(host.closed).toBeNull();
  });
});

describe("dropping and coming back (the happy path)", () => {
  it("while the host is away the room stays open and the guest stays the guest", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "laptop died");
    expect(await guest.next("peer-left")).toMatchObject({ role: "host" });
    expect(guest.closed).toBeNull();
    expect((await check(code, person())).status).toBe(200);
  });

  it("if both drop and the guest comes back first, everyone keeps their role", async () => {
    const { code, hostKey, guestKey, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "wifi blip");
    guest.ws.close(1001, "wifi blip");
    await guest.waitForClose();

    const guestBack = await joined(code, person(), { seatKey: guestKey });
    expect((await guestBack.next("welcome")).you.role).toBe("guest");
    const hostBack = await joined(code, person(), { seatKey: hostKey });
    expect((await hostBack.next("welcome")).you.role).toBe("host");
  });

  it("the host switching to a new device (no key) just joins, as host, with a new key", async () => {
    const { code, hostKey: laptopKey, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "laptop died");
    await guest.next("peer-left");

    const phone = await joined(code, person(), { name: "Alex" });
    const welcome = await phone.next("welcome");
    expect(welcome.you.role).toBe("host");
    expect(SeatKeySchema.safeParse(welcome.seatKey).success).toBe(true);
    expect(welcome.seatKey).not.toBe(laptopKey);
    expect(await guest.next("peer-joined")).toMatchObject({ peer: { role: "host", name: "Alex" } });
  });

  it("the dead laptop coming back later doesn't kick the phone (its key stopped working)", async () => {
    const { code, hostKey: laptopKey, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "laptop died");
    await guest.next("peer-left");
    const phone = await joined(code, person());
    await phone.next("welcome");

    const { socket: laptop } = await join(code, person(), { hello: { seatKey: laptopKey } });
    expect((await laptop!.waitForClose()).code).toBe(CLOSE_CODES.roomFull);
    expect(phone.closed).toBeNull();
  });

  it("the guest switching to a new device just joins as guest; their old key stops working", async () => {
    const { code, guestKey: oldKey, host, guest } = await roomWithHost({ guest: true });
    guest.ws.close(1001, "phone died");
    await host.next("peer-left");

    const tablet = await joined(code, person(), { name: "Sam" });
    const welcome = await tablet.next("welcome");
    expect(welcome.you.role).toBe("guest");
    expect(welcome.seatKey).not.toBe(oldKey);

    const { socket: oldPhone } = await join(code, person(), { hello: { seatKey: oldKey } });
    expect((await oldPhone!.waitForClose()).code).toBe(CLOSE_CODES.roomFull);
    expect(tablet.closed).toBeNull();
  });

  it("with nobody in the room, a newcomer without a key takes the guest seat first", async () => {
    const { code, hostKey, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "left");
    guest.ws.close(1001, "left");
    await guest.waitForClose();

    const partnerOnNewDevice = await joined(code, person());
    expect((await partnerOnNewDevice.next("welcome")).you.role).toBe("guest");
    const hostBack = await joined(code, person(), { seatKey: hostKey });
    expect((await hostBack.next("welcome")).you.role).toBe("host");
  });

  it("a new device can't join while the old connection still looks alive (the website retries)", async () => {
    const { code } = await roomWithHost({ guest: true });
    const { socket: phone } = await join(code, person());
    expect((await phone!.waitForClose()).code).toBe(CLOSE_CODES.roomFull);
  });
});

describe("reconnecting doesn't confuse your partner", () => {
  it("when a newer connection replaces your old one, your partner isn't told you left", async () => {
    const { code, hostKey, host, guest } = await roomWithHost({ guest: true });
    // Remember the host's current (soon to be old) connection on the server side.
    let old: WebSocket | undefined;
    await runInDurableObject(roomStub(code), async (_room, state) => {
      old = state
        .getWebSockets()
        .find((ws) => (ws.deserializeAttachment() as { seat?: number }).seat === 0);
    });
    expect(old).toBeDefined();

    const back = await joined(code, person(), { seatKey: hostKey });
    await back.next("welcome");
    await host.waitForClose();
    expect(await guest.next("peer-joined")).toMatchObject({ peer: { role: "host" } });

    // In real life the old connection's "closed" event can arrive much later (it was silently dead).
    // Deliver it now, by hand, the way the runtime would.
    await runInDurableObject(roomStub(code), async (room) => {
      await room.webSocketClose(old!, 1006, "");
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(guest.messages.some((m) => m.type === "peer-left")).toBe(false);
  });

  /** Makes the given seat's connection look silent for longer than staleSeatMs. */
  async function goSilent(code: string, seat: number) {
    await runInDurableObject(roomStub(code), async (_obj, state) => {
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as { seat?: number; connectedAt: number };
        if (a.seat === seat) {
          ws.serializeAttachment({
            ...a,
            connectedAt: a.connectedAt - LIMITS.staleSeatMs - 1000,
            lastSeenAt: Date.now() - LIMITS.staleSeatMs - 1000,
          });
        }
      }
    });
  }

  it("a silent connection (no keep-alives for 90 s) no longer makes the booth 'full'", async () => {
    const { code, host } = await roomWithHost({ guest: true });
    await goSilent(code, 1);
    expect((await check(code, person())).status).toBe(200);
    // Checking alone doesn't tell the partner anything.
    await new Promise((r) => setTimeout(r, 50));
    expect(host.messages.some((m) => m.type === "peer-left")).toBe(false);
  });

  it("…and gives up its seat when someone new joins", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    await goSilent(code, 1);
    const newcomer = await joined(code, person(), { name: "New" });
    expect((await newcomer.next("welcome")).you.role).toBe("guest");
    expect(await host.next("peer-left")).toMatchObject({ role: "guest" });
    expect(await host.next("peer-joined")).toMatchObject({ peer: { name: "New" } });
    expect((await guest.waitForClose()).code).toBe(CLOSE_CODES.noResponse);
  });

  it("the owner coming back to their silent seat replaces it quietly (no 'left, then joined' flicker)", async () => {
    const { code, guestKey, host } = await roomWithHost({ guest: true });
    await goSilent(code, 1);
    const back = await joined(code, person(), { seatKey: guestKey });
    expect((await back.next("welcome")).you.role).toBe("guest");
    await host.next("peer-joined");
    await new Promise((r) => setTimeout(r, 50));
    expect(host.messages.some((m) => m.type === "peer-left")).toBe(false);
  });

  it("keep-alive pings alone keep a quiet seat (a date where nobody types anything)", async () => {
    const { code, guest } = await roomWithHost({ guest: true });
    await goSilent(code, 1); // connected long ago, no messages since…
    guest.send("ping"); // …but it's still pinging
    await guest.nextRaw("pong");
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-full" });
  });

  it("talking (any message) keeps a seat too", async () => {
    const { code, guest } = await roomWithHost({ guest: true });
    await goSilent(code, 1);
    guest.send({ type: "set-name", name: "Sam" });
    await new Promise((r) => setTimeout(r, 50));
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-full" });
  });
});

describe("telling the partner whether it's a new person", () => {
  it("someone taking over a seat that belonged to someone else is flagged as a takeover", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    guest.ws.close(1001, "gone");
    await host.next("peer-left");
    await joined(code, person(), { name: "Stranger" }); // no key: takes the guest seat over
    expect(await host.next("peer-joined")).toMatchObject({ takeover: true });
  });

  it("the same person coming back with their key is not a takeover", async () => {
    const { code, guestKey, host, guest } = await roomWithHost({ guest: true });
    guest.ws.close(1001, "blip");
    await host.next("peer-left");
    await joined(code, person(), { seatKey: guestKey });
    const joinedMsg = await host.next("peer-joined");
    expect(joinedMsg.takeover).toBeUndefined();
  });

  it("the first person ever to sit in a seat is not a takeover", async () => {
    const { code, host } = await roomWithHost();
    await joined(code, person(), { name: "Sam" });
    expect((await host.next("peer-joined")).takeover).toBeUndefined();
  });
});

describe("people joining at the same instant", () => {
  it("two newcomers racing for one free seat: exactly one gets it", async () => {
    const { code } = await roomWithHost();
    const [a, b] = await Promise.all([join(code, person()), join(code, person())]);
    const outcomes = await Promise.all(
      [a.socket!, b.socket!].map((s) =>
        s.next("welcome").then(
          () => "seated",
          () => (s.closed?.code === CLOSE_CODES.roomFull ? "full" : "other"),
        ),
      ),
    );
    expect(outcomes.sort()).toEqual(["full", "seated"]);
  });

  it("two newcomers taking two empty seats at once both keep working keys", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "left");
    guest.ws.close(1001, "left");
    await guest.waitForClose();

    const [a, b] = await Promise.all([joined(code, person()), joined(code, person())]);
    const [wa, wb] = await Promise.all([a.next("welcome"), b.next("welcome")]);
    expect([wa.you.role, wb.you.role].sort()).toEqual(["guest", "host"]);

    // Both drop, then both come back with their keys: each gets their own seat back.
    a.ws.close(1001, "blip");
    b.ws.close(1001, "blip");
    await Promise.all([a.waitForClose(), b.waitForClose()]);
    const backA = await joined(code, person(), { seatKey: wa.seatKey });
    const backB = await joined(code, person(), { seatKey: wb.seatKey });
    expect((await backA.next("welcome")).seatKey).toBeUndefined(); // recognised, not a newcomer
    expect((await backB.next("welcome")).seatKey).toBeUndefined();
  });
});

describe("a leaked code (accepted risk: the couple makes a new room)", () => {
  it("anyone with the code can take an empty seat, including the host seat while the host is away", async () => {
    const { code, hostKey, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "dropped");
    await guest.next("peer-left");

    const intruder = await joined(code, person(), { name: "Stranger" });
    expect((await intruder.next("welcome")).you.role).toBe("host");
    // The partner sees who joined and can leave; the real host is turned away.
    expect(await guest.next("peer-joined")).toMatchObject({ peer: { name: "Stranger" } });
    const { socket: realHost } = await join(code, person(), { hello: { seatKey: hostKey } });
    expect((await realHost!.waitForClose()).code).toBe(CLOSE_CODES.roomFull);
  });

  it("but nobody can take a seat someone is sitting in", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    const { socket: intruder } = await join(code, person());
    expect((await intruder!.waitForClose()).code).toBe(CLOSE_CODES.roomFull);
    expect(host.closed).toBeNull();
    expect(guest.closed).toBeNull();
  });
});

describe("Refresh room is gone (P6, P8)", () => {
  /** How many rooms this device has made today (its "rooms" counter). */
  async function roomsUsed(deviceId: string): Promise<number> {
    const hash = await hashIdentity(env.IP_HASH_SALT, "device", deviceId);
    return runInDurableObject(
      env.LIMITER.get(env.LIMITER.idFromName(`device:${hash}`)),
      async (_o, s) => (await s.storage.get<{ count: number }>("rooms"))?.count ?? 0,
    );
  }

  it("P6: a refresh-room message is answered as unrecognized and changes nothing: same code, both still here, no new room", async () => {
    const { code, host, guest, hostPerson } = await roomWithHost({ guest: true, lobby: true });
    const before = await roomsUsed(hostPerson.deviceId);
    host.send({ type: "refresh-room" });
    expect(await host.next("error")).toMatchObject({
      code: "bad-message",
      message: "Unrecognized message.",
    });
    expect(host.closed).toBeNull();
    expect(guest.closed).toBeNull();
    // Still the same booth: the partner hears the host, and the code still points at this (full) booth.
    host.send({ type: "set-name", name: "Alexa" });
    expect(await guest.next("peer-updated")).toMatchObject({ peer: { name: "Alexa" } });
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-full" });
    expect(await roomsUsed(hostPerson.deviceId)).toBe(before);
  });

  it("#15 P2: the server cleans names too: invisible characters are removed, and an all-invisible name is empty", async () => {
    const { host, guest } = await roomWithHost({ guest: true, lobby: true });
    host.send({ type: "set-name", name: "\u202EAl\u200Bex" });
    expect(await guest.next("peer-updated")).toMatchObject({ peer: { name: "Alex" } });
    await new Promise((r) => setTimeout(r, 1100)); // the room's one-a-second limit
    host.send({ type: "set-name", name: "\u200B\u200D\u3164" });
    expect(await guest.next("peer-updated")).toMatchObject({ peer: { name: "" } });
  });

  it("P6: the guest sending it is answered the same way", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    guest.send({ type: "refresh-room" });
    expect(await guest.next("error")).toMatchObject({
      code: "bad-message",
      message: "Unrecognized message.",
    });
    expect(host.closed).toBeNull();
  });

  it("P8: the remedy for a leaked code is a new booth, which counts toward the device's daily rooms", async () => {
    const { hostPerson } = await roomWithHost();
    const before = await roomsUsed(hostPerson.deviceId);
    await newRoom(hostPerson);
    expect(await roomsUsed(hostPerson.deviceId)).toBe(before + 1);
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

  it("past 10 failed bot checks a minute (#48 P1) a network's made-up answers are refused (a real one still works: #40 review)", async () => {
    vi.restoreAllMocks();
    const turnstile = mockTurnstile(false);
    const ip = newIp();
    const over = { BOT_FAILS: fakeLimit(10) };
    for (let i = 0; i <= 10; i++) {
      expect((await createRoomVia(over, person(ip), "fake")).status).toBe(403);
    }
    const res = await createRoomVia(over, person(ip), "fake");
    expect(res.status).toBe(429);
    turnstile.mockImplementation(async () =>
      Response.json({ success: true, hostname: "127.0.0.1" }),
    );
    expect((await createRoomVia(over, person(ip))).status).toBe(201);
  });

  it("successful bot checks never count toward that cap", async () => {
    const ip = newIp();
    for (let i = 0; i < 15; i++) {
      expect((await createRoom(person(ip))).status).toBe(201);
    }
  });
});
