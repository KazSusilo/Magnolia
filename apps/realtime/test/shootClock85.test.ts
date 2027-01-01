import { env } from "cloudflare:test";
import { generateDeviceId, type ServerMessage } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, newIp, ORIGIN, roomWithHost, startPhotobooth } from "./helpers";

/**
 * #85 P16: the photobooth's shoot on the tests' fast clock (tests written from docs/specs/85-two-speed-ci.md before
 * the code). In a fast test room every moment of the shoot (each photo, the 1 s grace, Swap sides' 1 s lock, a Stop,
 * a dropout, the shoot settling) is on the room's game clock, as the games' are; in a real room nothing changes (game
 * time is real time). Automatic, a photo every 10 s of game time: 2.5 s of real time at 4×. The clock is faked.
 */
const FAST = 4;
const LOOPBACK = "http://127.0.0.1:8788";

let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
});
const later = (ms: number) => {
  now += ms;
};

type Socket = Awaited<ReturnType<typeof joined>>;
type Booth = Extract<ServerMessage, { type: "booth" }>["booth"];
type Welcome = Extract<ServerMessage, { type: "welcome" }>;
interface Room {
  code: string;
  host: Socket;
  guest: Socket;
  hostPerson: { deviceId: string; ip: string };
  hostKey: string;
  guestPerson: { deviceId: string; ip: string };
  guestKey: string;
  /** The room's game clock's start (fast rooms; 0 for a real one). */
  origin: number;
}

/** A fast room (made on a test server on this machine, asking for 4×), both seated, on Layout. */
async function fastRoom(): Promise<Room> {
  const { default: worker } = await import("../src/index");
  const hostPerson = { deviceId: generateDeviceId(), ip: newIp() };
  const res = await worker.fetch(
    new Request(`${LOOPBACK}/rooms`, {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "CF-Connecting-IP": hostPerson.ip,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        deviceId: hostPerson.deviceId,
        turnstileToken: "valid-token",
        clock: FAST,
      }),
    }) as Request<unknown, IncomingRequestCfProperties>,
    { ...env, E2E_FAST_CLOCK: "true" } as Env,
  );
  expect(res.status).toBe(201);
  const { code, seatKey: hostKey } = (await res.json()) as { code: string; seatKey: string };
  const host = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
  const welcome = (await host.next("welcome")) as Welcome;
  expect(welcome.clock?.speed).toBe(FAST);
  const guestPerson = { deviceId: generateDeviceId(), ip: newIp() };
  const guest = await joined(code, guestPerson, { name: "Sam" });
  const guestWelcome = (await guest.next("welcome")) as Welcome;
  await host.next("peer-joined");
  const room = {
    code,
    host,
    guest,
    hostPerson,
    hostKey,
    guestPerson,
    guestKey: guestWelcome.seatKey!,
    origin: welcome.clock!.origin,
  };
  await startPhotobooth(room);
  return room;
}

/** A real room (speed 1), both seated, on Layout. */
async function realRoom(): Promise<Room> {
  const r = await roomWithHost({ guest: true });
  return { ...r, origin: 0 };
}

async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const msg = await who.next("booth");
    if (ok(msg.booth)) return msg.booth;
  }
}
async function untilBoth(room: Room, ok: (b: Booth) => boolean): Promise<Booth> {
  const found = await until(room.host, ok);
  await until(room.guest, ok);
  return found;
}
const settle = () => new Promise((r) => setTimeout(r, 50));

/** On to Get ready with `layout`, automatic every 10 s; then both I'm ready: the run starts (returned). */
async function running(room: Room, layout: "4-cut" | "polaroid" = "4-cut") {
  if (layout !== "4-cut") {
    for (const who of [room.host, room.guest]) who.send({ type: "set-layout", layout } as never);
    await untilBoth(room, (b) => b.layout === layout);
  }
  for (const who of [room.host, room.guest]) who.send({ type: "set-ready", ready: true, layout });
  await untilBoth(room, (b) => b.step === "shoot");
  room.host.send({ type: "set-shoot", timer: 10, oneByOne: false });
  await untilBoth(room, (b) => !b.shoot.oneByOne && b.shoot.timer === 10);
  later(600); // (past the half-second gap)
  const realStart = Date.now();
  const shoot = { timer: 10, oneByOne: false } as const;
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout, shoot });
  const b = await untilBoth(room, (b) => b.shoot.run !== null);
  return { run: b.shoot.run!, realStart };
}

describe("#85 P16: in a fast test room, the shoot is on the room's game clock", () => {
  it("positive: the run starts at the room's game time for now (not the real time)", async () => {
    const room = await fastRoom();
    later(5_000); // (some real time after the room was made, so game time and real time differ)
    const { run, realStart } = await running(room);
    expect(run.startedAt).toBe(room.origin + (realStart - room.origin) * FAST);
    expect(run.startedAt).not.toBe(realStart);
  });

  it("positive: a Stop 2.6 s (real) in keeps the photo taken at 10 s of game time; a real room at 2.6 s has none", async () => {
    const fast = await fastRoom();
    await running(fast);
    later(2_600); // 10.4 s of game time
    fast.guest.send({ type: "stop-shoot", reason: "stop" });
    expect((await untilBoth(fast, (b) => b.shoot.run === null)).shoot.photos).toEqual(["host"]);

    const real = await realRoom();
    await running(real);
    later(2_600);
    real.guest.send({ type: "stop-shoot", reason: "stop" });
    expect((await untilBoth(real, (b) => b.shoot.run === null)).shoot.photos).toEqual([]);
  });

  it("boundary: a Stop 1 ms (real) before the first photo's moment keeps nothing", async () => {
    const room = await fastRoom();
    await running(room);
    later(2_500 - 1); // 1 ms real (4 ms game) before 10 s of game time
    room.host.send({ type: "stop-shoot", reason: "stop" });
    expect((await untilBoth(room, (b) => b.shoot.run === null)).shoot.photos).toEqual([]);
  });

  it("the 1 s rule on game time: camera off at 11 s of game time (2.75 s real) keeps the 10 s photo; at 10.5 s it doesn't", async () => {
    const kept = await fastRoom();
    await running(kept);
    later(2_750);
    kept.host.send({ type: "stop-shoot", reason: "camera-off" });
    expect((await untilBoth(kept, (b) => b.shoot.run === null)).shoot.photos).toEqual(["host"]);

    const dropped = await fastRoom();
    await running(dropped);
    later(2_625); // 10.5 s of game time: the photo is only 0.5 s old
    dropped.host.send({ type: "stop-shoot", reason: "camera-off" });
    expect((await untilBoth(dropped, (b) => b.shoot.run === null)).shoot.photos).toEqual([]);
  });

  it("a dropout on game time: your partner leaving at 11 s of game time (2.75 s real) keeps the 10 s photo", async () => {
    const room = await fastRoom();
    await running(room);
    later(2_750);
    room.guest.ws.close(1000, "bye");
    let b: Booth;
    do b = (await room.host.next("booth")).booth;
    while (b.shoot.run !== null);
    expect(b.shoot.photos).toEqual(["host"]);
    expect(b.shoot.stopped).toEqual({ by: "guest", reason: "left" });
  });

  it("a new tab mid-shoot on game time: 2.75 s (real) in, 11 s of game time, the 10 s photo is kept", async () => {
    const room = await fastRoom();
    await running(room);
    later(2_750);
    const newTab = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sam",
    });
    const { booth } = await newTab.next("welcome");
    expect(booth.shoot).toMatchObject({
      run: null,
      photos: ["host"],
      stopped: { by: "guest", reason: "connection" },
    });
  });

  it("Swap sides' lock on game time: refused 0.8 s of game time before a photo (2.3 s real); a real room at 2.3 s allows it", async () => {
    const fast = await fastRoom();
    await running(fast);
    later(2_300); // 9.2 s of game time: inside the last second before the 10 s photo
    fast.host.send({ type: "swap-sides" });
    await settle();
    fast.host.send({ type: "stop-shoot", reason: "stop" });
    const b = await untilBoth(fast, (b) => b.shoot.run === null);
    expect(b.left).toBe("host");

    const real = await realRoom();
    await running(real);
    later(2_300);
    real.host.send({ type: "swap-sides" });
    expect((await untilBoth(real, (b) => b.left === "guest")).left).toBe("guest");
  });

  it("Swap sides 2 s of game time before a photo (2 s real) is allowed, and each photo keeps its sides", async () => {
    const room = await fastRoom();
    await running(room);
    later(2_000); // 8 s of game time
    room.host.send({ type: "swap-sides" });
    await untilBoth(room, (b) => b.left === "guest");
    later(3_250); // 21 s of game time: photos at 10 s and 20 s, both taken with the guest on the left
    room.host.send({ type: "stop-shoot", reason: "stop" });
    expect((await untilBoth(room, (b) => b.shoot.run === null)).shoot.photos).toEqual([
      "guest",
      "guest",
    ]);
  });

  it("Swap sides after a photo: the photo keeps the sides it was taken with (game time), the next has the new ones", async () => {
    const room = await fastRoom();
    await running(room);
    later(3_000); // 12 s of game time: the 10 s photo taken with the host on the left
    room.host.send({ type: "swap-sides" });
    await untilBoth(room, (b) => b.left === "guest");
    later(2_250); // 21 s of game time
    room.host.send({ type: "stop-shoot", reason: "stop" });
    expect((await untilBoth(room, (b) => b.shoot.run === null)).shoot.photos).toEqual([
      "host",
      "guest",
    ]);
  });

  it("1 by 1: each Take photo starts its run at the room's game time; a Stop 0.8 s (real) in keeps it", async () => {
    const room = await fastRoom();
    const oneByOne = { timer: 3, oneByOne: true } as const;
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut" });
    // (1 by 1, every 3 s: the Get ready settings to begin with.)
    expect((await untilBoth(room, (b) => b.step === "shoot")).shoot).toMatchObject(oneByOne);
    later(600);
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: oneByOne });
    const shooting = await untilBoth(room, (b) => b.shoot.screen === "shooting");
    expect(shooting.shoot.run).toBeNull(); // (waiting for Take photo)
    later(2_000);
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: oneByOne });
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: oneByOne });
    const realStart = Date.now();
    const b = await untilBoth(room, (b) => b.shoot.run !== null);
    expect(b.shoot.run!.startedAt).toBe(room.origin + (realStart - room.origin) * FAST);
    later(800); // 3.2 s of game time: the 3 s photo taken
    room.host.send({ type: "stop-shoot", reason: "stop" });
    expect((await untilBoth(room, (b) => b.shoot.run === null)).shoot.photos).toEqual(["host"]);
  });

  it("the shoot settles on game time: a Polaroid's 3 photos (10, 20, 30 s) are done 7.75 s (real) in, straight to Pick", async () => {
    const room = await fastRoom();
    await running(room, "polaroid");
    later(7_800); // 31.2 s of game time: the last photo over 1 s old
    room.guest.ws.close(1000, "reload");
    await room.host.next("peer-left");
    const again = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sam",
    });
    const { booth } = await again.next("welcome");
    expect(booth.step).toBe("pick");
    expect(booth.shoot.photos).toHaveLength(3);
    // (Over on its own: not stopped by the reload.)
    expect(booth.shoot.stopped).toBeNull();
  });

  it("negative: a real room's Polaroid isn't done 7.8 s in (its photos are 10 s apart of real time)", async () => {
    const room = await realRoom();
    const { run, realStart } = await running(room, "polaroid");
    expect(run.startedAt).toBe(realStart);
    later(7_800);
    room.guest.ws.close(1000, "reload");
    await room.host.next("peer-left");
    const again = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sam",
    });
    const { booth } = await again.next("welcome");
    expect(booth.step).toBe("shoot");
    expect(booth.shoot.photos).toHaveLength(0);
  });
});
