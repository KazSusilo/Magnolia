import { DEFAULT_BOOTH, type ActivityId } from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSocket, manualTimers } from "@/test/fakeSocket";
import { RoomConnection, type ConnectionDeps } from "./connection";

/** #30 picks, Random and your local time (tests written from docs/specs/30-ui-revamp.md before the code). */
const CODE = "ABCDEF";
let timers: ReturnType<typeof manualTimers>;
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
    ...deps,
  });
  conn.start();
  return conn;
}

async function inRoom(
  conn: RoomConnection,
  picks: { host: ActivityId; guest: ActivityId } = { host: "photobooth", guest: "photobooth" },
) {
  await settle();
  const ws = FakeSocket.latest();
  ws.serverOpen();
  ws.serverSend({
    type: "welcome",
    you: { role: "host", name: "Alex" },
    peers: [],
    maxParticipants: 2,
    booth: { ...DEFAULT_BOOTH, picks },
    at: 0,
  });
  expect(conn.getState().phase).toBe("in-room");
  return ws;
}

beforeEach(() => {
  FakeSocket.reset();
  timers = manualTimers();
});

describe("#30 P15: your own pick", () => {
  it("picking sends your pick; picking the one you're already on sends nothing", async () => {
    const conn = connect();
    const ws = await inRoom(conn, { host: "photobooth", guest: "questions" });
    conn.setActivity("photobooth");
    expect(ws.messages.filter((m) => m.type === "set-activity")).toEqual([]);
    conn.setActivity("questions");
    expect(ws.messages.at(-1)).toEqual({ type: "set-activity", activity: "questions" });
  });

  it("Ready in the lobby names your own pick (not your partner's)", async () => {
    const conn = connect();
    const ws = await inRoom(conn, { host: "draw", guest: "photobooth" });
    conn.setReady(true);
    expect(ws.messages.at(-1)).toMatchObject({ type: "set-ready", activity: "draw" });
  });
});

describe("#30 P17: Random", () => {
  it("asks the room (the room chooses)", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    conn.roll();
    expect(ws.messages.at(-1)).toEqual({ type: "roll" });
  });
});

describe("#30 P11: your local time", () => {
  it("the hello carries your UTC offset in minutes (UTC+9 is 540)", async () => {
    connect({ getOffset: () => 540 });
    await settle();
    const ws = FakeSocket.latest();
    ws.serverOpen();
    expect(ws.messages.find((m) => m.type === "hello")).toMatchObject({ offset: 540 });
  });

  it("…or null if you've switched it off", async () => {
    connect({ getOffset: () => null });
    await settle();
    const ws = FakeSocket.latest();
    ws.serverOpen();
    expect(ws.messages.find((m) => m.type === "hello")).toMatchObject({ offset: null });
  });

  it("switching it off or on tells the room", async () => {
    const conn = connect();
    const ws = await inRoom(conn);
    conn.setTime(null);
    expect(ws.messages.at(-1)).toEqual({ type: "set-time", offset: null });
    conn.setTime(-300);
    expect(ws.messages.at(-1)).toEqual({ type: "set-time", offset: -300 });
  });
});
