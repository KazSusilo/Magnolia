import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bothPickLayout,
  joined,
  mockTurnstile,
  person,
  roomWithHost,
  type PairRoom,
} from "./helpers";

/**
 * #25: Back to the lobby from the Done screen, and this round's photos never for a new person in your partner's
 * seat (tests written from docs/specs/25-back-to-room.md before the code). The clock is faked.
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
type Booth =
  Awaited<ReturnType<Socket["next"]>> extends infer M
    ? M extends { type: "booth"; booth: infer B }
      ? B
      : never
    : never;
/** (The fields this PR adds, read loosely so the tests run before the code has them.) */
type Booth25 = Booth & { choice?: unknown; newPerson?: { host: boolean; guest: boolean } };

async function until(who: Socket, ok: (b: Booth25) => boolean): Promise<Booth25> {
  for (;;) {
    const msg = await who.next("booth");
    if (ok(msg.booth as Booth25)) return msg.booth as Booth25;
  }
}
async function untilBoth(room: PairRoom, ok: (b: Booth25) => boolean): Promise<Booth25> {
  const found = await until(room.host, ok);
  await until(room.guest, ok);
  return found;
}

async function roomBooth(code: string): Promise<Booth25> {
  return runInDurableObject(roomStub(code), async (_i, state) => {
    let best: { v: number; b: Booth25 } | null = null;
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { booth?: Booth25; boothVersion?: number };
      if (a.booth && (!best || (a.boothVersion ?? 0) > best.v))
        best = { v: a.boothVersion ?? 0, b: a.booth };
    }
    return best!.b;
  });
}

const layoutReady = (ready = true) => ({ type: "set-ready", ready, layout: "2-cut" }) as never;

/** Into the Photobooth's Layout (2 cut), from the lobby. */
async function onLayout() {
  const room = await roomWithHost({ guest: true }); // (both pressed Ready in the lobby: on Layout)
  await bothPickLayout(room, "2-cut"); // (changed by #30 P33: each of you picks; the card's once you agree)
  return room;
}

/** The whole shoot (automatic, 10 s, 4 photos), ending 1 s after the last photo. */
async function shot(room: PairRoom) {
  room.host.send(layoutReady());
  room.guest.send(layoutReady());
  await untilBoth(room, (b) => b.step === "shoot");
  const settings = { timer: 10, oneByOne: false } as const;
  room.host.send({ type: "set-shoot", ...settings });
  await untilBoth(room, (b) => !b.shoot.oneByOne);
  later(600);
  for (const who of [room.host, room.guest]) {
    who.send({ type: "set-ready", ready: true, layout: "2-cut", shoot: settings });
  }
  const started = await untilBoth(room, (b) => b.shoot.run !== null);
  later(started.shoot.run!.count * 10_000 + 1_000);
  return room;
}

/** Through the shoot, Pick (photos 3 and 0) and Style (White) to the Done screen. */
async function finished(start?: PairRoom) {
  const room = await shot(start ?? (await onLayout()));
  room.host.send({ type: "set-pick", slot: 0, photo: 3, was: null });
  room.host.send({ type: "set-pick", slot: 1, photo: 0, was: null });
  await untilBoth(room, (b) => b.pick[1] === 0);
  for (const who of [room.host, room.guest]) {
    who.send({ type: "set-ready", ready: true, layout: "2-cut", pick: [3, 0] });
  }
  await untilBoth(room, (b) => b.step === "style");
  for (const who of [room.host, room.guest]) {
    who.send({ type: "set-ready", ready: true, layout: "2-cut", frame: "white" });
  }
  await untilBoth(room, (b) => b.step === "done");
  return room;
}

const backToLobby = (ready = true) =>
  ({ type: "set-ready", ready, layout: "2-cut", lobby: true }) as never;
const goAgain = (ready = true) =>
  ({ type: "set-ready", ready, layout: "2-cut", again: true }) as never;

describe("#25 P2: Back to lobby needs both of you", () => {
  it("both press Back to lobby: you're both in the lobby", async () => {
    const room = await finished();
    room.host.send(backToLobby());
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send(backToLobby());
    const b = await untilBoth(room, (b) => b.step !== "done");
    expect(b.step).toBe("lobby");
  });

  it("one press waits for the other (it says it's Back to lobby), and can be taken back", async () => {
    const room = await finished();
    room.guest.send(backToLobby());
    const waiting = await untilBoth(room, (b) => b.ready.guest);
    expect(waiting.step).toBe("done");
    expect(waiting.choice).toBe("lobby");
    room.guest.send(backToLobby(false));
    const b = await untilBoth(room, (b) => !b.ready.guest);
    expect(b.step).toBe("done");
  });

  it("Go again after Back to lobby isn't agreeing: both cleared, with the clash (and the other way round) (changed by #32 P42)", async () => {
    const room = await finished();
    room.guest.send(goAgain());
    await untilBoth(room, (b) => b.ready.guest);
    room.host.send(backToLobby());
    const first = await untilBoth(room, (b) => b.clash);
    expect(first).toMatchObject({
      step: "done",
      choice: null,
      ready: { host: false, guest: false },
    });
    later(600);
    room.host.send(backToLobby());
    await untilBoth(room, (b) => b.ready.host && !b.clash);
    room.guest.send(goAgain());
    const second = await untilBoth(room, (b) => b.clash);
    expect(second).toMatchObject({
      step: "done",
      choice: null,
      ready: { host: false, guest: false },
    });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });

  it("taking back the choice that isn't on the table changes nothing", async () => {
    const room = await finished();
    room.guest.send(backToLobby());
    await untilBoth(room, (b) => b.ready.guest);
    room.host.send(goAgain(false));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({ choice: "lobby", ready: { guest: true } });
  });

  it("attack: one message saying both Go again and Back to lobby counts as neither", async () => {
    const room = await finished();
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-ready", ready: true, layout: "2-cut", again: true, lobby: true });
    }
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "done",
      ready: { host: false, guest: false },
    });
  });

  it("attack: a plain Ready (or a late Done naming a frame) on the Done screen isn't Back to lobby", async () => {
    const room = await finished();
    room.host.send({
      type: "set-ready",
      ready: true,
      layout: "2-cut",
      frame: "white",
      lobby: true,
    });
    room.guest.send(backToLobby());
    await untilBoth(room, (b) => b.ready.guest);
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({ step: "done", ready: { host: false } });
  });

  it("boundary: a partner who has gone silent (90 s) doesn't count: nobody moves", async () => {
    const room = await finished();
    room.guest.send(backToLobby());
    await untilBoth(room, (b) => b.ready.guest);
    later(120_000);
    room.host.send(backToLobby());
    await room.host.next("booth");
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });
});

describe("#25 P3: alone on the Done screen", () => {
  it("your partner left (Leave): Back to lobby works on your own (changed by #42 P13: a dropped connection waits 30 s)", async () => {
    const room = await finished();
    room.guest.send({ type: "leave" });
    await room.host.next("peer-left");
    room.host.send(backToLobby());
    expect((await until(room.host, (b) => b.step !== "done")).step).toBe("lobby");
  });

  it("your partner left: Go again still waits for them", async () => {
    const room = await finished();
    room.guest.ws.close(1000, "left");
    await room.host.next("peer-left");
    room.host.send(goAgain());
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });
});

describe("#25 P4: back in the lobby", () => {
  it("the activity, colours and names as they were; the round's card and photos gone; nobody Ready", async () => {
    const room = await finished();
    const before = await roomBooth(room.code);
    room.host.send(backToLobby());
    room.guest.send(backToLobby());
    const b = await untilBoth(room, (b) => b.step === "lobby");
    expect(b.activity).toBe(before.activity);
    expect(b.colours).toEqual(before.colours);
    expect(b.names).toEqual(before.names);
    expect(b).toMatchObject({
      ready: { host: false, guest: false },
      pick: [],
      frame: "white",
      date: null,
    });
    expect(b.shoot.photos).toEqual([]);
    expect(b.shoot.run).toBeNull();
    expect(b.choice ?? null).toBeNull();
  });

  it("from the lobby, Ready again goes to the Photobooth's Layout as usual", async () => {
    const room = await finished();
    room.host.send(backToLobby());
    room.guest.send(backToLobby());
    await untilBoth(room, (b) => b.step === "lobby");
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-ready", ready: true, layout: "2-cut", activity: "photobooth" });
    }
    expect((await untilBoth(room, (b) => b.step !== "lobby")).step).toBe("layout");
  });

  it("attack: Back to lobby on Layout is refused (it doesn't count as a Ready either)", async () => {
    const room = await onLayout();
    for (const who of [room.host, room.guest]) who.send(backToLobby());
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "layout",
      ready: { host: false, guest: false },
    });
  });

  it("(review) a late Go again arriving on Layout (after you both moved on) isn't a Ready there", async () => {
    const room = await onLayout();
    for (const who of [room.host, room.guest]) who.send(goAgain());
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "layout",
      ready: { host: false, guest: false },
    });
  });

  it("attack: Back to lobby in the lobby is refused (it doesn't start the activity)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    for (const who of [room.host, room.guest]) {
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        activity: "photobooth",
        lobby: true,
      });
    }
    await settle();
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });

  it("attack: Back to lobby during the shoot is refused", async () => {
    const room = await onLayout();
    room.host.send(layoutReady());
    room.guest.send(layoutReady());
    await untilBoth(room, (b) => b.step === "shoot");
    for (const who of [room.host, room.guest]) {
      who.send({
        type: "set-ready",
        ready: true,
        layout: "2-cut",
        shoot: { timer: 3, oneByOne: true },
        lobby: true,
      });
    }
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "shoot",
      shoot: { screen: "get-ready" },
    });
  });
});

describe("#25 P9: a new person in your partner's seat isn't sent this round's photos", () => {
  it("someone takes the guest's seat after photos were taken: the room marks the seat as a new person", async () => {
    const room = await shot(await onLayout());
    room.guest.ws.close(1001, "gone");
    await room.host.next("peer-left");
    await joined(room.code, person(), { name: "Stranger" }); // no key: takes the guest seat over
    const b = await until(room.host, (b) => b.newPerson?.guest === true);
    expect(b.newPerson).toEqual({ host: false, guest: true });
  });

  it("(review) the host's seat too: someone new in it after photos are marked for the guest's browser", async () => {
    const room = await shot(await onLayout());
    room.host.ws.close(1001, "gone");
    await room.guest.next("peer-left");
    await joined(room.code, person(), { name: "Stranger" }); // no key: the host's seat is the free one
    const b = await until(room.guest, (b) => b.newPerson?.host === true);
    expect(b.newPerson).toEqual({ host: true, guest: false });
  });

  it("(review) mid-shoot: a takeover after the first photo counts marks the seat", async () => {
    const room = await onLayout();
    room.host.send(layoutReady());
    room.guest.send(layoutReady());
    await untilBoth(room, (b) => b.step === "shoot");
    const settings = { timer: 10, oneByOne: false } as const;
    room.host.send({ type: "set-shoot", ...settings });
    await untilBoth(room, (b) => !b.shoot.oneByOne);
    later(600);
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-ready", ready: true, layout: "2-cut", shoot: settings });
    }
    await untilBoth(room, (b) => b.shoot.run !== null);
    later(12_000); // (the first photo, and its 1 s)
    room.guest.ws.close(1001, "gone");
    await room.host.next("peer-left");
    await joined(room.code, person(), { name: "Stranger" });
    const b = await until(room.host, (b) => b.newPerson?.guest === true);
    expect(b.step).toBe("shoot");
    expect(b.shoot.photos.length).toBeGreaterThan(0);
  });

  it("your partner back with their own key is not a new person", async () => {
    const room = await shot(await onLayout());
    room.guest.ws.close(1001, "blip");
    await room.host.next("peer-left");
    await joined(room.code, person(), { seatKey: room.guestKey });
    await room.host.next("peer-joined");
    await settle();
    expect((await roomBooth(room.code)).newPerson ?? { host: false, guest: false }).toEqual({
      host: false,
      guest: false,
    });
  });

  it("boundary: a takeover before any photo (in the lobby) marks nothing: there's nothing of this round", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.ws.close(1001, "gone");
    await room.host.next("peer-left");
    await joined(room.code, person(), { name: "Stranger" });
    await room.host.next("peer-joined");
    await settle();
    expect((await roomBooth(room.code)).newPerson?.guest ?? false).toBe(false);
  });

  it("a new round (Go again) is a new start: the mark is cleared", async () => {
    const room = await finished();
    room.guest.ws.close(1001, "gone");
    await room.host.next("peer-left");
    const stranger = await joined(room.code, person(), { name: "Stranger" });
    await until(room.host, (b) => b.newPerson?.guest === true);
    const pair = { ...room, guest: stranger };
    later(600);
    room.host.send(goAgain());
    stranger.send(goAgain());
    const b = await until(pair.host, (b) => b.step === "layout");
    expect(b.newPerson).toEqual({ host: false, guest: false });
  });
});

describe("#25 P10: cheap", () => {
  it("Back to lobby writes nothing to storage and sets no alarms", async () => {
    const room = await finished();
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
    room.host.send(backToLobby());
    room.guest.send(backToLobby());
    await untilBoth(room, (b) => b.step === "lobby");
    expect(writes).toEqual([]);
  });
});

describe("#30 P32: back in the lobby, your local times are still there", () => {
  it("both set a time on Layout; after Back to lobby the room still has both", async () => {
    const room = await onLayout();
    room.host.send({ type: "set-time", offset: 540 });
    room.guest.send({ type: "set-time", offset: -300 });
    await untilBoth(room, (b) => b.times.host === 540 && b.times.guest === -300);
    await finished(room);
    room.host.send(backToLobby());
    room.guest.send(backToLobby());
    const b = await untilBoth(room, (b) => b.step === "lobby");
    expect(b.times).toEqual({ host: 540, guest: -300 });
  });
});

describe("#42 P13: Back to lobby alone waits for a partner whose connection dropped", () => {
  async function dropped() {
    const room = await finished();
    room.guest.ws.close(1001, "wifi"); // no Leave: their Wi-Fi blipped
    await room.host.next("peer-left");
    return room;
  }

  it("right away: nothing moves (their photos aren't wiped during a blip)", async () => {
    const room = await dropped();
    room.host.send(backToLobby());
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });

  it("boundary: still on Done at 29 s; in the lobby once they've been gone 30 s", async () => {
    const room = await dropped();
    room.host.send(backToLobby());
    await settle();
    later(29_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect((await roomBooth(room.code)).step).toBe("done");
    later(1_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect((await until(room.host, (b) => b.step !== "done")).step).toBe("lobby");
  });

  it("pressed after the 30 s: works at once", async () => {
    const room = await dropped();
    later(31_000);
    room.host.send(backToLobby());
    expect((await until(room.host, (b) => b.step !== "done")).step).toBe("lobby");
  });

  it("they come back within 30 s: it needs them again (both of you, as usual)", async () => {
    const room = await dropped();
    room.host.send(backToLobby());
    later(10_000);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    later(25_000);
    await runDurableObjectAlarm(roomStub(room.code));
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });

  const alarmAt = (code: string) =>
    runInDurableObject(roomStub(code), (_i, state) => state.storage.getAlarm());

  it("the room sets its alarm for the 30 s (review: the test above passed without it)", async () => {
    const room = await dropped();
    const droppedAt = now;
    room.host.send(backToLobby());
    await settle();
    expect(await alarmAt(room.code)).toBe(droppedAt + 30_000);
  });

  it("review: alone on Done and never pressing Back to lobby, the alarm isn't set in the past again and again", async () => {
    const room = await dropped();
    later(31_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect(await alarmAt(room.code)).toBeGreaterThan(now + 60_000);
  });

  it("review: a reload (a new connection to your seat) still waits for the 30 s", async () => {
    const room = await dropped();
    const again = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    await again.next("welcome");
    again.send(backToLobby());
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });

  it("once they're back, the room forgets they dropped (a stale time can't linger)", async () => {
    const room = await dropped();
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    await settle();
    const drops = await runInDurableObject(roomStub(room.code), async (_i, state) =>
      state
        .getWebSockets()
        .filter((w) => w.readyState === WebSocket.OPEN)
        .map((w) => (w.deserializeAttachment() as { partnerDroppedAt?: number }).partnerDroppedAt),
    );
    expect(drops.filter((d) => d !== undefined)).toEqual([]);
  });

  it("taken back before the 30 s: nothing happens at 30 s", async () => {
    const room = await dropped();
    room.host.send(backToLobby());
    await settle();
    room.host.send(backToLobby(false));
    await settle();
    later(31_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect((await roomBooth(room.code)).step).toBe("done");
  });
});
