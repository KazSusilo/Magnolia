import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #83 Doodle part 3, the room's side (tests written from docs/specs/80-doodle.md P21 and P24 and
 * docs/specs/83-doodle-live.md "Finish, Keep drawing and Lobby: through the room", before the code): Finish needs both
 * (Cancel and Not now drop it on both screens), the last look's Keep drawing and Lobby need both (the clash, Not now,
 * Lobby alone after 30 s), a Ready names its screen, a reload lands on the last look, and none of it writes to storage
 * or sets an alarm (the spec's cost table). The clock is faked, from a fixed time (TESTING: never the real one).
 */
const START = Date.UTC(2031, 5, 10, 12, 0, 0);
let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  now = START;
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
const screen = (b: Booth) => doodle(b)?.screen;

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

/** (Before part 3 switched Doodle on everywhere it was behind the preview switch; on for this room, harmless after.) */
async function previewOn(code: string) {
  await runInDurableObject(roomStub(code), (instance) => {
    const i = instance as unknown as { env: Record<string, unknown> };
    i.env = { ...i.env, PREVIEW_ACTIVITIES: "draw" };
  });
}

const readyDraw = (who: Socket) =>
  who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "draw" } as never);
/** Finish (yours), or Cancel / Not now (`on` false). */
const finish = (who: Socket, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", doodle: "finish" } as never);
/** The last look's Keep drawing or Lobby (or taking it back / Not now). */
const pick = (who: Socket, c: "keep" | "lobby", on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", doodle: c } as never);

/** A pair in Doodle (both picked it and pressed Ready). */
async function inDoodle(): Promise<{ room: PairRoom; page: number }> {
  const room = await roomWithHost({ guest: true, lobby: true });
  await previewOn(room.code);
  for (const who of [room.host, room.guest])
    who.send({ type: "set-activity", activity: "draw" } as never);
  await untilBoth(room, (b) => b.picks.host === "draw" && b.picks.guest === "draw");
  readyDraw(room.host);
  readyDraw(room.guest);
  const { host } = await untilBoth(room, (b) => b.step === "draw");
  return { room, page: doodle(host)!.page };
}

/** …and both pressed Finish: the last look. */
async function lastLook(): Promise<{ room: PairRoom; page: number }> {
  const d = await inDoodle();
  finish(d.room.host);
  finish(d.room.guest);
  await untilBoth(d.room, (b) => screen(b) === "done");
  return d;
}

describe("#80 P21, P24: Finish needs both of you", () => {
  it("one Finish: Ready for that person only, still drawing; both: the last look, the same page number, nobody Ready", async () => {
    const { room, page } = await inDoodle();
    finish(room.host);
    const one = await untilBoth(room, (b) => b.ready.host);
    expect(screen(one.guest)).toBe("draw");
    expect(one.guest.ready).toEqual({ host: true, guest: false });
    finish(room.guest);
    const both = await untilBoth(room, (b) => screen(b) === "done");
    expect(both.host.step).toBe("draw");
    expect(doodle(both.host)).toEqual({ page, screen: "done" });
    expect(both.guest.ready).toEqual({ host: false, guest: false });
  });

  it("Cancel (the asker's own Finish taken back) drops it on both screens", async () => {
    const { room } = await inDoodle();
    finish(room.guest);
    await untilBoth(room, (b) => b.ready.guest);
    finish(room.guest, false);
    const b = await untilBoth(room, (b) => !b.ready.guest);
    expect(b.host.ready).toEqual({ host: false, guest: false });
    expect(screen(b.host)).toBe("draw");
  });

  it("Not now (the partner's ready: false for Finish) drops the asker's Finish on both screens", async () => {
    const { room } = await inDoodle();
    finish(room.host);
    await untilBoth(room, (b) => b.ready.host);
    finish(room.guest, false);
    const b = await untilBoth(room, (b) => !b.ready.host);
    expect(b.guest.ready).toEqual({ host: false, guest: false });
    // (Then a Finish from the guest alone is only the guest's: the host's was dropped.)
    finish(room.guest);
    await untilBoth(room, (b) => b.ready.guest);
    expect(screen(await roomBooth(room.code))).toBe("draw");
  });

  it("your partner gone (left): your Finish stays yours, it doesn't finish alone", async () => {
    const { room } = await inDoodle();
    room.guest.send({ type: "leave" });
    await room.host.next("peer-left");
    finish(room.host);
    await settle();
    expect(screen(await roomBooth(room.code))).toBe("draw");
  });

  it("attack: a late Keep drawing or Lobby on the page does nothing; nor does a Finish without its marker", async () => {
    const { room } = await inDoodle();
    const before = await roomBooth(room.code);
    for (const who of [room.host, room.guest]) {
      pick(who, "keep");
      pick(who, "lobby");
      who.send({ type: "set-ready", ready: true, layout: "4-cut" } as never);
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true } as never);
    }
    await settle();
    expect(await roomBooth(room.code)).toEqual(before);
  });

  it("attack: a Finish with something else in it (an activity, Go again) does nothing", async () => {
    const { room } = await inDoodle();
    const before = await roomBooth(room.code);
    for (const who of [room.host, room.guest]) {
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        doodle: "finish",
        activity: "draw",
      } as never);
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        doodle: "finish",
        again: true,
      } as never);
    }
    await settle();
    expect(await roomBooth(room.code)).toEqual(before);
  });

  it("attack: a Ready naming Doodle's screens outside Doodle (the lobby) does nothing", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    await previewOn(room.code);
    for (const who of [room.host, room.guest])
      who.send({ type: "set-activity", activity: "draw" } as never);
    await untilBoth(room, (b) => b.picks.host === "draw" && b.picks.guest === "draw");
    for (const who of [room.host, room.guest])
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        activity: "draw",
        doodle: "finish",
      } as never);
    await settle();
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });

  it("attack: an unknown Doodle choice is refused by the message rules (nothing changes)", async () => {
    const { room } = await inDoodle();
    const before = await roomBooth(room.code);
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", doodle: "clear" } as never);
    await settle();
    expect(await roomBooth(room.code)).toEqual(before);
  });
});

describe("#80 P24: the last look's Keep drawing and Lobby need both", () => {
  it("a late Finish on the last look does nothing", async () => {
    const { room } = await lastLook();
    const before = await roomBooth(room.code);
    finish(room.host);
    finish(room.guest);
    await settle();
    expect(await roomBooth(room.code)).toEqual(before);
  });

  it("Keep drawing, both: back to the same page (the same page number), nobody Ready", async () => {
    const { room, page } = await lastLook();
    pick(room.host, "keep");
    const one = await untilBoth(room, (b) => b.ready.host);
    expect(screen(one.guest)).toBe("done");
    expect(one.guest.choice).toBe("again");
    pick(room.guest, "keep");
    const b = await untilBoth(room, (b) => screen(b) === "draw");
    expect(doodle(b.guest)).toEqual({ page, screen: "draw" });
    expect(b.guest).toMatchObject({ step: "draw", ready: { host: false, guest: false } });
    // And Finish again works as before.
    finish(room.host);
    finish(room.guest);
    expect(screen((await untilBoth(room, (b) => screen(b) === "done")).host)).toBe("done");
  });

  it("Lobby, both: the lobby, Doodle picked for both, the page gone", async () => {
    const { room } = await lastLook();
    const before = await roomBooth(room.code);
    pick(room.guest, "lobby");
    await untilBoth(room, (b) => b.ready.guest);
    pick(room.host, "lobby");
    const { host } = await untilBoth(room, (b) => b.step === "lobby");
    expect(doodle(host)).toBeNull();
    expect(host).toMatchObject({
      activity: "draw",
      picks: { host: "draw", guest: "draw" },
      ready: { host: false, guest: false },
      colours: before.colours,
      names: before.names,
    });
  });

  it("…and coming back in from the lobby is a new page number", async () => {
    const { room, page } = await lastLook();
    pick(room.guest, "lobby");
    pick(room.host, "lobby");
    await untilBoth(room, (b) => b.step === "lobby");
    readyDraw(room.host);
    readyDraw(room.guest);
    const { host } = await untilBoth(room, (b) => b.step === "draw");
    expect(doodle(host)!.page).not.toBe(page);
    expect(screen(host)).toBe("draw");
  });

  it('different picks: both cleared, the clash ("You both need to pick the same one")', async () => {
    const { room } = await lastLook();
    pick(room.host, "keep");
    await untilBoth(room, (b) => b.ready.host);
    pick(room.guest, "lobby");
    const b = await untilBoth(room, (b) => b.clash);
    expect(b.host).toMatchObject({ ready: { host: false, guest: false }, choice: null });
    expect(screen(b.host)).toBe("done");
  });

  it("Not now (ready: false for your partner's pick) clears it on both screens", async () => {
    const { room } = await lastLook();
    pick(room.host, "lobby");
    await untilBoth(room, (b) => b.ready.host);
    pick(room.guest, "lobby", false);
    const b = await untilBoth(room, (b) => !b.ready.host);
    expect(b.guest).toMatchObject({ ready: { host: false, guest: false }, choice: null });
    expect(screen(b.guest)).toBe("done");
  });

  it("taking back your own pick (pressed again) clears it", async () => {
    const { room } = await lastLook();
    pick(room.guest, "keep");
    await untilBoth(room, (b) => b.ready.guest);
    pick(room.guest, "keep", false);
    const b = await untilBoth(room, (b) => !b.ready.guest);
    expect(b.host.choice).toBeNull();
  });

  it("a Not now naming the pick that isn't on the table changes nothing", async () => {
    const { room } = await lastLook();
    pick(room.host, "keep");
    await untilBoth(room, (b) => b.ready.host);
    const before = await roomBooth(room.code);
    pick(room.guest, "lobby", false);
    await settle();
    expect(await roomBooth(room.code)).toEqual(before);
  });

  it("changing your own pick (no partner pick): yours moves to the new one", async () => {
    const { room } = await lastLook();
    pick(room.host, "keep");
    await untilBoth(room, (b) => b.ready.host);
    pick(room.host, "lobby");
    const b = await untilBoth(room, (b) => b.choice === "lobby");
    expect(b.guest.ready).toEqual({ host: true, guest: false });
    expect(b.guest.clash).toBe(false);
  });
});

describe("#80 P24: alone on the last look", () => {
  it("your partner left (Leave): Lobby works on your own; Keep drawing still waits", async () => {
    const { room } = await lastLook();
    room.guest.send({ type: "leave" });
    await room.host.next("peer-left");
    pick(room.host, "keep");
    await settle();
    expect(screen(await roomBooth(room.code))).toBe("done");
    pick(room.host, "lobby");
    expect((await until(room.host, (b) => b.step !== "draw")).step).toBe("lobby");
  });

  it("boundary: their connection dropped: still on the last look at 29 s; the lobby once they've been gone 30 s", async () => {
    const { room } = await lastLook();
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    pick(room.host, "lobby");
    await settle();
    expect(screen(await roomBooth(room.code))).toBe("done");
    later(29_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect(screen(await roomBooth(room.code))).toBe("done");
    later(1_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect((await until(room.host, (b) => b.step !== "draw")).step).toBe("lobby");
  });

  it("pressed after 30 s alone: works at once", async () => {
    const { room } = await lastLook();
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    later(31_000);
    pick(room.host, "lobby");
    expect((await until(room.host, (b) => b.step !== "draw")).step).toBe("lobby");
  });
});

describe("#80 P24: a reload lands on the last look", () => {
  it("the guest's page reloads: its welcome is the last look, the same page", async () => {
    const { room, page } = await lastLook();
    room.guest.ws.close(1001, "reload");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = (await back.next("welcome")) as unknown as { booth: Booth };
    expect(doodle(welcome.booth)).toEqual({ page, screen: "done" });
  });
});

describe("#83 cost: Finish, Keep drawing and Lobby write nothing and set no alarm", () => {
  it("a whole session's choices (Finish, Cancel, Not now, Keep drawing, Finish, Lobby): 0 storage writes, 0 alarms", async () => {
    const { room } = await inDoodle();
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
    finish(room.host);
    await untilBoth(room, (b) => b.ready.host);
    finish(room.host, false);
    await untilBoth(room, (b) => !b.ready.host);
    finish(room.guest);
    await untilBoth(room, (b) => b.ready.guest);
    finish(room.host, false); // (Not now)
    await untilBoth(room, (b) => !b.ready.guest);
    finish(room.host);
    finish(room.guest);
    await untilBoth(room, (b) => screen(b) === "done");
    pick(room.host, "keep");
    pick(room.guest, "keep");
    await untilBoth(room, (b) => screen(b) === "draw");
    finish(room.host);
    finish(room.guest);
    await untilBoth(room, (b) => screen(b) === "done");
    pick(room.host, "lobby");
    pick(room.guest, "lobby");
    await untilBoth(room, (b) => b.step === "lobby");
    await settle();
    expect(writes).toEqual([]);
    expect(await runInDurableObject(roomStub(room.code), (_i, s) => s.storage.getAlarm())).toBe(
      alarmBefore,
    );
  });
});
