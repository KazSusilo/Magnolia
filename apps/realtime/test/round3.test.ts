import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  joined,
  mockTurnstile,
  newRoomWithKey,
  person,
  roomWithHost,
  type PairRoom,
} from "./helpers";

/**
 * #30 round 3: Layout and Style picked like the lobby (P33, P38), and who placed each photo on Pick (P35), with the
 * room as the referee (tests written from docs/specs/30-ui-revamp.md before the code). The clock is faked.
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
async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const m = await who.next("booth");
    if (ok(m.booth)) return m.booth;
  }
}
const layout = (l: string) => ({ type: "set-layout", layout: l });
const select = (l: string, r = true) => ({ type: "set-ready", ready: r, layout: l });

describe("#30 P33: each of you picks a layout", () => {
  it("your pick is yours; the room's layout changes only once you agree", async () => {
    const room = await roomWithHost({ guest: true }); // (on Layout)
    room.host.send(layout("grid"));
    const b = await until(room.guest, (b) => b.layouts.host === "grid");
    expect(b.layouts.guest).toBe("4-cut");
    expect(b.layout).toBe("4-cut");
    room.guest.send(layout("grid"));
    expect((await until(room.host, (b) => b.layouts.guest === "grid")).layout).toBe("grid");
  });

  it("Select counts only for your own pick, and only when you both picked the same", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send(layout("grid"));
    await until(room.guest, (b) => b.layouts.host === "grid");
    later(1000);
    room.host.send(select("grid"));
    room.guest.send(select("4-cut"));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "layout",
      ready: { host: false, guest: false },
    });
    room.guest.send(layout("grid"));
    await until(room.host, (b) => b.layouts.guest === "grid");
    room.host.send(select("grid"));
    room.guest.send(select("grid"));
    expect((await until(room.host, (b) => b.step === "shoot")).layout).toBe("grid");
  });

  it("changing your pick clears your own Select only (changed by #32 P12)", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send(select("4-cut"));
    await until(room.guest, (b) => b.ready.host);
    room.guest.send(layout("polaroid"));
    expect((await until(room.host, (b) => b.layouts.guest === "polaroid")).ready).toEqual({
      host: true,
      guest: false,
    });
  });

  it("someone arriving on Layout starts on their partner's pick", async () => {
    const hostPerson = person();
    const { code, hostKey } = await newRoomWithKey(hostPerson);
    const host = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    await host.next("welcome");
    const first = await joined(code, person(), { name: "Sam" });
    await first.next("welcome");
    for (const w of [host, first])
      w.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "photobooth" });
    await until(host, (b) => b.step === "layout");
    host.send(layout("grid"));
    await until(host, (b) => b.layouts.host === "grid");
    first.send({ type: "leave" });
    await first.waitForClose();
    const next = await joined(code, person(), { name: "Kim" });
    expect((await next.next("welcome")).booth.layouts.guest).toBe("grid");
  });

  it("cost: at most one change per 250 ms each", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send(layout("grid"));
    await until(room.host, (b) => b.layouts.host === "grid");
    later(100);
    room.host.send(layout("polaroid"));
    await settle();
    expect((await roomBooth(room.code)).layouts.host).toBe("grid");
    later(250);
    room.host.send(layout("polaroid"));
    await until(room.host, (b) => b.layouts.host === "polaroid");
  });
});

/** Both on Layout with a 2 cut, through a Timed shoot (4 photos), onto Pick. */
async function onPick() {
  const room = await roomWithHost({ guest: true });
  for (const w of [room.host, room.guest]) w.send(layout("2-cut"));
  await until(room.host, (b) => b.layout === "2-cut");
  later(1000);
  for (const w of [room.host, room.guest]) w.send(select("2-cut"));
  await until(room.host, (b) => b.step === "shoot");
  const settings = { timer: 10, oneByOne: false } as const;
  room.host.send({ type: "set-shoot", ...settings });
  await until(room.host, (b) => !b.shoot.oneByOne);
  later(600);
  for (const w of [room.host, room.guest])
    w.send({ type: "set-ready", ready: true, layout: "2-cut", shoot: settings });
  const started = await until(room.host, (b) => b.shoot.run !== null);
  // (The room works out that the shoot's over, and that you're on Pick, when the next message arrives.)
  later(started.shoot.run!.count * 10_000 + 1_000);
  return room;
}

describe("#30 P35: who placed each photo", () => {
  it("each slot remembers who put its photo there; moving keeps it; taking it off clears it", async () => {
    const room = await onPick();
    room.host.send({ type: "set-pick", slot: 0, photo: 2, was: null });
    await until(room.guest, (b) => b.pick[0] === 2);
    room.guest.send({ type: "set-pick", slot: 1, photo: 0, was: null });
    let b = await until(room.host, (b) => b.pick[1] === 0);
    expect(b.pickBy).toEqual(["host", "guest"]);
    // The host moves photo 2 onto slot 1 (a swap): each photo keeps who placed it.
    room.host.send({ type: "set-pick", slot: 1, photo: 2, was: 0 });
    b = await until(room.guest, (b) => b.pick[1] === 2);
    expect(b.pick).toEqual([0, 2]);
    expect(b.pickBy).toEqual(["guest", "host"]);
    // Sam moves Alex's photo 2 back to slot 0: it stays Alex's (the placer, not the mover).
    room.guest.send({ type: "set-pick", slot: 0, photo: 2, was: 0 });
    b = await until(room.host, (b) => b.pick[0] === 2);
    expect(b.pickBy).toEqual(["host", "guest"]);
    room.guest.send({ type: "set-pick", slot: 1, photo: null, was: 0 });
    b = await until(room.host, (b) => b.pick[1] === null);
    expect(b.pickBy).toEqual(["host", null]);
    room.guest.send({ type: "set-pick", slot: 0, photo: null, was: 2 });
    b = await until(room.host, (b) => b.pick[0] === null);
    expect(b.pickBy).toEqual([null, null]);
  });
});

describe("#30 P38: each of you picks a style", () => {
  async function onStyle() {
    const room = await onPick();
    room.host.send({ type: "set-pick", slot: 0, photo: 0, was: null });
    room.host.send({ type: "set-pick", slot: 1, photo: 1, was: null });
    await until(room.guest, (b) => b.pick[1] === 1);
    for (const w of [room.host, room.guest])
      w.send({ type: "set-ready", ready: true, layout: "2-cut", pick: [0, 1] });
    await until(room.host, (b) => b.step === "style");
    return room;
  }
  const frame = (f: string) => ({ type: "set-frame", frame: f });
  const done = (f: string) => ({ type: "set-ready", ready: true, layout: "2-cut", frame: f });

  it("your pick is yours; the card's style changes only once you agree", async () => {
    const room = await onStyle();
    room.host.send(frame("black"));
    const b = await until(room.guest, (b) => b.frames.host === "black");
    expect(b.frames.guest).toBe("white");
    expect(b.frame).toBe("white");
    later(1000);
    room.guest.send(frame("black"));
    expect((await until(room.host, (b) => b.frames.guest === "black")).frame).toBe("black");
  });

  it("Done counts only for your own pick, and only when you agree", async () => {
    const room = await onStyle();
    room.host.send(frame("pink"));
    await until(room.guest, (b) => b.frames.host === "pink");
    later(1000);
    room.host.send(done("pink"));
    room.guest.send(done("white"));
    await settle();
    expect((await roomBooth(room.code)).step).toBe("style");
    room.guest.send(frame("pink"));
    await until(room.host, (b) => b.frames.guest === "pink");
    room.host.send(done("pink"));
    room.guest.send(done("pink"));
    expect((await until(room.host, (b) => b.step === "done")).frame).toBe("pink");
  });
});
