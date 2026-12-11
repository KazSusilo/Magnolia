import { describe, expect, it } from "vitest";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { PeerLink } from "./peer";

/**
 * #36 P10 and Decision 4 (written from docs/specs/36-polish-r5.md before the code): reading your partner's
 * incoming video, and each browser telling the other its camera's size, straight between them.
 */
class FakeChannel {
  readyState = "connecting";
  sent: unknown[] = [];
  binaryType = "blob";
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(
    readonly label: string,
    readonly init: RTCDataChannelInit,
  ) {}
  send(d: unknown) {
    this.sent.push(d);
  }
  close() {}
  open() {
    this.readyState = "open";
    this.onopen?.();
  }
}

class FakePc {
  channels: FakeChannel[] = [];
  stats = new Map<string, Record<string, unknown>>();
  onnegotiationneeded: unknown = null;
  onicecandidate: unknown = null;
  ontrack: unknown = null;
  onconnectionstatechange: unknown = null;
  connectionState = "new";
  addTransceiver() {
    return {};
  }
  getTransceivers() {
    return [];
  }
  createDataChannel(label: string, init: RTCDataChannelInit) {
    const c = new FakeChannel(label, init);
    this.channels.push(c);
    return c;
  }
  async getStats() {
    return this.stats;
  }
  close() {}
}

function setup(onPartnerCamera: (n: number) => void = () => {}) {
  let pc!: FakePc;
  const link = new PeerLink({
    polite: false,
    session: "mySession000001",
    remoteSession: "theirSession0001",
    send: () => {},
    onRemoteStream: () => {},
    onState: () => {},
    onPartnerCamera,
    createPeerConnection: () => (pc = new FakePc()) as unknown as RTCPeerConnection,
  });
  const info = pc.channels.find((c) => c.label === "info")!;
  return { link, pc, info };
}
const video = (s: Record<string, unknown>) => ({ type: "inbound-rtp", kind: "video", ...s });

describe("#36 Decision 4: your camera's size, sent straight to your partner's browser", () => {
  it("its own agreed channel (not the photos'), opened with the call", () => {
    const { pc, info } = setup();
    expect(info.init).toMatchObject({ negotiated: true, id: 1 });
    expect(pc.channels.find((c) => c.label === "photos")!.init).toMatchObject({ id: 0 });
  });

  it("sends the short side when the channel opens, and again when the camera changes", () => {
    const { link, info } = setup();
    const camera = new FakeStream(["video"]);
    link.setLocalStream(asStream(camera));
    info.open();
    expect(info.sent.map((d) => JSON.parse(d as string))).toEqual([{ t: "camera", short: 720 }]);
    camera.tracks[0]!.settings = { width: 1920, height: 1080 };
    link.fitVideo();
    expect(JSON.parse(info.sent.at(-1) as string)).toEqual({ t: "camera", short: 1080 });
  });

  it("a phone held upright counts its short side", () => {
    const { link, info } = setup();
    const camera = new FakeStream(["video"]);
    camera.tracks[0]!.settings = { width: 720, height: 1280 };
    link.setLocalStream(asStream(camera));
    info.open();
    expect(JSON.parse(info.sent[0] as string)).toEqual({ t: "camera", short: 720 });
  });

  it("no camera (sound only): nothing sent", () => {
    const { link, info } = setup();
    link.setLocalStream(asStream(new FakeStream(["audio"])));
    info.open();
    expect(info.sent).toEqual([]);
  });

  it("their size arrives: passed on; anything else is ignored (attack: a whole number 1–4320 only)", () => {
    const got: number[] = [];
    const { info } = setup((n) => got.push(n));
    info.open();
    const say = (data: unknown) => info.onmessage?.({ data });
    say(JSON.stringify({ t: "camera", short: 480 }));
    say(JSON.stringify({ t: "camera", short: 1 }));
    say(JSON.stringify({ t: "camera", short: 4320 }));
    for (const bad of [
      JSON.stringify({ t: "camera", short: 0 }),
      JSON.stringify({ t: "camera", short: 4321 }),
      JSON.stringify({ t: "camera", short: 480.5 }),
      JSON.stringify({ t: "camera", short: "480" }),
      JSON.stringify({ t: "other", short: 480 }),
      "not json",
      new ArrayBuffer(8),
      JSON.stringify({ t: "camera", short: 480, pad: "x".repeat(300) }),
    ])
      say(bad);
    expect(got).toEqual([480, 1, 4320]);
  });
});

describe("#36 P10: reading your partner's incoming video", () => {
  it("its short side and frames a second, from the browser's call statistics", async () => {
    const { link, pc } = setup();
    pc.stats.set(
      "v",
      video({
        frameWidth: 1280,
        frameHeight: 720,
        framesPerSecond: 30,
        framesDecoded: 90,
        timestamp: 1_000,
      }),
    );
    expect(await link.videoSample()).toEqual({ shortSide: 720, fps: 30, msSinceFrame: 0 });
  });

  it("no new frame since the last reading: how long it's been", async () => {
    const { link, pc } = setup();
    pc.stats.set(
      "v",
      video({
        frameWidth: 640,
        frameHeight: 360,
        framesPerSecond: 0,
        framesDecoded: 90,
        timestamp: 1_000,
      }),
    );
    await link.videoSample();
    pc.stats.set(
      "v",
      video({
        frameWidth: 640,
        frameHeight: 360,
        framesPerSecond: 0,
        framesDecoded: 90,
        timestamp: 2_500,
      }),
    );
    expect((await link.videoSample())!.msSinceFrame).toBe(1_500);
    pc.stats.set(
      "v",
      video({
        frameWidth: 640,
        frameHeight: 360,
        framesPerSecond: 15,
        framesDecoded: 91,
        timestamp: 3_000,
      }),
    );
    expect((await link.videoSample())!.msSinceFrame).toBe(0);
  });

  it("no video arriving (yet): nothing to judge", async () => {
    const { link, pc } = setup();
    expect(await link.videoSample()).toBeNull();
    pc.stats.set("a", { type: "inbound-rtp", kind: "audio", timestamp: 1 });
    expect(await link.videoSample()).toBeNull();
    pc.stats.set("v", video({ framesDecoded: 0, timestamp: 1 })); // (no frame size yet)
    expect(await link.videoSample()).toBeNull();
  });
});

describe("#36 P10: whether your own upload is held back, and telling your partner", () => {
  const outbound = (s: Record<string, unknown>) => ({ type: "outbound-rtp", kind: "video", ...s });

  it("what you're sending (short side, frames a second) and whether the browser holds it back for bandwidth", async () => {
    const { link, pc } = setup();
    pc.stats.set(
      "o",
      outbound({
        frameWidth: 640,
        frameHeight: 360,
        framesPerSecond: 24,
        qualityLimitationReason: "bandwidth",
        timestamp: 1,
      }),
    );
    expect(await link.sendingSample()).toEqual({
      sample: { shortSide: 360, fps: 24, msSinceFrame: 0 },
      held: true,
    });
    pc.stats.set(
      "o",
      outbound({
        frameWidth: 1280,
        frameHeight: 720,
        framesPerSecond: 30,
        qualityLimitationReason: "cpu",
        timestamp: 2,
      }),
    );
    expect((await link.sendingSample())!.held).toBe(false); // (only bandwidth counts: that's the connection)
  });

  it("nothing going out: nothing to judge", async () => {
    const { link } = setup();
    expect(await link.sendingSample()).toBeNull();
  });

  it("tells your partner when it changes (not every second), once the channel is open", async () => {
    const { link, pc, info } = setup();
    info.open();
    const held = () =>
      info.sent.map((d) => JSON.parse(d as string)).filter((m) => m.t === "sending");
    pc.stats.set(
      "o",
      outbound({
        frameWidth: 640,
        frameHeight: 360,
        framesPerSecond: 24,
        qualityLimitationReason: "bandwidth",
        timestamp: 1,
      }),
    );
    await link.sendingSample();
    await link.sendingSample();
    pc.stats.set(
      "o",
      outbound({
        frameWidth: 1280,
        frameHeight: 720,
        framesPerSecond: 30,
        qualityLimitationReason: "none",
        timestamp: 2,
      }),
    );
    await link.sendingSample();
    expect(held()).toEqual([
      { t: "sending", held: true },
      { t: "sending", held: false },
    ]);
  });

  it("theirs arrives: passed on; only true or false (attack: anything else ignored)", () => {
    const got: boolean[] = [];
    let pc!: FakePc;
    new PeerLink({
      polite: false,
      session: "mySession000001",
      remoteSession: "theirSession0001",
      send: () => {},
      onRemoteStream: () => {},
      onState: () => {},
      onPartnerHeld: (h) => got.push(h),
      createPeerConnection: () => (pc = new FakePc()) as unknown as RTCPeerConnection,
    });
    const info = pc.channels.find((c) => c.label === "info")!;
    info.open();
    const say = (data: unknown) => info.onmessage?.({ data });
    say(JSON.stringify({ t: "sending", held: true }));
    say(JSON.stringify({ t: "sending", held: false }));
    for (const bad of [
      JSON.stringify({ t: "sending", held: "yes" }),
      JSON.stringify({ t: "sending", held: 1 }),
      JSON.stringify({ t: "sending" }),
      JSON.stringify({ t: "sending", held: true, pad: "x".repeat(200) }),
    ])
      say(bad);
    expect(got).toEqual([true, false]);
  });
});
