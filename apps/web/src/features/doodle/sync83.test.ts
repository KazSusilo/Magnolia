import { encodeDoodleMessage, type DoodleMessage, type Paper } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pump, tap, tapKey, texts, world, BLUE } from "@/test/doodleSyncWorld";

/**
 * #83 P21–P23, P28 in the sync (docs/specs/83-doodle-live.md): the four request messages over Doodle's channel,
 * between two real DoodleSyncs; both pages identical after every race, in both orders; a modified host's unagreed
 * clear or paper refused and counted; 1 ask a second (3 cut off); everything dropped when the channel drops; Clear and
 * Paper only while your partner is connected; the counts for `doodle_done`. (Tests written before the code.)
 */

const T0 = new Date("2026-12-23T12:00:00Z").getTime();
const PAGE = 7;
const NIGHT: Paper = { tone: "night", pattern: "blank" };
const NIGHT_GRID: Paper = { tone: "night", pattern: "grid" };
const WHITE: Paper = { tone: "white", pattern: "blank" };

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

async function joined() {
  const w = world();
  w.open();
  await pump();
  return w;
}
type W = Awaited<ReturnType<typeof joined>>;

/** Both pages, as each engine would draw them, and the paper. */
async function same(w: W) {
  const [h, g] = [await w.host.engine.drawn(), await w.guest.engine.drawn()];
  expect(g).toEqual(h);
  expect(w.guest.sync.getView().paper).toEqual(w.host.sync.getView().paper);
  return h;
}

describe("#83 P21, P22: Clear over the channel", () => {
  it("P21: asked, the asker sees its own waiting, the partner theirs; P22: agreed, empty on both", async () => {
    const w = await joined();
    tap(w.host, 0.1);
    tap(w.guest, 0.2);
    await pump();
    expect(await same(w)).toHaveLength(2);
    expect(w.guest.sync.request({ k: "clear" })).toBe("ok");
    await pump();
    expect(w.guest.sync.getView().requests.clear).toEqual({ mine: true, theirs: false });
    expect(w.host.sync.getView().requests.clear).toEqual({ mine: false, theirs: true });
    w.host.sync.agree("clear");
    await pump();
    expect(await same(w)).toEqual([]);
    expect(w.guest.sync.getView().requests.clear).toEqual({ mine: false, theirs: false });
    // The toast's cue, on both screens.
    expect(w.host.sync.getView().agreed).toMatchObject({ k: "clear" });
    expect(w.guest.sync.getView().agreed).toMatchObject({ k: "clear" });
    // Both undo lists start again.
    expect(w.host.sync.getView().canUndo).toBe(false);
    expect(w.guest.sync.getView().canUndo).toBe(false);
    // Drawing after it lands on the empty page.
    tap(w.guest, 0.3);
    await pump();
    expect(await same(w)).toEqual([tapKey("guest", 0.3)]);
  });

  it("P22: a page that came as a whole picture (a catch-up) is emptied too", async () => {
    const w = await joined();
    for (let i = 1; i <= 3; i++) tap(w.host, i / 10);
    await pump();
    w.close();
    await pump();
    w.reload("guest");
    await pump();
    w.open();
    await pump(2000);
    expect(await same(w)).toHaveLength(3);
    w.host.sync.request({ k: "clear" });
    await pump();
    w.guest.sync.agree("clear");
    await pump();
    expect(await same(w)).toEqual([]);
  });

  it("P22: a stroke you're drawing when the clear is agreed carries on, and lands after it on both", async () => {
    const w = await joined();
    tap(w.host, 0.1);
    await pump();
    w.guest.sync.startStroke("brush", BLUE, 18, [0.5, 0.5]);
    w.guest.sync.addPoint([0.6, 0.5]);
    w.host.sync.request({ k: "clear" });
    await pump();
    w.guest.sync.agree("clear");
    await pump();
    expect(w.guest.sync.getView().live).toHaveLength(1);
    w.guest.sync.endStroke();
    await pump();
    const page = await same(w);
    expect(page).toHaveLength(1);
    expect(page[0]).toMatch(/^guest:/);
  });

  it("P21: Not now drops it on both screens; nothing changes", async () => {
    const w = await joined();
    tap(w.host, 0.1);
    await pump();
    w.host.sync.request({ k: "clear" });
    await pump();
    w.guest.sync.notNow("clear");
    await pump();
    expect(w.host.sync.getView().requests.clear).toEqual({ mine: false, theirs: false });
    expect(w.guest.sync.getView().requests.clear).toEqual({ mine: false, theirs: false });
    expect(await same(w)).toHaveLength(1);
    expect(w.host.sync.getView().agreed).toBeNull();
  });
});

describe("#83 P21, P23: Paper over the channel", () => {
  it("P23: agreed, the paper changes on both, with the toast's cue naming it", async () => {
    const w = await joined();
    w.guest.sync.request({ k: "paper", paper: NIGHT_GRID });
    await pump();
    expect(w.host.sync.getView().requests.paper).toEqual({ mine: null, theirs: NIGHT_GRID });
    expect(w.guest.sync.getView().requests.paper).toEqual({ mine: NIGHT_GRID, theirs: null });
    w.host.sync.agree("paper");
    await pump();
    expect(w.host.sync.getView().paper).toEqual(NIGHT_GRID);
    expect(w.guest.sync.getView().agreed).toMatchObject({ k: "paper", paper: NIGHT_GRID });
    await same(w);
  });

  it("P21: picking the paper you already have takes your request back (on both)", async () => {
    const w = await joined();
    w.guest.sync.request({ k: "paper", paper: NIGHT });
    await pump();
    w.guest.sync.request({ k: "paper", paper: WHITE });
    await pump();
    expect(w.guest.sync.getView().requests.paper.mine).toBeNull();
    expect(w.host.sync.getView().requests.paper.theirs).toBeNull();
  });
});

describe("#83 P21: every race leaves both pages identical, in both orders", () => {
  /** Holds what each side sends, then lets one side's through first. */
  async function race(w: W, a: () => void, b: () => void, first: "host" | "guest") {
    w.host.ch!.held = true;
    w.guest.ch!.held = true;
    a();
    b();
    await pump(0);
    w[first].ch!.release();
    await pump();
    w[first === "host" ? "guest" : "host"].ch!.release();
    w.host.ch!.held = false;
    w.guest.ch!.held = false;
    await pump();
    await pump(1500);
  }

  for (const first of ["host", "guest"] as const) {
    it(`both press Clear at once (${first}'s arrives first): cleared once, both empty`, async () => {
      const w = await joined();
      tap(w.host, 0.1);
      await pump();
      await race(
        w,
        () => w.host.sync.request({ k: "clear" }),
        () => w.guest.sync.request({ k: "clear" }),
        first,
      );
      expect(await same(w)).toEqual([]);
      expect(w.host.sync.stats().clears).toBe(1);
      expect(w.guest.sync.stats().clears).toBe(1);
    });

    it(`the guest's Cancel against the host's Agree (${first}'s first): the same on both`, async () => {
      const w = await joined();
      tap(w.host, 0.1);
      await pump();
      w.guest.sync.request({ k: "clear" });
      await pump();
      await race(
        w,
        () => w.host.sync.agree("clear"),
        () => w.guest.sync.cancel("clear"),
        first,
      );
      await same(w);
      expect(w.guest.sync.getView().requests.clear).toEqual({ mine: false, theirs: false });
      expect(w.host.sync.getView().requests.clear).toEqual({ mine: false, theirs: false });
    });

    it(`a newer paper crossing an Agree for the older one (${first}'s first): the same on both`, async () => {
      const w = await joined();
      w.guest.sync.request({ k: "paper", paper: NIGHT });
      await pump(1100);
      await race(
        w,
        () => w.host.sync.agree("paper"),
        () => w.guest.sync.request({ k: "paper", paper: NIGHT_GRID }),
        first,
      );
      await same(w);
      expect(w.host.sync.getView().paper).toEqual(NIGHT);
      expect(w.host.sync.getView().requests.paper.theirs).toEqual(NIGHT_GRID);
    });

    it(`both ask for different papers at once (${first}'s first): nothing changes, the same on both`, async () => {
      const w = await joined();
      await race(
        w,
        () => w.host.sync.request({ k: "paper", paper: NIGHT }),
        () => w.guest.sync.request({ k: "paper", paper: NIGHT_GRID }),
        first,
      );
      await same(w);
      expect(w.host.sync.getView().paper).toEqual(WHITE);
    });
  }
});

describe("#83 P21: a modified host, and spam", () => {
  it("attack: the host's browser numbers a clear nobody agreed to: refused and counted on the guest; nothing changes", async () => {
    const w = await joined();
    tap(w.host, 0.1);
    await pump();
    const ch = w.host.ch!;
    for (let i = 0; i < 3; i++)
      ch.send(
        encodeDoodleMessage({
          t: "act",
          p: PAGE,
          id: 90_000 + i,
          by: "host",
          seq: 2 + i,
          a:
            i === 1
              ? { k: "paper", paper: NIGHT, req: { by: "host", id: 1 } }
              : { k: "clear", req: { by: "guest", id: 5 } },
        }),
      );
    await pump();
    expect(await w.guest.engine.drawn()).toEqual([tapKey("host", 0.1)]);
    expect(w.guest.sync.getView().paper).toEqual(WHITE);
    expect(w.guest.sync.getView().agreed).toBeNull();
  });

  it("attack: answers for no waiting request are ignored and counted (a flood of them cuts off)", async () => {
    const w = await joined();
    for (let i = 0; i < 60; i++)
      w.host.ch!.send(encodeDoodleMessage({ t: "no", p: PAGE, id: 1 + i }));
    await pump(0);
    expect(w.guest.sync.getView().cutOff).toBe(true);
  });

  it("P12: 1 ask a second: a second within the second does nothing on your screen, nor is it sent", async () => {
    const w = await joined();
    expect(w.guest.sync.request({ k: "paper", paper: NIGHT })).toBe("ok");
    expect(w.guest.sync.request({ k: "paper", paper: NIGHT_GRID })).toBe("busy");
    expect(w.guest.sync.getView().requests.paper.mine).toEqual(NIGHT);
    await pump(1000);
    expect(w.guest.sync.request({ k: "paper", paper: NIGHT_GRID })).toBe("ok");
    // (It leaves 1.25 s after the first: asks go at least that far apart, review M1.)
    await pump(100);
    expect(texts(w.guest.ch).filter((m: DoodleMessage) => m.t === "ask")).toHaveLength(1);
    await pump(200);
    expect(texts(w.guest.ch).filter((m: DoodleMessage) => m.t === "ask")).toHaveLength(2);
    // An Agree, Not now or Cancel is never held back.
    w.guest.sync.cancel("paper");
    await pump(0);
    expect(texts(w.guest.ch).filter((m: DoodleMessage) => m.t === "cancel")).toHaveLength(1);
  });

  it("P12: a partner's 2nd ask in a second is ignored; 3 cuts off", async () => {
    const w = await joined();
    const ask = (id: number, paper: Paper) =>
      w.host.ch!.send(encodeDoodleMessage({ t: "ask", p: PAGE, id, what: { k: "paper", paper } }));
    ask(10, NIGHT);
    ask(11, NIGHT_GRID);
    await pump(0);
    expect(w.guest.sync.getView().requests.paper.theirs).toEqual(NIGHT);
    expect(w.guest.sync.getView().cutOff).toBe(false);
    ask(12, WHITE);
    await pump(0);
    expect(w.guest.sync.getView().cutOff).toBe(true);
  });
});

describe("#83 P12: honest asks behind a busy channel (review M1)", () => {
  it("asks 1.1 s apart, queued behind 60 strokes: none dropped, never cut off; the newest of each shows", async () => {
    const w = await joined();
    // (Past the catch-up: 60 strokes go at most 20 a second, so the guest's outbox holds them about 3 s.)
    for (let i = 0; i < 60; i++) tap(w.guest, 0.1 + i / 100);
    await pump(0);
    expect(w.guest.sync.request({ k: "paper", paper: NIGHT })).toBe("ok");
    await pump(1100);
    expect(w.guest.sync.request({ k: "paper", paper: NIGHT_GRID })).toBe("ok");
    await pump(1100);
    expect(w.guest.sync.request({ k: "clear" })).toBe("ok");
    for (let i = 0; i < 10; i++) await pump(1000);
    expect(w.host.sync.getView().cutOff).toBe(false);
    expect(w.host.sync.getView().requests.paper.theirs).toEqual(NIGHT_GRID);
    expect(w.host.sync.getView().requests.clear.theirs).toBe(true);
    expect(await same(w)).toHaveLength(60);
  });
});

describe("#83 P21: dropped when it waits for nothing; only with your partner here", () => {
  it("P21: the channel drops: every request goes on both, no message; Clear and Paper wait for the partner", async () => {
    const w = await joined();
    expect(w.host.sync.getView().requests.ready).toBe(true);
    w.host.sync.request({ k: "clear" });
    w.guest.sync.request({ k: "paper", paper: NIGHT });
    await pump();
    const sent = w.host.ch!.sent.length;
    w.close();
    await pump();
    for (const s of [w.host, w.guest]) {
      expect(s.sync.getView().requests).toEqual({
        clear: { mine: false, theirs: false },
        paper: { mine: null, theirs: null },
        ready: false,
      });
      expect(s.sync.request({ k: "clear" })).toBe("off");
    }
    expect(w.host.ch!.sent.length).toBe(sent);
    // Back: nothing comes back of them.
    w.open();
    await pump(1500);
    expect(w.host.sync.getView().requests.clear).toEqual({ mine: false, theirs: false });
    expect(w.host.sync.getView().requests.ready).toBe(true);
  });

  it("P10: a reconnect after a clear the guest missed: one whole page, both the same (never a refused clear)", async () => {
    const w = await joined();
    tap(w.host, 0.1);
    tap(w.guest, 0.2);
    await pump();
    w.guest.sync.request({ k: "clear" });
    await pump();
    w.guest.ch!.other!.held = true; // what the host sends now never arrives
    w.host.ch!.held = true;
    w.host.sync.agree("clear");
    tap(w.host, 0.3);
    await pump();
    w.close();
    await pump();
    w.open();
    await pump(3000);
    expect(await same(w)).toEqual([tapKey("host", 0.3)]);
  });
});

describe("#83 P28: the counts for doodle_done", () => {
  it("P28: actions and pictures by who made them, clears and the paper; the same on both", async () => {
    const w = await joined();
    tap(w.host, 0.1);
    tap(w.guest, 0.2);
    tap(w.guest, 0.3);
    await pump();
    w.guest.sync.undo(); // an undo isn't an action; the undone one stays counted
    await pump();
    w.host.sync.request({ k: "clear" });
    await pump();
    w.guest.sync.agree("clear");
    await pump(1100);
    w.guest.sync.request({ k: "paper", paper: NIGHT });
    await pump();
    w.host.sync.agree("paper");
    await pump();
    const want = {
      actions: { host: 1, guest: 2 },
      pictures: { host: 0, guest: 0 },
      clears: 1,
      paper: NIGHT,
    };
    expect(w.host.sync.stats()).toEqual(want);
    expect(w.guest.sync.stats()).toEqual(want);
  });
});
