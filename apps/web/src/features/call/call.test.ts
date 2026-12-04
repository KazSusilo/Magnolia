import { LIMITS, type Peer, type Role, type Signal } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomEvent, RoomState } from "@/features/rooms/connection";
import { FakeStream, FakeTrack, asStream } from "@/test/fakeMedia";
import { CallController, type CallDeps } from "./call";
import type { OpenResult } from "./media";
import type { PeerLinkOptions } from "./peer";

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

/** A pretend room connection the test can drive. */
function fakeRoom(state: RoomState = { phase: "connecting" }) {
  const events = new Set<(e: RoomEvent) => void>();
  const stateListeners = new Set<() => void>();
  const signals = new Set<(s: Signal, from: Role) => void>();
  const room = {
    state,
    sent: [] as Signal[],
    getState: () => room.state,
    subscribe: (fn: () => void) => (stateListeners.add(fn), () => stateListeners.delete(fn)),
    setState(next: RoomState) {
      room.state = next;
      stateListeners.forEach((fn) => fn());
    },
    onRoomEvent: (fn: (e: RoomEvent) => void) => (events.add(fn), () => events.delete(fn)),
    onSignal: (fn: (s: Signal, from: Role) => void) => (signals.add(fn), () => signals.delete(fn)),
    sendSignal: (s: Signal) => room.sent.push(s),
    emit(e: RoomEvent) {
      if (e.type === "welcome")
        room.state = {
          phase: "in-room",
          you: e.you,
          peers: e.peers,
          reconnecting: false,
          notice: null,
        };
      events.forEach((fn) => fn(e));
    },
    signal(s: Signal, from: Role) {
      signals.forEach((fn) => fn(s, from));
    },
    listeners: () => events.size + signals.size + stateListeners.size,
  };
  return room;
}

interface FakeLink {
  opts: PeerLinkOptions;
  streams: Array<MediaStream | null>;
  handled: Signal[];
  closed: boolean;
}

let links: FakeLink[];
let cameraResult: OpenResult;
let sessions: number;

function controller(room = fakeRoom(), extra: Partial<CallDeps> = {}) {
  const c = new CallController(room, {
    ...extra,
    openMedia: extra.openMedia ?? (() => Promise.resolve(cameraResult)),
    newSession: () => `mine${String(++sessions).padStart(12, "0")}`,
    createLink: (opts) => {
      const l: FakeLink = { opts, streams: [], handled: [], closed: false };
      links.push(l);
      opts.onState("connecting");
      return {
        session: opts.session,
        setLocalStream: (s) => l.streams.push(s),
        handle: async (s) => {
          l.handled.push(s);
        },
        close: () => {
          l.closed = true;
        },
      };
    },
  });
  return { c, room };
}

/** The partner announcing they're in the call. */
const theyJoin = (session = "theirs0000000001", camera = true, mic = false): Signal => ({
  kind: "media",
  session,
  camera,
  mic,
});

beforeEach(() => {
  links = [];
  sessions = 0;
  cameraResult = { ok: true, stream: asStream(new FakeStream()), hasMic: true };
});

describe("consent: nothing happens until you press 'Join call' (or 'Join with sound only')", () => {
  it("your partner being in the call doesn't make your browser connect or say anything", () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    room.signal(theyJoin(), "guest");
    expect(links).toHaveLength(0); // no connection, so none of your network addresses are shared
    expect(room.sent).toEqual([]); // not even an announcement
    expect(c.getState().partnerMedia).toEqual({ camera: true, mic: false }); // you can see they're in
  });

  it("the camera never opens by itself", () => {
    const open = vi.fn();
    const room = fakeRoom();
    new CallController(room, { openMedia: open });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    room.signal(theyJoin(), "guest");
    expect(open).not.toHaveBeenCalled();
  });

  it("you join the call: you announce yourself (mic muted), and connect once your partner is in too", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    expect(room.sent).toEqual([
      { kind: "media", session: "mine000000000001", camera: true, mic: false },
    ]);
    expect(links).toHaveLength(0); // partner hasn't joined yet
    room.signal(theyJoin(), "guest");
    expect(links).toHaveLength(1);
    expect(links[0]!.opts).toMatchObject({
      session: "mine000000000001",
      remoteSession: "theirs0000000001",
      polite: false,
    });
    expect(links[0]!.streams).toHaveLength(1);
    expect(c.getState().link).toBe("connecting");
  });

  it("partner in first, you second: connects when you join", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: guest, peers: [host] });
    room.signal(theyJoin(), "host");
    await c.joinCall();
    expect(links).toHaveLength(1);
    expect(links[0]!.opts.polite).toBe(true); // the guest is the polite side
  });
});

describe("staying in sync without loops", () => {
  it("a NEW session from the partner (they reconnected) gets a fresh connection, and our announcement again", async () => {
    const { room, c } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin("theirs0000000001"), "guest");
    const before = room.sent.length;
    room.signal(theyJoin("theirs0000000002"), "guest");
    expect(links).toHaveLength(2);
    expect(links[0]!.closed).toBe(true);
    expect(links[1]!.opts.remoteSession).toBe("theirs0000000002");
    expect(room.sent.slice(before)).toEqual([
      { kind: "media", session: "mine000000000001", camera: true, mic: false }, // same session: no loop
    ]);
  });

  it("the same session again (they switched camera/mic) changes nothing but the icons", async () => {
    const { room, c } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin(), "guest");
    const sentBefore = room.sent.length;
    room.signal(theyJoin("theirs0000000001", false, true), "guest");
    expect(links).toHaveLength(1);
    expect(room.sent.length).toBe(sentBefore);
    expect(c.getState().partnerMedia).toEqual({ camera: false, mic: true });
  });

  it("two browsers answering each other's announcements settle immediately (no endless restarts)", async () => {
    // Wire two controllers together through pretend rooms.
    const a = controller();
    const b = controller();
    a.room.sendSignal = (s) => {
      a.room.sent.push(s);
      b.room.signal(s, "host");
      return 0;
    };
    b.room.sendSignal = (s) => {
      b.room.sent.push(s);
      a.room.signal(s, "guest");
      return 0;
    };
    a.room.emit({ type: "welcome", you: host, peers: [guest] });
    b.room.emit({ type: "welcome", you: guest, peers: [host] });
    await a.c.joinCall();
    await b.c.joinCall();
    expect(links).toHaveLength(2); // one each
    expect(a.room.sent.length + b.room.sent.length).toBeLessThanOrEqual(4);
  });

  it("partner leaves: the connection closes and their video goes", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin(), "guest");
    links[0]!.opts.onRemoteStream({} as MediaStream);
    room.emit({ type: "peer-left", role: "guest" });
    expect(links[0]!.closed).toBe(true);
    expect(c.getState()).toMatchObject({ remote: null, partnerMedia: null, link: "idle" });
  });

  it("partner comes back on a new connection: we announce a new session so they hear we're in", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin(), "guest");
    room.emit({ type: "peer-joined", peer: guest, takeover: false });
    expect(links[0]!.closed).toBe(true);
    expect(room.sent.at(-1)).toMatchObject({ kind: "media", session: "mine000000000002" });
    room.signal(theyJoin("theirs0000000002"), "guest");
    expect(links).toHaveLength(2);
  });

  it("we reconnect (a new welcome): a new session is announced too", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    expect(room.sent.at(-1)).toMatchObject({ session: "mine000000000002" });
  });

  it("…but if you never joined the call, reconnecting announces nothing", () => {
    const { room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    room.emit({ type: "peer-joined", peer: guest, takeover: false });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    expect(room.sent).toEqual([]);
  });

  it("states and video from an old (replaced) connection are ignored", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin("theirs0000000001"), "guest");
    const old = links[0]!;
    room.signal(theyJoin("theirs0000000002"), "guest");
    old.opts.onState("failed");
    old.opts.onRemoteStream({} as MediaStream);
    expect(c.getState()).toMatchObject({ link: "connecting", remote: null });
  });

  it("setup messages go to the connection; a message 'from' our own role is ignored", async () => {
    const { room, c } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin(), "guest");
    const offer: Signal = {
      kind: "description",
      session: "theirs0000000001",
      description: { type: "offer", sdp: "v=0" },
    };
    room.signal(offer, "guest");
    room.signal(offer, "host");
    expect(links[0]!.handled).toEqual([offer]);
  });

  it("no video support at all: 'couldn't connect', not a crash", async () => {
    const room = fakeRoom();
    const c = new CallController(room, {
      openMedia: () => Promise.resolve(cameraResult),
      createLink: () => {
        throw new ReferenceError("RTCPeerConnection is not defined");
      },
    });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin(), "guest");
    expect(c.getState().link).toBe("failed");
  });

  it("Try again after giving up starts a fresh connection", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin(), "guest");
    links[0]!.opts.onState("failed");
    c.retry();
    expect(links).toHaveLength(2);
    expect(c.getState().link).toBe("connecting");
    // A NEW session, announced, so the partner rebuilds their side too (either of you can press Try again).
    expect(links[1]!.opts.session).toBe("mine000000000002");
    expect(room.sent.at(-1)).toMatchObject({ kind: "media", session: "mine000000000002" });
  });
});

describe("your camera and mic", () => {
  it("blocked camera: shows the reason, announces nothing; Try again asks again", async () => {
    cameraResult = { ok: false, problem: "denied" };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    expect(c.getState()).toMatchObject({ problem: "denied", local: null, starting: false });
    expect(room.sent).toEqual([]);
    cameraResult = { ok: true, stream: asStream(new FakeStream()), hasMic: true };
    await c.joinCall();
    expect(c.getState()).toMatchObject({ problem: null, camera: true });
  });

  it("unmute / camera off flip the tracks and tell the partner (same session)", async () => {
    const stream = new FakeStream();
    cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    c.setMic(true);
    expect(stream.getAudioTracks()[0]!.enabled).toBe(true);
    expect(room.sent.at(-1)).toEqual({
      kind: "media",
      session: "mine000000000001",
      mic: true,
      camera: true,
    });
    c.setCamera(false);
    expect(stream.getVideoTracks()[0]!.enabled).toBe(false);
    expect(room.sent.at(-1)).toMatchObject({ mic: true, camera: false });
  });

  it("no microphone: the mic can't be turned on", async () => {
    cameraResult = { ok: true, stream: asStream(new FakeStream(["video"])), hasMic: false };
    const { c } = controller();
    await c.joinCall();
    c.setMic(true);
    expect(c.getState().mic).toBe(false);
  });

  it("pressing the button twice only opens the camera once", async () => {
    const open = vi.fn(() => Promise.resolve(cameraResult));
    const c = new CallController(fakeRoom(), { openMedia: open });
    await Promise.all([c.joinCall(), c.joinCall()]);
    expect(open).toHaveBeenCalledOnce();
  });

  it("leaving the page turns the camera off and stops listening to the room", async () => {
    const stream = new FakeStream();
    cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin(), "guest");
    c.destroy();
    expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
    expect(links[0]!.closed).toBe(true);
    expect(room.listeners()).toBe(0);
  });

  it("leaving while the camera is still opening: it's turned off as soon as it opens", async () => {
    const stream = new FakeStream();
    let resolve!: (r: OpenResult) => void;
    const c = new CallController(fakeRoom(), {
      openMedia: () => new Promise((r) => (resolve = r)),
    });
    const opening = c.joinCall();
    c.destroy();
    resolve({ ok: true, stream: asStream(stream), hasMic: true });
    await opening;
    expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
  });
});

describe("attacks from the partner's side", () => {
  it("nothing your partner sends can open your camera or mic: only your own click does", async () => {
    const open = vi.fn(() => Promise.resolve(cameraResult));
    const { c, room } = controller(fakeRoom(), { openMedia: open });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    // Before you join: every kind of message they could send.
    room.signal(theyJoin("theirs0000000001", true, true), "guest");
    room.signal(theyJoin("theirs0000000002", false, false), "guest");
    room.signal(
      {
        kind: "description",
        session: "theirs0000000002",
        description: { type: "offer", sdp: "v=0" },
      },
      "guest",
    );
    room.signal({ kind: "candidate", session: "theirs0000000002", candidate: null }, "guest");
    expect(open).not.toHaveBeenCalled();
    expect(c.getState().local).toBeNull();
    // After joining with sound only: their messages never add your camera.
    cameraResult = { ok: true, stream: asStream(new FakeStream(["audio"])), hasMic: true };
    await c.joinCall({ camera: false });
    expect(open).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 5; i++)
      room.signal(theyJoin(`later${String(i).padStart(11, "0")}`, true, true), "guest");
    expect(open).toHaveBeenCalledTimes(1);
    expect(c.getState()).toMatchObject({ hasCamera: false, mic: false }); // and your mic stays muted
  });
});

describe("the review's privacy and cost fixes", () => {
  it("a DIFFERENT person taking your partner's seat: you leave the call (camera off, nothing more sent)", async () => {
    const stream = new FakeStream();
    cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.signal(theyJoin(), "guest");
    const sentBefore = room.sent.length;
    room.emit({ type: "peer-joined", peer: { role: "guest", name: "Stranger" }, takeover: true });
    expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
    expect(links[0]!.closed).toBe(true);
    expect(c.getState()).toMatchObject({ local: null, notice: "new-person", link: "idle" });
    // The stranger announcing themselves gets them nothing: no new link, no announcement from us.
    room.signal(theyJoin("stranger00000001"), "guest");
    expect(links).toHaveLength(1);
    expect(room.sent.length).toBe(sentBefore);
  });

  it("…and turning the camera on again clears the notice", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.emit({ type: "peer-joined", peer: guest, takeover: true });
    await c.joinCall();
    expect(c.getState()).toMatchObject({ notice: null, camera: true });
  });

  it("the same partner coming back (not a takeover) keeps you in the call", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.emit({ type: "peer-joined", peer: guest, takeover: false });
    expect(c.getState().local).not.toBeNull();
    expect(room.sent.at(-1)).toMatchObject({ kind: "media", camera: true });
  });

  it("the booth ending (refreshed, session over, opened elsewhere) turns the camera off", async () => {
    for (const ended of [
      { phase: "ended", reason: "removed" },
      { phase: "ended", reason: "replaced" },
      { phase: "moved", code: "GHJKLM" },
    ] as RoomState[]) {
      const stream = new FakeStream();
      cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
      const { c, room } = controller();
      room.emit({ type: "welcome", you: host, peers: [guest] });
      await c.joinCall();
      room.setState(ended);
      expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
      expect(c.getState().local).toBeNull();
    }
  });

  it(`a partner can't make us rebuild the call more than ${LIMITS.maxPartnerSessionsPerMinute} times a minute`, async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    for (let i = 0; i < 50; i++)
      room.signal(theyJoin(`theirs${String(i).padStart(10, "0")}`), "guest");
    expect(links.length).toBe(LIMITS.maxPartnerSessionsPerMinute);
    expect(room.sent.length).toBeLessThanOrEqual(1 + LIMITS.maxPartnerSessionsPerMinute);
  });
});

describe("audit fixes (tests written before the fix)", () => {
  /** A camera prompt the test answers later. */
  function slowCamera(room = fakeRoom()) {
    let answer!: (r: OpenResult) => void;
    const c = new CallController(room, {
      openMedia: () => new Promise((r) => (answer = r)),
      newSession: () => `mine${String(++sessions).padStart(12, "0")}`,
      createLink: (opts) => {
        links.push({ opts, streams: [], handled: [], closed: false });
        return {
          session: opts.session,
          setLocalStream: () => {},
          handle: async () => {},
          close: () => {},
        };
      },
    });
    return { c, room, answer: (r: OpenResult) => answer(r) };
  }

  it("the booth ends while the camera prompt is open: the camera is turned off as soon as it opens, nothing sent", async () => {
    const { c, room, answer } = slowCamera();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    room.signal(theyJoin(), "guest");
    const opening = c.joinCall();
    room.setState({ phase: "ended", reason: "removed" });
    const stream = new FakeStream();
    answer({ ok: true, stream: asStream(stream), hasMic: true });
    await opening;
    expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
    expect(c.getState()).toMatchObject({ local: null, starting: false });
    expect(room.sent).toHaveLength(0);
    expect(links).toHaveLength(0);
  });

  it("a different person takes the seat while the camera prompt is open: you don't join the call with them", async () => {
    const { c, room, answer } = slowCamera();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    const opening = c.joinCall();
    room.emit({ type: "peer-joined", peer: { role: "guest", name: "Stranger" }, takeover: true });
    room.signal(theyJoin("stranger00000001"), "guest");
    const stream = new FakeStream();
    answer({ ok: true, stream: asStream(stream), hasMic: true });
    await opening;
    expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
    expect(c.getState()).toMatchObject({ local: null, notice: "new-person" });
    expect(room.sent).toHaveLength(0);
    expect(links).toHaveLength(0);
  });

  it("after the 5-a-minute cap, the call still connects to the partner's latest session once the minute is up", async () => {
    vi.useFakeTimers();
    try {
      const { c, room } = controller();
      room.emit({ type: "welcome", you: host, peers: [guest] });
      await c.joinCall();
      for (let i = 0; i < 6; i++)
        room.signal(theyJoin(`theirs${String(i).padStart(10, "0")}`), "guest");
      expect(links).toHaveLength(5);
      vi.advanceTimersByTime(61_000);
      expect(links).toHaveLength(6);
      expect(links[5]!.opts.remoteSession).toBe("theirs0000000005");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("sound only, and adding the camera later (tests written before the feature)", () => {
  /** What `new MediaStream(tracks)` makes in these tests. */
  class StreamOf {
    constructor(readonly tracks: FakeTrack[]) {}
    getTracks = () => this.tracks;
    getAudioTracks = () => this.tracks.filter((t) => t.kind === "audio");
    getVideoTracks = () => this.tracks.filter((t) => t.kind === "video");
  }
  beforeEach(() => vi.stubGlobal("MediaStream", StreamOf));
  afterEach(() => vi.unstubAllGlobals());

  const soundOnly = () => new FakeStream(["audio"]);
  const ok = (stream: FakeStream, extra: Partial<OpenResult> = {}): OpenResult =>
    ({
      ok: true,
      stream: asStream(stream),
      hasMic: stream.getAudioTracks().length > 0,
      ...extra,
    }) as OpenResult;
  /** A camera/mic that answers each request with the next result, and records what was asked for. */
  function devices(...results: Array<OpenResult | Promise<OpenResult>>) {
    const asked: Array<{ camera: boolean; mic: boolean }> = [];
    const openMedia = (want: { camera: boolean; mic: boolean }) => {
      asked.push(want);
      return Promise.resolve(results.shift()!);
    };
    return { asked, openMedia };
  }

  it("Join with sound only: asks for the mic only, and joins the call with the camera off", async () => {
    const mic = soundOnly();
    const d = devices(ok(mic));
    const { c, room } = controller(fakeRoom(), { openMedia: d.openMedia });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall({ camera: false });
    expect(d.asked).toEqual([{ camera: false, mic: true }]);
    expect(c.getState()).toMatchObject({
      camera: false,
      hasCamera: false,
      mic: false,
      hasMic: true,
    });
    expect(room.sent.at(-1)).toMatchObject({ kind: "media", camera: false, mic: false });
    room.signal(theyJoin(), "guest");
    expect(links).toHaveLength(1);
    expect(links[0]!.streams[0]).toBe(asStream(mic));
  });

  it("the camera couldn't start but the mic did: you're in with sound only, and told why", async () => {
    const d = devices(ok(soundOnly(), { cameraProblem: "no-camera" } as Partial<OpenResult>));
    const { c, room } = controller(fakeRoom(), { openMedia: d.openMedia });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    expect(d.asked).toEqual([{ camera: true, mic: true }]);
    expect(c.getState()).toMatchObject({
      camera: false,
      hasCamera: false,
      cameraProblem: "no-camera",
    });
    expect(room.sent.at(-1)).toMatchObject({ kind: "media", camera: false });
  });

  it("turning the camera on later: asks for the camera only, adds it to the same call, tells your partner", async () => {
    const mic = soundOnly();
    const cam = new FakeStream(["video"]);
    const d = devices(ok(mic), ok(cam));
    const { c, room } = controller(fakeRoom(), { openMedia: d.openMedia });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall({ camera: false });
    room.signal(theyJoin(), "guest");
    await c.setCamera(true);
    expect(d.asked[1]).toEqual({ camera: true, mic: false });
    expect(links).toHaveLength(1); // same connection
    const now = links[0]!.streams.at(-1) as unknown as StreamOf;
    expect(now.getTracks()).toEqual([mic.tracks[0], cam.tracks[0]]); // the same mic (keeps its mute), plus video
    expect(c.getState()).toMatchObject({ camera: true, hasCamera: true, cameraProblem: null });
    expect(room.sent.at(-1)).toMatchObject({ kind: "media", camera: true });
  });

  it("the camera can't start later: you stay in the call with sound, and are told why", async () => {
    const mic = soundOnly();
    const d = devices(ok(mic), { ok: false, problem: "in-use" });
    const { c, room } = controller(fakeRoom(), { openMedia: d.openMedia });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall({ camera: false });
    const sent = room.sent.length;
    await c.setCamera(true);
    expect(c.getState()).toMatchObject({ camera: false, cameraProblem: "in-use" });
    expect(c.getState().local).toBe(asStream(mic));
    expect(room.sent.length).toBe(sent);
  });

  it("leaving the call while the camera is being added: it's turned off as soon as it opens", async () => {
    let answer!: (r: OpenResult) => void;
    const d = devices(ok(soundOnly()), new Promise<OpenResult>((r) => (answer = r)));
    const { c, room } = controller(fakeRoom(), { openMedia: d.openMedia });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall({ camera: false });
    const adding = c.setCamera(true);
    room.setState({ phase: "ended", reason: "removed" });
    const cam = new FakeStream(["video"]);
    answer(ok(cam));
    await adding;
    expect(cam.tracks[0]!.readyState).toBe("ended");
    expect(c.getState().local).toBeNull();
  });

  it("with a camera already, turning it off and on just switches it (no new camera request)", async () => {
    const d = devices(ok(new FakeStream()));
    const { c, room } = controller(fakeRoom(), { openMedia: d.openMedia });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    await c.setCamera(false);
    await c.setCamera(true);
    expect(d.asked).toHaveLength(1);
    expect(c.getState()).toMatchObject({ camera: true, hasCamera: true });
  });

  it("a failed sound-only join says it's about the mic", async () => {
    const d = devices({ ok: false, problem: "denied" });
    const { c, room } = controller(fakeRoom(), { openMedia: d.openMedia });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall({ camera: false });
    expect(c.getState()).toMatchObject({ local: null, problem: "denied", problemWith: "mic" });
    expect(room.sent).toHaveLength(0);
  });
});

describe("the sound meter behind the speaking glow (tests written before the feature)", () => {
  function audioDeps() {
    const made: Array<{ closed: boolean; resumed: boolean }> = [];
    const createAudioContext = () => {
      const ctx = {
        closed: false,
        resumed: false,
        resume: async () => {
          ctx.resumed = true;
        },
        close: async () => {
          ctx.closed = true;
        },
      };
      made.push(ctx);
      return ctx as unknown as AudioContext;
    };
    return { made, createAudioContext };
  }

  it("nothing measures sound before you join: it starts with your click, and is started (browsers need the click)", async () => {
    const a = audioDeps();
    const { c, room } = controller(fakeRoom(), { createAudioContext: a.createAudioContext });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    room.signal(theyJoin(), "guest");
    expect(a.made).toHaveLength(0);
    expect(c.getState().audio).toBeNull();
    await c.joinCall();
    expect(a.made).toHaveLength(1);
    expect(a.made[0]!.resumed).toBe(true);
    expect(c.getState().audio).toBe(a.made[0]);
  });

  it("leaving the call (booth ended) or the page shuts it down", async () => {
    const a = audioDeps();
    const { c, room } = controller(fakeRoom(), { createAudioContext: a.createAudioContext });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    room.setState({ phase: "ended", reason: "removed" });
    expect(a.made[0]!.closed).toBe(true);
    expect(c.getState().audio).toBeNull();

    const b = audioDeps();
    const second = controller(fakeRoom(), { createAudioContext: b.createAudioContext });
    second.room.emit({ type: "welcome", you: host, peers: [guest] });
    await second.c.joinCall();
    second.c.destroy();
    expect(b.made[0]!.closed).toBe(true);
  });

  it("a join that fails shuts it down too", async () => {
    const a = audioDeps();
    const { c, room } = controller(fakeRoom(), {
      createAudioContext: a.createAudioContext,
      openMedia: () => Promise.resolve({ ok: false, problem: "denied" }),
    });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    expect(a.made[0]!.closed).toBe(true);
    expect(c.getState().audio).toBeNull();
  });

  it("a browser without sound processing: the call still works, just without the glow", async () => {
    const { c, room } = controller(fakeRoom(), { createAudioContext: () => null });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.joinCall();
    expect(c.getState()).toMatchObject({ audio: null, camera: true });
  });
});
