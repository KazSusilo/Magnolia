import { CLOSE_CODES, DEFAULT_BOOTH, LIMITS } from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSocket, manualTimers } from "@/test/fakeSocket";
import type { CheckResult } from "./api";
import {
  MISSED_PONGS_LIMIT,
  PING_INTERVAL_MS,
  RECONNECT_DELAYS_MS,
  RoomConnection,
  WELCOME_TIMEOUT_MS,
} from "./connection";
import { getSeatKey, recentRoomCode, saveSeatKey } from "./storage";

const CODE = "ABCDEF";
const KEY = "k".repeat(43);
const NEW_KEY = "n".repeat(43);
const host = { role: "host" as const, name: "Alex" };
const guest = { role: "guest" as const, name: "Sam" };

let timers: ReturnType<typeof manualTimers>;
let check: ReturnType<typeof vi.fn<(code: string, token?: string) => Promise<CheckResult>>>;
let takeJoinPass: ReturnType<typeof vi.fn<(code: string) => boolean>>;
let online: boolean;
let network: { offline: () => void; online: () => void } | null;

function connect(code = CODE) {
  const conn = new RoomConnection(code, {
    check,
    takeJoinPass,
    createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
    getName: () => "Alex",
    getOffset: () => null, // (#30 P11: the hello says your time; here, switched off)
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    random: () => 0.5, // no jitter, so delays are exact
    isOnline: () => online,
    watchNetwork: (offline, back) => {
      network = { offline, online: back };
      return () => (network = null);
    },
  });
  conn.start();
  return conn;
}

/** Lets pending promises (the check) finish. */
const settle = () => new Promise((r) => setTimeout(r, 0));

async function inRoom(conn: RoomConnection, welcome: Record<string, unknown> = {}) {
  await settle();
  const ws = FakeSocket.latest();
  ws.serverOpen();
  ws.serverSend({
    type: "welcome",
    you: host,
    peers: [],
    maxParticipants: 2,
    booth: DEFAULT_BOOTH,
    ...welcome,
  });
  expect(conn.getState().phase).toBe("in-room");
  return ws;
}

beforeEach(() => {
  FakeSocket.reset();
  timers = manualTimers();
  check = vi.fn(async () => ({ ok: true }) as const);
  takeJoinPass = vi.fn(() => false);
  online = true;
  network = null;
});

describe("joining", () => {
  it("checks the code, connects, and says hello with your name and seat key", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    expect(conn.getState().phase).toBe("checking");
    await settle();
    expect(check).toHaveBeenCalledWith(CODE, undefined);
    const ws = FakeSocket.latest();
    expect(ws.url).toMatch(
      /^ws:\/\/127\.0\.0\.1:8787\/rooms\/ABCDEF\/ws\?device=[A-Za-z0-9_-]{16,}$/,
    );
    expect(conn.getState().phase).toBe("connecting");

    ws.serverOpen();
    expect(ws.messages[0]).toEqual({ type: "hello", name: "Alex", seatKey: KEY, offset: null });
  });

  it("without a seat key, hello has no key", async () => {
    connect();
    await settle();
    FakeSocket.latest().serverOpen();
    expect(FakeSocket.latest().messages[0]).toEqual({ type: "hello", name: "Alex", offset: null });
  });

  it("the seat key never goes in the URL", async () => {
    saveSeatKey(CODE, KEY);
    connect();
    await settle();
    expect(FakeSocket.latest().url).not.toContain(KEY);
  });

  it("saves a new seat key from the welcome", async () => {
    const conn = connect();
    await inRoom(conn, { seatKey: NEW_KEY });
    expect(getSeatKey(CODE)).toBe(NEW_KEY);
  });

  it("after its own check, it uses up the tab's pass record (so a later page doesn't skip its check)", async () => {
    connect();
    await settle();
    expect(check).toHaveBeenCalledOnce();
    // Asked once on start ("do I have a pass?": no), then used up after its own check.
    expect(takeJoinPass).toHaveBeenCalledTimes(2);
  });

  it("right after creating/checking, it skips the second check (uses the server's join pass)", async () => {
    takeJoinPass.mockReturnValue(true);
    connect();
    expect(check).not.toHaveBeenCalled();
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("shows who's in the room and keeps it up to date", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    ws.serverSend({ type: "peer-joined", peer: guest });
    expect(conn.getState()).toMatchObject({ peers: [guest] });
    ws.serverSend({ type: "peer-updated", peer: { role: "guest", name: "Samantha" } });
    expect(conn.getState()).toMatchObject({ peers: [{ role: "guest", name: "Samantha" }] });
    ws.serverSend({ type: "peer-left", role: "guest" });
    expect(conn.getState()).toMatchObject({ peers: [] });
  });

  it("ignores junk and the keep-alive replies", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    const before = conn.getState();
    ws.serverSend("pong");
    ws.serverSend("{not json");
    ws.serverSend(JSON.stringify({ type: "peer-joined", peer: { role: "boss", name: 1 } }));
    expect(conn.getState()).toBe(before);
  });
});

describe("when the check says no", () => {
  it("a code that doesn't exist ends with the reason (and forgets any old key)", async () => {
    saveSeatKey(CODE, KEY);
    check.mockResolvedValue({ ok: false, problem: "room-not-found", attemptsLeft: 3 });
    const conn = connect();
    await settle();
    expect(conn.getState()).toEqual({
      phase: "ended",
      reason: "failed",
      failure: { ok: false, problem: "room-not-found", attemptsLeft: 3 },
    });
    expect(getSeatKey(CODE)).toBeNull();
    expect(FakeSocket.all).toHaveLength(0);
  });

  for (const problem of ["room-ended"] as const) {
    it(`an old code (${problem}) ends with that reason and forgets the old key`, async () => {
      saveSeatKey(CODE, KEY);
      check.mockResolvedValue({ ok: false, problem });
      const conn = connect();
      await settle();
      expect(conn.getState()).toMatchObject({ phase: "ended", failure: { problem } });
      expect(getSeatKey(CODE)).toBeNull();
    });
  }

  it("a full room without your key: tells you it's full", async () => {
    check.mockResolvedValue({ ok: false, problem: "room-full" });
    const conn = connect();
    await settle();
    expect(conn.getState()).toMatchObject({ phase: "ended", failure: { problem: "room-full" } });
  });

  it("a 'full' room you have a key for: connects anyway (it's probably your own old connection)", async () => {
    saveSeatKey(CODE, KEY);
    check.mockResolvedValue({ ok: false, problem: "room-full" });
    connect();
    await settle();
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("a busy network asks for a human check, then retries with the token", async () => {
    check.mockResolvedValueOnce({ ok: false, problem: "challenge-required" });
    const conn = connect();
    await settle();
    expect(conn.getState().phase).toBe("challenge");
    conn.solveChallenge("token-123");
    await settle();
    expect(check).toHaveBeenLastCalledWith(CODE, "token-123");
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("can't reach the server on the first try: says so, and Try again works", async () => {
    check.mockResolvedValueOnce({ ok: false, problem: "unreachable" });
    const conn = connect();
    await settle();
    expect(conn.getState()).toMatchObject({ phase: "ended", failure: { problem: "unreachable" } });
    conn.start();
    await settle();
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe("drops and reconnecting", () => {
  it("an unexpected drop reconnects quietly (keeps showing the room meanwhile)", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    const ws = await inRoom(conn, { peers: [guest] });
    ws.serverClose(1006);
    expect(conn.getState()).toMatchObject({ phase: "in-room", reconnecting: true, peers: [guest] });

    timers.run(RECONNECT_DELAYS_MS[0]!);
    await settle();
    const again = FakeSocket.latest();
    expect(again).not.toBe(ws);
    again.serverOpen();
    expect(again.messages[0]).toMatchObject({ type: "hello", seatKey: KEY });
    again.serverSend({
      type: "welcome",
      you: host,
      peers: [guest],
      maxParticipants: 2,
      booth: DEFAULT_BOOTH,
    });
    expect(conn.getState()).toMatchObject({ phase: "in-room", reconnecting: false });
  });

  it("waits longer between each try, then gives up and offers Try again", async () => {
    const conn = connect();
    let ws = await inRoom(conn);
    for (const delay of RECONNECT_DELAYS_MS) {
      ws.serverClose(1006);
      expect(timers.delays()).toContain(delay);
      timers.run(delay);
      await settle();
      ws = FakeSocket.latest();
    }
    ws.serverClose(1006);
    expect(conn.getState()).toEqual({ phase: "ended", reason: "unreachable" });
  });

  /** A drop, then a direct reconnect (rejoin pass) that fails before getting in: the next try checks. */
  async function directReconnectFails(ws: FakeSocket) {
    ws.serverClose(1006);
    timers.run(RECONNECT_DELAYS_MS[0]!);
    await settle();
    FakeSocket.latest().serverClose(1006); // never got in
    timers.run(RECONNECT_DELAYS_MS[1]!);
    await settle();
  }

  it("reconnecting skips the code check (uses the rejoin pass), so busy-network limits can't interrupt you", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    const ws = await inRoom(conn);
    check.mockClear();
    ws.serverClose(1006);
    timers.run(RECONNECT_DELAYS_MS[0]!);
    await settle();
    expect(check).not.toHaveBeenCalled();
    const again = FakeSocket.latest();
    expect(again).not.toBe(ws);
    again.serverOpen();
    expect(again.messages[0]).toMatchObject({ type: "hello", seatKey: KEY });
  });

  it("if a direct reconnect can't get in, the next try checks the code to find out why", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    check.mockClear();
    await directReconnectFails(ws);
    expect(check).toHaveBeenCalledOnce();
    expect(conn.getState()).toMatchObject({ phase: "in-room", reconnecting: true });
  });

  for (const problem of [
    "unknown",
    "too-many-attempts",
    "too-many-connections",
    "bad-request",
  ] as const) {
    it(`once in the room, a temporary "${problem}" answer is retried instead of ending your date`, async () => {
      const conn = connect();
      const ws = await inRoom(conn);
      check.mockResolvedValue({ ok: false, problem });
      await directReconnectFails(ws);
      expect(conn.getState()).toMatchObject({ phase: "in-room", reconnecting: true });
      expect(timers.delays()).toContain(RECONNECT_DELAYS_MS[2]);
    });
  }

  it("while reconnecting, a server that's unreachable just means: keep trying", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    check.mockResolvedValue({ ok: false, problem: "unreachable" });
    await directReconnectFails(ws);
    expect(conn.getState()).toMatchObject({ phase: "in-room", reconnecting: true });
    expect(timers.delays()).toContain(RECONNECT_DELAYS_MS[2]);
  });

  it("if the room is gone when we come back, says so", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    check.mockResolvedValue({ ok: false, problem: "room-not-found" });
    await directReconnectFails(ws);
    expect(conn.getState()).toMatchObject({
      phase: "ended",
      failure: { problem: "room-not-found" },
    });
  });

  it("#40 P1: …and a reconnect told the room is busy ends the same way (not retried)", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    check.mockResolvedValue({ ok: false, problem: "room-busy", retryAfterSeconds: 600 });
    await directReconnectFails(ws);
    expect(conn.getState()).toMatchObject({
      phase: "ended",
      reason: "room-busy",
      failure: { problem: "room-busy", retryAfterSeconds: 600 },
    });
  });

  it("spreads reconnects out by up to ±30% (so everyone doesn't retry at the same instant)", async () => {
    const at = (random: number) => {
      const t = manualTimers();
      const conn = new RoomConnection(CODE, {
        check,
        takeJoinPass,
        createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
        setTimer: t.setTimer,
        clearTimer: t.clearTimer,
        random: () => random,
      });
      return { conn, t };
    };
    for (const [random, expected] of [
      [0, 350],
      [1, 650],
    ] as const) {
      const { conn, t } = at(random);
      conn.start();
      await settle();
      const ws = FakeSocket.latest();
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [],
        maxParticipants: 2,
        booth: DEFAULT_BOOTH,
      });
      ws.serverClose(1006);
      expect(t.delays()).toContain(expected);
      conn.destroy();
    }
  });

  it("a connection that goes silent (no reply to pings, e.g. a laptop waking up) is replaced", async () => {
    const conn = connect();
    const ws = await inRoom(conn, { peers: [guest] });
    for (let i = 0; i < MISSED_PONGS_LIMIT; i++) timers.run(PING_INTERVAL_MS); // pings, no replies
    expect(conn.getState()).toMatchObject({ reconnecting: false });
    timers.run(PING_INTERVAL_MS);
    expect(conn.getState()).toMatchObject({ phase: "in-room", reconnecting: true, peers: [guest] });
    expect(ws.readyState).toBe(3);
    timers.run(RECONNECT_DELAYS_MS[0]!);
    await settle();
    expect(FakeSocket.latest()).not.toBe(ws);
  });

  it("while in the room, each keep-alive renews the seat key (so it never expires mid-date)", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    const ws = await inRoom(conn);
    saveSeatKey(CODE, KEY, Date.now() - LIMITS.seatKeyIdleMs + 60_000); // in the room a long time: about to expire
    timers.run(PING_INTERVAL_MS);
    ws.serverSend("pong");
    expect(getSeatKey(CODE, Date.now() + LIMITS.seatKeyIdleMs - 1000)).toBe(KEY);
  });

  it("replies to pings keep the connection", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    for (let i = 0; i < 5; i++) {
      timers.run(PING_INTERVAL_MS);
      ws.serverSend("pong");
    }
    expect(conn.getState()).toMatchObject({ reconnecting: false });
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("a connection that never lets us in (no welcome) is treated as dropped, not left 'Opening…' forever", async () => {
    connect();
    await settle();
    const ws = FakeSocket.latest(); // never opens
    timers.run(WELCOME_TIMEOUT_MS);
    expect(ws.readyState).toBe(3);
    timers.run(RECONNECT_DELAYS_MS[0]!);
    await settle();
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("the welcome timer stops once we're in", async () => {
    const conn = connect();
    await inRoom(conn);
    timers.run(WELCOME_TIMEOUT_MS);
    expect(FakeSocket.all).toHaveLength(1);
    expect(conn.getState()).toMatchObject({ reconnecting: false });
  });

  it("when the device goes offline: Reconnecting… straight away, and no attempts are used up while offline", async () => {
    const conn = connect();
    const ws = await inRoom(conn, { peers: [guest] });
    online = false;
    network!.offline();
    expect(ws.readyState).toBe(3);
    expect(conn.getState()).toMatchObject({ phase: "in-room", reconnecting: true, peers: [guest] });
    expect(timers.delays()).not.toContain(RECONNECT_DELAYS_MS[0]); // paused, not counting down
  });

  it("back online: reconnects straight away", async () => {
    const conn = connect();
    await inRoom(conn);
    online = false;
    network!.offline();
    online = true;
    network!.online();
    await settle();
    expect(FakeSocket.all).toHaveLength(2);
    const again = FakeSocket.latest();
    again.serverOpen();
    again.serverSend({
      type: "welcome",
      you: host,
      peers: [],
      maxParticipants: 2,
      booth: DEFAULT_BOOTH,
    });
    expect(conn.getState()).toMatchObject({ reconnecting: false });
  });

  it("back online mid-wait skips the rest of the wait", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    ws.serverClose(1006); // a normal drop: a retry is scheduled
    expect(timers.delays()).toContain(RECONNECT_DELAYS_MS[0]);
    network!.online();
    await settle();
    expect(FakeSocket.all).toHaveLength(2);
    expect(timers.delays()).not.toContain(RECONNECT_DELAYS_MS[0]);
  });

  it("'online' with nothing to do is ignored; leaving the page stops listening", async () => {
    const conn = connect();
    await inRoom(conn);
    network!.online();
    await settle();
    expect(FakeSocket.all).toHaveLength(1);
    conn.destroy();
    expect(network).toBeNull();
  });

  it("sends keep-alive pings while connected", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    timers.run(PING_INTERVAL_MS);
    timers.run(PING_INTERVAL_MS);
    expect(ws.sent.filter((m) => m === "ping")).toHaveLength(2);
  });
});

describe("the server closing the connection on purpose", () => {
  const cases: Array<[string, number, string, boolean]> = [
    ["the session hit 8 hours", CLOSE_CODES.sessionEnded, "session-ended", true],
    ["you opened it in another tab", CLOSE_CODES.replaced, "replaced", false],
    ["another device took your seat", CLOSE_CODES.roomFull, "seat-taken", true],
  ];
  for (const [what, code, reason, forgets] of cases) {
    it(`${what}: ends (no reconnecting)${forgets ? " and forgets the seat key" : ", keeping the key"}`, async () => {
      saveSeatKey(CODE, KEY);
      const conn = connect();
      const ws = await inRoom(conn);
      ws.serverClose(code);
      expect(conn.getState()).toEqual({ phase: "ended", reason });
      expect(timers.delays()).toEqual([]);
      expect(getSeatKey(CODE)).toBe(forgets ? null : KEY);
    });
  }

  it("over the message budget: ends as 'too busy' and does NOT reconnect (that would loop), key kept", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    const ws = await inRoom(conn);
    ws.serverClose(CLOSE_CODES.tooManyMessages);
    expect(conn.getState()).toEqual({ phase: "ended", reason: "too-busy" });
    expect(timers.delays()).toEqual([]);
    expect(getSeatKey(CODE)).toBe(KEY);
  });

  it("#40 P1: closed because the room has been very busy: ends as 'room-busy' with the wait, no reconnecting, key kept", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    const ws = await inRoom(conn);
    ws.serverClose(CLOSE_CODES.roomBusy, "Room busy 1200");
    expect(conn.getState()).toEqual({
      phase: "ended",
      reason: "room-busy",
      failure: { ok: false, problem: "room-busy", retryAfterSeconds: 1200 },
    });
    expect(timers.delays()).toEqual([]);
    expect(getSeatKey(CODE)).toBe(KEY);
  });

  it("peer-joined carries whether it's a takeover", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    const events: unknown[] = [];
    conn.onRoomEvent((e) => events.push(e));
    ws.serverSend({ type: "peer-joined", peer: guest, takeover: true });
    ws.serverSend({ type: "peer-joined", peer: guest });
    expect(events).toEqual([
      { type: "peer-joined", peer: guest, takeover: true },
      { type: "peer-joined", peer: guest, takeover: false },
    ]);
  });

  it("room closed (e.g. empty too long): ends as 'no booth'", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    ws.serverClose(CLOSE_CODES.roomNotFound);
    expect(conn.getState()).toMatchObject({
      phase: "ended",
      failure: { problem: "room-not-found" },
    });
  });

  it("full before you ever got in: shown as 'full', not 'seat taken'", async () => {
    const conn = connect();
    await settle();
    FakeSocket.latest().serverClose(CLOSE_CODES.roomFull);
    expect(conn.getState()).toMatchObject({ phase: "ended", failure: { problem: "room-full" } });
  });

  it("'Try again' after giving up shows progress, and keeps retrying if the first try fails", async () => {
    const conn = connect();
    let ws = await inRoom(conn);
    for (const delay of RECONNECT_DELAYS_MS) {
      ws.serverClose(1006);
      timers.run(delay);
      await settle();
      ws = FakeSocket.latest();
    }
    ws.serverClose(1006);
    expect(conn.getState()).toEqual({ phase: "ended", reason: "unreachable" });

    conn.start();
    expect(conn.getState().phase).toBe("checking"); // not stuck on the "Lost connection" screen
    await settle();
    expect(conn.getState().phase).toBe("connecting");
    FakeSocket.latest().serverClose(1006); // the retry fails too…
    expect(timers.delays()).toContain(RECONNECT_DELAYS_MS[0]); // …so it keeps trying
  });

  it("'Use it here instead' after being replaced reconnects with the same key", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    const ws = await inRoom(conn);
    ws.serverClose(CLOSE_CODES.replaced);
    conn.start();
    await settle();
    FakeSocket.latest().serverOpen();
    expect(FakeSocket.latest().messages[0]).toMatchObject({ seatKey: KEY });
  });
});

describe("actions", () => {
  it("renaming sends set-name (P3); there's no refresh any more (P6)", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    conn.setName("Lex");
    expect(ws.messages.slice(1)).toEqual([{ type: "set-name", name: "Lex" }]);
    expect("refresh" in conn).toBe(false);
  });

  it("leaving tells the room and doesn't reconnect, but keeps your seat key (so you come back to your seat)", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    const ws = await inRoom(conn);
    conn.leave();
    expect(ws.messages.at(-1)).toEqual({ type: "leave" });
    expect(conn.getState()).toEqual({ phase: "ended", reason: "left" });
    expect(getSeatKey(CODE)).toBe(KEY);
    expect(recentRoomCode()).toBeNull(); // no "Rejoin" card: you left on purpose
    expect(timers.delays()).toEqual([]);
  });

  it("errors from the server show briefly, then clear", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    // (A mistake in our own messages, "bad-message", is never shown: it's not something you can act on.)
    ws.serverSend({ type: "error", code: "rate-limited", message: "Changing names too quickly." });
    expect(conn.getState()).toMatchObject({ notice: "Changing names too quickly." });
    timers.run(6000);
    expect(conn.getState()).toMatchObject({ notice: null });
  });

  it("closing the page (destroy) keeps the seat key and stops everything", async () => {
    saveSeatKey(CODE, KEY);
    const conn = connect();
    const ws = await inRoom(conn);
    conn.destroy();
    expect(ws.readyState).toBe(3);
    expect(getSeatKey(CODE)).toBe(KEY);
    expect(timers.delays()).toEqual([]);
  });

  it("a check that finishes after destroy (e.g. React's double mount) doesn't open a socket", async () => {
    const conn = connect();
    conn.destroy();
    await settle();
    expect(FakeSocket.all).toHaveLength(0);
  });

  it("starting again before the old check finishes opens only one socket", async () => {
    const conn = connect(); // run 1: its check is still pending…
    conn.destroy();
    conn.start(); // …when run 2 starts (React's dev-mode double mount does exactly this)
    await settle();
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("notifies subscribers on every change", async () => {
    const conn = connect();
    const seen: string[] = [];
    const unsubscribe = conn.subscribe(() => seen.push(conn.getState().phase));
    await inRoom(conn);
    unsubscribe();
    conn.leave();
    expect(seen).toEqual(["connecting", "in-room"]);
  });
});

describe("the booth's shared choices (tests written before the feature)", () => {
  // (On the Photobooth's Layout step: a new room starts in the lobby since #20.)
  const booth = (over: Record<string, unknown> = {}) => ({
    ...DEFAULT_BOOTH,
    step: "layout" as const,
    ...over,
  });

  it("the welcome's booth state is part of the room state, and updates replace it", async () => {
    const conn = connect();
    const ws = await inRoom(conn, { booth: booth({ layout: "polaroid", left: "guest" }) });
    expect(conn.getState()).toMatchObject({
      phase: "in-room",
      booth: { layout: "polaroid", left: "guest" },
    });
    ws.serverSend({ type: "booth", booth: booth({ layout: "grid" }), by: "guest" });
    expect(conn.getState()).toMatchObject({
      booth: { layout: "grid", left: "host" },
      boothChangedBy: "guest",
    });
  });

  it("knows what changed: the layout, the sides, someone's Ready, or the step", async () => {
    const conn = connect();
    const ws = await inRoom(conn, { booth: booth() });
    ws.serverSend({ type: "booth", booth: booth({ layout: "grid" }), by: "guest" });
    expect(conn.getState()).toMatchObject({ boothChange: "layout" });
    ws.serverSend({ type: "booth", booth: booth({ layout: "grid", left: "guest" }), by: "guest" });
    expect(conn.getState()).toMatchObject({ boothChange: "sides" });
    ws.serverSend({
      type: "booth",
      booth: booth({ layout: "grid", left: "guest", ready: { host: false, guest: true } }),
      by: "guest",
    });
    expect(conn.getState()).toMatchObject({ boothChange: "ready" });
    ws.serverSend({
      type: "booth",
      booth: booth({ layout: "grid", left: "guest", step: "shoot" }),
      by: "guest",
    });
    expect(conn.getState()).toMatchObject({ boothChange: "step" });
    // Two things at once (a new layout clears Ready): it's the layout that changed.
    ws.serverSend({
      type: "booth",
      booth: booth({ layout: "polaroid", left: "guest", step: "shoot" }),
      by: "host",
    });
    expect(conn.getState()).toMatchObject({ boothChange: "layout" });
  });

  it("setLayout, swapSides, setReady and stepBack send their messages", async () => {
    const conn = connect();
    const ws = await inRoom(conn, { booth: booth() });
    conn.setLayout("2-cut");
    conn.swapSides();
    conn.setReady(true);
    conn.stepBack();
    expect(ws.messages.slice(-4)).toEqual([
      { type: "set-layout", layout: "2-cut" },
      { type: "swap-sides" },
      // (the layout you're looking at; from the host, its date: #19 P9)
      {
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
      { type: "step-back" },
    ]);
  });

  it("Ready names the layout you're looking at, whichever it is (changed by #30 P33: on Layout that's your own pick, not the card's)", async () => {
    const conn = connect();
    // You picked the Polaroid; Sam is still on the 4 cut (so the card's layout hasn't changed yet).
    const ws = await inRoom(conn, {
      booth: booth({ layout: "4-cut", layouts: { host: "polaroid", guest: "4-cut" } }),
    });
    conn.setReady(true);
    expect(ws.messages.at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "polaroid",
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it("#30 P33: after Layout, Ready names the card's layout (the one you both chose)", async () => {
    const conn = connect();
    const ws = await inRoom(conn, {
      booth: booth({ step: "shoot", layout: "grid", layouts: { host: "grid", guest: "grid" } }),
    });
    conn.setReady(true);
    expect(ws.messages.at(-1)).toMatchObject({ type: "set-ready", ready: true, layout: "grid" });
  });

  it("#20 P3: in the lobby, Ready names the activity you're looking at", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    conn.setReady(true);
    expect(ws.messages.at(-1)).toMatchObject({
      type: "set-ready",
      ready: true,
      activity: "photobooth",
    });
  });

  it("#20 P2: choosing the activity that's already chosen sends nothing", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    conn.setActivity("photobooth");
    expect(ws.messages.filter((m) => m.type === "set-activity")).toEqual([]);
  });

  it("...but not before you're in the room", async () => {
    const conn = connect();
    await settle();
    const ws = FakeSocket.latest();
    ws.serverOpen(); // connected, but no welcome yet
    conn.setLayout("2-cut");
    conn.swapSides();
    conn.setReady(true);
    conn.stepBack();
    expect(ws.messages.filter((m) => m.type !== "hello")).toEqual([]);
  });
});

describe("#17 the shoot (tests written from docs/specs/17-shoot.md before the code)", () => {
  const shoot = (over: Record<string, unknown> = {}) => ({ ...DEFAULT_BOOTH.shoot, ...over });
  const booth = (over: Record<string, unknown> = {}) => ({ ...DEFAULT_BOOTH, ...over });

  it("P6: setShoot sends the Get ready settings", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    conn.setShoot({ timer: 5, oneByOne: true });
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 5,
      oneByOne: true,
    });
  });

  it("P8: on the Shoot step, Ready also names the settings you saw", async () => {
    const conn = connect();
    const ws = await inRoom(conn, {
      booth: booth({ step: "shoot", shoot: shoot({ timer: 10, oneByOne: false }) }),
    });
    conn.setReady(true);
    expect(ws.messages.at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      shoot: { timer: 10, oneByOne: false },
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it("P19, P20: stopShoot sends Stop with why", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    conn.stopShoot("stop");
    conn.stopShoot("camera-off");
    conn.stopShoot("connection");
    expect(ws.messages.slice(-3)).toEqual([
      { type: "stop-shoot", reason: "stop" },
      { type: "stop-shoot", reason: "camera-off" },
      { type: "stop-shoot", reason: "connection" },
    ]);
  });

  it("P13: the room's clock: how far ahead of this browser's it is, from the welcome and every update", async () => {
    let local = 5_000;
    const conn = new RoomConnection(CODE, {
      check,
      takeJoinPass,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
      getName: () => "Alex",
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      now: () => local,
    });
    conn.start();
    await settle();
    const ws = FakeSocket.latest();
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: host,
      peers: [],
      maxParticipants: 2,
      booth: DEFAULT_BOOTH,
      at: 12_000,
    });
    expect(conn.getState()).toMatchObject({ clockOffset: 7_000 });
    // A late update (it took 0.5 s longer to arrive) doesn't shift the clock; a quicker one does.
    local = 6_000;
    ws.serverSend({ type: "booth", booth: DEFAULT_BOOTH, by: "guest", at: 12_500 });
    expect(conn.getState()).toMatchObject({ clockOffset: 7_000 });
    local = 7_000;
    ws.serverSend({ type: "booth", booth: DEFAULT_BOOTH, by: "guest", at: 14_200 });
    expect(conn.getState()).toMatchObject({ clockOffset: 7_200 });
  });
});

describe("pacing: an honest browser never trips the room's flood limit (tests written before the fix)", () => {
  /** The room's own limit, replayed: bursts of 50, refilled at 20 a second (written out, not read from code). */
  function serverBalance(sentAt: number[]) {
    let tokens = 50;
    let last = sentAt[0] ?? 0;
    let lowest = tokens;
    for (const t of sentAt) {
      tokens = Math.min(50, tokens + ((t - last) * 20) / 1000);
      last = t;
      tokens -= 1;
      lowest = Math.min(lowest, tokens);
    }
    return lowest;
  }

  async function setup() {
    let now = 1_000_000;
    const conn = new RoomConnection(CODE, {
      check,
      takeJoinPass,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
      getName: () => "Alex",
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      random: () => 0.5,
      isOnline: () => true,
      watchNetwork: () => () => {},
      now: () => now,
    });
    conn.start();
    const ws = await inRoom(conn);
    const sentAt: number[] = [];
    const original = ws.send.bind(ws);
    ws.send = (data: string) => {
      if (data !== "ping") sentAt.push(now);
      original(data);
    };
    /** Lets time pass, running whatever the connection scheduled. */
    const advance = (ms: number) => {
      const end = now + ms;
      for (;;) {
        const due = timers.delays().filter((d) => d > 0);
        const step = due.length ? Math.min(...due) : Infinity;
        if (now + step > end) break;
        now += step;
        timers.run(step);
      }
      now = end;
    };
    return { conn, ws, sentAt, advance };
  }
  const candidate = (i: number) => ({
    kind: "candidate" as const,
    session: "session0001",
    candidate: { candidate: `candidate:${i}`, sdpMid: "0", sdpMLineIndex: 0 },
  });

  it("a normal handful goes out straight away", async () => {
    const { conn, sentAt } = await setup();
    for (let i = 0; i < 20; i++) conn.sendSignal(candidate(i));
    expect(sentAt).toHaveLength(20);
  });

  it("a big burst (two video setups back to back, more on a machine with many networks) is spread out: the room's limit is never crossed", async () => {
    const { conn, sentAt, advance } = await setup();
    for (let i = 0; i < 200; i++) conn.sendSignal(candidate(i));
    advance(20_000);
    expect(sentAt).toHaveLength(200); // everything arrives...
    expect(serverBalance(sentAt)).toBeGreaterThanOrEqual(0); // ...without ever going over
  });

  it("...in the order they were sent", async () => {
    const { conn, ws, advance } = await setup();
    for (let i = 0; i < 120; i++) conn.sendSignal(candidate(i));
    advance(20_000);
    const sent = ws.messages
      .filter((m) => m.type === "signal")
      .map((m) => (m.signal as { candidate: { candidate: string } }).candidate.candidate);
    expect(sent).toEqual(Array.from({ length: 120 }, (_, i) => `candidate:${i}`));
  });
});

describe("P4: renaming: no wasted or lost changes (the room takes one a second)", () => {
  const candidate = (i: number) => ({
    kind: "candidate" as const,
    session: "session0001",
    candidate: { candidate: `candidate:${i}`, sdpMid: "0", sdpMLineIndex: 0 },
  });
  async function setup() {
    // A clock-aware fake: each timer fires when its time comes (the shared manual timers don't keep time).
    let now = 5_000_000;
    let nextId = 1;
    let latestName = "Alex"; // what the page has saved (the lobby's remembered name)
    const due = new Map<number, { at: number; fn: () => void }>();
    const conn = new RoomConnection(CODE, {
      check,
      takeJoinPass,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
      getName: () => latestName,
      setTimer: (fn, ms) => {
        const id = nextId++;
        due.set(id, { at: now + ms, fn });
        return id;
      },
      clearTimer: (id) => void due.delete(id as number),
      random: () => 0.5,
      isOnline: () => true,
      watchNetwork: () => () => {},
      now: () => now,
    });
    conn.start();
    const ws = await inRoom(conn); // you are "Alex"
    const names = () =>
      ws.messages.filter((m) => m.type === "set-name").map((m) => (m as { name: string }).name);
    // When each name actually left the browser (after any waiting in the website's own message queue).
    const left = new Map<string, number>();
    const original = ws.send.bind(ws);
    ws.send = (data: string) => {
      if (data !== "ping") {
        const m = JSON.parse(data) as { type: string; name?: string };
        if (m.type === "set-name") left.set(m.name!, now);
      }
      original(data);
    };
    const sentAt = (name: string) => left.get(name);
    const rawSent = (socket: FakeSocket) =>
      socket.sent
        .filter((d) => d !== "ping")
        .map((d) => JSON.parse(d) as { type: string; name?: string });
    const pending = () => [...due.values()].filter((t) => t.at > now).length;
    const rename = conn.setName.bind(conn);
    conn.setName = (name: string) => {
      latestName = name; // as the page does (it saves the name, then tells the connection)
      rename(name);
    };
    const advance = (ms: number) => {
      const end = now + ms;
      for (;;) {
        const next = [...due.entries()].sort((x, y) => x[1].at - y[1].at)[0];
        if (!next || next[1].at > end) break;
        due.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    };
    return { conn, ws, names, advance, sentAt, rawSent, pending, time: () => now };
  }

  it("saving the name you already have sends nothing", async () => {
    const { conn, names } = await setup();
    conn.setName("Alex");
    expect(names()).toEqual([]);
  });

  it("your own tag shows the new name straight away", async () => {
    const { conn } = await setup();
    conn.setName("Lex");
    expect(conn.getState()).toMatchObject({ you: { name: "Lex" } });
  });

  it("two saves within a second: the first goes now, the second waits 1.1 s (the second plus a margin), then goes", async () => {
    const { conn, names, advance } = await setup();
    conn.setName("Lex");
    advance(300);
    conn.setName("Alexa");
    expect(names()).toEqual(["Lex"]);
    advance(799);
    expect(names()).toEqual(["Lex"]); // 1,099 ms: not yet
    advance(1);
    expect(names()).toEqual(["Lex", "Alexa"]); // 1.1 s after the first
  });

  it("the wait counts from when the last change actually left (other messages ahead of it in the queue)", async () => {
    const { conn, ws, names, advance, sentAt, time } = await setup();
    // Fill the website's own message pacing, so the next message has to wait its turn.
    for (let i = 0; i < 60; i++) conn.sendSignal(candidate(i));
    const asked = time();
    conn.setName("Lex");
    while (sentAt("Lex") === undefined) advance(10); // until it actually leaves
    const firstLeft = sentAt("Lex")!;
    expect(firstLeft - asked).toBeGreaterThan(200); // it really did wait in the queue
    conn.setName("Alexa"); // the moment the first one left
    advance(5000);
    expect(names()).toEqual(["Lex", "Alexa"]);
    expect(sentAt("Alexa")! - firstLeft).toBeGreaterThanOrEqual(1100);
    void ws;
  });

  it("reconnecting while a change is waiting: you come back with your latest name, and nothing stale follows", async () => {
    const { conn, names, advance, rawSent } = await setup();
    conn.setName("Lex");
    advance(100);
    conn.setName("Alexa"); // waiting
    const before = FakeSocket.all.length;
    FakeSocket.latest().serverClose(1006); // dropped
    for (let i = 0; i < 5 && FakeSocket.all.length === before; i++) {
      advance(1000); // the reconnect timer
      await settle(); // and the code check it makes first
    }
    expect(FakeSocket.all.length).toBeGreaterThan(before);
    const again = FakeSocket.latest();
    again.serverOpen();
    expect(rawSent(again)[0]).toMatchObject({ type: "hello", name: "Alexa" });
    again.serverSend({
      type: "welcome",
      you: { role: "host", name: "Alexa" },
      peers: [],
      maxParticipants: 2,
      booth: DEFAULT_BOOTH,
    });
    advance(5000);
    expect(rawSent(again).filter((m) => m.type === "set-name")).toEqual([]);
    void names;
  });

  it("the booth ending while a change is waiting: nothing more is sent, and no timer is left behind", async () => {
    const { conn, names, advance, pending } = await setup();
    conn.setName("Lex");
    advance(100);
    conn.setName("Alexa"); // waiting
    conn.leave();
    expect(pending()).toBe(0); // the waiting rename is cancelled with everything else
    advance(5000);
    expect(names()).toEqual(["Lex"]);
  });

  it("three quick saves: only the first and the latest are sent (the one in between is never seen)", async () => {
    const { conn, names, advance } = await setup();
    conn.setName("A");
    advance(100);
    conn.setName("B");
    advance(100);
    conn.setName("C");
    advance(2000);
    expect(names()).toEqual(["A", "C"]);
  });

  it("changing back to the name your partner already sees, within the second: nothing more is sent", async () => {
    const { conn, names, advance } = await setup();
    conn.setName("Lex");
    advance(200);
    conn.setName("Bo");
    advance(200);
    conn.setName("Lex");
    advance(2000);
    expect(names()).toEqual(["Lex"]);
  });

  it("1.1 s or more apart: each is sent straight away", async () => {
    const { conn, names, advance } = await setup();
    conn.setName("Lex");
    advance(1100);
    conn.setName("Alexa");
    expect(names()).toEqual(["Lex", "Alexa"]);
  });

  /**
   * #75 Decision 6 (rooms.spec:199 on CI's iPhone): the first change was held up on the way, so the second arrived
   * within the room's 1 s of it and the room refused it ("Changing names too quickly."): your partner kept the old
   * name. The room's 1 s stays; the website sends your latest name again once that 1 s has surely passed.
   */
  const refusedTooQuick = (ws: FakeSocket) =>
    ws.serverSend({ type: "error", code: "rate-limited", message: "Changing names too quickly." });
  const roomHas = (ws: FakeSocket, name: string) =>
    ws.serverSend({
      type: "booth",
      by: "host",
      booth: { ...DEFAULT_BOOTH, names: { host: name, guest: null } } as never,
    });

  it("#75: the room refused your latest name as too quick (a delay on the way): it's sent again after the room's 1 s, so the latest wins", async () => {
    const { conn, ws, names, advance } = await setup();
    conn.setName("L");
    roomHas(ws, "L");
    advance(100);
    conn.setName("Lex");
    advance(1000); // 1.1 s after "L": "Lex" leaves…
    expect(names()).toEqual(["L", "Lex"]);
    refusedTooQuick(ws); // …but arrived within 1 s of a late "L"
    advance(1099);
    expect(names()).toEqual(["L", "Lex"]); // not inside the room's second
    advance(1);
    expect(names()).toEqual(["L", "Lex", "Lex"]); // once it has surely passed
    roomHas(ws, "Lex");
    advance(5000);
    expect(names()).toEqual(["L", "Lex", "Lex"]); // taken: nothing more
    expect(conn.getState()).toMatchObject({ you: { name: "Lex" } });
  });

  it("#75 review: a slow network: the refusal comes back 3 s after the name left: still sent again, the latest wins", async () => {
    const { conn, ws, names, advance } = await setup();
    conn.setName("L");
    roomHas(ws, "L");
    advance(100);
    conn.setName("Lex");
    advance(1000);
    advance(3000); // (the answer took 3 s to come back)
    refusedTooQuick(ws);
    advance(1100);
    expect(names()).toEqual(["L", "Lex", "Lex"]);
  });

  it("#75: negative: the room took your latest name after all: nothing is sent again", async () => {
    const { conn, ws, names, advance } = await setup();
    conn.setName("Lex");
    advance(50);
    refusedTooQuick(ws); // (some other change refused as too quick)
    roomHas(ws, "Lex");
    advance(5000);
    expect(names()).toEqual(["Lex"]);
  });

  it("#75: negative: a refusal with no name sent lately sends nothing (it wasn't about your name)", async () => {
    const { ws, names, advance } = await setup();
    advance(60_000);
    refusedTooQuick(ws);
    advance(5000);
    expect(names()).toEqual([]);
  });

  it("#75: a newer name while the retry waits: only the newest is sent", async () => {
    const { conn, ws, names, advance } = await setup();
    conn.setName("L");
    roomHas(ws, "L");
    advance(100);
    conn.setName("Lex");
    advance(1000);
    refusedTooQuick(ws);
    advance(300);
    conn.setName("Lexi");
    advance(5000);
    expect(names().at(-1)).toBe("Lexi");
    expect(names().filter((n) => n === "Lexi")).toHaveLength(1);
  });

  it("#75 cost: a room that keeps refusing: at most 3 more tries, then nothing (no endless messages)", async () => {
    const { conn, ws, names, advance } = await setup();
    conn.setName("L");
    roomHas(ws, "L");
    advance(100);
    conn.setName("Lex");
    advance(1000);
    for (let i = 0; i < 10; i++) {
      refusedTooQuick(ws);
      advance(1200);
    }
    advance(10_000);
    expect(names().filter((n) => n === "Lex")).toHaveLength(1 + 3);
  });
});

describe("#12 P6: expired seat keys for other booths are swept when a room opens", () => {
  const MIN = 60_000;
  const store = (code: string, savedAt: number) =>
    localStorage.setItem(`magnolia:seat:${code}`, JSON.stringify({ key: KEY, savedAt }));

  it("#12 P6: a key for another booth unused for over 30 minutes is gone from storage after connect(); a 29-minute-old one stays", async () => {
    store("XYZ234", Date.now() - 31 * MIN);
    store("QRS567", Date.now() - 29 * MIN);
    connect();
    expect(localStorage.getItem("magnolia:seat:XYZ234")).toBeNull();
    expect(localStorage.getItem("magnolia:seat:QRS567")).not.toBeNull();
    await settle();
  });
});

describe("#12 P10, P11: the documented numbers (literal values, not the code's constants)", () => {
  it("#12 P10, P11: the exported timings are 25 s pings, 2 missed replies, a 15 s welcome wait, and the retry schedule", () => {
    expect(PING_INTERVAL_MS).toBe(25_000);
    expect(MISSED_PONGS_LIMIT).toBe(2);
    expect(WELCOME_TIMEOUT_MS).toBe(15_000);
    expect(RECONNECT_DELAYS_MS).toEqual([500, 1000, 2000, 4000, 8000, 10_000, 10_000, 10_000]);
  });

  it("#12 P11: no welcome within 15 s counts as a drop (the connection's timer is 15,000 ms)", async () => {
    connect();
    await settle();
    const ws = FakeSocket.latest();
    expect(timers.delays()).toEqual([15_000]);
    timers.run(15_000);
    expect(ws.readyState).toBe(3);
  });

  it("#12 P11: a keep-alive goes every 25 s; after 2 pings without a reply the connection is dropped", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    expect(timers.delays()).toEqual([25_000]);
    timers.run(25_000);
    timers.run(25_000);
    expect(ws.sent.filter((m) => m === "ping")).toHaveLength(2); // two missed replies...
    expect(conn.getState()).toMatchObject({ reconnecting: false });
    timers.run(25_000);
    expect(conn.getState()).toMatchObject({ phase: "in-room", reconnecting: true }); // ...is a drop
    expect(ws.readyState).toBe(3);
  });

  it("#12 P11: one missed reply is not a drop (a reply in between resets the count)", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    for (let i = 0; i < 6; i++) {
      timers.run(25_000);
      timers.run(25_000);
      ws.serverSend("pong"); // replies to every second ping only
    }
    expect(conn.getState()).toMatchObject({ reconnecting: false });
    expect(FakeSocket.all).toHaveLength(1);
  });

  /** Drops the connection after every attempt, recording each retry wait, until it gives up. */
  async function retrySchedule(random: number) {
    const t = manualTimers();
    const conn = new RoomConnection(CODE, {
      check,
      takeJoinPass,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
      setTimer: t.setTimer,
      clearTimer: t.clearTimer,
      random: () => random,
      isOnline: () => true,
      watchNetwork: () => () => {},
    });
    conn.start();
    await settle();
    let ws = FakeSocket.latest();
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: host,
      peers: [],
      maxParticipants: 2,
      booth: DEFAULT_BOOTH,
    });
    const waits: number[] = [];
    for (let i = 0; i < 20; i++) {
      ws.serverClose(1006);
      if (conn.getState().phase === "ended") break;
      const retry = t.delays();
      expect(retry).toHaveLength(1);
      waits.push(retry[0]!);
      t.run(retry[0]!);
      await settle();
      ws = FakeSocket.latest();
    }
    return { waits, state: conn.getState() };
  }

  it("#12 P10: retries after 0.5, 1, 2, 4, 8, 10, 10 and 10 s, then gives up (Lost connection)", async () => {
    const { waits, state } = await retrySchedule(0.5); // no jitter
    expect(waits).toEqual([500, 1000, 2000, 4000, 8000, 10_000, 10_000, 10_000]);
    expect(state).toEqual({ phase: "ended", reason: "unreachable" });
  });

  it("#12 P10: each wait is spread by ±30%: 70% of the schedule at the earliest, 130% at the latest", async () => {
    const schedule = [500, 1000, 2000, 4000, 8000, 10_000, 10_000, 10_000];
    expect((await retrySchedule(0)).waits).toEqual(schedule.map((ms) => Math.round(ms * 0.7)));
    FakeSocket.reset();
    expect((await retrySchedule(1)).waits).toEqual(schedule.map((ms) => Math.round(ms * 1.3)));
  });
});

describe("#20 review: what the room refuses is put back on your screen", () => {
  const lobby = { ...DEFAULT_BOOTH, colours: { host: "pink" as const, guest: "blue" as const } };
  const inLobby = async () => {
    const conn = connect();
    const ws = await inRoom(conn, { you: host, peers: [guest], booth: lobby });
    return { conn, ws };
  };
  const stateOf = (conn: RoomConnection) => {
    const s = conn.getState();
    if (s.phase !== "in-room") throw new Error("not in the room");
    return s;
  };

  it("a colour the room didn't take (inside its 250 ms gap): it stays on your screen and goes again (changed by #84 P2: it used to go back to the room's, and your last pick was lost; #36 P3: Lime for Teal)", async () => {
    const { conn, ws } = await inLobby();
    conn.setColour("lime");
    expect(stateOf(conn).colourWish).toBe("lime");
    ws.serverSend({ type: "error", code: "rate-limited", message: "Too quick.", about: "colour" });
    expect(stateOf(conn).colourWish).toBe("lime");
  });

  it("a colour refused (your partner's): back to the room's, with no booth message needed (changed by #36 P3: Lime for Teal)", async () => {
    const { conn, ws } = await inLobby();
    conn.setColour("lime");
    ws.serverSend({ type: "error", code: "not-allowed", message: "Taken.", about: "colour" });
    expect(stateOf(conn).colourWish).toBeNull();
  });

  it("a refusal about something else (an activity) doesn't touch your colour (changed by #36 P3: Lime for Teal)", async () => {
    const { conn, ws } = await inLobby();
    conn.setColour("lime");
    ws.serverSend({ type: "error", code: "not-allowed", message: "No.", about: "activity" });
    expect(stateOf(conn).colourWish).toBe("lime");
  });

  it("a name refused (the activity started before it arrived): your tag goes back to the room's name", async () => {
    const { conn, ws } = await inLobby();
    conn.setName("Lex");
    expect(stateOf(conn).you.name).toBe("Lex");
    ws.serverSend({ type: "booth", booth: { ...lobby, step: "layout" }, by: "guest" });
    ws.serverSend({
      type: "error",
      code: "not-allowed",
      message: "Names can only be changed in the lobby.",
      about: "name",
    });
    expect(stateOf(conn).you.name).toBe("Alex");
  });
});

describe("#20 review: the step change is told the right way round", () => {
  it("lobby → Layout and Done → Layout (Go again) are moving on; Shoot → Layout is going back", async () => {
    const conn = connect();
    const ws = await inRoom(conn, { peers: [guest] });
    const change = () => (conn.getState() as { boothChange: string }).boothChange;
    ws.serverSend({ type: "booth", booth: { ...DEFAULT_BOOTH, step: "layout" }, by: "guest" });
    expect(change()).toBe("step");
    ws.serverSend({ type: "booth", booth: { ...DEFAULT_BOOTH, step: "shoot" }, by: "guest" });
    expect(change()).toBe("step");
    ws.serverSend({ type: "booth", booth: { ...DEFAULT_BOOTH, step: "layout" }, by: "guest" });
    expect(change()).toBe("back");
    ws.serverSend({ type: "booth", booth: { ...DEFAULT_BOOTH, step: "done" }, by: "guest" });
    ws.serverSend({ type: "booth", booth: { ...DEFAULT_BOOTH, step: "layout" }, by: "guest" });
    expect(change()).toBe("step");
  });
});

describe("#83 (#80 P21, P24): Doodle's Finish, Keep drawing and Lobby", () => {
  const inDoodle = (screen: "draw" | "done") => ({
    booth: { ...DEFAULT_BOOTH, step: "draw", activity: "draw", doodle: { page: 9, screen } },
  });
  const readies = (ws: FakeSocket) =>
    ws.messages.filter((m) => (m as { type?: string }).type === "set-ready");

  it("on the page: Finish (and taking it back) is a Ready naming it; Keep drawing and Lobby send nothing", async () => {
    const conn = connect();
    const ws = await inRoom(conn, inDoodle("draw"));
    conn.doodleReady("finish", true);
    conn.doodleReady("finish", false);
    conn.doodleReady("keep", true);
    conn.doodleReady("lobby", true);
    expect(readies(ws)).toEqual([
      { type: "set-ready", ready: true, layout: DEFAULT_BOOTH.layout, doodle: "finish" },
      { type: "set-ready", ready: false, layout: DEFAULT_BOOTH.layout, doodle: "finish" },
    ]);
  });

  it("on the last look: Keep drawing and Lobby; Finish sends nothing", async () => {
    const conn = connect();
    const ws = await inRoom(conn, inDoodle("done"));
    conn.doodleReady("finish", true);
    conn.doodleReady("keep", true);
    conn.doodleReady("lobby", false);
    expect(readies(ws)).toEqual([
      { type: "set-ready", ready: true, layout: DEFAULT_BOOTH.layout, doodle: "keep" },
      { type: "set-ready", ready: false, layout: DEFAULT_BOOTH.layout, doodle: "lobby" },
    ]);
  });

  it("outside Doodle (the lobby): nothing", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    conn.doodleReady("finish", true);
    conn.doodleReady("lobby", true);
    expect(readies(ws)).toEqual([]);
  });
});
