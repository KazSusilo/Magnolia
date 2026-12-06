import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #17: the Shoot step, with the room as the referee (tests written from docs/specs/17-shoot.md before the code).
 * The clock is faked, so "10 s later" is exact.
 */
let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
const settle = () => new Promise((r) => setTimeout(r, 50));
const later = (ms: number) => {
  now += ms;
};
/** Automatic, a photo every 10 s (most tests here; a new booth starts on 1 by 1 with 3 s, tested below). */
const SETTINGS = { timer: 10, oneByOne: false, crop: "halves" } as const;
type Settings = { timer: 3 | 5 | 10; oneByOne: boolean; crop: "halves" | "full" };
type Socket = PairRoom["host"];

/** Both press Ready on Layout: on to Get ready. Returns the room at the Shoot step. */
async function atGetReady(layout: "4-cut" | "grid" | "polaroid" = "4-cut") {
  const room = await roomWithHost({ guest: true });
  if (layout !== "4-cut") {
    room.host.send({ type: "set-layout", layout });
    await room.guest.next("booth");
    await room.host.next("booth");
  }
  for (const who of [room.host, room.guest]) who.send({ type: "set-ready", ready: true, layout });
  await untilBoth(room, (b) => b.step === "shoot");
  // Automatic, 10 s (a new booth starts on 1 by 1, 3 s).
  room.host.send({ type: "set-shoot", ...SETTINGS });
  await untilBoth(room, (b) => !b.shoot.oneByOne);
  later(600); // (past the half-second gap)
  return { ...room, layout };
}

type Booth =
  Awaited<ReturnType<Socket["next"]>> extends infer M
    ? M extends { type: "booth"; booth: infer B }
      ? B
      : never
    : never;

/** Waits until both sockets have been told a booth state matching `ok`; returns the host's. */
async function untilBoth(room: PairRoom, ok: (b: Booth) => boolean): Promise<Booth> {
  let found: Booth | null = null;
  for (const who of [room.host, room.guest]) {
    for (;;) {
      const msg = await who.next("booth");
      if (ok(msg.booth)) {
        if (who === room.host) found = msg.booth;
        break;
      }
    }
  }
  return found!;
}

/** Both press I'm ready on Get ready (with the settings they saw). */
async function bothReady(
  room: PairRoom & { layout: string },
  shoot: Settings = SETTINGS,
): Promise<void> {
  for (const who of [room.host, room.guest]) {
    who.send({ type: "set-ready", ready: true, layout: room.layout, shoot });
  }
}

/** The latest booth state the room holds (read straight from it, for checks that need no message). */
async function roomBooth(code: string): Promise<Booth> {
  return runInDurableObject(roomStub(code), async (_i, state) => {
    let best: { v: number; b: Booth } | null = null;
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { booth?: Booth; boothVersion?: number };
      if (a.booth && (!best || (a.boothVersion ?? 0) > best.v))
        best = { v: a.boothVersion ?? 0, b: a.booth };
    }
    return best!.b;
  });
}

describe("#17 Get ready", () => {
  it("P8: both I'm ready: on to the shoot, the countdown started (Timed), the room's clock with it", async () => {
    const room = await atGetReady();
    expect((await roomBooth(room.code)).shoot.screen).toBe("get-ready");
    const startedAt = now;
    await bothReady(room);
    const b = await untilBoth(room, (b) => b.shoot.screen === "shooting");
    expect(b.shoot.run).toEqual({ startedAt, count: 6, sides: [] });
    expect(b.ready).toEqual({ host: false, guest: false });
  });

  it("P8: one I'm ready isn't enough; nor is a Ready for other settings, or the other layout", async () => {
    const room = await atGetReady();
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: SETTINGS });
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send({
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      shoot: { ...SETTINGS, crop: "full" },
    });
    room.guest.send({ type: "set-ready", ready: true, layout: "grid", shoot: SETTINGS });
    room.guest.send({ type: "set-ready", ready: true, layout: "4-cut" }); // (no settings named)
    await settle();
    const b = await roomBooth(room.code);
    expect(b.shoot.screen).toBe("get-ready");
    expect(b.ready).toEqual({ host: true, guest: false });
  });

  it("P8: two I'm readys at the same instant start it once", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    await settle();
    expect(room.host.messages.filter((m) => m.type === "booth")).toHaveLength(0);
  });

  it("P8: alone, you can't start (your partner left)", async () => {
    const room = await atGetReady();
    room.guest.ws.close(1000, "bye");
    await room.host.next("peer-left");
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: SETTINGS });
    await settle();
    expect((await roomBooth(room.code)).shoot.screen).toBe("get-ready");
  });

  it("P6: either of you changes the settings; both see it; a change clears both I'm readys", async () => {
    const room = await atGetReady("grid"); // (a card: Halves or Full)
    room.host.send({ type: "set-ready", ready: true, layout: "grid", shoot: SETTINGS });
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send({ type: "set-shoot", timer: 10, oneByOne: true, crop: "full" });
    const b = await untilBoth(room, (b) => b.shoot.crop === "full");
    expect(b.shoot).toMatchObject({ oneByOne: true, crop: "full" });
    expect(b.ready).toEqual({ host: false, guest: false });
  });

  it("P6: every settings click counts, even two in quick succession (no half-second gap)", async () => {
    const room = await atGetReady("grid"); // (a card: Halves or Full)
    room.host.send({ type: "set-shoot", ...SETTINGS, crop: "full" });
    await untilBoth(room, (b) => b.shoot.crop === "full");
    later(100);
    room.host.send({ type: "set-shoot", ...SETTINGS, crop: "halves" });
    expect((await untilBoth(room, (b) => b.shoot.crop === "halves")).shoot.crop).toBe("halves");
  });

  it("P6: settings only on Get ready (not on Layout)", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "set-layout", layout: "grid" });
    await room.guest.next("booth");
    later(600);
    room.host.send({ type: "set-shoot", ...SETTINGS, crop: "full" });
    await settle();
    expect((await roomBooth(room.code)).shoot.crop).toBe("halves");
  });

  it("P3: strips are always Halves: Full on a 4-cut is refused", async () => {
    const room = await atGetReady(); // a 4-cut strip
    room.host.send({ type: "set-shoot", timer: 10, oneByOne: true, crop: "full" });
    const b = await untilBoth(room, (b) => b.shoot.oneByOne);
    expect(b.shoot.crop).toBe("halves");
  });

  it("P3: choosing a strip on Layout sets Halves (a card's Full doesn't carry over)", async () => {
    const room = await atGetReady("grid");
    room.host.send({ type: "set-shoot", timer: 10, oneByOne: false, crop: "full" });
    await untilBoth(room, (b) => b.shoot.crop === "full");
    later(600);
    room.host.send({ type: "step-back" });
    await untilBoth(room, (b) => b.step === "layout");
    later(600);
    room.guest.send({ type: "set-layout", layout: "3-cut" });
    const b = await untilBoth(room, (b) => b.layout === "3-cut");
    expect(b.shoot.crop).toBe("halves");
  });

  it("#14 P16 (changed in #17): a layout chosen right after Back counts (the half-second gap is per kind)", async () => {
    const room = await atGetReady();
    room.host.send({ type: "step-back" });
    await untilBoth(room, (b) => b.step === "layout");
    later(100); // well within half a second of the step change
    room.guest.send({ type: "set-layout", layout: "grid" });
    expect((await untilBoth(room, (b) => b.layout === "grid")).layout).toBe("grid");
    later(100); // …but a second layout change within half a second of the first is still ignored
    room.host.send({ type: "set-layout", layout: "polaroid" });
    await settle();
    expect((await roomBooth(room.code)).layout).toBe("grid");
  });

  it("P6: a new booth's Get ready starts on 1 by 1 with a 3 s timer; the timer can be 3, 5 or 10 in either mode", async () => {
    const room = await roomWithHost({ guest: true });
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-ready", ready: true, layout: "4-cut" });
    }
    const b = await untilBoth(room, (b) => b.step === "shoot");
    expect(b.shoot).toMatchObject({ oneByOne: true, timer: 3, crop: "halves" });
    room.guest.send({ type: "set-shoot", timer: 5, oneByOne: true, crop: "halves" });
    expect((await untilBoth(room, (b) => b.shoot.timer === 5)).shoot.oneByOne).toBe(true);
    room.guest.send({ type: "set-shoot", timer: 10, oneByOne: false, crop: "halves" });
    expect((await untilBoth(room, (b) => b.shoot.timer === 10)).shoot.oneByOne).toBe(false);
  });

  it("P9: Back to Layout works on Get ready before any photo", async () => {
    const room = await atGetReady();
    room.guest.send({ type: "step-back" });
    expect((await untilBoth(room, (b) => b.step === "layout")).step).toBe("layout");
  });
});

describe("#17 the shoot (Timed)", () => {
  it("P11, P21: the photos are counted from the start time; a Stop keeps those 1 s old or more", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(21_000); // photos at 10 s and 20 s; the 20 s one is exactly 1.0 s old
    room.guest.send({ type: "stop-shoot", reason: "stop" });
    const b = await untilBoth(room, (b) => b.shoot.run === null);
    expect(b.shoot.photos).toEqual(["host", "host"]);
    expect(b.shoot.stopped).toEqual({ by: "guest", reason: "stop" });
    expect(b.shoot.screen).toBe("shooting");
  });

  it("P21: a stop 0.9 s after a photo drops it (on both screens)", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(10_900);
    room.host.send({ type: "stop-shoot", reason: "stop" });
    expect((await untilBoth(room, (b) => b.shoot.run === null)).shoot.photos).toEqual([]);
  });

  it("P19: Continue (both Ready) carries on from the next photo, with a full timer", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(15_000);
    room.host.send({ type: "stop-shoot", reason: "stop" });
    await untilBoth(room, (b) => b.shoot.run === null);
    later(5_000);
    const continuedAt = now;
    await bothReady(room);
    const b = await untilBoth(room, (b) => b.shoot.run !== null);
    expect(b.shoot.run).toEqual({ startedAt: continuedAt, count: 5, sides: [] });
    expect(b.shoot.stopped).toBeNull();
  });

  it("P11, P17: after the last photo the shoot is done, worked out without a timer (Polaroid: 3 photos)", async () => {
    const room = await atGetReady("polaroid");
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(31_000); // 10, 20, 30 s: the last one 1 s old
    expect((await roomBooth(room.code)).shoot.run).not.toBeNull(); // (nobody asked yet: no timer, no wake-up)
    // Anyone arriving (here: a name change, then a reload) sees it done.
    room.host.send({ type: "set-name", name: "Alex!" });
    await room.guest.next("peer-updated");
    room.guest.ws.close(1000, "reload");
    await room.host.next("peer-left");
    const again = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sam",
    });
    const welcome = await again.next("welcome");
    expect(welcome.booth.shoot).toMatchObject({ screen: "done", run: null });
    expect(welcome.booth.shoot.photos).toHaveLength(3);
    expect(welcome.at).toBe(now);
  });

  it("P22: during the shoot, the settings, the layout, Back and Ready are refused; names still change", async () => {
    const room = await atGetReady();
    await bothReady(room);
    const started = await untilBoth(room, (b) => b.shoot.run !== null);
    later(2_000);
    room.host.send({ type: "set-shoot", ...SETTINGS, crop: "full" });
    later(600);
    room.host.send({ type: "set-layout", layout: "grid" });
    later(600);
    room.guest.send({ type: "step-back" });
    later(600);
    room.guest.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: SETTINGS });
    room.guest.send({ type: "set-name", name: "Sammy" });
    expect((await room.host.next("peer-updated")).peer.name).toBe("Sammy");
    const b = await roomBooth(room.code);
    expect(b).toEqual(started);
  });

  it("P9: no Back once a photo is taken (even after Stop)", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(12_000);
    room.host.send({ type: "stop-shoot", reason: "stop" });
    await untilBoth(room, (b) => b.shoot.run === null);
    later(600);
    room.host.send({ type: "step-back" });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("shoot");
  });
});

describe("#17 P18: Swap sides during the shoot", () => {
  it("allowed 1.0 s before a photo, refused 0.9 s before; each photo keeps its sides", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(9_100); // 0.9 s before the first photo
    room.host.send({ type: "swap-sides" });
    await settle();
    expect((await roomBooth(room.code)).left).toBe("host");
    later(4_900); // 14 s: after photo 1 (taken with the host on the left), 6 s before photo 2
    room.host.send({ type: "swap-sides" });
    expect((await untilBoth(room, (b) => b.left === "guest")).left).toBe("guest");
    later(5_000); // 19 s: exactly 1.0 s before photo 2
    room.guest.send({ type: "swap-sides" });
    await untilBoth(room, (b) => b.left === "host");
    later(12_000); // 31 s: photos 2 (host left) and 3 (host left) are 1 s old or more
    room.guest.send({ type: "stop-shoot", reason: "stop" });
    const b = await untilBoth(room, (b) => b.shoot.run === null);
    expect(b.shoot.photos).toEqual(["host", "host", "host"]);
  });

  it("a swap between photos changes the next ones", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(15_000);
    room.host.send({ type: "swap-sides" });
    await untilBoth(room, (b) => b.left === "guest");
    later(16_000); // 31 s
    room.host.send({ type: "stop-shoot", reason: "stop" });
    expect((await untilBoth(room, (b) => b.shoot.run === null)).shoot.photos).toEqual([
      "host",
      "guest",
      "guest",
    ]);
  });
});

describe("#17 P20: a dropout stops the shoot", () => {
  it("your partner leaving stops it, photos kept, with who and why", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(12_000);
    room.guest.ws.close(1000, "bye");
    let b: Booth;
    do b = (await room.host.next("booth")).booth;
    while (b.shoot.run !== null);
    expect(b.shoot.photos).toEqual(["host"]);
    expect(b.shoot.stopped).toEqual({ by: "guest", reason: "left" });
  });

  it("camera off, or the video connection dropping: the browser says so, and it stops the same way", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(3_000);
    room.host.send({ type: "stop-shoot", reason: "camera-off" });
    const b = await untilBoth(room, (b) => b.shoot.run === null);
    expect(b.shoot.stopped).toEqual({ by: "host", reason: "camera-off" });
  });

  it("the video connection failing: the browser that stays reports it, and it stops for both", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(25_000);
    room.host.send({ type: "stop-shoot", reason: "connection" });
    const b = await untilBoth(room, (b) => b.shoot.run === null);
    expect(b.shoot.stopped).toEqual({ by: "host", reason: "connection" });
    expect(b.shoot.photos).toEqual(["host", "host"]);
  });

  it("a stop with no shoot running changes nothing", async () => {
    const room = await atGetReady();
    room.host.send({ type: "stop-shoot", reason: "stop" });
    await settle();
    expect((await roomBooth(room.code)).shoot.stopped).toBeNull();
  });
});

describe("#17 P12: 1 by 1", () => {
  it("each photo waits for both Take photos (Ready), then one timer", async () => {
    const room = await atGetReady();
    const oneByOne = { ...SETTINGS, oneByOne: true, timer: 3 } as const;
    room.host.send({ type: "set-shoot", ...oneByOne });
    await untilBoth(room, (b) => b.shoot.oneByOne);
    await bothReady(room, oneByOne);
    const first = await untilBoth(room, (b) => b.shoot.screen === "shooting");
    expect(first.shoot.run).toBeNull(); // on the shoot screen, waiting for Take photo
    later(2_000);
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: oneByOne });
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: oneByOne });
    const b = await untilBoth(room, (b) => b.shoot.run !== null);
    expect(b.shoot.run).toEqual({ startedAt: now, count: 1, sides: [] });
    later(4_000); // (a 3 s timer; the photo counts 1 s later)
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", shoot: oneByOne });
    const after = await untilBoth(room, (b) => b.ready.host);
    expect(after.shoot).toMatchObject({ run: null, photos: ["host"], screen: "shooting" });
  });
});

describe("#17 P23, P24: kept, and cheap", () => {
  it("a reload mid-shoot stops it; the photos that count and the settings are kept", async () => {
    const room = await atGetReady("grid"); // (a card: Halves or Full)
    room.host.send({ type: "set-shoot", timer: 10, oneByOne: false, crop: "full" });
    await untilBoth(room, (b) => b.shoot.crop === "full");
    later(600);
    await bothReady(room, { timer: 10, oneByOne: false, crop: "full" });
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(21_000); // photos at 10 and 20 s
    room.guest.ws.close(1000, "reload");
    await room.host.next("peer-left");
    const again = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sam",
    });
    const { booth } = await again.next("welcome");
    expect(booth.shoot).toMatchObject({
      crop: "full",
      run: null,
      photos: ["host", "host"],
    });
  });

  it("no storage writes and no alarms during a shoot", async () => {
    const room = await atGetReady("grid"); // (a card: Halves or Full)
    const writes: string[] = [];
    await runInDurableObject(roomStub(room.code), async (_instance, state) => {
      const storage = state.storage as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const name of ["put", "delete", "deleteAll", "setAlarm"]) {
        const original = storage[name]!.bind(state.storage);
        vi.spyOn(storage, name as never).mockImplementation(((...args: unknown[]) => {
          writes.push(name);
          return original(...args);
        }) as never);
      }
    });
    room.host.send({ type: "set-shoot", ...SETTINGS, crop: "full" });
    await untilBoth(room, (b) => b.shoot.crop === "full");
    later(600);
    await bothReady(room, { ...SETTINGS, crop: "full" });
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(14_000);
    room.host.send({ type: "swap-sides" });
    await untilBoth(room, (b) => b.left === "guest");
    later(8_000);
    room.guest.send({ type: "stop-shoot", reason: "stop" });
    await untilBoth(room, (b) => b.shoot.run === null);
    expect(writes).toEqual([]);
  });

  it("Stop has no half-second gap (it must always work), but counts against the message budget", async () => {
    const room = await atGetReady();
    await bothReady(room);
    await untilBoth(room, (b) => b.shoot.run !== null);
    room.host.send({ type: "swap-sides" });
    await untilBoth(room, (b) => b.left === "guest");
    room.guest.send({ type: "stop-shoot", reason: "stop" }); // (the same instant as the swap)
    expect((await untilBoth(room, (b) => b.shoot.run === null)).shoot.stopped?.by).toBe("guest");
  });
});
