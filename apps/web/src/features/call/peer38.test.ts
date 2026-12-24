import { describe, expect, it } from "vitest";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { PeerLink } from "./peer";

/**
 * #38 P1, P2, P8 (written from docs/specs/38-call-quality.md before the code): the call's two sizes and their
 * caps, and how fast the browser says it can send.
 */
type Params = {
  encodings: Array<{ maxBitrate?: number; scaleResolutionDownBy?: number }>;
  degradationPreference?: string;
};

class FakePc {
  stats = new Map<string, Record<string, unknown>>();
  params: Params = { encodings: [] };
  onnegotiationneeded: unknown = null;
  onicecandidate: unknown = null;
  ontrack: unknown = null;
  onconnectionstatechange: unknown = null;
  connectionState = "new";
  private slots: unknown[] = [];
  addTransceiver(kind: string) {
    const t = {
      receiver: { track: { kind } },
      direction: "sendrecv",
      currentDirection: null,
      sender: {
        replaceTrack: async () => {},
        getParameters: () => (kind === "video" ? this.params : { encodings: [{}] }),
        setParameters: async (p: Params) => {
          if (kind === "video") this.params = p;
        },
      },
    };
    this.slots.push(t);
    return t;
  }
  getTransceivers() {
    return this.slots;
  }
  createDataChannel() {
    return { readyState: "connecting", close() {}, send() {} };
  }
  async getStats() {
    return this.stats;
  }
  close() {}
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(width = 1920, height = 1080) {
  let pc!: FakePc;
  const link = new PeerLink({
    polite: false,
    session: "mySession000001",
    remoteSession: "theirSession0001",
    send: () => {},
    onRemoteStream: () => {},
    onState: () => {},
    createPeerConnection: () => (pc = new FakePc()) as unknown as RTCPeerConnection,
  });
  const camera = new FakeStream(["video"]);
  camera.tracks[0]!.settings = { width, height, frameRate: 30 };
  link.setLocalStream(asStream(camera));
  return { link, pc: pc!, camera };
}
const sent = (pc: FakePc) => pc.params.encodings[0]!;

describe("#38 P1, P8: 720p is capped at 2.5 Mbit/s (was 1.5)", () => {
  it("a new call: 720p from a 1080p camera, 2.5 Mbit/s", async () => {
    const { pc } = setup();
    await flush();
    expect(sent(pc).maxBitrate).toBe(2_500_000);
    expect(sent(pc).scaleResolutionDownBy).toBe(1.5);
  });
});

describe("#38 P2, P8: 1080p is capped at 4 Mbit/s", () => {
  it("stepped up: the 1080p camera is sent as is, at up to 4 Mbit/s", async () => {
    const { link, pc } = setup();
    link.setCallSize(1080);
    await flush();
    expect(sent(pc).scaleResolutionDownBy).toBe(1);
    expect(sent(pc).maxBitrate).toBe(4_000_000);
  });

  it("stepped down again: back to 720p and 2.5 Mbit/s", async () => {
    const { link, pc } = setup();
    link.setCallSize(1080);
    await flush();
    link.setCallSize(720);
    await flush();
    expect(sent(pc).scaleResolutionDownBy).toBe(1.5);
    expect(sent(pc).maxBitrate).toBe(2_500_000);
  });

  it("boundary: a camera that only gives 720p is never made bigger, even when stepped up", async () => {
    const { link, pc } = setup(1280, 720);
    link.setCallSize(1080);
    await flush();
    expect(sent(pc).scaleResolutionDownBy).toBe(1);
  });

  it("a phone held upright (1080 × 1920) at 720p: its short side counts", async () => {
    const { pc } = setup(1080, 1920);
    await flush();
    expect(sent(pc).scaleResolutionDownBy).toBe(1.5);
  });
});

describe("#38 P2: how fast the browser says it can send", () => {
  it("read from the connection in use (its 'available outgoing bitrate')", async () => {
    const { link, pc } = setup();
    pc.stats.set("t", { type: "transport", selectedCandidatePairId: "p2" });
    pc.stats.set("p1", { type: "candidate-pair", availableOutgoingBitrate: 9_000_000 });
    pc.stats.set("p2", { type: "candidate-pair", availableOutgoingBitrate: 5_200_000 });
    expect(await link.uploadBps()).toBe(5_200_000);
  });

  it("no transport report (some browsers): the nominated, working pair", async () => {
    const { link, pc } = setup();
    pc.stats.set("p1", { type: "candidate-pair", state: "failed", availableOutgoingBitrate: 9e6 });
    pc.stats.set("p2", {
      type: "candidate-pair",
      state: "succeeded",
      nominated: true,
      availableOutgoingBitrate: 3_000_000,
    });
    expect(await link.uploadBps()).toBe(3_000_000);
  });

  it("not said (Firefox, or not connected yet): null", async () => {
    const { link, pc } = setup();
    expect(await link.uploadBps()).toBeNull();
    pc.stats.set("t", { type: "transport", selectedCandidatePairId: "p1" });
    pc.stats.set("p1", { type: "candidate-pair" });
    expect(await link.uploadBps()).toBeNull();
  });

  it("the statistics fail, or the link is closed: null", async () => {
    const { link, pc } = setup();
    pc.getStats = async () => {
      throw new Error("closed");
    };
    expect(await link.uploadBps()).toBeNull();
    link.close();
    expect(await link.uploadBps()).toBeNull();
  });
});

describe("#38 P12: keep the size at the start (full size, squeezed harder, instead of shrunk)", () => {
  it("#84 P2 (quality38 on CI): a new link keeps the size from its very first parameters, before it connects (the encoder starts at full size; it used to start shrinkable and stay at 180p on a busy machine)", async () => {
    const { pc } = setup();
    await flush();
    expect(pc.connectionState).toBe("new");
    expect(pc.params.degradationPreference).toBe("maintain-resolution");
    expect(sent(pc).scaleResolutionDownBy).toBe(1.5); // (720p from the 1080p camera, as before)
  });

  it("on: the video keeps its size; off: the browser's usual way (smooth first)", async () => {
    const { link, pc } = setup();
    link.setKeepSize(true);
    await flush();
    expect(pc.params.degradationPreference).toBe("maintain-resolution");
    link.setKeepSize(false);
    await flush();
    expect(pc.params.degradationPreference).toBe("maintain-framerate");
  });

  it("kept when the call's size or the camera changes", async () => {
    const { link, pc } = setup();
    link.setKeepSize(true);
    link.setCallSize(1080);
    await flush();
    expect(pc.params.degradationPreference).toBe("maintain-resolution");
    link.fitVideo();
    await flush();
    expect(pc.params.degradationPreference).toBe("maintain-resolution");
    expect(sent(pc).maxBitrate).toBe(4_000_000);
  });
});

describe("#84 P11: a probe raises the 720p cap for a moment, at the same size", () => {
  it("on: 6 Mbit/s at 720p (over the 4.5 step-up, so Chrome measures past it); off: 2.5 Mbit/s again", async () => {
    const { link, pc } = setup();
    link.setProbe(true);
    await flush();
    expect(sent(pc).maxBitrate).toBe(6_000_000);
    expect(sent(pc).scaleResolutionDownBy).toBe(1.5);
    link.setProbe(false);
    await flush();
    expect(sent(pc).maxBitrate).toBe(2_500_000);
  });

  it("the size changing during a probe keeps it until it's turned off", async () => {
    const { link, pc } = setup();
    link.setProbe(true);
    link.setCallSize(720);
    await flush();
    expect(sent(pc).maxBitrate).toBe(6_000_000);
  });

  it("the route, from the same reading: a relay at either end; direct; not known", async () => {
    const { link, pc } = setup();
    expect(link.relay).toBeNull();
    pc.stats.set("t", { type: "transport", selectedCandidatePairId: "p" });
    pc.stats.set("p", {
      type: "candidate-pair",
      availableOutgoingBitrate: 4_300_000,
      localCandidateId: "l",
      remoteCandidateId: "r",
    });
    pc.stats.set("l", { type: "local-candidate", candidateType: "host" });
    pc.stats.set("r", { type: "remote-candidate", candidateType: "srflx" });
    await link.uploadBps();
    expect(link.relay).toBe(false);
    pc.stats.set("r", { type: "remote-candidate", candidateType: "relay" });
    await link.uploadBps();
    expect(link.relay).toBe(true);
    pc.stats.set("r", { type: "remote-candidate", candidateType: "host" });
    pc.stats.set("l", { type: "local-candidate", candidateType: "relay" });
    await link.uploadBps();
    expect(link.relay).toBe(true);
    pc.stats.delete("l");
    pc.stats.delete("r");
    await link.uploadBps();
    expect(link.relay).toBeNull();
  });
});
