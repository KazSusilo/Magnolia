import { DEFAULT_BOOTH, LIMITS, type Peer, type Role, type Signal } from "@magnolia/shared";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomEvent, RoomState } from "@/features/rooms/connection";
import { FakeStream, FakeTrack, asStream } from "@/test/fakeMedia";
import { CallController, type CallDeps } from "./call";
import type { OpenResult } from "./media";
import type { PeerLinkOptions } from "./peer";
import { useSpeaking } from "./speaking";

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
          booth: DEFAULT_BOOTH,
          colourWish: null,
          boothChangedBy: null,
          clockOffset: 0,
          boothChange: null,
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
  /** Times it was told the camera's size changed (#27). */
  fits: number;
  /** How fast it says it can send (#38), and the call sizes it was told. */
  bps: number | null;
  sizes: number[];
  /** The next speed reading never answers (#38 review). */
  hang?: boolean;
  /** "Keep the size" turned on and off (#38 P12). */
  keeps: boolean[];
  /** #84 P11: whether the video goes through a relay (null: not known yet), and the probe turned on and off. */
  relay: boolean | null;
  probes: boolean[];
}

let links: FakeLink[];
let cameraResult: OpenResult;
let sessions: number;

function controller(room = fakeRoom(), extra: Partial<CallDeps> = {}) {
  const c = new CallController(room, {
    ...extra,
    openCamera: extra.openCamera ?? (() => Promise.resolve(cameraResult)),
    newSession: () => `mine${String(++sessions).padStart(12, "0")}`,
    createLink: (opts) => {
      const l: FakeLink = {
        opts,
        streams: [],
        handled: [],
        closed: false,
        fits: 0,
        bps: null,
        sizes: [],
        keeps: [],
        relay: false,
        probes: [],
      };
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
        fitVideo: () => {
          l.fits++;
        },
        uploadBps: () =>
          l.hang
            ? ((l.hang = false), new Promise<number | null>(() => {}))
            : Promise.resolve(l.bps),
        setCallSize: (size) => {
          l.sizes.push(size);
        },
        setKeepSize: (on) => {
          l.keeps.push(on);
        },
        setProbe: (on) => {
          if (l.probes.at(-1) !== on) l.probes.push(on);
        },
        get relay() {
          return l.relay;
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

describe("consent: nothing happens until you press 'Turn on camera'", () => {
  it("your partner being in the call doesn't make your browser connect or say anything", () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    room.signal(theyJoin(), "guest");
    expect(links).toHaveLength(0); // no connection, so none of your network addresses are shared
    expect(room.sent).toEqual([]); // not even an announcement
    expect(c.getState().partnerMedia).toEqual({ camera: true, mic: false, hasMic: true }); // you can see they're in
  });

  it("the camera never opens by itself", () => {
    const open = vi.fn();
    const room = fakeRoom();
    new CallController(room, { openCamera: open });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    room.signal(theyJoin(), "guest");
    expect(open).not.toHaveBeenCalled();
  });

  it("you join the call: you announce yourself (mic muted), and connect once your partner is in too", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    expect(room.sent).toEqual([
      { kind: "media", session: "mine000000000001", camera: true, mic: false, hasMic: true },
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
    await c.turnOnCamera();
    expect(links).toHaveLength(1);
    expect(links[0]!.opts.polite).toBe(true); // the guest is the polite side
  });
});

describe("staying in sync without loops", () => {
  it("a NEW session from the partner (they reconnected) gets a fresh connection, and our announcement again", async () => {
    const { room, c } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin("theirs0000000001"), "guest");
    const before = room.sent.length;
    room.signal(theyJoin("theirs0000000002"), "guest");
    expect(links).toHaveLength(2);
    expect(links[0]!.closed).toBe(true);
    expect(links[1]!.opts.remoteSession).toBe("theirs0000000002");
    expect(room.sent.slice(before)).toEqual([
      { kind: "media", session: "mine000000000001", camera: true, mic: false, hasMic: true }, // same session: no loop
    ]);
  });

  it("the same session again (they switched camera/mic) changes nothing but the icons", async () => {
    const { room, c } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin(), "guest");
    const sentBefore = room.sent.length;
    room.signal(theyJoin("theirs0000000001", false, true), "guest");
    expect(links).toHaveLength(1);
    expect(room.sent.length).toBe(sentBefore);
    expect(c.getState().partnerMedia).toEqual({ camera: false, mic: true, hasMic: true });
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
    await a.c.turnOnCamera();
    await b.c.turnOnCamera();
    expect(links).toHaveLength(2); // one each
    expect(a.room.sent.length + b.room.sent.length).toBeLessThanOrEqual(4);
  });

  it("partner leaves: the connection closes and their video goes", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin(), "guest");
    links[0]!.opts.onRemoteStream({} as MediaStream);
    room.emit({ type: "peer-left", role: "guest" });
    expect(links[0]!.closed).toBe(true);
    expect(c.getState()).toMatchObject({ remote: null, partnerMedia: null, link: "idle" });
  });

  it("partner comes back on a new connection: we announce a new session so they hear we're in", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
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
    await c.turnOnCamera();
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
    await c.turnOnCamera();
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
    await c.turnOnCamera();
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
      openCamera: () => Promise.resolve(cameraResult),
      createLink: () => {
        throw new ReferenceError("RTCPeerConnection is not defined");
      },
    });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin(), "guest");
    expect(c.getState().link).toBe("failed");
  });

  it("Try again after giving up starts a fresh connection", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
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
    await c.turnOnCamera();
    expect(c.getState()).toMatchObject({ problem: "denied", local: null, starting: false });
    expect(room.sent).toEqual([]);
    cameraResult = { ok: true, stream: asStream(new FakeStream()), hasMic: true };
    await c.turnOnCamera();
    expect(c.getState()).toMatchObject({ problem: null, camera: true });
  });

  it("unmute / camera off flip the tracks and tell the partner (same session)", async () => {
    const stream = new FakeStream();
    cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    c.setMic(true);
    expect(stream.getAudioTracks()[0]!.enabled).toBe(true);
    expect(room.sent.at(-1)).toEqual({
      kind: "media",
      session: "mine000000000001",
      mic: true,
      camera: true,
      hasMic: true,
    });
    c.setCamera(false);
    expect(stream.getVideoTracks()[0]!.enabled).toBe(false);
    expect(room.sent.at(-1)).toMatchObject({ mic: true, camera: false });
  });

  it("no microphone: the mic can't be turned on", async () => {
    cameraResult = { ok: true, stream: asStream(new FakeStream(["video"])), hasMic: false };
    const { c } = controller();
    await c.turnOnCamera();
    c.setMic(true);
    expect(c.getState().mic).toBe(false);
  });

  it("pressing the button twice only opens the camera once", async () => {
    const open = vi.fn(() => Promise.resolve(cameraResult));
    const c = new CallController(fakeRoom(), { openCamera: open });
    await Promise.all([c.turnOnCamera(), c.turnOnCamera()]);
    expect(open).toHaveBeenCalledOnce();
  });

  it("leaving the page turns the camera off and stops listening to the room", async () => {
    const stream = new FakeStream();
    cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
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
      openCamera: () => new Promise((r) => (resolve = r)),
    });
    const opening = c.turnOnCamera();
    c.destroy();
    resolve({ ok: true, stream: asStream(stream), hasMic: true });
    await opening;
    expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
  });
});

describe("without a microphone (sound isn't required)", () => {
  it("your announcements say you have no mic, so your partner shows no mic icon for you", async () => {
    cameraResult = { ok: true, stream: asStream(new FakeStream(["video"])), hasMic: false };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    expect(room.sent.at(-1)).toMatchObject({
      kind: "media",
      camera: true,
      mic: false,
      hasMic: false,
    });
    c.setMic(true); // nothing to unmute
    expect(c.getState().mic).toBe(false);
  });

  it("with a mic, announcements say so (muted to start)", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    expect(room.sent.at(-1)).toMatchObject({ kind: "media", mic: false, hasMic: true });
  });
});

describe("attacks from the partner's side", () => {
  it("nothing your partner sends can open your camera or unmute your mic: only your own click does", async () => {
    const open = vi.fn(() => Promise.resolve(cameraResult));
    const { c, room } = controller(fakeRoom(), { openCamera: open });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    // Before you turn your camera on: every kind of message they could send.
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
    // After turning it on: their messages never ask for the camera again, and your mic stays muted.
    const stream = new FakeStream();
    for (const t of stream.getAudioTracks()) t.enabled = false; // as openCamera hands it over: muted
    cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
    await c.turnOnCamera();
    for (let i = 0; i < 5; i++)
      room.signal(theyJoin(`later${String(i).padStart(11, "0")}`, true, true), "guest");
    expect(open).toHaveBeenCalledTimes(1);
    expect(c.getState().mic).toBe(false);
    expect(
      c
        .getState()
        .local!.getAudioTracks()
        .every((t) => !t.enabled),
    ).toBe(true);
  });
});

describe("the review's privacy and cost fixes", () => {
  it("a DIFFERENT person taking your partner's seat: you leave the call (camera off, nothing more sent)", async () => {
    const stream = new FakeStream();
    cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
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
    await c.turnOnCamera();
    room.emit({ type: "peer-joined", peer: guest, takeover: true });
    await c.turnOnCamera();
    expect(c.getState()).toMatchObject({ notice: null, camera: true });
  });

  it("the same partner coming back (not a takeover) keeps you in the call", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.emit({ type: "peer-joined", peer: guest, takeover: false });
    expect(c.getState().local).not.toBeNull();
    expect(room.sent.at(-1)).toMatchObject({ kind: "media", camera: true });
  });

  it("#13 P9: the booth ending (session over, opened elsewhere, seat taken, Too much activity, Lost connection, No room here) turns the camera off", async () => {
    for (const ended of [
      { phase: "ended", reason: "session-ended" },
      { phase: "ended", reason: "replaced" },
      { phase: "ended", reason: "seat-taken" },
      { phase: "ended", reason: "too-busy" }, // "Too much activity"
      { phase: "ended", reason: "unreachable" }, // "Lost connection"
      { phase: "ended", reason: "failed", failure: { ok: false, problem: "room-not-found" } }, // "No room here"
    ] as RoomState[]) {
      const stream = new FakeStream();
      cameraResult = { ok: true, stream: asStream(stream), hasMic: true };
      const { c, room } = controller();
      room.emit({ type: "welcome", you: host, peers: [guest] });
      await c.turnOnCamera();
      room.setState(ended);
      expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
      expect(c.getState().local).toBeNull();
    }
  });

  it(`a partner can't make us rebuild the call more than ${LIMITS.maxPartnerSessionsPerMinute} times a minute`, async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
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
      openCamera: () => new Promise((r) => (answer = r)),
      newSession: () => `mine${String(++sessions).padStart(12, "0")}`,
      createLink: (opts) => {
        links.push({
          opts,
          streams: [],
          handled: [],
          closed: false,
          fits: 0,
          bps: null,
          sizes: [],
          keeps: [],
          relay: false,
          probes: [],
        });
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
    const opening = c.turnOnCamera();
    room.setState({ phase: "ended", reason: "session-ended" });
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
    const opening = c.turnOnCamera();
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
      await c.turnOnCamera();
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
    await c.turnOnCamera();
    expect(a.made).toHaveLength(1);
    expect(a.made[0]!.resumed).toBe(true);
    expect(c.getState().audio).toBe(a.made[0]);
  });

  it("leaving the call (booth ended) or the page shuts it down", async () => {
    const a = audioDeps();
    const { c, room } = controller(fakeRoom(), { createAudioContext: a.createAudioContext });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.setState({ phase: "ended", reason: "session-ended" });
    expect(a.made[0]!.closed).toBe(true);
    expect(c.getState().audio).toBeNull();

    const b = audioDeps();
    const second = controller(fakeRoom(), { createAudioContext: b.createAudioContext });
    second.room.emit({ type: "welcome", you: host, peers: [guest] });
    await second.c.turnOnCamera();
    second.c.destroy();
    expect(b.made[0]!.closed).toBe(true);
  });

  it("a join that fails shuts it down too", async () => {
    const a = audioDeps();
    const { c, room } = controller(fakeRoom(), {
      createAudioContext: a.createAudioContext,
      openCamera: () => Promise.resolve({ ok: false, problem: "denied" }),
    });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    expect(a.made[0]!.closed).toBe(true);
    expect(c.getState().audio).toBeNull();
  });

  it("a browser without sound processing: the call still works, just without the glow", async () => {
    const { c, room } = controller(fakeRoom(), { createAudioContext: () => null });
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    expect(c.getState()).toMatchObject({ audio: null, camera: true });
  });
});

describe("#13 P5 (privacy): the speaking glow is measured on your device; nothing is sent", () => {
  /** A pretend audio context whose sound meter always hears loud talking. */
  function talkingAudio() {
    const analysers: number[] = [];
    const ctx = {
      resume: async () => {},
      close: async () => {},
      createMediaStreamSource: () => ({ connect: () => {}, disconnect: () => {} }),
      createAnalyser: () => {
        analysers.push(1);
        return {
          fftSize: 2048,
          getFloatTimeDomainData: (data: Float32Array) => {
            for (let i = 0; i < data.length; i++) data[i] = i % 2 ? 0.3 : -0.3; // loud speech
          },
        };
      },
    };
    return { ctx: ctx as unknown as AudioContext, analysers };
  }

  it("#13 P5: with the sound meter reporting speech (yours and your partner's) for a few seconds, nothing new is sent to the room", async () => {
    vi.useFakeTimers();
    try {
      const audio = talkingAudio();
      const { c, room } = controller(fakeRoom(), { createAudioContext: () => audio.ctx });
      room.emit({ type: "welcome", you: host, peers: [guest] });
      await c.turnOnCamera();
      c.setMic(true); // your unmuted mic picks you up
      room.signal(theyJoin("theirs0000000001", true, true), "guest");
      links[0]!.opts.onRemoteStream(asStream(new FakeStream()));
      const sentBefore = room.sent.length;

      const you = renderHook(() => useSpeaking(c.getState().local, c.getState().audio));
      const partner = renderHook(() => useSpeaking(c.getState().remote, c.getState().audio));
      for (let i = 0; i < 30; i++) act(() => vi.advanceTimersByTime(100)); // 30 checks, 3 s of talking

      expect(audio.analysers).toHaveLength(2); // both meters really ran...
      expect(you.result.current).toBe(true); // ...and both tiles glow
      expect(partner.result.current).toBe(true);
      expect(room.sent.length).toBe(sentBefore); // nothing more said to the room
      you.unmount();
      partner.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("#18 P1, P4: the photo channel comes only from the current video connection", () => {
  const channel = (name: string) => ({ name }) as unknown as RTCDataChannel;

  it("shown once the current link's channel opens; gone when the link closes", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin(), "guest");
    expect(c.getState().photoChannel).toBeNull();
    const ch = channel("first");
    links[0]!.opts.onChannel?.(ch);
    expect(c.getState().photoChannel).toBe(ch);
    room.emit({ type: "peer-left", role: "guest" });
    expect(c.getState().photoChannel).toBeNull();
  });

  it("an older connection's channel (your partner reconnected) is ignored", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin("theirs0000000001"), "guest");
    room.signal(theyJoin("theirs0000000002"), "guest");
    expect(links).toHaveLength(2);
    links[0]!.opts.onChannel?.(channel("old"));
    expect(c.getState().photoChannel).toBeNull();
    const ch = channel("new");
    links[1]!.opts.onChannel?.(ch);
    expect(c.getState().photoChannel).toBe(ch);
  });
});

describe("#27 P1, P2 (review): switching the camera's size during a call", () => {
  /** In a call with Sam; returns the camera's video track. */
  async function inCall() {
    const camera = new FakeStream();
    cameraResult = { ok: true, stream: asStream(camera), hasMic: true };
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin(), "guest");
    return { c, track: camera.getVideoTracks()[0] as FakeTrack };
  }
  const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));

  it("after a switch, the call is shrunk to fit again (told once the camera has its new size)", async () => {
    vi.useFakeTimers();
    try {
      const { c, track } = await inCall();
      c.setCameraSize("photo");
      await settle();
      expect(track.getSettings().height).toBe(1080);
      expect(links[0]!.fits).toBeGreaterThanOrEqual(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("…and once more 1 s later (a browser that reports the new size a moment late)", async () => {
    vi.useFakeTimers();
    try {
      const { c } = await inCall();
      c.setCameraSize("photo");
      await settle();
      const first = links[0]!.fits;
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
      expect(links[0]!.fits).toBe(first + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a switch that never finishes (a backgrounded phone) doesn't block the next one: given up after 3 s", async () => {
    vi.useFakeTimers();
    try {
      const { c, track } = await inCall();
      const original = track.applyConstraints.bind(track);
      track.applyConstraints = () => new Promise<void>(() => {}); // (hangs)
      c.setCameraSize("photo");
      await settle();
      track.applyConstraints = original;
      c.setCameraSize("call");
      await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
      expect(track.asked.at(-1)).toMatchObject({ height: { ideal: 720 } });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("#36 review: what the partner's browser says is kept off the screen's state", () => {
  it("a flood of 'held back' and camera-size messages notifies nobody; the latest is there to read", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin(), "guest");
    let notified = 0;
    c.subscribe(() => notified++);
    for (let i = 0; i < 10_000; i++) {
      links[0]!.opts.onPartnerHeld?.(i % 2 === 0);
      links[0]!.opts.onPartnerCamera?.(480 + (i % 2));
    }
    expect(notified).toBe(0);
    expect(c.partnerInfo()).toEqual({ held: false, camera: 481 });
  });

  it("forgotten with the connection; an older connection's messages are ignored", async () => {
    const { c, room } = controller();
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin("theirs0000000001"), "guest");
    links[0]!.opts.onPartnerHeld?.(true);
    room.signal(theyJoin("theirs0000000002"), "guest");
    expect(c.partnerInfo()).toEqual({});
    links[0]!.opts.onPartnerHeld?.(true);
    expect(c.partnerInfo()).toEqual({});
    links[1]!.opts.onPartnerCamera?.(720);
    expect(c.partnerInfo()).toEqual({ camera: 720 });
  });
});

describe("#38 P2–P5: the call steps between 720p and 1080p by itself", () => {
  /** In a call with Sam (connected unless told otherwise); returns the camera's video track and the link. */
  async function inCall(extra: Partial<CallDeps> = {}, connect = true) {
    const camera = new FakeStream();
    cameraResult = { ok: true, stream: asStream(camera), hasMic: true };
    const { c, room } = controller(fakeRoom(), extra);
    room.emit({ type: "welcome", you: host, peers: [guest] });
    await c.turnOnCamera();
    room.signal(theyJoin(), "guest");
    const l = links[0]!;
    if (connect) act(() => l.opts.onState("connected"));
    return { c, room, track: camera.getVideoTracks()[0] as FakeTrack, l };
  }
  const seconds = (n: number) =>
    act(async () => void (await vi.advanceTimersByTimeAsync(n * 1000)));
  const height = (t: FakeTrack) => t.getSettings().height;

  it("fast upload: after 6 s the camera goes to 1080p and the call is sent at 1080p", async () => {
    vi.useFakeTimers();
    try {
      const { track, l } = await inCall();
      l.bps = 5_100_000;
      await seconds(5);
      expect(l.sizes).not.toContain(1080);
      expect(height(track)).toBe(720);
      await seconds(2);
      expect(height(track)).toBe(1080);
      expect(l.sizes.at(-1)).toBe(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("#84 P11: stuck between the 720p cap and the step-up, direct: the cap goes up at 10 s for 3 s, still 720p", async () => {
    vi.useFakeTimers();
    try {
      const { l } = await inCall();
      l.bps = 4_300_000;
      await seconds(9);
      expect(l.probes).not.toContain(true);
      await seconds(2);
      expect(l.probes.at(-1)).toBe(true);
      await seconds(3);
      expect(l.probes.at(-1)).toBe(false);
      expect(l.sizes).not.toContain(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("#84 P11: through a relay, or before the route is known: never", async () => {
    vi.useFakeTimers();
    try {
      for (const relay of [true, null]) {
        links = [];
        const { l } = await inCall();
        l.relay = relay;
        l.bps = 4_300_000;
        await seconds(120);
        expect(l.probes).not.toContain(true);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("then slow: back to 720p, camera and call (off the Shoot step)", async () => {
    vi.useFakeTimers();
    try {
      const { track, l } = await inCall();
      l.bps = 5_100_000;
      await seconds(7);
      l.bps = 3_000_000;
      await seconds(4);
      expect(l.sizes.at(-1)).toBe(720);
      expect(height(track)).toBe(720);
    } finally {
      vi.useRealTimers();
    }
  });

  it("P7: on the Shoot step the camera stays at 1080p for the photos while the call steps down", async () => {
    vi.useFakeTimers();
    try {
      const { c, track, l } = await inCall();
      c.setCameraSize("photo");
      l.bps = 5_100_000;
      await seconds(7);
      l.bps = 3_000_000;
      await seconds(4);
      expect(l.sizes.at(-1)).toBe(720);
      expect(height(track)).toBe(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("P4: camera off and on again: back to 720p, and 6 s before stepping up", async () => {
    vi.useFakeTimers();
    try {
      const { c, l } = await inCall();
      l.bps = 5_100_000;
      await seconds(7);
      expect(l.sizes.at(-1)).toBe(1080);
      act(() => c.setCamera(false));
      act(() => c.setCamera(true));
      expect(l.sizes.at(-1)).toBe(720);
      await seconds(5);
      expect(l.sizes.at(-1)).toBe(720);
      await seconds(2);
      expect(l.sizes.at(-1)).toBe(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a camera that can't do 1080p smoothly: the call stays at 720p", async () => {
    vi.useFakeTimers();
    try {
      const { track, l } = await inCall();
      track.fpsAt1080 = 15;
      l.bps = 5_100_000;
      await seconds(10);
      expect(l.sizes).not.toContain(1080);
      expect(height(track)).toBe(720);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a camera that refuses 1080p once (busy elsewhere): 720p, tries again after the 10 s wait, then steps up", async () => {
    vi.useFakeTimers();
    try {
      const { track, l } = await inCall();
      track.refuses = true;
      l.bps = 5_100_000;
      await seconds(8); // tried at 6 s: refused
      expect(l.sizes).not.toContain(1080);
      track.refuses = false;
      await seconds(8); // 16 s: still within 10 s of the refusal (at ~7 s)
      expect(l.sizes).not.toContain(1080);
      await seconds(6); // past the wait: tried again, works
      expect(height(track)).toBe(1080);
      expect(l.sizes.at(-1)).toBe(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refused 3 times: stops trying with this camera (no camera switch every 15 s)", async () => {
    vi.useFakeTimers();
    try {
      const { track, l } = await inCall();
      let tries = 0;
      const apply = track.applyConstraints.bind(track);
      track.applyConstraints = async (c) => {
        if ((c.height as { ideal?: number })?.ideal === 1080) tries++;
        return apply(c);
      };
      track.refuses = true;
      l.bps = 5_100_000;
      await seconds(120);
      expect(tries).toBe(3);
      expect(l.sizes).not.toContain(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a camera that reports its new size late: checked again 1 s after the switch", async () => {
    vi.useFakeTimers();
    try {
      const { track, l } = await inCall();
      const apply = track.applyConstraints.bind(track);
      track.applyConstraints = async (c) => {
        const before = { ...track.settings };
        await apply(c);
        const after = { ...track.settings };
        track.settings = before; // (the browser says the old size for half a second)
        setTimeout(() => (track.settings = after), 500);
      };
      l.bps = 5_100_000;
      await seconds(9);
      expect(l.sizes.at(-1)).toBe(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("review: the call ends at 1080p (partner leaves): the camera goes back to 720p", async () => {
    vi.useFakeTimers();
    try {
      const { c, room, track, l } = await inCall();
      l.bps = 5_100_000;
      await seconds(7);
      expect(height(track)).toBe(1080);
      act(() => room.emit({ type: "peer-left", role: "guest" }));
      await seconds(1);
      expect(height(track)).toBe(720);
      // …and a Shoot step and back, alone: 720p afterwards (#27: 1080p only on Shoot).
      c.setCameraSize("photo");
      await seconds(1);
      c.setCameraSize("call");
      await seconds(1);
      expect(height(track)).toBe(720);
    } finally {
      vi.useRealTimers();
    }
  });

  it("review: camera off and on clears the 3-refusal limit", async () => {
    vi.useFakeTimers();
    try {
      const { c, track, l } = await inCall();
      track.refuses = true;
      l.bps = 5_100_000;
      await seconds(60); // refused 3 times: given up
      track.refuses = false;
      act(() => c.setCamera(false));
      act(() => c.setCamera(true));
      await seconds(8);
      expect(height(track)).toBe(1080);
      expect(l.sizes.at(-1)).toBe(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("review: a reconnect (connecting, then connected again) goes back to 720p with the 6 s settle", async () => {
    vi.useFakeTimers();
    try {
      const { l } = await inCall();
      l.bps = 5_100_000;
      await seconds(7);
      expect(l.sizes.at(-1)).toBe(1080);
      act(() => l.opts.onState("connecting"));
      act(() => l.opts.onState("connected"));
      expect(l.sizes.at(-1)).toBe(720);
      await seconds(5);
      expect(l.sizes.at(-1)).toBe(720);
      await seconds(2);
      expect(l.sizes.at(-1)).toBe(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("review: a speed reading that never answers is given up after 2 s (stepping carries on)", async () => {
    vi.useFakeTimers();
    try {
      const { l } = await inCall({}, false);
      l.bps = 5_100_000;
      l.hang = true; // (the first reading never answers)
      act(() => l.opts.onState("connected"));
      await seconds(12);
      expect(l.sizes.at(-1)).toBe(1080);
    } finally {
      vi.useRealTimers();
    }
  });

  it("P12: keep the size for the first 10 s of a call, then the usual way", async () => {
    vi.useFakeTimers();
    try {
      const { l } = await inCall();
      expect(l.keeps).toEqual([true]);
      await seconds(9.9);
      expect(l.keeps).toEqual([true]);
      await seconds(0.1);
      expect(l.keeps).toEqual([true, false]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("P12: again for 10 s after a step up to 1080p", async () => {
    vi.useFakeTimers();
    try {
      const { l } = await inCall();
      l.bps = 5_100_000;
      await seconds(7); // stepped up at 6 s: the 10 s start again then
      expect(l.keeps.at(-1)).toBe(true);
      await seconds(10); // 17 s: over
      const at = l.keeps.length;
      expect(l.sizes.at(-1)).toBe(1080);
      expect(l.keeps.at(-1)).toBe(false);
      // A fresh step up (down, wait, up again):
      l.bps = 3_000_000;
      await seconds(4);
      l.bps = 5_100_000;
      await seconds(16);
      expect(l.sizes.at(-1)).toBe(1080);
      expect(l.keeps.slice(at)).toContain(true);
      expect(l.keeps.at(-1)).toBe(true); // (still within its 10 s)
      await seconds(10);
      expect(l.keeps.at(-1)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("P12: camera back on and a reconnect start the 10 s again; a call that ends stops it", async () => {
    vi.useFakeTimers();
    try {
      const { c, l } = await inCall();
      await seconds(11);
      act(() => c.setCamera(false));
      act(() => c.setCamera(true));
      expect(l.keeps.at(-1)).toBe(true);
      await seconds(11);
      expect(l.keeps.at(-1)).toBe(false);
      act(() => l.opts.onState("connecting"));
      act(() => l.opts.onState("connected"));
      expect(l.keeps.at(-1)).toBe(true);
      c.destroy();
      const n = l.keeps.length;
      await seconds(20);
      expect(l.keeps.length).toBe(n);
    } finally {
      vi.useRealTimers();
    }
  });

  it("P5: on a phone it never steps up", async () => {
    vi.useFakeTimers();
    try {
      const { track, l } = await inCall({ isPhone: () => true });
      l.bps = 50_000_000;
      await seconds(30);
      expect(l.sizes).not.toContain(1080);
      expect(height(track)).toBe(720);
    } finally {
      vi.useRealTimers();
    }
  });

  it("no stepping before the call connects, or after you leave", async () => {
    vi.useFakeTimers();
    try {
      const { c, l } = await inCall({}, false);
      l.bps = 9_000_000;
      await seconds(20); // still connecting
      expect(l.sizes).not.toContain(1080);
      act(() => l.opts.onState("connected"));
      c.destroy();
      const told = l.sizes.length;
      await seconds(20);
      expect(l.sizes.length).toBe(told);
    } finally {
      vi.useRealTimers();
    }
  });
});
