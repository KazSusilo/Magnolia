import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { join, joined, mockTurnstile, person, roomWithHost, type PairRoom } from "./helpers";

/**
 * #80 Doodle part 1, the room's side (tests written from docs/specs/80-doodle.md before the code): P1 (straight in,
 * a new page number each time, behind the preview switch), P11 (Doodle's setup messages passed on only in Doodle),
 * P12 (no drawing message reaches the room) and the cost answers (no storage writes or alarms; the connection
 * record stays under 2,048 bytes). The numbers are the spec's: page numbers 1..2^31-1.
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
type Socket = PairRoom["host"];
type Booth = Extract<Socket["messages"][number], { type: "booth" }>["booth"];
// (Doodle's part of the booth: read loosely, so these tests don't lean on the code's types.)
type Doodle = { page: number; screen: string };
const doodle = (b: Booth) => (b as unknown as { doodle: Doodle | null }).doodle;
const MAX_PAGE = 2 ** 31 - 1;

async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const msg = await who.next("booth");
    if (ok(msg.booth)) return msg.booth;
  }
}
async function untilBoth(room: PairRoom, ok: (b: Booth) => boolean) {
  return { host: await until(room.host, ok), guest: await until(room.guest, ok) };
}

/** The room's own booth: the newest copy any connection holds. */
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

/** Changes the room's booth directly (as if it had got there some other way), on every connection's copy. */
async function seed(code: string, change: (b: Booth) => Booth) {
  await runInDurableObject(roomStub(code), async (_i, state) => {
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { booth?: Booth; boothVersion?: number };
      if (a.booth)
        ws.serializeAttachment({ ...a, booth: change(a.booth), boothVersion: 1_000_000 });
    }
  });
}

/**
 * The preview switch, on for this room only (`PREVIEW_ACTIVITIES=draw`). (The test servers share their settings
 * between files, so it's switched on in the room itself rather than in vitest.config.ts.)
 */
async function previewOn(code: string, list = "draw") {
  await runInDurableObject(roomStub(code), (instance) => {
    const i = instance as unknown as { env: Record<string, unknown> };
    i.env = { ...i.env, PREVIEW_ACTIVITIES: list };
  });
}

const pickDraw = (who: Socket) => who.send({ type: "set-activity", activity: "draw" } as never);
const readyDraw = (who: Socket, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", activity: "draw" } as never);

/** A pair in the lobby with the preview switched on, both on Doodle. */
async function bothOnDoodle(): Promise<PairRoom> {
  const room = await roomWithHost({ guest: true, lobby: true });
  await previewOn(room.code);
  pickDraw(room.host);
  pickDraw(room.guest);
  await untilBoth(
    room,
    (b) => b.picks.host === ("draw" as never) && b.picks.guest === ("draw" as never),
  );
  return room;
}

/** …and both pressed Ready: in Doodle. */
async function inDoodle(): Promise<{ room: PairRoom; booth: Booth }> {
  const room = await bothOnDoodle();
  readyDraw(room.host);
  readyDraw(room.guest);
  const { host } = await untilBoth(room, (b) => b.step === ("draw" as never));
  return { room, booth: host };
}

const doodleHello = { kind: "doodle-hello", session: "doodleAAA1" };
const doodleOffer = {
  kind: "doodle-description",
  session: "doodleAAA1",
  description: { type: "offer", sdp: "v=0\r\no=- 1 2 IN IP4 0.0.0.0\r\n" },
};
const doodleCandidate = {
  kind: "doodle-candidate",
  session: "doodleAAA1",
  candidate: {
    candidate: "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host",
    sdpMid: "0",
    sdpMLineIndex: 0,
  },
};
const DOODLE_SIGNALS = [doodleHello, doodleOffer, doodleCandidate];
const callOffer = {
  kind: "description",
  session: "sessionAAA1",
  description: { type: "offer", sdp: "v=0\r\n" },
};
const callMedia = { kind: "media", session: "sessionAAA1", camera: true, mic: false };

const signalsTo = (who: Socket) => who.messages.filter((m) => m.type === "signal");

describe("#80 P1: straight in", () => {
  it("with the preview on, both on Doodle and Ready: the page, with a page number 1..2^31-1, Readys cleared", async () => {
    const { room, booth } = await inDoodle();
    const d = doodle(booth)!;
    expect(d.screen).toBe("draw");
    expect(Number.isInteger(d.page)).toBe(true);
    expect(d.page).toBeGreaterThanOrEqual(1);
    expect(d.page).toBeLessThanOrEqual(MAX_PAGE);
    expect(booth.ready).toEqual({ host: false, guest: false });
    expect(booth.activity).toBe("draw");
    // Both screens are on the same page.
    const guestSaw = await roomBooth(room.code);
    expect(doodle(guestSaw)).toEqual(d);
  });

  it("one Ready alone isn't enough: still the lobby", async () => {
    const room = await bothOnDoodle();
    readyDraw(room.host);
    const b = await until(room.guest, (b) => b.ready.host);
    expect(b.step).toBe("lobby");
    expect(doodle(b)).toBeNull();
  });

  it("coming in again from the lobby is a new page number", async () => {
    const pages = new Set<number>();
    const { room, booth } = await inDoodle();
    pages.add(doodle(booth)!.page);
    for (let i = 0; i < 3; i++) {
      // (Part 1 has no way back to the lobby yet: put the room there, as part 3's Lobby will.)
      await seed(room.code, (b) => ({
        ...b,
        step: "lobby",
        ready: { host: false, guest: false },
        doodle: null,
      }));
      later(1000);
      readyDraw(room.host);
      readyDraw(room.guest);
      const { host } = await untilBoth(room, (b) => b.step === ("draw" as never));
      const page = doodle(host)!.page;
      expect(pages.has(page)).toBe(false);
      pages.add(page);
    }
  });

  it("a new page number even when the random draw repeats the last one", async () => {
    const { room, booth } = await inDoodle();
    const last = doodle(booth)!.page;
    // Back in the lobby with the last page still remembered; the generator first gives that same number again.
    await seed(room.code, (b) => ({ ...b, step: "lobby", ready: { host: false, guest: false } }));
    const real = crypto.getRandomValues.bind(crypto);
    let calls = 0;
    vi.spyOn(crypto, "getRandomValues").mockImplementation(
      <T extends ArrayBufferView | null>(a: T) => {
        if (calls++ === 0 && a instanceof Uint32Array) {
          a[0] = last - 1;
          return a;
        }
        return real(a as never) as T;
      },
    );
    later(1000);
    readyDraw(room.host);
    readyDraw(room.guest);
    const { host } = await untilBoth(room, (b) => b.step === ("draw" as never));
    expect(doodle(host)!.page).not.toBe(last);
  });

  it("boundary: the generator's lowest and highest draws are pages 1 and 2^31-1 (never 0, never past)", async () => {
    for (const [drawn, page] of [
      [0, 1],
      // (The highest 32-bit draw kept for an even spread over 2^31-1 numbers: 2 × (2^31-1) - 1.)
      [2 * MAX_PAGE - 1, MAX_PAGE],
    ] as const) {
      const room = await bothOnDoodle();
      const real = crypto.getRandomValues.bind(crypto);
      const spy = vi
        .spyOn(crypto, "getRandomValues")
        .mockImplementation(<T extends ArrayBufferView | null>(a: T) => {
          if (a instanceof Uint32Array && a.length === 1) {
            a[0] = drawn;
            return a;
          }
          return real(a as never) as T;
        });
      readyDraw(room.host);
      readyDraw(room.guest);
      const { host } = await untilBoth(room, (b) => b.step === ("draw" as never));
      spy.mockRestore();
      expect(doodle(host)!.page).toBe(page);
    }
  });

  it("without the preview switch, Doodle is picked and started all the same (changed by #83: live; it was refused until part 3)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    pickDraw(room.host);
    pickDraw(room.guest);
    await untilBoth(
      room,
      (b) => b.picks.host === ("draw" as never) && b.picks.guest === ("draw" as never),
    );
    readyDraw(room.host);
    readyDraw(room.guest);
    const { host } = await untilBoth(room, (b) => b.step === ("draw" as never));
    expect(doodle(host)!.screen).toBe("draw");
    expect(room.host.messages.filter((m) => m.type === "error")).toEqual([]);
  });

  it("attack: a Ready naming Doodle while you're both on something else doesn't start it", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    await previewOn(room.code);
    readyDraw(room.host);
    readyDraw(room.guest);
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("lobby");
    expect(doodle(b)).toBeNull();
  });
});

describe("#80 P1: in Doodle, nothing else moves it (part 1 has no Finish or Lobby)", () => {
  it("Readys and other activities' messages are ignored: the booth doesn't change", async () => {
    const { room } = await inDoodle();
    const before = await roomBooth(room.code);
    later(1000);
    for (const who of [room.host, room.guest]) {
      readyDraw(who);
      who.send({ type: "set-ready", ready: true, layout: "4-cut" });
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true } as never);
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true } as never);
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        date: new Date(now).toISOString().slice(0, 10),
      } as never);
      who.send({ type: "set-activity", activity: "photobooth" });
      who.send({ type: "roll" } as never);
      who.send({ type: "set-layout", layout: "strip-3" } as never);
      who.send({ type: "step-back" } as never);
      who.send({ type: "set-stacked-settings", level: "hard" } as never);
      who.send({ type: "stacked-lock", round: 0, count: 3, ms: 1000 } as never);
      who.send({ type: "colour-lock", round: 0, guess: { h: 1, s: 2, b: 3 } } as never);
      who.send({ type: "suit-pick", seq: 0, guess: "hearts" } as never);
      who.send({ type: "set-shoot", timer: 3, oneByOne: false } as never);
    }
    await settle();
    const after = await roomBooth(room.code);
    expect(after.step).toBe("draw");
    expect(doodle(after)).toEqual(doodle(before));
    expect({ ...after, left: before.left }).toEqual(before);
  });

  it("leaving and coming back to your seat: still Doodle, the same page", async () => {
    const { room, booth } = await inDoodle();
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(welcome.booth.step).toBe("draw");
    expect(doodle(welcome.booth)).toEqual(doodle(booth));
  });

  it("both leaving and coming back (the room empty in between): still Doodle, the same page", async () => {
    const { room, booth } = await inDoodle();
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    room.host.ws.close(1001, "wifi");
    await settle();
    const host = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    const welcome = await host.next("welcome");
    expect(welcome.booth.step).toBe("draw");
    expect(doodle(welcome.booth)).toEqual(doodle(booth));
  });

  it("a takeover (someone new in the seat) keeps the step and the page", async () => {
    const { room, booth } = await inDoodle();
    room.guest.ws.close(1001, "gone");
    await room.host.next("peer-left");
    const stranger = await joined(room.code, person(), { name: "Stranger" });
    const welcome = await stranger.next("welcome");
    expect((await room.host.next("peer-joined")).takeover).toBe(true);
    expect(welcome.booth.step).toBe("draw");
    expect(doodle(welcome.booth)).toEqual(doodle(booth));
    expect((await roomBooth(room.code)).step).toBe("draw");
  });
});

describe("#80 P11: Doodle's setup messages pass only in Doodle", () => {
  it("in Doodle, each kind reaches the partner (marked as from its sender), both ways", async () => {
    const { room } = await inDoodle();
    for (const signal of DOODLE_SIGNALS) {
      room.host.send({ type: "signal", signal });
      expect(await room.guest.next("signal")).toEqual({ type: "signal", from: "host", signal });
      room.guest.send({ type: "signal", signal });
      expect(await room.host.next("signal")).toEqual({ type: "signal", from: "guest", signal });
    }
  });

  it("in the lobby (even on Doodle, even with both Ready pressed by one), they're dropped: the partner gets nothing", async () => {
    const room = await bothOnDoodle();
    readyDraw(room.host);
    await until(room.guest, (b) => b.ready.host);
    for (const signal of DOODLE_SIGNALS) {
      room.host.send({ type: "signal", signal });
      room.guest.send({ type: "signal", signal });
    }
    await settle();
    expect(signalsTo(room.guest)).toEqual([]);
    expect(signalsTo(room.host)).toEqual([]);
  });

  it("on another activity's step (the Photobooth's Layout), they're dropped", async () => {
    const room = await roomWithHost({ guest: true });
    await previewOn(room.code);
    expect((await roomBooth(room.code)).step).toBe("layout");
    for (const signal of DOODLE_SIGNALS) room.host.send({ type: "signal", signal });
    await settle();
    expect(signalsTo(room.guest)).toEqual([]);
  });

  it("they stop once the room is no longer in Doodle", async () => {
    const { room } = await inDoodle();
    await seed(room.code, (b) => ({ ...b, step: "lobby", doodle: null }));
    for (const signal of DOODLE_SIGNALS) room.host.send({ type: "signal", signal });
    await settle();
    expect(signalsTo(room.guest)).toEqual([]);
  });

  it("the call's own setup messages are unchanged: passed in the lobby and in Doodle", async () => {
    const room = await bothOnDoodle();
    room.host.send({ type: "signal", signal: callOffer });
    expect((await room.guest.next("signal")).signal).toEqual(callOffer);
    readyDraw(room.host);
    readyDraw(room.guest);
    await untilBoth(room, (b) => b.step === ("draw" as never));
    for (const signal of [callOffer, callMedia]) {
      room.host.send({ type: "signal", signal });
      expect((await room.guest.next("signal")).signal).toEqual(signal);
    }
  });

  it("attack: a Doodle setup message sent before the room's even seated you closes as any other early message", async () => {
    const { room } = await inDoodle();
    const { socket } = await join(room.code, person(), { hello: false });
    socket!.send({ type: "signal", signal: doodleHello });
    await socket!.waitForClose();
    expect(signalsTo(room.host)).toEqual([]);
    expect(signalsTo(room.guest)).toEqual([]);
  });
});

describe("#80 P12: the room has no drawing message", () => {
  it("attack: a stroke (or any Doodle channel message) sent to the room is refused as unrecognized", async () => {
    const { room } = await inDoodle();
    const before = await roomBooth(room.code);
    for (const msg of [
      { type: "stroke", p: doodle(before)!.page, pts: "AAAA" },
      { type: "doodle", t: "act", p: doodle(before)!.page, a: { k: "clear" } },
      { t: "live", p: 1, id: 1, tool: "brush", colour: "#000000", size: 6, pts: "AAAA", from: 0 },
    ]) {
      room.host.send(msg);
      expect((await room.host.next("error")).code).toBe("bad-message");
    }
    expect(signalsTo(room.guest)).toEqual([]);
    expect(await roomBooth(room.code)).toEqual(before);
  });

  it("cost: entering Doodle writes nothing to storage and sets no alarm, and nor does its setup", async () => {
    const room = await bothOnDoodle();
    const writes: string[] = [];
    await runInDurableObject(roomStub(room.code), async (_instance, state) => {
      const storage = state.storage as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const name of ["put", "delete", "deleteAll", "setAlarm", "deleteAlarm"]) {
        const original = storage[name]!.bind(state.storage);
        vi.spyOn(storage, name as never).mockImplementation(((...args: unknown[]) => {
          writes.push(name);
          return original(...args);
        }) as never);
      }
    });
    const alarmBefore = await runInDurableObject(roomStub(room.code), (_i, s) =>
      s.storage.getAlarm(),
    );
    readyDraw(room.host);
    readyDraw(room.guest);
    await untilBoth(room, (b) => b.step === ("draw" as never));
    for (const signal of DOODLE_SIGNALS) {
      room.host.send({ type: "signal", signal });
      await room.guest.next("signal");
    }
    await settle();
    expect(writes).toEqual([]);
    expect(await runInDurableObject(roomStub(room.code), (_i, s) => s.storage.getAlarm())).toBe(
      alarmBefore,
    );
  });
});

describe("#80: cost (the connection record)", () => {
  it("in Doodle with the longest names and the largest page number, each record stays under 2,048 bytes", async () => {
    const long = "😀".repeat(24); // the longest name, 4 bytes a character
    const { room } = await inDoodle();
    room.host.send({ type: "set-name", name: long });
    room.guest.send({ type: "set-name", name: long });
    room.host.send({ type: "set-time", offset: -720 });
    room.guest.send({ type: "set-time", offset: 840 });
    await settle();
    await seed(room.code, (b) => ({ ...b, doodle: { page: MAX_PAGE, screen: "draw" } }) as Booth);
    const sizes = await runInDurableObject(roomStub(room.code), async (_i, state) =>
      state.getWebSockets().map((ws) => {
        const a = ws.deserializeAttachment() as { booth: Booth };
        expect(doodle(a.booth)).toEqual({ page: MAX_PAGE, screen: "draw" });
        return new TextEncoder().encode(JSON.stringify(a)).byteLength;
      }),
    );
    // (Measured in JSON, a little bigger than Cloudflare's own encoding.)
    for (const size of sizes) expect(size).toBeLessThan(2048);
  });

  it("the worst case (every field at its largest): Doodle's two numbers add at most 64 bytes, and Cloudflare's own check accepts it", async () => {
    const { room } = await inDoodle();
    const big = 9_999_999_999_999;
    const long = "😀".repeat(24); // the longest name, 4 bytes a character
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      const ws = state.getWebSockets().find((w) => w.readyState === WebSocket.OPEN)!;
      const a = ws.deserializeAttachment() as Record<string, unknown> & {
        booth: Record<string, unknown>;
      };
      const worst = {
        ...a,
        device: "d".repeat(64),
        name: long,
        lastSeenAt: big,
        connectedAt: big,
        lastNameAt: big,
        partnerDroppedAt: big,
        bucket: { tokens: 49.999999999, refilledAt: big },
        budget: { count: 999_999, seatings: 999, resetAt: big },
        boothVersion: 999_999_999,
        boothChangedAt: Object.fromEntries(
          [
            "layout",
            "sides",
            "step",
            "frame",
            "activity",
            "colour-host",
            "colour-guest",
            "pick-host",
            "pick-guest",
            "layout-host",
            "layout-guest",
            "frame-host",
            "frame-guest",
            "time-host",
            "time-guest",
            "roll",
          ].map((k) => [k, big]),
        ),
        usage: {
          v: 999_999_999,
          lastAt: big,
          hour: { ms: big, resetAt: big },
          day: { ms: big, resetAt: big },
          busyUntil: big,
          messages: 999_999_999,
          awakeMs: big,
          writes: 999_999_999,
          reconnects: 999_999,
          seatsUsed: 15,
        },
        booth: {
          ...a.booth,
          names: { host: long, guest: long },
          times: { host: -720, guest: 840 },
          roll: { activity: "photobooth", at: big },
          date: "2030-12-31",
          newPerson: { host: true, guest: true },
          clash: true,
          doodle: { page: MAX_PAGE, screen: "draw" },
        },
      };
      const bytes = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).byteLength;
      const without = { ...worst, booth: { ...worst.booth, doodle: null } };
      expect(bytes(worst) - bytes(without)).toBeLessThanOrEqual(64);
      expect(() => ws.serializeAttachment(worst)).not.toThrow();
      ws.serializeAttachment(a); // (put it back)
    });
  });
});
