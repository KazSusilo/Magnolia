import { DEFAULT_BOOTH, type Peer, type Role, type Signal } from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { CallController } from "@/features/call/call";
import { resetAnalytics, setBooth, startAnalytics } from "@/lib/analytics";
import { FakeStream, asStream } from "@/test/fakeMedia";
import type { RoomEvent, RoomState } from "./connection";
import { resetRoomStats, RoomStats } from "./roomStats";

/**
 * #52 (the owner's question: "8 hours, then the room dies, and they're still on the site sleeping?"): a date's length
 * and the call's quality are sent when the room ends, not only when the tab closes (which may be the next morning,
 * or never).
 */
const BOOTH = "k3m9x2pq7rtz4wcd";
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
const MIN = 60_000;
let sent: Array<{ event: string; props: Record<string, unknown> }>;
let now: number;
const flush = () => new Promise((r) => setTimeout(r, 0));
const events = (name: string) => sent.filter((s) => s.event === name).map((s) => s.props);

beforeEach(async () => {
  resetAnalytics();
  resetRoomStats();
  sent = [];
  now = 1_000_000;
  startAnalytics({
    key: "phc_test",
    load: async () => ({
      init: () => {},
      capture: (event: string, props: Record<string, unknown>) => void sent.push({ event, props }),
    }),
  });
  await flush();
});

const inRoom: RoomState = {
  phase: "in-room",
  you: host,
  peers: [guest],
  reconnecting: false,
  notice: null,
  booth: DEFAULT_BOOTH,
  colourWish: null,
  boothChangedBy: null,
  boothChange: null,
  clockOffset: 0,
};
function inDate() {
  const s = new RoomStats(() => now);
  s.welcome({ you: host, boothId: BOOTH, openedAt: 0, at: 0 });
  return s;
}

describe("the room ends while you're still on the page", () => {
  it.each([
    ["the 8 hours are up", { phase: "ended", reason: "session-ended" }],
    [
      "it ended while you were away (a sleeping laptop)",
      { phase: "ended", reason: "failed", failure: { ok: false, problem: "room-ended" } },
    ],
    ["you left", { phase: "ended", reason: "left" }],
  ] as const)(
    "%s: date_ended at that moment, not when the tab closes hours later",
    async (_, ended) => {
      const s = inDate();
      now += 8 * 60 * MIN;
      s.update(inRoom, ended as unknown as RoomState);
      now += 6 * 60 * MIN; // asleep on "This room has ended"
      s.end();
      await flush();
      expect(events("date_ended")).toEqual([{ booth: BOOTH, minutes: 480, lang: "en" }]);
    },
  );

  it("a connection that gave up (you may Try again and get back in) waits for the tab to close", async () => {
    const s = inDate();
    now += 30 * MIN;
    s.update(inRoom, { phase: "ended", reason: "unreachable" });
    await flush();
    expect(events("date_ended")).toEqual([]);
    now += 10 * MIN;
    s.end();
    await flush();
    expect(events("date_ended")).toEqual([{ booth: BOOTH, minutes: 40, lang: "en" }]);
  });
});

describe("the call's quality when the room ends", () => {
  it("sent as the room ends (with the booth), once", async () => {
    const listeners = new Set<() => void>();
    const roomEvents = new Set<(e: RoomEvent) => void>();
    const signals = new Set<(s: Signal, from: Role) => void>();
    const room = {
      state: inRoom as RoomState,
      getState: () => room.state,
      subscribe: (fn: () => void) => (listeners.add(fn), () => listeners.delete(fn)),
      onRoomEvent: (fn: (e: RoomEvent) => void) => (
        roomEvents.add(fn),
        () => roomEvents.delete(fn)
      ),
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
        videoSample: async () => ({ shortSide: 720, fps: 30, msSinceFrame: 0 }),
      }),
    });
    setBooth(BOOTH);
    roomEvents.forEach((fn) => fn({ type: "welcome", you: host, peers: [guest] }));
    await c.turnOnCamera();
    signals.forEach((fn) =>
      fn({ kind: "media", session: "theirs0000000001", camera: true, mic: false }, "guest"),
    );
    await c.videoSample();
    room.state = { phase: "ended", reason: "session-ended" };
    listeners.forEach((fn) => fn());
    await flush();
    expect(events("call_quality")).toEqual([{ booth: BOOTH, best: "720", lang: "en" }]);
    c.destroy();
    await flush();
    expect(events("call_quality")).toHaveLength(1);
  });
});
