import { activityRules } from "@magnolia/shared";
import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #32 (tests written from docs/specs/32-polish.md before the code): picking while you differ, with the room as the
 * referee (P12, P16, P29), and no going back from the shoot (P18). The clock is faked.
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

/** On Layout, the host on Grid and the guest still on Classic (4-cut). */
async function differOnLayout() {
  const room = await roomWithHost({ guest: true });
  room.host.send(layout("grid"));
  await until(room.guest, (b) => b.layouts.host === "grid");
  later(1000);
  return room;
}

describe("#32 P12/P16: Layout, Select while you differ", () => {
  it("you can Select your own pick while you differ (it counts, nobody moves on)", async () => {
    const room = await differOnLayout();
    room.host.send(select("grid"));
    const b = await until(room.guest, (b) => b.ready.host);
    expect(b).toMatchObject({ step: "layout", ready: { host: true, guest: false }, clash: false });
  });

  it("both selected different ones: both cleared, and the clash is shown to both", async () => {
    const room = await differOnLayout();
    room.host.send(select("grid"));
    await until(room.guest, (b) => b.ready.host);
    room.guest.send(select("4-cut"));
    const b = await until(room.host, (b) => b.clash);
    expect(b).toMatchObject({ step: "layout", ready: { host: false, guest: false }, clash: true });
    expect((await roomBooth(room.code)).clash).toBe(true);
  });

  it("attack/race: both select different ones at the same instant: still a clash, never a move on", async () => {
    const room = await differOnLayout();
    room.host.send(select("grid"));
    room.guest.send(select("4-cut"));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "layout",
      ready: { host: false, guest: false },
      clash: true,
    });
  });

  it("the clash clears when either of you picks or selects again", async () => {
    const room = await differOnLayout();
    room.host.send(select("grid"));
    room.guest.send(select("4-cut"));
    await until(room.host, (b) => b.clash);
    later(1000);
    room.guest.send(select("4-cut"));
    expect((await until(room.host, (b) => b.ready.guest)).clash).toBe(false);
    room.host.send(select("grid"));
    await until(room.host, (b) => b.clash);
    later(1000);
    room.guest.send(layout("polaroid"));
    expect((await until(room.host, (b) => b.layouts.guest === "polaroid")).clash).toBe(false);
  });

  it("changing your pick clears your Select only: your partner's stays", async () => {
    const room = await differOnLayout();
    room.guest.send(select("4-cut"));
    await until(room.host, (b) => b.ready.guest);
    room.host.send(select("grid", true));
    // (That's a clash; start again with just the guest selected.)
    await until(room.host, (b) => b.clash);
    later(1000);
    room.guest.send(select("4-cut"));
    await until(room.host, (b) => b.ready.guest);
    room.host.send(layout("polaroid"));
    const b = await until(room.guest, (b) => b.layouts.host === "polaroid");
    expect(b.ready).toEqual({ host: false, guest: true });
  });

  it("go to your partner's selected pick and Select it: you move on together", async () => {
    const room = await differOnLayout();
    room.guest.send(select("4-cut"));
    await until(room.host, (b) => b.ready.guest);
    room.host.send(layout("4-cut"));
    const b = await until(room.host, (b) => b.layouts.host === "4-cut");
    expect(b.ready.guest).toBe(true); // (still selected)
    room.host.send(select("4-cut"));
    expect((await until(room.host, (b) => b.step === "shoot")).layout).toBe("4-cut");
  });

  it("negative: a Select for a pick that isn't yours doesn't count", async () => {
    const room = await differOnLayout();
    room.host.send(select("4-cut")); // (the host's pick is Grid)
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });
});

describe("#32 P29: Style, Select while you differ", () => {
  async function onStyle() {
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
    later(started.shoot.run!.count * 10_000 + 1_000);
    room.host.send({ type: "set-pick", slot: 0, photo: 0, was: null });
    room.host.send({ type: "set-pick", slot: 1, photo: 1, was: null });
    await until(room.guest, (b) => b.pick[1] === 1);
    for (const w of [room.host, room.guest])
      w.send({ type: "set-ready", ready: true, layout: "2-cut", pick: [0, 1] });
    await until(room.host, (b) => b.step === "style");
    return room;
  }
  const frame = (f: string) => ({ type: "set-frame", frame: f });
  const pick = (f: string) => ({ type: "set-ready", ready: true, layout: "2-cut", frame: f });

  it("Select on different styles: counts for one; both → both cleared with the clash; the same → Done", async () => {
    const room = await onStyle();
    room.host.send(frame("pink"));
    await until(room.guest, (b) => b.frames.host === "pink");
    later(1000);
    room.host.send(pick("pink"));
    expect((await until(room.guest, (b) => b.ready.host)).step).toBe("style");
    room.guest.send(pick("white"));
    expect(await until(room.host, (b) => b.clash)).toMatchObject({
      step: "style",
      ready: { host: false, guest: false },
    });
    later(1000);
    room.guest.send(frame("pink"));
    await until(room.host, (b) => b.frames.guest === "pink");
    for (const w of [room.host, room.guest]) w.send(pick("pink"));
    expect(await until(room.host, (b) => b.step === "done")).toMatchObject({
      frame: "pink",
      clash: false,
    });
  });
});

describe("#32 P12: the lobby, Select while you differ (with a second activity available)", () => {
  it("both Ready on different activities: both cleared with the clash; never into an activity", async () => {
    vi.spyOn(activityRules, "availableIds").mockReturnValue(["photobooth", "draw"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    const lobby = await roomBooth(room.code);
    expect(lobby.step).toBe("lobby");
    room.host.send({ type: "set-activity", activity: "draw" });
    await until(room.guest, (b) => b.picks.host === "draw");
    later(1000);
    room.host.send({ type: "set-ready", ready: true, layout: lobby.layout, activity: "draw" });
    await until(room.guest, (b) => b.ready.host);
    room.guest.send({
      type: "set-ready",
      ready: true,
      layout: lobby.layout,
      activity: "photobooth",
    });
    expect(await until(room.host, (b) => b.clash)).toMatchObject({
      step: "lobby",
      ready: { host: false, guest: false },
    });
  });
});

describe("#32 P18: no going back from the shoot", () => {
  it("attack: a step back on Get ready, before any photo, is refused", async () => {
    const room = await roomWithHost({ guest: true });
    later(1000);
    for (const w of [room.host, room.guest]) w.send(select("4-cut"));
    await until(room.host, (b) => b.step === "shoot");
    later(1000);
    room.host.send({ type: "step-back" });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("shoot");
  });
});

describe("#32 review: the clash never outlives its reason", () => {
  async function clashInLobby() {
    vi.spyOn(activityRules, "availableIds").mockReturnValue(["photobooth", "draw", "word-chain"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    const lobby = await roomBooth(room.code);
    room.host.send({ type: "set-activity", activity: "draw" });
    await until(room.guest, (b) => b.picks.host === "draw");
    later(1000);
    room.host.send({ type: "set-ready", ready: true, layout: lobby.layout, activity: "draw" });
    room.guest.send({
      type: "set-ready",
      ready: true,
      layout: lobby.layout,
      activity: "photobooth",
    });
    await until(room.host, (b) => b.clash);
    later(1000);
    return room;
  }

  it("Random lands you both on the same one: the clash clears", async () => {
    const room = await clashInLobby();
    room.guest.send({ type: "roll" });
    const b = await until(room.host, (b) => b.roll !== null);
    expect(b.picks.host).toBe(b.picks.guest);
    expect(b.clash).toBe(false);
  });

  it("your partner leaves: the clash clears", async () => {
    const room = await clashInLobby();
    room.guest.send({ type: "leave" });
    await room.guest.waitForClose();
    await settle();
    expect((await roomBooth(room.code)).clash).toBe(false);
  });
});

describe("#32 P42: Done, Lobby vs Again is a clash too", () => {
  async function onDone() {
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
    later(started.shoot.run!.count * 10_000 + 1_000);
    room.host.send({ type: "set-pick", slot: 0, photo: 0, was: null });
    room.host.send({ type: "set-pick", slot: 1, photo: 1, was: null });
    await until(room.guest, (b) => b.pick[1] === 1);
    for (const w of [room.host, room.guest])
      w.send({ type: "set-ready", ready: true, layout: "2-cut", pick: [0, 1] });
    await until(room.host, (b) => b.step === "style");
    for (const w of [room.host, room.guest])
      w.send({ type: "set-ready", ready: true, layout: "2-cut", frame: "white" });
    await until(room.host, (b) => b.step === "done");
    later(1000);
    return room;
  }
  const choose = (which: "lobby" | "again") => ({
    type: "set-ready",
    ready: true,
    layout: "2-cut",
    [which]: true,
  });

  it("one chose Lobby, the other presses Again: both cleared, the clash shown; never a new round", async () => {
    const room = await onDone();
    room.host.send(choose("lobby"));
    await until(room.guest, (b) => b.ready.host && b.choice === "lobby");
    room.guest.send(choose("again"));
    const b = await until(room.host, (b) => b.clash);
    expect(b).toMatchObject({
      step: "done",
      ready: { host: false, guest: false },
      choice: null,
      clash: true,
    });
  });

  it("then you both choose the same one: on you go, and the clash is gone", async () => {
    const room = await onDone();
    room.host.send(choose("lobby"));
    await until(room.guest, (b) => b.ready.host);
    room.guest.send(choose("again"));
    await until(room.host, (b) => b.clash);
    room.host.send(choose("again"));
    expect((await until(room.guest, (b) => b.ready.host)).clash).toBe(false);
    room.guest.send(choose("again"));
    expect(await until(room.host, (b) => b.step === "layout")).toMatchObject({ clash: false });
  });

  it("negative: changing your own choice before your partner has chosen isn't a clash", async () => {
    const room = await onDone();
    room.host.send(choose("lobby"));
    await until(room.guest, (b) => b.ready.host);
    room.host.send(choose("again"));
    const b = await until(room.guest, (b) => b.choice === "again");
    expect(b).toMatchObject({ ready: { host: true, guest: false }, clash: false });
  });
});
