import { LIMITS, type Signal } from "@magnolia/shared";
import { candidateKind, doodleIceServers, e2eSignals, recordE2E } from "./e2e";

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

/** #84: (test-only) how often, and how many times, the chosen pair is looked for once connected: 10 s in all. */
const PAIR_EVERY_MS = 250;
const PAIR_TRIES = 40;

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
    this.pc = create({ iceServers: opts.iceServers ?? doodleIceServers() });
    opts.onState("connecting");

    this.pc.onnegotiationneeded = () => void this.offer();
    this.pc.onicecandidate = ({ candidate }) => {
      if (this.closed) return;
      const json = candidate?.toJSON();
      if (json?.candidate) recordE2E({ kind: "local", ...candidateKind(json.candidate) });
      // #84: (test-only) no more candidates: a test reads the list only once it's complete.
      if (!candidate) recordE2E({ kind: "gathered" });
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
    if (signal.candidate?.candidate)
      recordE2E({ kind: "remote", ...candidateKind(signal.candidate.candidate) });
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

  /**
   * (Test-only, e2e.ts: which kinds of candidate the connection went through.) #84: the pair the connection chose, read
   * until the browser's stats show it (up to 10 s): at the moment it connects WebKit's may not have chosen one yet
   * (passed its check, not yet nominated), and a single look then logged nothing (doodle80:169 on CI).
   */
  private async recordPair() {
    for (let i = 0; i < PAIR_TRIES && !this.closed; i++) {
      const p = await this.chosenPair();
      if (p) return recordE2E({ kind: "pair", ...p });
      await new Promise((r) => setTimeout(r, PAIR_EVERY_MS));
    }
    recordE2E({ kind: "pair-missing" });
  }

  /** The candidate pair in use (the transport's chosen one; else a nominated or selected one), or null. */
  private async chosenPair(): Promise<{ local: string; remote: string } | null> {
    let stats: RTCStatsReport;
    try {
      stats = await this.pc.getStats();
    } catch {
      return null; // (no stats: nothing yet)
    }
    const all = new Map<string, Record<string, unknown>>();
    stats.forEach((s: Record<string, unknown>) => all.set(s.id as string, s));
    const values = [...all.values()];
    const transport = values.find((s) => s.type === "transport" && s.selectedCandidatePairId);
    const pair = transport
      ? all.get(transport.selectedCandidatePairId as string)
      : values.find(
          (s) =>
            s.type === "candidate-pair" &&
            (s.selected === true || (s.state === "succeeded" && s.nominated === true)),
        );
    if (!pair) return null;
    return {
      local: String(all.get(pair.localCandidateId as string)?.candidateType ?? "?"),
      remote: String(all.get(pair.remoteCandidateId as string)?.candidateType ?? "?"),
    };
  }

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
    recordE2E({ kind: "state", state, ice: this.pc.iceConnectionState ?? null });
    if (state === "connected") {
      if (e2eSignals()) void this.recordPair();
      return this.opts.onState("connected");
    }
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
