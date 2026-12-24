import { DEFAULT_BOOTH, LIMITS } from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSocket } from "@/test/fakeSocket";
import { PING_INTERVAL_MS, RoomConnection, type ConnectionDeps } from "./connection";

/**
 * #84 P2: a quick change the room refused was lost. The room takes your pick, your layout, your style and your colour
 * at most one per 250 ms each, measured when each arrives; the website spaced them by when it queued them, and a
 * refusal (or, for the layout and style, a silent drop) left the room on your older choice for good: lobby67:95 (Sam's
 * last pick never landed) and polishR5:186 (Noah's last colour went back to an older one) on CI. Now the gap counts
 * from when a change really leaves, and a change refused as too quick goes again once the room's gap has surely
 * passed (as names have since #75). Also (M2's other half): a page whose timers slept past the room's 90 s reconnects,
 * so the room hears from it. Tests written from docs/specs/84-no-flakes-faster-ci.md before the code.
 */
const CODE = "ABCDEF";
let t = 0;
/** Timers on the test's clock `t`: each due at the time it was set plus its wait. */
function clockTimers() {
  let next = 1;
  const pending = new Map<number, { fn: () => void; due: number }>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      pending.set(id, { fn, due: t + ms });
      return id;
    },
    clearTimer: (id: unknown) => {
      pending.delete(id as number);
    },
    /** Runs every timer due by `ms` from now, in order, moving the clock to each. */
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const due = [...pending]
          .filter(([, x]) => x.due <= end)
          .sort((a, b) => a[1].due - b[1].due)[0];
        if (!due) break;
        pending.delete(due[0]);
        t = Math.max(t, due[1].due);
        due[1].fn();
      }
      t = end;
    },
  };
}
let timers: ReturnType<typeof clockTimers>;
const settle = () => new Promise((r) => setTimeout(r, 0));

function connect(deps: Partial<ConnectionDeps> = {}) {
  const conn = new RoomConnection(CODE, {
    check: vi.fn(async () => ({ ok: true }) as const),
    takeJoinPass: () => false,
    createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
    getName: () => "Alex",
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    random: () => 0.5,
    isOnline: () => true,
    watchNetwork: () => () => {},
    now: () => t,
    ...deps,
  });
  conn.start();
  return conn;
}

async function inStep(conn: RoomConnection, over: Record<string, unknown> = {}) {
  await settle();
  const ws = FakeSocket.latest();
  ws.serverOpen();
  ws.serverSend({
    type: "welcome",
    you: { role: "host", name: "Alex" },
    peers: [{ role: "guest", name: "Sam" }],
    maxParticipants: 2,
    booth: { ...DEFAULT_BOOTH, colours: { host: "pink", guest: "blue" }, ...over },
    at: 0,
  });
  expect(conn.getState().phase).toBe("in-room");
  return ws;
}

/** The room's own gap (250 ms, the spec's number) and the website's margin on top (100 ms). */
const GAP = 250;
const MARGIN = 100;
const advance = (ms: number) => timers.advance(ms);
const of = (ws: FakeSocket, type: string) => ws.messages.filter((m) => m.type === type);
const refuse = (ws: FakeSocket, about: string, message = "Picking too quickly.") =>
  ws.serverSend({ type: "error", code: "rate-limited", message, about } as never);
const stateOf = (conn: RoomConnection) => {
  const s = conn.getState();
  if (s.phase !== "in-room") throw new Error("not in the room");
  return s;
};

beforeEach(() => {
  FakeSocket.reset();
  timers = clockTimers();
  t = 0;
});

describe("#84 P2: a pick the room refused as too quick goes again (lobby67:95)", () => {
  it("positive: your latest pick, refused, is sent again after the room's gap and margin; once taken, nothing more", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    conn.setActivity("colour-match");
    t = 300;
    conn.setActivity("dialed-in");
    advance(100);
    expect(of(ws, "set-activity").map((m) => (m as { activity: string }).activity)).toEqual([
      "colour-match",
      "dialed-in",
    ]);
    refuse(ws, "activity"); // (it arrived within 250 ms of a late "colour-match")
    advance(GAP + MARGIN - 1);
    expect(of(ws, "set-activity")).toHaveLength(2); // not inside the room's gap
    advance(1);
    expect(of(ws, "set-activity").at(-1)).toEqual({ type: "set-activity", activity: "dialed-in" });
    expect(of(ws, "set-activity")).toHaveLength(3);
    ws.serverSend({
      type: "booth",
      by: "host",
      booth: { ...DEFAULT_BOOTH, picks: { host: "dialed-in", guest: "photobooth" } } as never,
    });
    advance(5000);
    expect(of(ws, "set-activity")).toHaveLength(3);
  });

  it("no notice for a refusal it fixes itself (your pick still lands)", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    conn.setActivity("colour-match");
    refuse(ws, "activity");
    expect(stateOf(conn).notice).toBeFalsy();
  });

  it("negative: a newer pick already waiting: only the newest goes (never the refused one again)", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    conn.setActivity("colour-match");
    t = 10;
    conn.setActivity("dialed-in"); // waits its turn
    refuse(ws, "activity"); // (about colour-match)
    advance(2000);
    expect(of(ws, "set-activity").map((m) => (m as { activity: string }).activity)).toEqual([
      "colour-match",
      "dialed-in",
    ]);
  });

  it("cost: at most 3 retries in a row, then it stops (a room that keeps refusing isn't flooded)", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    conn.setActivity("colour-match");
    for (let i = 0; i < 6; i++) {
      refuse(ws, "activity");
      advance(1000);
    }
    expect(of(ws, "set-activity")).toHaveLength(1 + 3);
  });

  it("other refusals (not too quick) are never retried", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    conn.setActivity("colour-match");
    ws.serverSend({
      type: "error",
      code: "not-allowed",
      message: "That activity can't be picked.",
      about: "activity",
    });
    advance(2000);
    expect(of(ws, "set-activity")).toHaveLength(1);
  });
});

describe("#84 P2: the gap counts from when a change really leaves", () => {
  it("a pick held in the send queue: the next one still waits the whole gap after it actually left", async () => {
    const conn = connect();
    const ws = await inStep(conn, { step: "layout" });
    // Fill the browser's own message pacer, so the next message waits in its queue.
    for (let i = 0; i < 40; i++) conn.swapSides();
    const queuedAt = t;
    conn.setLayout("grid");
    expect(of(ws, "set-layout")).toHaveLength(0); // waiting in the queue
    // Let the queue drain until the layout leaves; note when.
    let leftAt = -1;
    for (let i = 0; i < 5000 && leftAt < 0; i++) {
      advance(1);
      if (of(ws, "set-layout").length) leftAt = t;
    }
    expect(leftAt).toBeGreaterThan(queuedAt); // (it waited in the queue)
    conn.setLayout("2-cut");
    // The room's gap is from when "grid" arrived, so "2-cut" can't go before leftAt + 350.
    for (let i = 0; i < 5000 && of(ws, "set-layout").length < 2; i++) advance(1);
    expect(t).toBeGreaterThanOrEqual(leftAt + GAP + MARGIN);
  });
});

describe("#84 P2: your layout and style, refused as too quick, go again", () => {
  it("layout: refused (the room now says so), sent again after the gap", async () => {
    const conn = connect();
    const ws = await inStep(conn, { step: "layout" });
    conn.setLayout("grid");
    refuse(ws, "layout");
    advance(GAP + MARGIN);
    expect(of(ws, "set-layout")).toEqual([
      { type: "set-layout", layout: "grid" },
      { type: "set-layout", layout: "grid" },
    ]);
  });

  it("style: refused, sent again after the gap", async () => {
    const conn = connect();
    const ws = await inStep(conn, { step: "style" });
    conn.setFrame("black" as never);
    refuse(ws, "frame");
    advance(GAP + MARGIN);
    expect(of(ws, "set-frame")).toHaveLength(2);
  });
});

describe("#84 P2: a colour refused as too quick isn't lost (polishR5:186)", () => {
  it("positive: your colour stays on your screen and goes again after the gap; it sticks once the room has it", async () => {
    const conn = connect();
    const ws = await inStep(conn, { colours: { host: "violet", guest: "blue" } });
    conn.setColour("orange");
    refuse(ws, "colour", "Changing colours too quickly.");
    expect(stateOf(conn).colourWish).toBe("orange");
    advance(LIMITS.colourChangeGapMs + MARGIN);
    expect(of(ws, "set-colour").map((m) => (m as { colour: string }).colour)).toEqual([
      "orange",
      "orange",
    ]);
    ws.serverSend({
      type: "booth",
      by: "host",
      booth: { ...DEFAULT_BOOTH, colours: { host: "orange", guest: "blue" } } as never,
    });
    advance(2000);
    expect(of(ws, "set-colour")).toHaveLength(2);
    expect(stateOf(conn).booth.colours.host).toBe("orange");
  });

  it("negative: your partner's colour (not too quick): back to the room's, never retried", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    conn.setColour("blue");
    ws.serverSend({ type: "error", code: "not-allowed", message: "Taken.", about: "colour" });
    expect(stateOf(conn).colourWish).toBeNull();
    advance(2000);
    expect(of(ws, "set-colour")).toHaveLength(1);
  });

  it("the colour gap counts from when it leaves too", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    for (let i = 0; i < 40; i++) conn.swapSides();
    conn.setColour("orange");
    let leftAt = -1;
    for (let i = 0; i < 5000 && leftAt < 0; i++) {
      advance(1);
      if (of(ws, "set-colour").length) leftAt = t;
    }
    expect(leftAt).toBeGreaterThan(0);
    conn.setColour("lime");
    for (let i = 0; i < 5000 && of(ws, "set-colour").length < 2; i++) advance(1);
    expect(t).toBeGreaterThanOrEqual(leftAt + LIMITS.colourChangeGapMs);
  });
});

describe("#84 P1 (M2): a page whose timers slept past the room's 90 s reconnects", () => {
  it("a keep-alive tick that comes 90 s or more after the last: the connection is dropped and made again", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    t += LIMITS.staleSeatMs; // the page was asleep (a phone in a pocket, a background tab): no timer ran
    advance(0); // …and wakes: its keep-alive tick runs now, 90 s after the last
    expect(ws.readyState).toBe(3);
    expect(conn.getState().phase).not.toBe("ended");
  });

  it("negative: ticks on time (25 s), or late but under 90 s (a throttled background tab): no reconnect", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    advance(PING_INTERVAL_MS); // on time
    ws.serverSend("pong");
    t += LIMITS.staleSeatMs - 1 - PING_INTERVAL_MS; // throttled: the next tick comes late, under 90 s since the last
    advance(PING_INTERVAL_MS);
    expect(ws.readyState).toBe(1);
  });
});

describe("#84 P2: a game's settings changed twice inside the room's 250 ms: the latest is never lost", () => {
  const settingsOf = (ws: FakeSocket) =>
    ws.messages.filter((m) =>
      ["set-colour-settings", "set-dialed-settings", "set-stacked-settings"].includes(
        String(m.type),
      ),
    );

  it("positive (Colour Match): two quick changes: the first goes, the second waits out the gap, then goes (never inside it)", async () => {
    const conn = connect();
    const ws = await inStep(conn, { step: "colour-match" });
    conn.setColourSettings({ see: 5, answer: null, bestOf: 3 });
    t = 50;
    conn.setColourSettings({ see: 5, answer: null, bestOf: 7 });
    expect(settingsOf(ws)).toHaveLength(1);
    advance(GAP + MARGIN - 51);
    expect(settingsOf(ws)).toHaveLength(1);
    advance(1);
    expect(settingsOf(ws)).toEqual([
      { type: "set-colour-settings", see: 5, answer: null, bestOf: 3 },
      { type: "set-colour-settings", see: 5, answer: null, bestOf: 7 },
    ]);
  });

  it("only the latest wins: three clicks inside the gap send the first and the last, never the middle one", async () => {
    const conn = connect();
    const ws = await inStep(conn, { step: "colour-match" });
    conn.setColourSettings({ see: 5, answer: null, bestOf: 3 });
    t = 20;
    conn.setColourSettings({ see: 5, answer: null, bestOf: 5 });
    t = 40;
    conn.setColourSettings({ see: 5, answer: null, bestOf: 7 });
    advance(1000);
    expect(settingsOf(ws).map((m) => (m as { bestOf: number }).bestOf)).toEqual([3, 7]);
  });

  it("refused as too quick anyway (a delay on the way): the latest goes again after the gap, with no notice", async () => {
    const conn = connect();
    const ws = await inStep(conn, { step: "colour-match" });
    conn.setColourSettings({ see: 5, answer: null, bestOf: 7 });
    refuse(ws, "settings", "Changing too quickly.");
    expect(stateOf(conn).notice ?? null).toBeNull();
    advance(GAP + MARGIN - 1);
    expect(settingsOf(ws)).toHaveLength(1);
    advance(1);
    expect(settingsOf(ws)).toHaveLength(2);
    expect(settingsOf(ws).at(-1)).toEqual({
      type: "set-colour-settings",
      see: 5,
      answer: null,
      bestOf: 7,
    });
    // (Not mistaken for a refused name: no name sent again.)
    expect(of(ws, "set-name")).toHaveLength(0);
  });

  it("Dialed In's and Stacked's settings are paced the same way (one gap per person for all three, as the room's)", async () => {
    const conn = connect();
    const ws = await inStep(conn, { step: "dialed-in" });
    conn.setDialedSettings({ hear: 3, answer: 20, firstTo: 3 });
    t = 10;
    conn.setDialedSettings({ hear: 5, answer: 20, firstTo: 3 });
    expect(settingsOf(ws)).toHaveLength(1);
    advance(1000);
    expect(settingsOf(ws).at(-1)).toEqual({
      type: "set-dialed-settings",
      hear: 5,
      answer: 20,
      firstTo: 3,
    });
    const conn2 = connect();
    const ws2 = await inStep(conn2, { step: "stacked" });
    conn2.setStackedSettings("easy");
    t += 10;
    conn2.setStackedSettings("hard");
    expect(settingsOf(ws2)).toHaveLength(1);
    advance(1000);
    expect(settingsOf(ws2).at(-1)).toEqual({ type: "set-stacked-settings", level: "hard" });
  });

  it("negative: changes far apart go at once; a refusal that isn't about the gap isn't retried", async () => {
    const conn = connect();
    const ws = await inStep(conn, { step: "colour-match" });
    conn.setColourSettings({ see: 5, answer: null, bestOf: 3 });
    t = 1000;
    conn.setColourSettings({ see: 5, answer: null, bestOf: 7 });
    expect(settingsOf(ws)).toHaveLength(2);
    ws.serverSend({
      type: "error",
      code: "not-allowed",
      message: "Not now.",
      about: "settings",
    } as never);
    advance(5000);
    expect(settingsOf(ws)).toHaveLength(2);
  });
});

describe("#84 P2: your local time refused as too quick goes again (the room used to drop it silently)", () => {
  it("positive: refused, your latest time goes again after the gap, with no notice", async () => {
    const conn = connect();
    const ws = await inStep(conn);
    conn.setTime(60);
    refuse(ws, "time", "Changing too quickly.");
    expect(stateOf(conn).notice ?? null).toBeNull();
    advance(LIMITS.timeChangeGapMs + MARGIN);
    expect(of(ws, "set-time")).toEqual([
      { type: "set-time", offset: 60 },
      { type: "set-time", offset: 60 },
    ]);
  });
});
