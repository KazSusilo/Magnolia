import { DEFAULT_BOOTH, type Peer, type Role, type Signal, type Step } from "@magnolia/shared";
import type { RoomEvent, RoomState } from "@/features/rooms/connection";

/**
 * Pretend pieces for Doodle's tests (#80): a data channel whose two ends deliver in order with controllable
 * buffering, a pretend RTCPeerConnection that "connects" to the one it exchanged descriptions with, and a pretend
 * room that relays setup messages (counted) to the partner's room only while its step is Doodle's.
 */

type Data = string | ArrayBuffer;
const sizeOf = (d: Data) => (typeof d === "string" ? d.length : d.byteLength);

export class FakeChannel {
  label = "";
  id: number | null = null;
  negotiated = false;
  ordered = true;
  readyState: RTCDataChannelState = "open";
  binaryType = "blob";
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onbufferedamountlow: (() => void) | null = null;
  /** Everything sent from this end, in order. */
  sent: Data[] = [];
  /** When each was sent (Date.now()). */
  sentAt: number[] = [];
  /** The most that was ever waiting in the buffer. */
  maxBuffered = 0;
  /** While held, what's sent waits in the buffer until `release()`. */
  held = false;
  other: FakeChannel | null = null;
  private queue: Data[] = [];

  send(data: string | ArrayBuffer | ArrayBufferView) {
    if (this.readyState !== "open") throw new Error("InvalidStateError: the channel isn't open");
    const copy: Data =
      typeof data === "string"
        ? data
        : data instanceof ArrayBuffer
          ? data.slice(0)
          : (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
    this.sent.push(copy);
    this.sentAt.push(Date.now());
    this.queue.push(copy);
    this.bufferedAmount += sizeOf(copy);
    this.maxBuffered = Math.max(this.maxBuffered, this.bufferedAmount);
    if (!this.held) this.release();
  }

  /** Sends on up to `n` waiting messages (in order); the buffer drains, and says so when it's low. */
  release(n = Infinity) {
    for (let i = 0; i < n && this.queue.length; i++) {
      const d = this.queue.shift()!;
      const before = this.bufferedAmount;
      this.bufferedAmount -= sizeOf(d);
      const to = this.other;
      if (to) queueMicrotask(() => to.readyState === "open" && to.onmessage?.({ data: d }));
      if (
        before > this.bufferedAmountLowThreshold &&
        this.bufferedAmount <= this.bufferedAmountLowThreshold
      )
        queueMicrotask(() => this.onbufferedamountlow?.());
    }
  }

  get waiting() {
    return this.queue.length;
  }

  close() {
    if (this.readyState === "closed") return;
    this.readyState = "closed";
    this.queue = [];
    this.bufferedAmount = 0;
    this.onclose?.();
    const to = this.other;
    if (to && to.readyState !== "closed") queueMicrotask(() => to.close());
  }

  /** The test plays the other end. */
  receive(data: Data) {
    this.onmessage?.({ data });
  }

  /** What was sent as text, parsed. */
  get texts(): Array<Record<string, unknown>> {
    return this.sent
      .filter((m): m is string => typeof m === "string")
      .map((m) => JSON.parse(m) as Record<string, unknown>);
  }
  get binaries(): ArrayBuffer[] {
    return this.sent.filter((m): m is ArrayBuffer => typeof m !== "string");
  }
}

export function fakeChannelPair(): [FakeChannel, FakeChannel] {
  const a = new FakeChannel();
  const b = new FakeChannel();
  a.binaryType = b.binaryType = "arraybuffer";
  a.other = b;
  b.other = a;
  return [a, b];
}

let pcIds = 0;

/** Just enough of RTCPeerConnection for Doodle's link; two of them "connect" once offer and answer are in. */
export class FakePc {
  static all: FakePc[] = [];
  readonly uid = ++pcIds;
  signalingState: RTCSignalingState = "stable";
  connectionState: RTCPeerConnectionState = "new";
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  onnegotiationneeded: (() => void) | null = null;
  onicecandidate: ((e: { candidate: { toJSON(): RTCIceCandidateInit } | null }) => void) | null =
    null;
  onconnectionstatechange: (() => void) | null = null;
  ontrack: unknown = null;
  channels: FakeChannel[] = [];
  candidates: unknown[] = [];
  /** Media asked for (a data-only connection never does). */
  transceivers = 0;
  tracks = 0;
  restarts = 0;
  offers = 0;
  closed = false;
  /** The one it exchanged descriptions with. */
  peer: FakePc | null = null;
  /** Set to make the two never connect (a blocking network). */
  static blocked = false;

  constructor(readonly config: RTCConfiguration) {
    FakePc.all.push(this);
  }

  createDataChannel(label: string, init: RTCDataChannelInit) {
    const ch = new FakeChannel();
    ch.label = label;
    ch.id = init.id ?? null;
    ch.negotiated = init.negotiated ?? false;
    ch.ordered = init.ordered ?? true;
    ch.readyState = "connecting";
    this.channels.push(ch);
    if (this.channels.length === 1) queueMicrotask(() => this.onnegotiationneeded?.());
    return ch;
  }
  addTransceiver() {
    this.transceivers++;
  }
  addTrack() {
    this.tracks++;
  }
  getTransceivers() {
    return [];
  }
  async setLocalDescription() {
    const type = this.signalingState === "have-remote-offer" ? "answer" : "offer";
    if (type === "offer") this.offers++;
    this.localDescription = { type, sdp: `v=0 fake ${type} #${this.uid}` };
    this.signalingState = type === "offer" ? "have-local-offer" : "stable";
    queueMicrotask(() => {
      if (this.closed) return;
      this.onicecandidate?.({
        candidate: {
          toJSON: () => ({
            candidate: `candidate:${this.uid} 1 udp 1 192.0.2.${this.uid} 5000 typ host`,
            sdpMid: "0",
            sdpMLineIndex: 0,
            usernameFragment: "u",
          }),
        },
      });
      this.onicecandidate?.({ candidate: null });
    });
  }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    const from = Number(/#(\d+)/.exec(d.sdp)?.[1]);
    this.peer = FakePc.all.find((p) => p.uid === from) ?? null;
    this.remoteDescription = d;
    this.signalingState = d.type === "offer" ? "have-remote-offer" : "stable";
    if (d.type === "answer" && this.peer && !FakePc.blocked) {
      const b = this.peer;
      queueMicrotask(() => connect(this, b));
    }
  }
  async addIceCandidate(c: unknown) {
    this.candidates.push(c);
  }
  restartIce() {
    this.restarts++;
    queueMicrotask(() => this.onnegotiationneeded?.());
  }
  close() {
    this.closed = true;
    this.connectionState = "closed";
    for (const ch of this.channels) ch.close();
  }
  /** The test changes the connection's state. */
  setState(s: RTCPeerConnectionState) {
    this.connectionState = s;
    this.onconnectionstatechange?.();
  }
}

function connect(a: FakePc, b: FakePc) {
  if (a.closed || b.closed) return;
  for (const pc of [a, b]) pc.setState("connected");
  for (const ch of a.channels) {
    const twin = b.channels.find((c) => c.id === ch.id && c.label === ch.label);
    if (!twin || ch.readyState !== "connecting") continue;
    ch.other = twin;
    twin.other = ch;
    ch.readyState = twin.readyState = "open";
    ch.onopen?.();
    twin.onopen?.();
  }
}

export const hostPeer: Peer = { role: "host", name: "Alex" };
export const guestPeer: Peer = { role: "guest", name: "Sam" };

/** A pretend room connection for one side, in a given step (Doodle's page `page` when the step is "draw"). */
export function fakeDoodleRoom(
  role: Role,
  { step = "draw" as Step, page = 7, partner = true } = {},
) {
  const events = new Set<(e: RoomEvent) => void>();
  const stateListeners = new Set<() => void>();
  const signals = new Set<(s: Signal, from: Role) => void>();
  const you = role === "host" ? hostPeer : guestPeer;
  const them = role === "host" ? guestPeer : hostPeer;
  const room = {
    code: "ABCDEF",
    state: inRoom(you, partner ? [them] : [], step, page) as RoomState,
    sent: [] as Signal[],
    /** Where its setup messages go (the partner's room), if anywhere. */
    relayTo: null as null | ((s: Signal) => void),
    getState: () => room.state,
    subscribe: (fn: () => void) => (stateListeners.add(fn), () => stateListeners.delete(fn)),
    setState(next: RoomState) {
      room.state = next;
      stateListeners.forEach((fn) => fn());
    },
    /** The booth moves to another step (or a new page). */
    setStep(step: Step, page = 7) {
      const s = room.state;
      if (s.phase !== "in-room") return;
      room.setState(inRoom(s.you, s.peers, step, page));
    },
    partnerLeaves() {
      const s = room.state;
      if (s.phase !== "in-room") return;
      room.setState({ ...s, peers: [] });
      room.emit({ type: "peer-left", role: them.role });
    },
    partnerJoins(takeover = false) {
      const s = room.state;
      if (s.phase !== "in-room") return;
      room.setState({ ...s, peers: [them] });
      room.emit({ type: "peer-joined", peer: them, takeover });
    },
    /** I reconnected to the room (a welcome, as after every reconnect). */
    rejoin() {
      room.emit({
        type: "welcome",
        you,
        peers: room.state.phase === "in-room" ? room.state.peers : [],
      });
    },
    onRoomEvent: (fn: (e: RoomEvent) => void) => (events.add(fn), () => events.delete(fn)),
    onSignal: (fn: (s: Signal, from: Role) => void) => (signals.add(fn), () => signals.delete(fn)),
    sendSignal: (s: Signal) => {
      room.sent.push(s);
      room.relayTo?.(s);
    },
    emit(e: RoomEvent) {
      events.forEach((fn) => fn(e));
    },
    signal(s: Signal, from: Role = them.role) {
      signals.forEach((fn) => fn(s, from));
    },
    listeners: () => events.size + signals.size + stateListeners.size,
  };
  return room;
}
export type FakeDoodleRoom = ReturnType<typeof fakeDoodleRoom>;

function inRoom(you: Peer, peers: Peer[], step: Step, page: number): RoomState {
  return {
    phase: "in-room",
    you,
    peers,
    reconnecting: false,
    notice: null,
    booth: { ...DEFAULT_BOOTH, step, doodle: step === "draw" ? { page, screen: "draw" } : null },
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  };
}

/**
 * Two rooms joined like the real one: each side's setup messages reach the other (in order, a moment later), but
 * the room passes Doodle's only while its step is "draw" (#80 P11), as the realtime server does.
 */
export function relayRooms(host: FakeDoodleRoom, guest: FakeDoodleRoom) {
  const pass = (from: FakeDoodleRoom, to: FakeDoodleRoom, role: Role) => (s: Signal) => {
    const st = from.state;
    if (s.kind.startsWith("doodle-") && !(st.phase === "in-room" && st.booth.step === "draw"))
      return;
    queueMicrotask(() => to.signal(s, role));
  };
  host.relayTo = pass(host, guest, "host");
  guest.relayTo = pass(guest, host, "guest");
}

/** Lets queued messages and promises settle. */
export async function settle(rounds = 20) {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

/** A pretend PNG: the real signature and IHDR (width × height), then `body` (for a test to read back). */
export function fakePng(
  body: string,
  { width = 1600, height = 1200, signature = true } = {},
): Blob {
  const text = new TextEncoder().encode(body);
  const head = new Uint8Array(33);
  head.set(
    signature ? [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] : [1, 2, 3, 4, 5, 6, 7, 8],
    0,
  );
  const v = new DataView(head.buffer);
  v.setUint32(8, 13);
  head.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  v.setUint32(16, width);
  v.setUint32(20, height);
  head.set([8, 6, 0, 0, 0], 24);
  return new Blob([head, text], { type: "image/png" });
}

/** Reads back what `fakePng` wrote. */
export async function readFakePng(b: Blob | null): Promise<string> {
  if (!b) return "";
  const bytes = new Uint8Array(await b.arrayBuffer());
  return new TextDecoder().decode(bytes.slice(33));
}
