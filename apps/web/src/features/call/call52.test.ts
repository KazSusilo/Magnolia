import { DEFAULT_BOOTH, type Peer, type Role, type Signal } from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import type { RoomEvent, RoomState } from "@/features/rooms/connection";
import { resetAnalytics, setBooth, startAnalytics } from "@/lib/analytics";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { CallController } from "./call";
import type { OpenResult } from "./media";
import type { PeerLinkOptions } from "./peer";

/** #52 P4: the call's events (camera, video, quality), tests first. The room, camera and links are pretend. */
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
const BOOTH = "k3m9x2pq7rtz4wcd";

let sent: Array<{ event: string; props: Record<string, unknown> }>;
let links: Array<{ opts: PeerLinkOptions }>;
let cameraResult: OpenResult;
let route: "host" | "srflx" | "prflx" | "relay" | null;
let short: number | null;
let now: number;

function fakeRoom() {
  const events = new Set<(e: RoomEvent) => void>();
  const signals = new Set<(s: Signal, from: Role) => void>();
  const room = {
    state: { phase: "connecting" } as RoomState,
    getState: () => room.state,
    subscribe: () => () => {},
    onRoomEvent: (fn: (e: RoomEvent) => void) => (events.add(fn), () => events.delete(fn)),
    onSignal: (fn: (s: Signal, from: Role) => void) => (signals.add(fn), () => signals.delete(fn)),
    sendSignal: () => {},
    emit(e: RoomEvent) {
      if (e.type === "welcome")
        room.state = {
          phase: "in-room",
          you: e.you,
          peers: e.peers,
          reconnecting: false,
          notice: null,
          booth: DEFAULT_BOOTH,
          colourWish: null,
          boothChangedBy: null,
          clockOffset: 0,
          boothChange: null,
        };
      events.forEach((fn) => fn(e));
    },
    signal: (s: Signal, from: Role) => signals.forEach((fn) => fn(s, from)),
  };
  return room;
}
let sessions = 0;
function controller() {
  const room = fakeRoom();
  const c = new CallController(room, {
    openCamera: () => Promise.resolve(cameraResult),
    newSession: () => `mine${String(++sessions).padStart(12, "0")}`,
    now: () => now,
    createLink: (opts) => {
      links.push({ opts });
      opts.onState("connecting");
      return {
        session: opts.session,
        setLocalStream: () => {},
        handle: async () => {},
        close: () => {},
        route: async () => route,
        videoSample: async () =>
          short === null ? null : { shortSide: short, fps: 30, msSinceFrame: 0 },
      };
    },
  });
  return { c, room };
}
const theyJoin = (session = "theirs0000000001"): Signal => ({
  kind: "media",
  session,
  camera: true,
  mic: false,
});
const flush = () => new Promise((r) => setTimeout(r, 0));
const events = (name: string) => sent.filter((s) => s.event === name).map((s) => s.props);

beforeEach(async () => {
  resetAnalytics();
  sent = [];
  links = [];
  route = "srflx";
  short = null;
  now = 1_000_000;
  cameraResult = { ok: true, stream: asStream(new FakeStream()), hasMic: true };
  startAnalytics({
    key: "phc_test",
    load: async () => ({
      init: () => {},
      capture: (event: string, props: Record<string, unknown>) => void sent.push({ event, props }),
    }),
  });
  await flush();
  setBooth(BOOTH);
});

async function inCall() {
  const { c, room } = controller();
  room.emit({ type: "welcome", you: host, peers: [guest] });
  await c.turnOnCamera();
  room.signal(theyJoin(), "guest");
  return { c, room, link: () => links.at(-1)! };
}

describe("#52 P4: camera_result", () => {
  it.each([
    [{ ok: true, stream: null, hasMic: true }, "allowed"],
    [{ ok: false, problem: "denied" }, "refused"],
    [{ ok: false, problem: "no-camera" }, "none"],
    [{ ok: false, problem: "in-use" }, "error"],
    [{ ok: false, problem: "unknown" }, "error"],
  ] as const)("%o → %s", async (result, want) => {
    cameraResult = (
      result.ok ? { ...result, stream: asStream(new FakeStream()) } : result
    ) as OpenResult;
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    await flush();
    expect(events("camera_result")).toEqual([{ result: want, lang: "en" }]);
  });
});

describe("#52 P4: video_connected, video_failed, video_dropped, video_back, try_again_pressed", () => {
  it("connected: how long it took (whole seconds), and the route (srflx: through a router), with the booth", async () => {
    const { link } = await inCall();
    now += 4_400;
    link().opts.onState("connected");
    await flush();
    expect(events("video_connected")).toEqual([
      { booth: BOOTH, connect_s: 4, route: "through-a-router", lang: "en" },
    ]);
  });

  it.each([
    ["host", "direct"],
    ["prflx", "through-a-router"],
    ["relay", "relay"],
  ] as const)("route %s → %s", async (r, want) => {
    route = r;
    const { link } = await inCall();
    link().opts.onState("connected");
    await flush();
    expect(events("video_connected")[0]!.route).toBe(want);
  });

  it("once per page: a drop then back is video_dropped then video_back, not a second video_connected", async () => {
    const { link } = await inCall();
    link().opts.onState("connected");
    link().opts.onState("connecting");
    link().opts.onState("connected");
    await flush();
    expect(events("video_connected")).toHaveLength(1);
    expect(events("video_dropped")).toEqual([{ booth: BOOTH, lang: "en" }]);
    expect(events("video_back")).toEqual([{ booth: BOOTH, lang: "en" }]);
  });

  it("never connected and gave up: video_failed (once); then Try again: try_again_pressed", async () => {
    const { c, link } = await inCall();
    link().opts.onState("failed");
    link().opts.onState("failed");
    c.retry();
    await flush();
    expect(events("video_failed")).toEqual([{ booth: BOOTH, lang: "en" }]);
    expect(events("try_again_pressed")).toEqual([{ booth: BOOTH, lang: "en" }]);
    expect(events("video_dropped")).toEqual([]);
  });

  it("a connecting link that isn't connected yet isn't a drop", async () => {
    await inCall();
    await flush();
    expect(events("video_dropped")).toEqual([]);
    expect(events("video_connected")).toEqual([]);
  });
});

describe("#52 P4: call_quality", () => {
  it("when you leave: the best your partner's video reached (480, 720, 1080)", async () => {
    const { c, link } = await inCall();
    link().opts.onState("connected");
    short = 480;
    await c.videoSample();
    short = 720;
    await c.videoSample();
    short = 360;
    await c.videoSample();
    c.destroy();
    await flush();
    expect(events("call_quality")).toEqual([{ booth: BOOTH, best: "720", lang: "en" }]);
  });

  it("no video ever: no call_quality", async () => {
    const { c } = await inCall();
    c.destroy();
    await flush();
    expect(events("call_quality")).toEqual([]);
  });
});
