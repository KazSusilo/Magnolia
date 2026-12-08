import { LIMITS, type Signal } from "@magnolia/shared";

/**
 * Free public "what's my address?" servers (STUN). They only help the two browsers find each other; the video
 * itself goes directly between them. A relay (TURN) for strict networks comes in the next PR.
 */
// Only Cloudflare's: we already rely on Cloudflare, and every STUN server you use sees your IP address.
export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];

export type LinkState = "connecting" | "connected" | "failed" | "closed";

/** Early candidates kept per link (a real call has ~5–20). */
const MAX_PENDING_CANDIDATES = 50;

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
  private readonly opts: PeerLinkOptions;
  private readonly isOfferer: boolean;
  private local: MediaStream | null = null;
  private closed = false;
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
    } catch {
      // No data channels in this browser: the call still works; photos stay previews.
    }
  }

  /** Your camera and mic (again whenever they change, e.g. the camera added later): put on their slots. */
  setLocalStream(stream: MediaStream | null) {
    if (this.closed) return;
    this.local = stream;
    this.attachToTransceivers();
  }

  /** The camera's size changed (#27: 1080p on the Shoot step): send it at 720p at most again. */
  fitVideo() {
    const video = this.senders.get("video");
    if (!this.closed && video) void capBitrate(video, this.attached.get("video"));
  }

  /** A setup message from the partner (already checked by the room and our schemas). */
  async handle(signal: Signal): Promise<void> {
    if (this.closed || signal.kind === "media") return;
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
      if (track.kind === "video") void capBitrate(t.sender, track);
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
      if (video) void capBitrate(video, this.attached.get("video"));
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

/** The call's own size: at most 720 on the short side (#27 P2: the camera may be at 1080p for the photos). */
const CALL_SHORT_SIDE = 720;

/** How much to shrink a camera picture for the call: 1 (as is) up to 720p, never made bigger. */
export function callScale(track: MediaStreamTrack | undefined): number {
  const s = track?.getSettings?.() ?? {};
  const short = Math.min(s.width ?? 0, s.height ?? 0);
  return short > CALL_SHORT_SIDE ? short / CALL_SHORT_SIDE : 1;
}

/**
 * Caps video quality so a call never uses more than ~1.5 Mbit/s (and, later, relay data), and sends it at 720p
 * at most, whatever size the camera is at (#27 P2).
 */
async function capBitrate(sender: RTCRtpSender, track?: MediaStreamTrack) {
  try {
    const params = sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    for (const e of params.encodings) {
      e.maxBitrate = LIMITS.videoMaxBitrate;
      e.scaleResolutionDownBy = callScale(track);
    }
    await sender.setParameters(params);
  } catch {
    // Some browsers only allow this after the call connects; the browser's own default still applies.
  }
}
