import type { Signal } from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakePc, settle } from "@/test/fakeDoodle";
import { DoodleLink, type DoodleLinkState } from "./link";

/**
 * #80 P11: Doodle's own direct connection, data only (no camera or mic, ever), set up through the room like the
 * call's but with its own setup messages.
 */

function makeLink(polite: boolean, session: string, remoteSession: string) {
  const sent: Signal[] = [];
  const states: DoodleLinkState[] = [];
  const channels: Array<RTCDataChannel | null> = [];
  let pc: FakePc | null = null;
  const link = new DoodleLink({
    polite,
    session,
    remoteSession,
    send: (s) => sent.push(s),
    onState: (s) => states.push(s),
    onChannel: (c) => channels.push(c),
    createPeerConnection: (config) => {
      pc = new FakePc(config);
      return pc as unknown as RTCPeerConnection;
    },
  });
  return { link, sent, states, channels, pc: () => pc! };
}

const HOST = "hostsession00001";
const GUEST = "guestsession0001";

/** A host and a guest link, their setup messages passed straight to each other. */
async function pair() {
  const h = makeLink(false, HOST, GUEST);
  const g = makeLink(true, GUEST, HOST);
  let hi = 0;
  let gi = 0;
  for (let round = 0; round < 10; round++) {
    await settle();
    while (hi < h.sent.length) await g.link.handle(h.sent[hi++]!);
    while (gi < g.sent.length) await h.link.handle(g.sent[gi++]!);
  }
  await settle();
  return { h, g };
}

beforeEach(() => {
  FakePc.all = [];
  FakePc.blocked = false;
});

describe("#80 P11: a data-only connection", () => {
  it("has no camera or mic slots and one negotiated, ordered 'doodle' channel (id 0, binary as arraybuffer)", async () => {
    const h = makeLink(false, HOST, GUEST);
    await settle();
    const pc = h.pc();
    expect(pc.transceivers).toBe(0);
    expect(pc.tracks).toBe(0);
    expect(pc.channels).toHaveLength(1);
    const ch = pc.channels[0]!;
    expect(ch.label).toBe("doodle");
    expect(ch.negotiated).toBe(true);
    expect(ch.id).toBe(0);
    expect(ch.ordered).toBe(true);
    expect(ch.binaryType).toBe("arraybuffer");
  });

  it("uses Cloudflare's STUN only, as the call does", () => {
    const h = makeLink(false, HOST, GUEST);
    expect(h.pc().config.iceServers).toEqual([{ urls: "stun:stun.cloudflare.com:3478" }]);
  });

  it("in the browser tests' build only, the local STUN stand-in instead (and nothing else)", () => {
    vi.stubEnv("NEXT_PUBLIC_E2E_STUN_URL", "stun:127.0.0.1:3479");
    try {
      const h = makeLink(false, HOST, GUEST);
      expect(h.pc().config.iceServers).toEqual([{ urls: "stun:127.0.0.1:3479" }]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("the host offers with Doodle's own setup messages, naming its session", async () => {
    const h = makeLink(false, HOST, GUEST);
    await settle();
    const d = h.sent.find((s) => s.kind === "doodle-description");
    expect(d).toMatchObject({
      kind: "doodle-description",
      session: HOST,
      description: { type: "offer" },
    });
    expect(h.sent.some((s) => s.kind === "doodle-candidate" && s.session === HOST)).toBe(true);
    // Never the call's own kinds.
    expect(h.sent.every((s) => s.kind.startsWith("doodle-"))).toBe(true);
  });

  it("the guest never offers, even when its browser asks to negotiate", async () => {
    const g = makeLink(true, GUEST, HOST);
    await settle();
    g.pc().onnegotiationneeded?.();
    await settle();
    expect(g.pc().offers).toBe(0);
    expect(g.sent).toEqual([]);
  });

  it("the two connect: both channels open and both say connected", async () => {
    const { h, g } = await pair();
    expect(h.channels.at(-1)?.readyState).toBe("open");
    expect(g.channels.at(-1)?.readyState).toBe("open");
    expect(h.states).toContain("connected");
    expect(g.states).toContain("connected");
    // The guest answered once; the host offered once.
    expect(g.sent.filter((s) => s.kind === "doodle-description")).toHaveLength(1);
    expect(h.pc().offers).toBe(1);
  });
});

describe("#80 P11: setup messages from anyone else are ignored", () => {
  it("another session's description and candidates do nothing", async () => {
    const g = makeLink(true, GUEST, HOST);
    await g.link.handle({
      kind: "doodle-description",
      session: "someoneelse00001",
      description: { type: "offer", sdp: "v=0 fake offer #999" },
    });
    await g.link.handle({
      kind: "doodle-candidate",
      session: "someoneelse00001",
      candidate: { candidate: "candidate:1 1 udp 1 192.0.2.9 1 typ host" },
    });
    await settle();
    expect(g.pc().remoteDescription).toBeNull();
    expect(g.sent).toEqual([]);
  });

  it("the call's own setup messages (same session even) are never this link's", async () => {
    const g = makeLink(true, GUEST, HOST);
    await g.link.handle({
      kind: "description",
      session: HOST,
      description: { type: "offer", sdp: "v=0 fake offer #1" },
    });
    await settle();
    expect(g.pc().remoteDescription).toBeNull();
  });

  it("the host takes no offer and the guest no answer", async () => {
    const h = makeLink(false, HOST, GUEST);
    await settle();
    await h.link.handle({
      kind: "doodle-description",
      session: GUEST,
      description: { type: "offer", sdp: "v=0 fake offer #77" },
    });
    expect(h.pc().remoteDescription).toBeNull();
    const g = makeLink(true, GUEST, HOST);
    await g.link.handle({
      kind: "doodle-description",
      session: HOST,
      description: { type: "answer", sdp: "v=0 fake answer #78" },
    });
    expect(g.pc().remoteDescription).toBeNull();
  });

  it("candidates that come before the description are kept, at most 50, and used once it's in", async () => {
    const g = makeLink(true, GUEST, HOST);
    for (let i = 0; i < 80; i++)
      await g.link.handle({
        kind: "doodle-candidate",
        session: HOST,
        candidate: { candidate: `candidate:${i} 1 udp 1 192.0.2.1 ${i} typ host` },
      });
    expect(g.pc().candidates).toHaveLength(0);
    await g.link.handle({
      kind: "doodle-description",
      session: HOST,
      description: { type: "offer", sdp: "v=0 fake offer #1" },
    });
    expect(g.pc().candidates).toHaveLength(50);
    // Once the description is in, they're used straight away.
    await g.link.handle({ kind: "doodle-candidate", session: HOST, candidate: null });
    expect(g.pc().candidates).toHaveLength(51);
  });
});

describe("#80 P11: when it can't connect", () => {
  it("the host restarts the network search 3 times, then says failed", async () => {
    const h = makeLink(false, HOST, GUEST);
    await settle();
    const pc = h.pc();
    for (let i = 0; i < 3; i++) {
      pc.setState("failed");
      await settle();
    }
    expect(pc.restarts).toBe(3);
    expect(h.states.at(-1)).toBe("connecting");
    pc.setState("failed");
    expect(h.states.at(-1)).toBe("failed");
    expect(pc.restarts).toBe(3);
  });

  it("the guest waits for the host's restarts and gives up after the same number", () => {
    const g = makeLink(true, GUEST, HOST);
    const pc = g.pc();
    for (let i = 0; i < 4; i++) pc.setState("failed");
    expect(pc.restarts).toBe(0);
    expect(g.states.at(-1)).toBe("failed");
  });

  it("a restart sends a new offer (the host's)", async () => {
    const { h } = await pair();
    const before = h.sent.filter((s) => s.kind === "doodle-description").length;
    h.pc().setState("failed");
    await settle();
    expect(h.sent.filter((s) => s.kind === "doodle-description").length).toBe(before + 1);
  });
});

describe("#80 P11: closing", () => {
  it("closes the channel and the connection, and sends nothing more", async () => {
    const { h } = await pair();
    const n = h.sent.length;
    h.link.close();
    expect(h.pc().closed).toBe(true);
    expect(h.channels.at(-1)).toBeNull();
    expect(h.states.at(-1)).toBe("closed");
    h.pc().onicecandidate?.({ candidate: null });
    await h.link.handle({
      kind: "doodle-description",
      session: GUEST,
      description: { type: "answer", sdp: "v=0 fake answer #5" },
    });
    expect(h.sent).toHaveLength(n);
  });
});

describe("#84 P2 (doodle80:169 on WebKit): the test-only connection log, complete", () => {
  const log = () => (window as { __doodleE2E?: Array<Record<string, unknown>> }).__doodleE2E ?? [];
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_E2E_SIGNALS", "1");
    (window as { __doodleE2E?: unknown }).__doodleE2E = [];
  });

  it("the end of gathering is logged, so a test reads the candidates only once there are no more", async () => {
    await pair();
    expect(log().some((e) => e.kind === "gathered")).toBe(true);
    vi.unstubAllEnvs();
  });

  it("the pair is logged once the browser's stats show the one it chose, even if they don't at the moment it connects", async () => {
    const h = makeLink(false, HOST, GUEST);
    const pc = h.pc() as unknown as { getStats: () => Promise<Map<string, unknown>> };
    let calls = 0;
    // (WebKit: at "connected" the pair has passed its check but isn't chosen yet; a moment later it is.)
    pc.getStats = async () => {
      calls++;
      const pairState =
        calls < 3
          ? { state: "succeeded", nominated: false }
          : { state: "succeeded", nominated: true };
      return new Map<string, unknown>([
        [
          "T",
          { id: "T", type: "transport", ...(calls < 3 ? {} : { selectedCandidatePairId: "P" }) },
        ],
        [
          "P",
          {
            id: "P",
            type: "candidate-pair",
            localCandidateId: "L",
            remoteCandidateId: "R",
            ...pairState,
          },
        ],
        ["L", { id: "L", type: "local-candidate", candidateType: "prflx" }],
        ["R", { id: "R", type: "remote-candidate", candidateType: "srflx" }],
      ]);
    };
    (h.pc() as unknown as { setState(s: string): void }).setState("connected");
    for (let i = 0; i < 40 && !log().some((e) => e.kind === "pair"); i++)
      await new Promise((r) => setTimeout(r, 50));
    expect(log().filter((e) => e.kind === "pair")).toEqual([
      expect.objectContaining({ kind: "pair", local: "prflx", remote: "srflx" }),
    ]);
    vi.unstubAllEnvs();
  });

  it("negative: the signal off (every real build): nothing is logged and the stats are never read", async () => {
    vi.unstubAllEnvs();
    const h = makeLink(false, HOST, GUEST);
    const pc = h.pc() as unknown as { getStats: () => Promise<Map<string, unknown>> };
    let calls = 0;
    pc.getStats = async () => {
      calls++;
      return new Map();
    };
    (h.pc() as unknown as { setState(s: string): void }).setState("connected");
    await new Promise((r) => setTimeout(r, 300));
    expect(calls).toBe(0);
    expect(log()).toEqual([]);
  });
});
