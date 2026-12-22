import { LIMITS, type Signal } from "@magnolia/shared";
import { DEFAULT_ICE_SERVERS } from "@/features/call/peer";

/**
 * Doodle's own direct connection (#80 P11): data only (no camera or mic slots, ever), one channel for the drawing,
 * set up through the room with Doodle's own setup messages (`doodle-description`, `doodle-candidate`). The host
 * offers and the guest only answers (as the call: two offers at once confuse some browsers). It only takes setup
 * messages from the partner session it was made for, so an older connection's (or a stranger's) do nothing.
 */

export type DoodleLinkState = "connecting" | "connected" | "failed" | "closed";

export interface DoodleLinkOptions {
  /** The guest: only ever answers. */
  polite: boolean;
  /** Our session (sent with every setup message) and the partner's (theirs only are taken). */
  session: string;
  remoteSession: string;
  send: (signal: Signal) => void;
  onState: (state: DoodleLinkState) => void;
  /** The drawing channel once it's open; null when it closes. */
  onChannel: (channel: RTCDataChannel | null) => void;
  iceServers?: RTCIceServer[];
  createPeerConnection?: (config: RTCConfiguration) => RTCPeerConnection;
}

/** Early candidates kept (a real connection has ~5–20). */
const MAX_PENDING_CANDIDATES = 50;

export class DoodleLink {
  readonly session: string;
  readonly remoteSession: string;
  private readonly opts: DoodleLinkOptions;
  private readonly pc: RTCPeerConnection;
  private readonly channel: RTCDataChannel;
  private readonly offerer: boolean;
  private closed = false;
  private offering = false;
  private restarts = 0;
  private readonly pendingCandidates: Array<RTCIceCandidateInit | null> = [];

  constructor(opts: DoodleLinkOptions) {
    this.opts = opts;
    this.session = opts.session;
    this.remoteSession = opts.remoteSession;
    this.offerer = !opts.polite;
    const create = opts.createPeerConnection ?? ((c) => new RTCPeerConnection(c));
    this.pc = create({ iceServers: opts.iceServers ?? DEFAULT_ICE_SERVERS });
    opts.onState("connecting");

    this.pc.onnegotiationneeded = () => void this.offer();
    this.pc.onicecandidate = ({ candidate }) => {
      if (this.closed) return;
      const json = candidate?.toJSON();
      this.opts.send({
        kind: "doodle-candidate",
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
    this.pc.onconnectionstatechange = () => this.onConnectionState();
    // Agreed in advance (the same id on both sides): part of the first setup, so neither waits to be offered one.
    this.channel = this.pc.createDataChannel("doodle", { negotiated: true, id: 0, ordered: true });
    this.channel.binaryType = "arraybuffer";
    this.channel.onopen = () => {
      if (!this.closed) this.opts.onChannel(this.channel);
    };
    this.channel.onclose = () => {
      if (!this.closed) this.opts.onChannel(null);
    };
  }

  /** A setup message from the partner (already checked by the room and our schemas). */
  async handle(signal: Signal): Promise<void> {
    if (this.closed || signal.session !== this.remoteSession) return;
    if (signal.kind === "doodle-description") {
      const d = signal.description;
      // The host only takes answers (to its own offer), the guest only offers.
      if (
        this.offerer
          ? d.type !== "answer" || this.pc.signalingState !== "have-local-offer"
          : d.type !== "offer"
      )
        return;
      try {
        await this.pc.setRemoteDescription(d);
        for (const c of this.pendingCandidates.splice(0)) await this.addCandidate(c);
        if (d.type === "offer") {
          await this.pc.setLocalDescription();
          this.sendDescription();
        }
      } catch {
        // A malformed or stale description: the browser rejects it and nothing changes.
      }
      return;
    }
    if (signal.kind !== "doodle-candidate") return; // (the call's own setup messages are never this link's)
    if (!this.pc.remoteDescription) {
      if (this.pendingCandidates.length < MAX_PENDING_CANDIDATES)
        this.pendingCandidates.push(signal.candidate);
      return;
    }
    await this.addCandidate(signal.candidate);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.pc.onnegotiationneeded = null;
    this.pc.onicecandidate = null;
    this.pc.onconnectionstatechange = null;
    this.channel.onopen = null;
    this.channel.onclose = null;
    try {
      this.channel.close();
    } catch {
      // (already closed)
    }
    this.pc.close();
    this.opts.onChannel(null);
    this.opts.onState("closed");
  }

  // --- inside ---

  /** The host's offer (also after a restart). The guest never offers. */
  private async offer() {
    if (!this.offerer || this.closed || this.offering || this.pc.signalingState !== "stable")
      return;
    this.offering = true;
    try {
      await this.pc.setLocalDescription();
      this.sendDescription();
    } catch {
      // A newer negotiation replaced this one.
    } finally {
      this.offering = false;
    }
  }

  private sendDescription() {
    const d = this.pc.localDescription;
    if (this.closed || !d || (d.type !== "offer" && d.type !== "answer")) return;
    this.opts.send({
      kind: "doodle-description",
      session: this.session,
      description: { type: d.type, sdp: d.sdp },
    });
  }

  private async addCandidate(c: RTCIceCandidateInit | null) {
    try {
      await this.pc.addIceCandidate(c ?? undefined);
    } catch {
      // A bad or stale candidate: harmless.
    }
  }

  private onConnectionState() {
    const state = this.pc.connectionState;
    if (state === "connected") return this.opts.onState("connected");
    if (state === "failed") {
      // A few new searches for a way through (the host starts them; the guest waits), then "Try again".
      if (this.restarts < LIMITS.maxIceRestarts) {
        this.restarts++;
        this.opts.onState("connecting");
        if (this.offerer) this.pc.restartIce();
        return;
      }
      return this.opts.onState("failed");
    }
    if (state === "connecting" || state === "new" || state === "disconnected")
      this.opts.onState("connecting");
  }
}
