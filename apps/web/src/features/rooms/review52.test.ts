import {
  DEFAULT_BOOTH,
  type BoothState,
  type Peer,
  type Role,
  type Signal,
} from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { CallController } from "@/features/call/call";
import { worstRoute } from "@/features/call/peer";
import {
  cleanErrorMessage,
  cleanEvent,
  getBooth,
  resetAnalytics,
  setBooth,
  startAnalytics,
} from "@/lib/analytics";
import { FakeSocket, manualTimers } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import type { CheckResult } from "./api";
import { RoomConnection, type RoomEvent, type RoomState } from "./connection";
import { resetRoomStats, RoomStats } from "./roomStats";

/** #52 independent review: its findings, each a failing test first. */
const BOOTH = "k3m9x2pq7rtz4wcd";
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
let sent: Array<{ event: string; props: Record<string, unknown> }>;
const flush = () => new Promise((r) => setTimeout(r, 0));
const events = (name: string) => sent.filter((s) => s.event === name).map((s) => s.props);

beforeEach(async () => {
  resetAnalytics();
  resetRoomStats();
  sent = [];
  startAnalytics({
    key: "phc_test",
    load: async () => ({
      init: () => {},
      capture: (event: string, props: Record<string, unknown>) => void sent.push({ event, props }),
    }),
  });
  await flush();
});

function inRoom(you: Peer, booth: Partial<BoothState> = {}): RoomState {
  return {
    phase: "in-room",
    you,
    peers: [],
    reconnecting: false,
    notice: null,
    booth: { ...DEFAULT_BOOTH, ...booth },
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  };
}
const welcome = (you: Peer, seatKey?: string) => ({
  you,
  boothId: BOOTH,
  openedAt: 0,
  at: 1000,
  ...(seatKey ? { seatKey } : {}),
});

describe("review (medium): hours_apart once a booth, even when the host reloads", () => {
  it("sent by the one who joined on a new seat; a host's page (any number of reloads) never sends it", async () => {
    for (let reload = 0; reload < 3; reload++) {
      resetRoomStats(); // (a new page load)
      const h = new RoomStats();
      h.welcome(welcome(host));
      h.update(inRoom(host), inRoom(host, { times: { host: 60, guest: -420 } }));
    }
    const g = new RoomStats();
    g.welcome(welcome(guest, "k".repeat(43)));
    g.update(inRoom(guest), inRoom(guest, { times: { host: 60, guest: -420 } }));
    await flush();
    expect(events("hours_apart")).toEqual([{ booth: BOOTH, hours: 8, lang: "en" }]);
  });

  it("the guest coming back to their seat (a reload: no new key) doesn't send it again", async () => {
    const g = new RoomStats();
    g.welcome(welcome(guest));
    g.update(inRoom(guest), inRoom(guest, { times: { host: 60, guest: -420 } }));
    await flush();
    expect(events("hours_apart")).toEqual([]);
  });
});

describe("review (low): reconnects and reloads", () => {
  it("a reconnect while the shoot is still stopped isn't another retake", async () => {
    const s = new RoomStats();
    s.welcome(welcome(host));
    const stopped = inRoom(host, {
      step: "shoot",
      shoot: { ...DEFAULT_BOOTH.shoot, stopped: { by: "host", reason: "stop" } },
    });
    s.update(inRoom(host, { step: "lobby" }), inRoom(host, { step: "shoot" }));
    s.update(inRoom(host, { step: "shoot" }), stopped);
    s.update(stopped, { phase: "connecting" });
    s.update({ phase: "connecting" }, stopped);
    s.update(stopped, inRoom(host, { step: "done" }));
    await flush();
    expect(events("photobooth_done")[0]!.retakes).toBe(1);
  });

  it("finished after a reload (the start was on the page before): no made-up seconds, still counted", async () => {
    const s = new RoomStats(() => 9_999_999_999);
    s.welcome(welcome(host));
    s.update({ phase: "connecting" }, inRoom(host, { step: "style" }));
    s.update(inRoom(host, { step: "style" }), inRoom(host, { step: "done" }));
    await flush();
    expect(events("activity_finished")).toEqual([
      { booth: BOOTH, activity: "photobooth", lang: "en" },
    ]);
  });

  it("ending one page's stats doesn't clear the booth another one set", async () => {
    const old = new RoomStats();
    const current = new RoomStats();
    current.welcome(welcome(host));
    old.end();
    expect(getBooth()).toBe(BOOTH);
  });
});

describe("review (low, dev): started, stopped and started again (React's strict mode)", () => {
  it("the date's end is still sent once", async () => {
    const timers = manualTimers();
    const conn = new RoomConnection("ABCDEF", {
      check: async () => ({ ok: true }) as CheckResult,
      takeJoinPass: () => false,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      isOnline: () => true,
      watchNetwork: () => () => {},
    });
    conn.start();
    conn.destroy();
    conn.start();
    await flush();
    const ws = FakeSocket.latest();
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: host,
      peers: [],
      maxParticipants: 2,
      booth: DEFAULT_BOOTH,
      boothId: BOOTH,
      openedAt: 0,
    });
    conn.destroy();
    await flush();
    expect(events("date_ended")).toHaveLength(1);
  });
});

describe("review (medium): call_quality has the booth, and is sent when the tab closes", () => {
  /** A call that's connected, your partner's video at `short` dots on its short side. */
  async function call(short: number) {
    const events = new Set<(e: RoomEvent) => void>();
    const signals = new Set<(s: Signal, from: Role) => void>();
    const room = {
      state: inRoom(host) as RoomState,
      getState: () => room.state,
      subscribe: () => () => {},
      onRoomEvent: (fn: (e: RoomEvent) => void) => (events.add(fn), () => events.delete(fn)),
      onSignal: (fn: (s: Signal, from: Role) => void) => (
        signals.add(fn),
        () => signals.delete(fn)
      ),
      sendSignal: () => {},
    };
    let sessions = 0;
    const c = new CallController(room, {
      openCamera: async () => ({ ok: true, stream: asStream(new FakeStream()), hasMic: true }),
      newSession: () => `mine${String(++sessions).padStart(12, "0")}`,
      createLink: (opts) => ({
        session: opts.session,
        setLocalStream: () => {},
        handle: async () => {},
        close: () => {},
        videoSample: async () => ({ shortSide: short, fps: 30, msSinceFrame: 0 }),
      }),
    });
    events.forEach((fn) => fn({ type: "welcome", you: host, peers: [guest] }));
    await c.turnOnCamera();
    signals.forEach((fn) =>
      fn({ kind: "media", session: "theirs0000000001", camera: true, mic: false }, "guest"),
    );
    await c.videoSample();
    return c;
  }

  it("closing the tab sends it (once, even if the page then tidies up)", async () => {
    setBooth(BOOTH);
    const c = await call(720);
    window.dispatchEvent(new Event("pagehide"));
    await flush();
    expect(events("call_quality")).toEqual([{ booth: BOOTH, best: "720", lang: "en" }]);
    c.destroy();
    await flush();
    expect(events("call_quality")).toHaveLength(1);
  });

  it("the booth is kept even if the room's stats ended first (leaving inside the app)", async () => {
    setBooth(BOOTH);
    const c = await call(1080);
    setBooth(null);
    c.destroy();
    await flush();
    expect(events("call_quality")).toEqual([{ booth: BOOTH, best: "1080", lang: "en" }]);
  });
});

describe("review (medium): the route is the worse of both ends", () => {
  it.each([
    ["host", "host", "host"],
    ["host", "relay", "relay"],
    ["relay", "srflx", "relay"],
    ["host", "srflx", "srflx"],
    ["prflx", "host", "prflx"],
    [null, "srflx", "srflx"],
    [null, null, null],
  ] as const)("%s + %s → %s", (a, b, want) => {
    expect(worstRoute(a, b)).toBe(want);
  });
});

describe("review (low): error messages and the IP", () => {
  it("long key-like words and paths are blanked (seat keys, device IDs, /room/abcdef)", () => {
    const m = cleanErrorMessage(
      "bad key AbCdEfGhIjKlMnOpQrStUvWxYz_-AbCdEfGhIjKlMnOp at /room/abcdef now",
    );
    expect(m).not.toContain("AbCdEfGh");
    expect(m).not.toContain("abcdef");
    expect(m).toContain("bad key");
  });

  it("every event asks PostHog not to look up a location", () => {
    const out = cleanEvent({ uuid: "u", event: "booth_created", properties: { booth: BOOTH } });
    expect((out!.properties as Record<string, unknown>).$geoip_disable).toBe(true);
  });
});
