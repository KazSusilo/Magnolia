import { LIMITS, type Signal } from "@magnolia/shared";
import type { CallSize } from "./quality";
import type { VideoSample } from "./signal";

/**
 * Free public "what's my address?" servers (STUN). They only help the two browsers find each other; the video
 * itself goes directly between them. A relay (TURN) for strict networks is designed (docs/specs/38-call-quality.md)
 * but not built yet.
 */
// Only Cloudflare's: we already rely on Cloudflare, and every STUN server you use sees your IP address.
export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];

export type LinkState = "connecting" | "connected" | "failed" | "closed";

/** Early candidates kept per link (a real call has ~5–20). */
const MAX_PENDING_CANDIDATES = 50;
/** The info channel's messages are tiny ({"t":"camera","short":720}); anything longer is ignored. */
const MAX_INFO_CHARS = 100;
/** The largest camera short side believed (8K). */
const MAX_CAMERA_SHORT = 4320;

/**
 * A message on the info channel: `{"t":"camera","short":N}` (N a whole number 1–4320) or
 * `{"t":"sending","held":true|false}`; anything else (or over 100 characters) is null.
 */
function parseInfo(data: unknown): { camera: number } | { held: boolean } | null {
  if (typeof data !== "string" || data.length > MAX_INFO_CHARS) return null;
  try {
    const m = JSON.parse(data) as { t?: unknown; short?: unknown; held?: unknown };
    if (m?.t === "camera") {
      const n = m.short;
      return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_CAMERA_SHORT
        ? { camera: n }
        : null;
    }
    if (m?.t === "sending" && typeof m.held === "boolean") return { held: m.held };
    return null;
  } catch {
    return null;
  }
}

export interface PeerLinkOptions {
  /**
   * The guest only ever ANSWERS; the host always starts the setup (offers). One side offering means the two
   * browsers can never send offers at the same instant ("glare"), which some browsers recover from badly.
   */
  polite: boolean;
  send: (signal: Signal) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onState: (state: LinkState) => void;
  /** The photo channel (#18), once it opens; null when it closes. */
  onChannel?: (channel: RTCDataChannel | null) => void;
  /** Your partner's camera's short side, from their browser (#36 Decision 4). */
  onPartnerCamera?: (shortSide: number) => void;
  /** Whether your partner's browser holds back its own picture for bandwidth (#36 P10). */
  onPartnerHeld?: (held: boolean) => void;
  iceServers?: RTCIceServer[];
  createPeerConnection?: (config: RTCConfiguration) => RTCPeerConnection;
  now?: () => number;
  /** Our session id (sent with every setup message). */
  session: string;
  /** The partner's session (from their announcement); setup messages from any other session are ignored. */
  remoteSession: string;
}

/** A random session id (letters and digits, 16 long). */
export function newSessionId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => alphabet[b % 62]).join("");
}

/**
 * One video connection to your partner. A link only exists once BOTH people have turned their camera on (see
 * CallController), and only accepts setup messages from the partner session it was created for, so messages
 * from an older connection are ignored.
 */
export class PeerLink {
  readonly session: string;
  readonly remoteSession: string;
  private readonly pc: RTCPeerConnection;
  private readonly channel: RTCDataChannel | null = null;
  /** #36 Decision 4: each browser tells the other its camera's size (its own channel, beside the photos'). */
  private readonly info: RTCDataChannel | null = null;
  /** The last video statistics read (to tell how long since a new frame). */
  private lastVideo: { frames: number; at: number; stillSince: number } | null = null;
  /** What we last told our partner about our own upload (null: nothing yet). */
  private toldHeld: boolean | null = null;
  private readonly opts: PeerLinkOptions;
  private readonly isOfferer: boolean;
  private local: MediaStream | null = null;
  private closed = false;
  /** The size the call is sent at (#38): 720p to start, 1080p when the upload has room. */
  private size: CallSize = 720;
  /**
   * Keep the picture at full size, squeezed harder rather than shrunk (#38 P12: the first seconds). #84: on from the
   * link's very first parameters, before any frame is made (call.ts turns it off 10 s after the call connects). It used
   * to be switched on only once connected, the instant the frames start: on a busy machine the encoder won, started
   * shrinkable at the low starting rate and stayed at 180p (quality38 on CI).
   */
  private keepSize = true;
  /** #84 P11: the 720p cap raised over the step-up for a moment, so the browser measures the upload again. */
  private probing = false;
  /** #84 P11: whether the video goes through a relay, from the last upload reading (null: not known yet). */
  private relayNow: boolean | null = null;
  private restarts = 0;
  private readonly senders = new Map<string, RTCRtpSender>();
  /** Which of our tracks is on each slot. */
  private readonly attached = new Map<string, MediaStreamTrack>();
  /** The partner's tracks so far (one audio, one video). */
  private remoteTracks: MediaStreamTrack[] = [];
  /** Network-path candidates that arrived before their description (applied once it's in). Capped. */
  private readonly pendingCandidates: Array<RTCIceCandidateInit | null> = [];

  constructor(opts: PeerLinkOptions) {
    this.opts = opts;
    this.session = opts.session;
    this.remoteSession = opts.remoteSession;
    this.isOfferer = !opts.polite;
    const create = opts.createPeerConnection ?? ((c) => new RTCPeerConnection(c));
    // One network path for sound and video together ("max-bundle"): otherwise Firefox gathers (and we relay) a
    // full set of network addresses for EACH slot, twice the setup messages.
    this.pc = create({
      iceServers: opts.iceServers ?? DEFAULT_ICE_SERVERS,
      bundlePolicy: "max-bundle",
    });
    opts.onState("connecting");

    this.pc.onnegotiationneeded = async () => {
      if (!this.isOfferer || this.closed) return; // the guest never offers
      try {
        await this.pc.setLocalDescription();
        this.sendDescription();
      } catch {
        // A newer negotiation replaced this one; it'll send its own.
      }
    };
    this.pc.onicecandidate = ({ candidate }) => {
      if (this.closed) return;
      const json = candidate?.toJSON();
      this.opts.send({
        kind: "candidate",
        session: this.session,
        candidate: json
          ? {
              candidate: json.candidate ?? "",
              sdpMid: json.sdpMid ?? null,
              sdpMLineIndex: json.sdpMLineIndex ?? null,
              usernameFragment: json.usernameFragment ?? null,
            }
          : null,
      });
    };
    this.pc.ontrack = ({ track }) => {
      // One stream for all of the partner's tracks. Browsers send each track on its own (the guest's with no
      // stream at all), so using the event's stream kept only the last one: video but no sound.
      this.remoteTracks = [...this.remoteTracks.filter((t) => t.kind !== track.kind), track];
      this.opts.onRemoteStream(new MediaStream(this.remoteTracks));
    };
    this.pc.onconnectionstatechange = () => this.onConnectionState();
    // The host's offer always has a sound slot and a video slot (even when joining with sound only), so either
    // of you can add a camera later by filling a slot: no new setup, which only the host could start.
    if (this.isOfferer) {
      this.pc.addTransceiver("audio", { direction: "sendrecv" });
      this.pc.addTransceiver("video", { direction: "sendrecv" });
    }
    // The photo channel (#18): agreed in advance (the same id on both sides), so it's part of the first setup
    // and neither side has to wait to be offered one. Straight between the two browsers, like the video.
    try {
      const channel = this.pc.createDataChannel("photos", {
        negotiated: true,
        id: 0,
        ordered: true,
      });
      channel.binaryType = "arraybuffer";
      channel.onopen = () => {
        if (!this.closed) this.opts.onChannel?.(channel);
      };
      channel.onclose = () => this.opts.onChannel?.(null);
      this.channel = channel;
      const info = this.pc.createDataChannel("info", { negotiated: true, id: 1, ordered: true });
      info.onopen = () => {
        this.sendCameraSize();
        this.toldHeld = null; // (a new channel: say it again on the next reading)
      };
      info.onmessage = (e) => {
        const m = parseInfo(e.data);
        if (!m || this.closed) return;
        if ("camera" in m) this.opts.onPartnerCamera?.(m.camera);
        else this.opts.onPartnerHeld?.(m.held);
      };
      this.info = info;
    } catch {
      // No data channels in this browser: the call still works; photos stay previews.
    }
  }

  /**
   * Your partner's incoming video right now (#36 P10), from the browser's own call statistics: its short side,
   * frames a second, and how long since a new frame. Null while no video is arriving.
   */
  async videoSample(): Promise<VideoSample | null> {
    if (this.closed) return null;
    type Inbound = {
      type?: string;
      kind?: string;
      frameWidth?: number;
      frameHeight?: number;
      framesPerSecond?: number;
      framesDecoded?: number;
      timestamp: number;
    };
    let v: Inbound | undefined;
    try {
      const report = await this.pc.getStats();
      report.forEach((r: Inbound) => {
        if (r.type === "inbound-rtp" && r.kind === "video") v = r;
      });
    } catch {
      return null;
    }
    if (!v || !v.frameWidth || !v.frameHeight) return null;
    const frames = v.framesDecoded ?? 0;
    const last = this.lastVideo;
    const stillSince = last && last.frames === frames ? last.stillSince : v.timestamp;
    this.lastVideo = { frames, at: v.timestamp, stillSince };
    return {
      shortSide: Math.min(v.frameWidth, v.frameHeight),
      fps: v.framesPerSecond ?? 0,
      msSinceFrame: v.timestamp - stillSince,
    };
  }

  /**
   * What you're sending right now (#36 P10): its short side and frames a second, and whether the browser holds it
   * back for bandwidth (your upload). Tells your partner's browser when that changes. Null while nothing goes out.
   */
  async sendingSample(): Promise<{ sample: VideoSample; held: boolean } | null> {
    if (this.closed) return null;
    type Outbound = {
      type?: string;
      kind?: string;
      frameWidth?: number;
      frameHeight?: number;
      framesPerSecond?: number;
      qualityLimitationReason?: string;
    };
    let o: Outbound | undefined;
    try {
      (await this.pc.getStats()).forEach((r: Outbound) => {
        if (r.type === "outbound-rtp" && r.kind === "video") o = r;
      });
    } catch {
      return null;
    }
    if (!o || !o.frameWidth || !o.frameHeight) return null;
    const held = o.qualityLimitationReason === "bandwidth";
    if (held !== this.toldHeld && this.info?.readyState === "open") {
      try {
        this.info.send(JSON.stringify({ t: "sending", held }));
        this.toldHeld = held;
      } catch {
        // The channel just closed: said again on the next one.
      }
    }
    return {
      sample: {
        shortSide: Math.min(o.frameWidth, o.frameHeight),
        fps: o.framesPerSecond ?? 0,
        msSinceFrame: 0,
      },
      held,
    };
  }

  /** Your camera's short side (for grading what you send), or undefined. */
  cameraShort(): number | undefined {
    const { width, height } = this.local?.getVideoTracks()[0]?.getSettings() ?? {};
    return width && height ? Math.min(width, height) : undefined;
  }

  /** Tells your partner's browser your camera's short side (when the channel opens, and whenever it changes). */
  private sendCameraSize() {
    const track = this.local?.getVideoTracks()[0];
    const { width, height } = track?.getSettings() ?? {};
    if (this.closed || this.info?.readyState !== "open" || !width || !height) return;
    try {
      this.info.send(JSON.stringify({ t: "camera", short: Math.min(width, height) }));
    } catch {
      // The channel just closed: the next one says it again.
    }
  }

  /** Your camera and mic (again whenever they change, e.g. the camera added later): put on their slots. */
  setLocalStream(stream: MediaStream | null) {
    if (this.closed) return;
    this.local = stream;
    this.attachToTransceivers();
    this.sendCameraSize();
  }

  /** The camera's size changed (#27: 1080p on the Shoot step): fitted to the call's size again. */
  fitVideo() {
    const video = this.senders.get("video");
    if (!this.closed && video)
      void capBitrate(video, this.attached.get("video"), this.size, this.keepSize, this.probing);
    this.sendCameraSize();
  }

  /**
   * Keep the size (#38 P12): while on, the browser keeps the picture at full size and squeezes it harder when data
   * is short (instead of sending it tiny and enlarging it over ~12 s); off: its usual way (smooth first).
   */
  setKeepSize(on: boolean) {
    this.keepSize = on;
    const video = this.senders.get("video");
    if (!this.closed && video)
      void capBitrate(video, this.attached.get("video"), this.size, on, this.probing);
  }

  /** #84 P11: the cap raised over the step-up (on) or back (off), at the same size. */
  setProbe(on: boolean) {
    if (this.probing === on) return;
    this.probing = on;
    const video = this.senders.get("video");
    if (!this.closed && video)
      void capBitrate(video, this.attached.get("video"), this.size, this.keepSize, on);
  }

  /** #84 P11: the video goes through a relay (true), directly (false), or not known yet (null). */
  get relay(): boolean | null {
    return this.relayNow;
  }

  /** The call's size (#38 P1, P2): 720p at up to 2.5 Mbit/s, or 1080p at up to 4 Mbit/s. */
  setCallSize(size: CallSize) {
    this.size = size;
    const video = this.senders.get("video");
    if (!this.closed && video)
      void capBitrate(video, this.attached.get("video"), size, this.keepSize, this.probing);
  }

  /**
   * How fast the browser says it can send right now (#38 P2), from the network path in use (its "available
   * outgoing bitrate"); null when it doesn't say (Firefox) or there's no connection.
   */
  async uploadBps(): Promise<number | null> {
    if (this.closed) return null;
    type Report = {
      type?: string;
      selectedCandidatePairId?: string;
      state?: string;
      nominated?: boolean;
      availableOutgoingBitrate?: number;
      localCandidateId?: string;
      remoteCandidateId?: string;
      candidateType?: string;
    };
    const all = new Map<string, Report>();
    const pairs = new Map<string, Report>();
    let selected: string | undefined;
    let fallback: Report | undefined;
    try {
      (await this.pc.getStats()).forEach((r: Report, id: string) => {
        all.set(id, r);
        if (r.type === "transport" && r.selectedCandidatePairId)
          selected = r.selectedCandidatePairId;
        if (r.type === "candidate-pair") {
          pairs.set(id, r);
          if (r.nominated && r.state === "succeeded") fallback = r;
        }
      });
    } catch {
      return null;
    }
    const pair = (selected && pairs.get(selected)) || fallback;
    // (#84 P11: the route, from the same reading: a relay at either end, or not known.)
    const end = (id?: string) => (id ? (all.get(id)?.candidateType ?? null) : null);
    const route = worstRoute(end(pair?.localCandidateId), end(pair?.remoteCandidateId));
    this.relayNow = route === null ? null : route === "relay";
    const bps = pair?.availableOutgoingBitrate;
    return typeof bps === "number" && Number.isFinite(bps) ? bps : null;
  }

  /**
   * #52 P4: how the video gets through: the chosen pair's own end ("host": direct; "srflx"/"prflx": through a
   * router; "relay": through a relay). Null if the browser doesn't say.
   */
  async route(): Promise<string | null> {
    type Report = {
      type?: string;
      selectedCandidatePairId?: string;
      localCandidateId?: string;
      remoteCandidateId?: string;
      candidateType?: string;
      state?: string;
      nominated?: boolean;
    };
    const all = new Map<string, Report>();
    let selected: string | undefined;
    try {
      (await this.pc.getStats()).forEach((r: Report, id: string) => {
        all.set(id, r);
        if (r.type === "transport" && r.selectedCandidatePairId)
          selected = r.selectedCandidatePairId;
      });
    } catch {
      return null;
    }
    let pair = selected ? all.get(selected) : undefined;
    if (!pair) {
      for (const r of all.values())
        if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") pair = r;
    }
    const local = pair?.localCandidateId ? all.get(pair.localCandidateId) : undefined;
    const remote = (pair as { remoteCandidateId?: string } | undefined)?.remoteCandidateId;
    const far = remote ? all.get(remote) : undefined;
    return worstRoute(local?.candidateType ?? null, far?.candidateType ?? null);
  }

  /** A setup message from the partner (already checked by the room and our schemas). */
  async handle(signal: Signal): Promise<void> {
    // (Doodle's own connection, #80, has its own setup messages: never this link's.)
    if (this.closed || (signal.kind !== "description" && signal.kind !== "candidate")) return;
    if (signal.session !== this.remoteSession) return; // an older (or unknown) session of theirs: ignore

    if (signal.kind === "description") {
      const description = signal.description;
      // The host only accepts answers, the guest only offers.
      if ((description.type === "offer") === this.isOfferer) return;
      try {
        await this.pc.setRemoteDescription(description);
        await this.flushCandidates();
        if (description.type === "offer") {
          // Send both ways on both slots, even with no camera yet, so it can be added later without a new setup.
          for (const t of this.pc.getTransceivers()) {
            if (t.currentDirection !== "stopped") t.direction = "sendrecv";
          }
          this.attachToTransceivers();
          await this.pc.setLocalDescription();
          this.sendDescription();
        }
      } catch {
        // A malformed or stale description: the browser rejects it, and this link carries on unchanged.
      }
      return;
    }

    if (!this.pc.remoteDescription) {
      // Too early to use: keep it for when their description arrives (never more than a call's worth).
      if (this.pendingCandidates.length < MAX_PENDING_CANDIDATES) {
        this.pendingCandidates.push(signal.candidate);
      }
      return;
    }
    await this.addCandidate(signal.candidate);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.pc.onnegotiationneeded = null;
    this.pc.onicecandidate = null;
    this.pc.ontrack = null;
    this.pc.onconnectionstatechange = null;
    if (this.channel) {
      this.channel.onopen = null;
      this.channel.onclose = null;
      this.channel.close();
    }
    if (this.info) {
      this.info.onopen = null;
      this.info.onmessage = null;
      this.info.close();
    }
    this.opts.onChannel?.(null);
    this.pc.close();
    this.opts.onRemoteStream(null);
    this.opts.onState("closed");
  }

  // --- internals ---

  /** Puts our tracks on the call's slots (one audio, one video): the host's own, or those its offer made. */
  private attachToTransceivers() {
    if (!this.local) return;
    for (const track of this.local.getTracks()) {
      const t = this.pc
        .getTransceivers()
        .find((x) => x.receiver.track?.kind === track.kind && x.currentDirection !== "stopped");
      if (!t) continue; // the guest before the offer: done when it arrives
      if (this.attached.get(track.kind) === track) continue;
      this.attached.set(track.kind, track);
      void t.sender.replaceTrack(track);
      this.senders.set(track.kind, t.sender);
      if (track.kind === "video")
        void capBitrate(t.sender, track, this.size, this.keepSize, this.probing);
    }
  }

  private async flushCandidates() {
    for (const c of this.pendingCandidates.splice(0)) await this.addCandidate(c);
  }

  private async addCandidate(candidate: RTCIceCandidateInit | null) {
    try {
      await this.pc.addIceCandidate(candidate ?? undefined);
    } catch {
      // A bad or stale candidate: harmless.
    }
  }

  private sendDescription() {
    const d = this.pc.localDescription;
    if (this.closed || !d || (d.type !== "offer" && d.type !== "answer")) return;
    this.opts.send({
      kind: "description",
      session: this.session,
      description: { type: d.type, sdp: d.sdp },
    });
  }

  private onConnectionState() {
    const state = this.pc.connectionState;
    if (state === "connected") {
      // Some browsers only accept the quality cap once connected: apply it (again) now.
      const video = this.senders.get("video");
      if (video)
        void capBitrate(video, this.attached.get("video"), this.size, this.keepSize, this.probing);
      return this.opts.onState("connected");
    }
    if (state === "failed") {
      // Try to recover (new network paths) a few times in total, then stop and offer "Try again" (a new
      // link). Real failures take 15–30 s each, so a per-minute cap would never stop. The host starts the
      // retry; the guest waits for it and gives up after the same number.
      if (this.restarts < LIMITS.maxIceRestarts) {
        this.restarts++;
        this.opts.onState("connecting");
        if (this.isOfferer) this.pc.restartIce();
        return;
      }
      return this.opts.onState("failed");
    }
    if (state === "connecting" || state === "new") this.opts.onState("connecting");
  }
}

/**
 * How much to shrink a camera picture for the call: 1 (as is) up to the call's size (720 or 1080 on the short
 * side, #27 P2, #38), never made bigger.
 */
export function callScale(track: MediaStreamTrack | undefined, size: CallSize = 720): number {
  const st = track?.getSettings?.() ?? {};
  const short = Math.min(st.width ?? 0, st.height ?? 0);
  return short > size ? short / size : 1;
}

/**
 * Caps the video: 720p at up to 2.5 Mbit/s, or 1080p at up to 4 Mbit/s (#38 P1, P2), whatever size the camera is
 * at (#27 P2: it may be at 1080p for the photos while the call is at 720p).
 */
async function capBitrate(
  sender: RTCRtpSender,
  track: MediaStreamTrack | undefined,
  size: CallSize,
  keepSize = false,
  probe = false,
) {
  try {
    const params = sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    for (const e of params.encodings) {
      // (#84 P11: a probe lifts 720p's cap over the step-up for a moment, at the same size, so the browser measures
      // past it.)
      e.maxBitrate =
        size === 1080
          ? LIMITS.callBitrate1080Bps
          : probe
            ? LIMITS.qualityProbeBps
            : LIMITS.callBitrate720Bps;
      e.scaleResolutionDownBy = callScale(track, size);
    }
    // (#38 P12; a browser that doesn't know it ignores it.)
    (params as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference =
      keepSize ? "maintain-resolution" : "maintain-framerate";
    await sender.setParameters(params);
  } catch {
    // Some browsers only allow this after the call connects; the browser's own default still applies.
  }
}

/**
 * #52 review: the video's route is the worse of the two ends (a relay at either end means the relay was needed).
 * Candidate types: "host" (direct), "srflx"/"prflx" (through a router), "relay".
 */
export function worstRoute(a: string | null, b: string | null): string | null {
  const rank = (t: string | null) =>
    t === "relay" ? 3 : t === "srflx" || t === "prflx" ? 2 : t === "host" ? 1 : 0;
  return rank(a) >= rank(b) ? a : b;
}
