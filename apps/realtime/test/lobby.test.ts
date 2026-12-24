import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bothPickLayout,
  joined,
  mockTurnstile,
  newRoomWithKey,
  person,
  roomWithHost,
  startPhotobooth,
  type PairRoom,
} from "./helpers";

/**
 * #20 the lobby, with the room as the referee (tests written from docs/specs/20-lobby.md before the code). The
 * clock is faked.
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

/** The room's booth: the newest copy any connection holds. */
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

const ready = (r = true, activity: string | null = "photobooth") =>
  ({
    type: "set-ready",
    ready: r,
    layout: "4-cut",
    ...(activity ? { activity } : {}),
  }) as never;

describe("#20 P1: you start in the lobby", () => {
  it("a new room starts in the lobby, the Photobooth chosen (the host alone)", async () => {
    const host = person();
    const { code, hostKey } = await newRoomWithKey(host);
    const socket = await joined(code, host, { seatKey: hostKey, name: "Alex" });
    expect((await socket.next("welcome")).booth).toMatchObject({
      step: "lobby",
      activity: "photobooth",
    });
  });

  it("anyone joining it starts there too (not on Layout)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    expect((await roomBooth(room.code)).step).toBe("lobby");
    const late = await roomWithHost();
    const guest = await joined(late.code, person(), { name: "Sam" });
    expect((await guest.next("welcome")).booth.step).toBe("lobby");
  });

  it("nothing of the Photobooth changes in the lobby (no layout, frame or sides; Back does nothing) (changed by #30 P33, P38)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    // (#30 P33, P38: both of you pick, so a layout or frame that was let through would change the card's.)
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-layout", layout: "grid" });
      who.send({ type: "set-frame", frame: "black" });
    }
    room.host.send({ type: "step-back" });
    room.guest.send({ type: "swap-sides" }); // (review: the sides are the Photobooth's too)
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "lobby",
      layout: "4-cut",
      layouts: { host: "4-cut", guest: "4-cut" },
      left: "host",
      frame: "white",
      frames: { host: "white", guest: "white" },
    });
  });
});

describe("#20 P2: choose what to do", () => {
  // #30 P22 (round 2): back to #20's rule: a Coming soon activity can't be picked; the room refuses it.
  it("attack: an activity that isn't available yet is refused by the room (#83: Word Chain; Doodle is live)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send({ type: "set-activity", activity: "word-chain" });
    expect((await room.guest.next("error")).code).toBe("not-allowed");
    await settle();
    expect((await roomBooth(room.code)).picks).toEqual({ host: "photobooth", guest: "photobooth" });
  });

  it("attack: one that isn't on the list isn't a message at all", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "set-activity", activity: "poker" });
    expect((await room.host.next("error")).code).toBe("bad-message");
  });

  it("choosing the one already chosen changes nothing (a Ready isn't cleared)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready());
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send({ type: "set-activity", activity: "photobooth" });
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(true);
  });

  it("only in the lobby: in an activity, choosing one is refused", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "set-activity", activity: "photobooth" });
    expect((await room.host.next("error")).code).toBe("not-allowed");
  });
});

describe("#20 P3: ready up together", () => {
  it("both press Ready for the activity you saw: on to its first step (the Photobooth's Layout)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready());
    const one = await untilBoth(room, (b) => b.ready.host);
    expect(one.step).toBe("lobby"); // ("Waiting for Sam…")
    room.guest.send(ready());
    const b = await untilBoth(room, (b) => b.step === "layout");
    expect(b).toMatchObject({ activity: "photobooth", ready: { host: false, guest: false } });
  });

  it("a Ready for another activity (one your partner just switched away from) doesn't count", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready(true, "draw"));
    room.guest.send(ready(true, "draw"));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "lobby",
      ready: { host: false, guest: false },
    });
  });

  it("a Ready that doesn't name the activity doesn't count", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready(true, null));
    room.guest.send(ready(true, null));
    await settle();
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });

  it("take it back (Not ready): your partner's Ready alone doesn't start it", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready());
    await untilBoth(room, (b) => b.ready.host);
    room.host.send(ready(false));
    await untilBoth(room, (b) => !b.ready.host);
    room.guest.send(ready());
    await untilBoth(room, (b) => b.ready.guest);
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });

  it("both pressing Ready at the same instant: both count", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready());
    room.guest.send(ready());
    expect((await untilBoth(room, (b) => b.step === "layout")).step).toBe("layout");
  });

  it("alone, a Ready can't start anything", async () => {
    const { code, host } = await roomWithHost();
    host.send(ready());
    await host.next("booth");
    await settle();
    expect(await roomBooth(code)).toMatchObject({ step: "lobby", ready: { host: true } });
  });

  it("boundary: a partner who has gone silent (90 s) doesn't count", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(ready());
    await untilBoth(room, (b) => b.ready.guest);
    later(120_000);
    room.host.send(ready());
    await room.host.next("booth");
    await settle();
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });

  it("boundary: a partner leaving clears both Readys", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready());
    await untilBoth(room, (b) => b.ready.host);
    room.guest.ws.close(1000, "bye");
    await room.guest.waitForClose();
    await room.host.next("peer-left");
    expect((await room.host.next("booth")).booth.ready).toEqual({ host: false, guest: false });
  });

  it("a booth from before #20 (saved on Layout, no activity) carries on where it was", async () => {
    const hostPerson = person();
    const { code, hostKey } = await newRoomWithKey(hostPerson);
    await runInDurableObject(roomStub(code), async (_i, state) => {
      const meta = (await state.storage.get<Record<string, unknown>>("meta"))!;
      const old = {
        layout: "grid",
        left: "host",
        step: "layout",
        ready: { host: false, guest: false },
        shoot: {
          timer: 3,
          oneByOne: true,
          screen: "get-ready",
          photos: [],
          run: null,
          stopped: null,
        },
        pick: [],
        frame: "white",
        date: null,
      };
      await state.storage.put("meta", { ...meta, booth: old, boothVersion: 3 });
    });
    const host = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    expect((await host.next("welcome")).booth).toMatchObject({
      step: "layout",
      layout: "grid",
      activity: "photobooth",
      colours: { host: "pink" },
    });
  });
});

describe("#20 P9: when your partner drops out mid-activity", () => {
  it("you stay on the same step, and they come back to it (not the lobby) (changed by #30 P33)", async () => {
    const room = await roomWithHost({ guest: true });
    await bothPickLayout(room, "polaroid"); // (#30 P33: both pick it)
    room.guest.ws.close(1000, "reload");
    await room.guest.waitForClose();
    await room.host.next("peer-left");
    await settle();
    expect((await roomBooth(room.code)).step).toBe("layout");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    expect((await back.next("welcome")).booth).toMatchObject({
      step: "layout",
      layout: "polaroid",
    });
  });

  it("the last one out and back in: still on the same step", async () => {
    const room = await roomWithHost({ guest: true });
    for (const who of [room.host, room.guest]) {
      who.ws.close(1000, "bye");
      await who.waitForClose();
    }
    await settle();
    const host = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    expect((await host.next("welcome")).booth.step).toBe("layout");
  });
});

describe("#20 P21: cheap", () => {
  it("choosing and readying up write nothing to storage and set no alarms", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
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
    room.host.send({ type: "set-activity", activity: "photobooth" });
    await startPhotobooth(room);
    expect(writes).toEqual([]);
  });
});
