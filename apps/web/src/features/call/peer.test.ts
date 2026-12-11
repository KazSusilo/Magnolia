import { LIMITS, type Signal } from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { DEFAULT_ICE_SERVERS, PeerLink, newSessionId, type LinkState } from "./peer";

/** Just enough of RTCPeerConnection to drive PeerLink. */
class FakePc {
  static last: FakePc;
  signalingState: RTCSignalingState = "stable";
  connectionState: RTCPeerConnectionState = "new";
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string } | null = null;
  onnegotiationneeded: (() => void) | null = null;
  onicecandidate: ((e: { candidate: unknown }) => void) | null = null;
  ontrack: ((e: { streams: unknown[]; track: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  remote: unknown[] = [];
  candidates: unknown[] = [];
  restarts = 0;
  closed = false;
  params: { encodings: Array<{ maxBitrate?: number; scaleResolutionDownBy?: number }> } = {
    encodings: [],
  };
  added: Array<{ kind: string }> = [];
  constructor(readonly config: RTCConfiguration) {
    FakePc.last = this;
  }
  async setLocalDescription() {
    this.localDescription = {
      type: this.signalingState === "have-remote-offer" ? "answer" : "offer",
      sdp: "v=0 fake",
    };
    this.signalingState = this.localDescription.type === "offer" ? "have-local-offer" : "stable";
  }
  transceivers: Array<{
    receiver: { track: { kind: string } };
    direction: string;
    currentDirection: string | null;
    sender: {
      replaceTrack: ReturnType<typeof vi.fn>;
      getParameters: () => unknown;
      setParameters: (p: { encodings: Array<{ maxBitrate?: number }> }) => Promise<void>;
    };
  }> = [];
  getTransceivers() {
    return this.transceivers;
  }
  private slot(kind: string, direction: string) {
    const t = {
      receiver: { track: { kind } },
      direction,
      currentDirection: null,
      sender: {
        replaceTrack: vi.fn(async () => {}),
        getParameters: () => (kind === "video" ? this.params : { encodings: [{}] }),
        setParameters: async (p: { encodings: Array<{ maxBitrate?: number }> }) => {
          if (kind === "video") this.params = p;
        },
      },
    };
    this.transceivers.push(t);
    return t;
  }
  addTransceiver(kind: string, init: { direction: string }) {
    return this.slot(kind, init.direction);
  }
  async setRemoteDescription(d: { type: string }) {
    this.remote.push(d);
    this.remoteDescription = d;
    if (d.type === "offer" && this.transceivers.length === 0) {
      // The host's offer creates one audio and one video slot on the guest's side.
      for (const kind of ["audio", "video"]) this.slot(kind, "recvonly");
    }
    this.signalingState = d.type === "offer" ? "have-remote-offer" : "stable";
  }
  async addIceCandidate(c: unknown) {
    this.candidates.push(c);
  }
  addTrack(track: { kind: string }) {
    this.added.push(track);
    const params = this.params;
    return {
      replaceTrack: vi.fn(async () => {}),
      getParameters: () => params,
      setParameters: vi.fn(async (p: typeof params) => {
        this.params = p;
      }),
    };
  }
  restartIce() {
    this.restarts++;
  }
  channels: Array<{
    label: string;
    init: RTCDataChannelInit;
    binaryType: string;
    onopen: (() => void) | null;
    onclose: (() => void) | null;
    closed: boolean;
    close: () => void;
  }> = [];
  createDataChannel(label: string, init: RTCDataChannelInit) {
    const ch = {
      label,
      init,
      binaryType: "blob",
      onopen: null,
      onclose: null,
      closed: false,
      close() {
        this.closed = true;
      },
    };
    this.channels.push(ch);
    return ch;
  }
  close() {
    this.closed = true;
  }
  setConnection(state: RTCPeerConnectionState) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

let sent: Signal[];
let states: LinkState[];
let remote: Array<MediaStream | null>;

function link(polite = false) {
  return new PeerLink({
    polite,
    send: (s) => sent.push(s),
    onRemoteStream: (s) => remote.push(s),
    onState: (s) => states.push(s),
    createPeerConnection: (c) => new FakePc(c) as unknown as RTCPeerConnection,
    session: "mySession000001",
    remoteSession: "theirSession0001",
  });
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const theirOffer: Signal = {
  kind: "description",
  session: "theirSession0001",
  description: { type: "offer", sdp: "v=0 theirs" },
};
const announce: Signal = { kind: "media", session: "theirSession0001", camera: true, mic: false };

beforeEach(() => {
  sent = [];
  states = [];
  remote = [];
});

describe("PeerLink", () => {
  it("sound and video share one network path, so a setup sends one set of addresses, not one per slot", () => {
    // (Firefox's doubled set, twice in a row when a partner came back, went over the room's flood limit.)
    for (const polite of [false, true]) {
      link(polite);
      expect(FakePc.last.config.bundlePolicy).toBe("max-bundle");
    }
  });

  it("uses the free address-finding (STUN) servers, and no relay yet", () => {
    link();
    expect(FakePc.last.config.iceServers).toEqual(DEFAULT_ICE_SERVERS);
    const urls = JSON.stringify(DEFAULT_ICE_SERVERS);
    expect(urls).toContain("stun:");
    expect(urls).not.toContain("turn:");
  });

  it("the host starts the setup right away, with a sound slot and a video slot, tagged with this link's session", async () => {
    link();
    expect(FakePc.last.transceivers.map((t) => [t.receiver.track.kind, t.direction])).toEqual([
      ["audio", "sendrecv"],
      ["video", "sendrecv"],
    ]);
    FakePc.last.onnegotiationneeded!();
    await flush();
    expect(sent).toEqual([
      {
        kind: "description",
        session: "mySession000001",
        description: { type: "offer", sdp: "v=0 fake" },
      },
    ]);
  });

  it("caps the video quality (also caps relay data later)", async () => {
    link().setLocalStream(asStream(new FakeStream(["video"])));
    await flush();
    expect(FakePc.last.params.encodings[0]?.maxBitrate).toBe(LIMITS.callBitrate720Bps);
  });

  it("only accepts setup messages from the partner session it was made for", async () => {
    const l = link(true);
    await l.handle({ ...theirOffer, session: "oldSession00001" }); // an older connection of theirs
    expect(FakePc.last.remote).toEqual([]);
    await l.handle(announce); // camera/mic news isn't for the link
    expect(FakePc.last.remote).toEqual([]);
    await l.handle(theirOffer);
    expect(FakePc.last.remote).toHaveLength(1);
    expect(sent.at(-1)).toMatchObject({ kind: "description", description: { type: "answer" } }); // answered
  });

  it("only the host ever offers: the guest's browser never starts a setup (so the two can't collide)", async () => {
    link(true).setLocalStream(asStream(new FakeStream()));
    FakePc.last.onnegotiationneeded!();
    await flush();
    expect(sent).toEqual([]);
    expect(FakePc.last.transceivers).toEqual([]); // the guest makes no slots itself…
  });

  it("…it puts its camera and mic on the slots the host's offer made, and answers", async () => {
    const stream = new FakeStream();
    const l = link(true);
    l.setLocalStream(asStream(stream));
    await l.handle(theirOffer);
    for (const t of FakePc.last.transceivers) {
      expect(t.direction).toBe("sendrecv");
      expect(t.sender.replaceTrack).toHaveBeenCalledWith(
        stream.tracks.find((x) => x.kind === t.receiver.track.kind),
      );
    }
    expect(sent.at(-1)).toMatchObject({ kind: "description", description: { type: "answer" } });
  });

  it("sound only: the host sends its mic on the sound slot, and leaves the video slot empty", () => {
    const stream = new FakeStream(["audio"]);
    link().setLocalStream(asStream(stream));
    const [audio, video] = FakePc.last.transceivers;
    expect(audio!.sender.replaceTrack).toHaveBeenCalledWith(stream.tracks[0]);
    expect(video!.sender.replaceTrack).not.toHaveBeenCalled();
  });

  it("the guest answers 'send and receive' on both slots even with sound only, so video can be added later", async () => {
    const l = link(true);
    l.setLocalStream(asStream(new FakeStream(["audio"])));
    await l.handle(theirOffer);
    expect(FakePc.last.transceivers.map((t) => t.direction)).toEqual(["sendrecv", "sendrecv"]);
  });

  it("…but with sound only the guest's video slot stays empty: nothing is sent on it", async () => {
    const l = link(true);
    l.setLocalStream(asStream(new FakeStream(["audio"])));
    await l.handle(theirOffer);
    const video = FakePc.last.transceivers.find((t) => t.receiver.track.kind === "video")!;
    expect(video.sender.replaceTrack).not.toHaveBeenCalled();
  });

  for (const polite of [false, true]) {
    it(`turning the camera on later (${polite ? "guest" : "host"}): the video goes into the existing slot, with no new setup`, async () => {
      const l = link(polite);
      l.setLocalStream(asStream(new FakeStream(["audio"])));
      if (polite) await l.handle(theirOffer);
      else {
        FakePc.last.onnegotiationneeded!();
        await flush();
      }
      const before = sent.filter((x) => x.kind === "description").length;
      const withCamera = new FakeStream(["audio", "video"]);
      l.setLocalStream(asStream(withCamera));
      await flush();
      const video = FakePc.last.transceivers.find((t) => t.receiver.track.kind === "video")!;
      expect(video.sender.replaceTrack).toHaveBeenLastCalledWith(withCamera.getVideoTracks()[0]);
      expect(sent.filter((x) => x.kind === "description").length).toBe(before);
      expect(FakePc.last.params.encodings[0]?.maxBitrate).toBe(2_500_000); // quality cap applies to it too (changed by #38: was 1.5 Mbit/s)
    });
  }

  it("a different camera (or mic) track replaces the old one on its slot; the same track isn't re-sent", () => {
    const l = link();
    const first = new FakeStream(["audio", "video"]);
    l.setLocalStream(asStream(first));
    const video = FakePc.last.transceivers.find((t) => t.receiver.track.kind === "video")!;
    l.setLocalStream(asStream(first));
    expect(video.sender.replaceTrack).toHaveBeenCalledTimes(1);
    const second = new FakeStream(["audio", "video"]);
    l.setLocalStream(asStream(second));
    expect(video.sender.replaceTrack).toHaveBeenCalledTimes(2);
    expect(video.sender.replaceTrack.mock.calls.at(-1)![0]).toBe(second.getVideoTracks()[0]);
  });

  it("the host ignores offers and the guest ignores answers (wrong-way messages do nothing)", async () => {
    const host = link(false);
    await host.handle(theirOffer);
    expect(FakePc.last.remote).toEqual([]);
    const guest = link(true);
    await guest.handle({ ...theirOffer, description: { type: "answer", sdp: "v=0" } });
    expect(FakePc.last.remote).toEqual([]);
  });

  const cand = (c: string): Signal => ({
    kind: "candidate",
    session: "theirSession0001",
    candidate: { candidate: c },
  });

  it("incoming candidates are added; a bad one doesn't break anything", async () => {
    const l = link(true);
    await l.handle(theirOffer);
    await l.handle(cand("c1"));
    expect(FakePc.last.candidates).toEqual([{ candidate: "c1" }]);
    FakePc.last.addIceCandidate = () => Promise.reject(new Error("bad"));
    await expect(l.handle(cand("x"))).resolves.toBeUndefined();
  });

  it("candidates that arrive too early (before their description) are kept and applied once it's in", async () => {
    const l = link(true);
    await l.handle(cand("early1"));
    await l.handle(cand("early2"));
    expect(FakePc.last.candidates).toEqual([]); // not yet usable
    await l.handle(theirOffer);
    expect(FakePc.last.candidates).toEqual([{ candidate: "early1" }, { candidate: "early2" }]);
  });

  it("…but only a call's worth of them (a flood of early candidates can't grow memory)", async () => {
    const l = link(true);
    for (let i = 0; i < 500; i++) await l.handle(cand(`c${i}`));
    await l.handle(theirOffer);
    expect(FakePc.last.candidates.length).toBe(50);
  });

  it("the partner's sound AND video end up in one stream, even when the browser sends them without one", () => {
    // Real browsers give the answerer's tracks no stream (streams: []), one event per track.
    class StubStream {
      constructor(readonly tracks: unknown[] = []) {}
      getTracks = () => this.tracks;
    }
    vi.stubGlobal("MediaStream", StubStream);
    try {
      link();
      const audio = { kind: "audio" };
      const video = { kind: "video" };
      FakePc.last.ontrack!({ streams: [], track: audio });
      FakePc.last.ontrack!({ streams: [], track: video });
      expect((remote.at(-1) as unknown as StubStream).getTracks()).toEqual([audio, video]);
      // A replaced track (same kind) takes the old one's place instead of piling up.
      const video2 = { kind: "video" };
      FakePc.last.ontrack!({ streams: [], track: video2 });
      expect((remote.at(-1) as unknown as StubStream).getTracks()).toEqual([audio, video2]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it(`a failed connection retries ${LIMITS.maxIceRestarts} times in total, then gives up (offers Try again)`, () => {
    link();
    for (let i = 0; i < LIMITS.maxIceRestarts; i++) {
      FakePc.last.setConnection("failed");
      // (real failures take 15–30 s each: a per-minute cap would never have stopped)
    }
    expect(FakePc.last.restarts).toBe(LIMITS.maxIceRestarts);
    expect(states.at(-1)).toBe("connecting");
    FakePc.last.setConnection("failed");
    expect(FakePc.last.restarts).toBe(LIMITS.maxIceRestarts); // …no more
    expect(states.at(-1)).toBe("failed");
  });

  it("the guest waits for the host to retry (it doesn't restart itself), and gives up after the same number", () => {
    link(true);
    for (let i = 0; i <= LIMITS.maxIceRestarts; i++) FakePc.last.setConnection("failed");
    expect(FakePc.last.restarts).toBe(0);
    expect(states.at(-1)).toBe("failed");
  });

  it("uses only Cloudflare's address server (each one you use sees your IP)", () => {
    expect(DEFAULT_ICE_SERVERS).toEqual([{ urls: "stun:stun.cloudflare.com:3478" }]);
  });

  it("connected → 'connected'", () => {
    link();
    FakePc.last.setConnection("connected");
    expect(states.at(-1)).toBe("connected");
  });

  it("closing stops everything and sends nothing more", async () => {
    const l = link();
    l.close();
    expect(FakePc.last.closed).toBe(true);
    expect(remote.at(-1)).toBeNull();
    expect(states.at(-1)).toBe("closed");
    await l.handle(announce);
    l.setLocalStream(asStream(new FakeStream()));
    expect(sent).toEqual([]);
    l.close(); // twice: fine
  });

  it("session ids are random, 16 letters/digits", () => {
    const a = newSessionId();
    expect(a).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(newSessionId()).not.toBe(a);
  });
});

describe("#18 P1: the photo channel", () => {
  it("both sides make the same pre-agreed channel (id 0) at the start, so it's in the first setup", () => {
    for (const polite of [false, true]) {
      link(polite);
      // (Changed by #36: a second, "info", channel beside it, id 1, for the camera's size.)
      expect(FakePc.last.channels.map((c) => c.label)).toEqual(["photos", "info"]);
      expect(FakePc.last.channels[0]!.init).toMatchObject({
        negotiated: true,
        id: 0,
        ordered: true,
      });
      expect(FakePc.last.channels[0]!.binaryType).toBe("arraybuffer");
    }
  });

  it("is handed over once it opens, and taken back when it closes or the link closes", () => {
    const got: unknown[] = [];
    const l = new PeerLink({
      polite: false,
      send: () => {},
      onRemoteStream: () => {},
      onState: () => {},
      onChannel: (c) => got.push(c),
      createPeerConnection: (c) => new FakePc(c) as unknown as RTCPeerConnection,
      session: "mySession000001",
      remoteSession: "theirSession0001",
    });
    const ch = FakePc.last.channels[0]!;
    expect(got).toEqual([]);
    ch.onopen?.();
    expect(got).toEqual([ch]);
    ch.onclose?.();
    expect(got).toEqual([ch, null]);
    ch.onopen?.();
    l.close();
    expect(got.at(-1)).toBeNull();
    expect(ch.closed).toBe(true);
  });
});

describe("#27 P2: the call is sent at 720p at most, whatever the camera gives", () => {
  const camera = (width: number, height: number) => {
    const s = new FakeStream(["video"]);
    s.tracks[0]!.settings = { width, height, frameRate: 30 };
    return s;
  };
  const sent = () => FakePc.last.params.encodings[0]!;

  it("a 1080p camera is sent at 2/3 size (1280 × 720), with the 720p cap (changed by #38: 2.5 Mbit/s)", async () => {
    link().setLocalStream(asStream(camera(1920, 1080)));
    await flush();
    expect(sent().scaleResolutionDownBy).toBe(1.5);
    expect(sent().maxBitrate).toBe(2_500_000);
  });

  it("boundary: a 720p camera is sent as is", async () => {
    link().setLocalStream(asStream(camera(1280, 720)));
    await flush();
    expect(sent().scaleResolutionDownBy).toBe(1);
  });

  it("boundary: a smaller camera (640 × 480) is never made bigger", async () => {
    link().setLocalStream(asStream(camera(640, 480)));
    await flush();
    expect(sent().scaleResolutionDownBy).toBe(1);
  });

  it("a phone held upright (1080 × 1920): the short side counts, still 720", async () => {
    link().setLocalStream(asStream(camera(1080, 1920)));
    await flush();
    expect(sent().scaleResolutionDownBy).toBe(1.5);
  });

  it("the camera's size changes mid-call (1080p for the shoot, then back): shrunk again to fit", async () => {
    const l = link();
    const s = camera(1280, 720);
    l.setLocalStream(asStream(s));
    await flush();
    s.tracks[0]!.settings = { width: 1920, height: 1080, frameRate: 30 };
    l.fitVideo();
    await flush();
    expect(sent().scaleResolutionDownBy).toBe(1.5);
    s.tracks[0]!.settings = { width: 1280, height: 720, frameRate: 30 };
    l.fitVideo();
    await flush();
    expect(sent().scaleResolutionDownBy).toBe(1);
    expect(sent().maxBitrate).toBe(2_500_000); // (changed by #38: was 1.5 Mbit/s)
  });
});
