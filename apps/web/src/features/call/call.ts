import { LIMITS, type Role, type Signal } from "@magnolia/shared";
import type { RoomConnection, RoomEvent } from "@/features/rooms/connection";
import {
  openCamera,
  setCameraSize,
  stopStream,
  type CameraSize,
  type MediaProblem,
  type OpenResult,
} from "./media";
import { PeerLink, newSessionId, type LinkState, type PeerLinkOptions } from "./peer";
import type { VideoSample } from "./signal";

export interface CallState {
  /** Your own camera and mic (null until you turn your camera on). */
  local: MediaStream | null;
  /** Asking the browser for the camera right now. */
  starting: boolean;
  /** Why the camera couldn't start (shown with a "Try again"). */
  problem: MediaProblem | null;
  camera: boolean;
  mic: boolean;
  /** Whether you have a microphone at all. */
  hasMic: boolean;
  /** Measures sound for the speaking glow (made by your Join click; null before, or without browser support). */
  audio: AudioContext | null;
  /** Your partner's video and sound. */
  remote: MediaStream | null;
  /** Your partner has joined the call, and their camera / mic switches. */
  partnerMedia: { camera: boolean; mic: boolean; hasMic?: boolean } | null;
  /** "idle" while there's no call to connect (you or your partner haven't joined it). */
  link: LinkState | "idle";
  /** The direct channel to your partner's browser, for the photos (#18); null until it opens. */
  photoChannel: RTCDataChannel | null;
  /** "new-person": someone else took your partner's seat, so you left the call (click again if it's them). */
  notice: "new-person" | null;
}

export const INITIAL: CallState = {
  local: null,
  starting: false,
  problem: null,
  camera: false,
  mic: false,
  hasMic: false,
  audio: null,
  remote: null,
  partnerMedia: null,
  link: "idle",
  photoChannel: null,
  notice: null,
};

/** A camera size switch is given up after this; the call is fitted again this long after each switch (#27). */
const SWITCH_GIVE_UP_MS = 3_000;
const REFIT_AFTER_MS = 1_000;

export type LinkHandle = Pick<PeerLink, "session" | "setLocalStream" | "handle" | "close"> &
  Partial<Pick<PeerLink, "fitVideo" | "videoSample" | "sendingSample" | "cameraShort">>;

export interface CallDeps {
  openCamera: () => Promise<OpenResult>;
  createLink: (opts: PeerLinkOptions) => LinkHandle;
  newSession: () => string;
  createAudioContext: () => AudioContext | null;
}

function browserAudioContext(): AudioContext | null {
  try {
    return typeof AudioContext === "undefined" ? null : new AudioContext();
  } catch {
    return null; // e.g. too many open: the call works without the glow
  }
}

function closeAudio(audio: AudioContext | null) {
  void audio?.close().catch(() => {});
}

const defaultDeps: CallDeps = {
  openCamera: () => openCamera(),
  createLink: (opts) => new PeerLink(opts),
  newSession: newSessionId,
  createAudioContext: browserAudioContext,
};

/**
 * The video call inside a room.
 *
 * Consent first: your browser does nothing call-related until YOU press "Turn on camera". Only then does it
 * tell your partner "I'm in the call" (an announcement with a fresh session id), and a video connection is only
 * set up once BOTH of you have joined. So nobody (not even a stranger with a leaked code) can make your
 * browser share its network addresses, or receive your camera, without your click. The mic starts muted.
 *
 * Sessions change only on our own events (joining the call, (re)joining the room, the partner (re)joining), and
 * a link is rebuilt only when either session changes, so two browsers can never restart each other in a loop.
 */
export class CallController {
  private state: CallState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private readonly deps: CallDeps;
  private link: LinkHandle | null = null;
  private partner: { camera?: number; held?: boolean } = {};
  /** The camera's size for this step (#27 P1): 1080p on the Shoot step, else 720p. */
  private cameraSize: CameraSize = "call";
  /** Camera size changes, one at a time, the latest wins. */
  private sizing: Promise<void> = Promise.resolve();
  private myRole: Role | null = null;
  /** Our current session, once we've joined the call. */
  private mySession: string | null = null;
  /** The partner's current session, once they've joined the call. */
  private partnerSession: string | null = null;
  private readonly unsubscribe: Array<() => void> = [];
  /** When the partner last started new sessions (each makes us rebuild the call): capped per minute. */
  private readonly partnerSessionTimes: number[] = [];
  /** The partner's newest session while we're over that cap: connected to as soon as the minute is up. */
  private deferredPartner: { signal: Signal; from: Role } | null = null;
  private deferTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped whenever we leave the call, so a camera prompt that was already open can't join us back in. */
  private attempt = 0;
  private destroyed = false;

  constructor(
    private readonly room: Pick<
      RoomConnection,
      "onRoomEvent" | "onSignal" | "sendSignal" | "getState" | "subscribe"
    >,
    deps: Partial<CallDeps> = {},
  ) {
    this.deps = { ...defaultDeps, ...deps };
    this.unsubscribe.push(
      room.onRoomEvent((e) => this.onRoomEvent(e)),
      room.onSignal((s, from) => this.onSignal(s, from)),
      // The booth ended (session over, opened elsewhere, seat taken…): the call ends, camera off.
      room.subscribe(() => {
        if (room.getState().phase === "ended") this.leaveCall();
      }),
    );
    const s = room.getState();
    if (s.phase === "in-room") this.myRole = s.you.role;
  }

  getState = (): CallState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** Turns your camera on and joins the call, mic muted. Must be called from a click (browsers require it). */
  async turnOnCamera(): Promise<void> {
    if (this.state.local || this.state.starting || this.destroyed) return;
    this.set({ starting: true, problem: null, notice: null });
    const attempt = ++this.attempt;
    // Made (and started) during your click: browsers only let sound processing start from one.
    const audio = this.deps.createAudioContext();
    void audio?.resume().catch(() => {});
    const result = await this.deps.openCamera();
    // Left the call while the prompt was open (booth ended, someone else took the seat, page closed): camera off.
    if (this.destroyed || attempt !== this.attempt) {
      if (result.ok) stopStream(result.stream);
      closeAudio(audio);
      return;
    }
    if (!result.ok) {
      closeAudio(audio);
      return this.set({ starting: false, problem: result.problem });
    }
    this.set({
      starting: false,
      local: result.stream,
      camera: true,
      audio,
      mic: false,
      hasMic: result.hasMic,
    });
    this.mySession = this.deps.newSession();
    this.announce();
    this.connectIfBothIn();
    // Turned on on the Shoot step: straight to 1080p (#27 P1).
    if (this.cameraSize === "photo") this.applyCameraSize();
  }

  /**
   * The camera's size for the step you're on (#27 P1): "photo" (1080p) on the Shoot step, "call" (720p) elsewhere.
   * The same camera, the call carries on; what's sent stays at 720p at most.
   */
  setCameraSize(size: CameraSize) {
    if (this.cameraSize === size) return;
    this.cameraSize = size;
    if (this.state.local) this.applyCameraSize();
  }

  private applyCameraSize() {
    this.sizing = this.sizing.then(async () => {
      const track = this.state.local?.getVideoTracks()[0];
      if (!track || this.destroyed) return;
      // (A switch that never finishes, e.g. on a backgrounded phone, is given up after 3 s: #27 review.)
      await Promise.race([
        setCameraSize(track, this.cameraSize),
        new Promise((r) => setTimeout(r, SWITCH_GIVE_UP_MS)),
      ]);
      if (this.destroyed) return;
      this.link?.fitVideo?.();
      // Once more a moment later: some browsers report the camera's new size late (#27 review).
      setTimeout(() => {
        if (!this.destroyed) this.link?.fitVideo?.();
      }, REFIT_AFTER_MS);
    });
  }

  /**
   * What your partner's browser has said (#36): its camera's short side and whether it holds back its own picture
   * for bandwidth; empty until it says, and again with each new connection.
   */
  partnerInfo(): { camera?: number; held?: boolean } {
    return { ...this.partner };
  }

  /** Your partner's incoming video right now, for the signal bars (#36 P10); null without a connection. */
  async videoSample(): Promise<VideoSample | null> {
    return (await this.link?.videoSample?.()) ?? null;
  }

  /** What you're sending, and whether it's held back for bandwidth (#36 P10); null without a connection. */
  async sendingSample(): Promise<{ sample: VideoSample; held: boolean; camera?: number } | null> {
    const s = (await this.link?.sendingSample?.()) ?? null;
    return s && { ...s, camera: this.link?.cameraShort?.() };
  }

  setMic(on: boolean) {
    const local = this.state.local;
    if (!local || !this.state.hasMic) return;
    for (const t of local.getAudioTracks()) t.enabled = on;
    this.set({ mic: on });
    this.announce();
  }

  setCamera(on: boolean) {
    const local = this.state.local;
    if (!local) return;
    for (const t of local.getVideoTracks()) t.enabled = on;
    this.set({ camera: on });
    this.announce();
  }

  /** After the video gave up connecting: a fresh connection (same sessions). */
  retry() {
    if (!this.mySession) return;
    // A new session, announced: the partner rebuilds their side too (the host then starts a fresh setup).
    this.closeLink();
    this.mySession = this.deps.newSession();
    this.announce();
    this.connectIfBothIn();
  }

  /** Leaving the page: turns the camera light off and closes the call. */
  destroy() {
    this.destroyed = true;
    this.unsubscribe.forEach((fn) => fn());
    this.clearDeferred();
    this.closeLink();
    stopStream(this.state.local);
    closeAudio(this.state.audio);
    this.state = { ...INITIAL };
    this.listeners.clear();
  }

  // --- internals ---

  private onRoomEvent(e: RoomEvent) {
    if (e.type === "welcome") {
      // We (re)joined the room: everything from before is stale.
      this.myRole = e.you.role;
      this.forgetPartner();
      if (this.mySession) {
        this.mySession = this.deps.newSession();
        this.announce();
      }
    } else if (e.type === "peer-joined" && e.takeover && (this.mySession || this.state.starting)) {
      // A DIFFERENT person took our partner's seat (a new device, or a stranger with the code): stop sharing our
      // camera and leave the call until we choose to join again.
      this.leaveCall();
      this.set({ notice: "new-person" });
    } else if (e.type === "peer-joined") {
      // Our partner arrived, or came back on a new connection: they need to hear that we're in the call.
      this.forgetPartner();
      if (this.mySession) {
        this.mySession = this.deps.newSession();
        this.announce();
      }
    } else if (e.type === "peer-left") {
      this.forgetPartner();
    }
  }

  private onSignal(signal: Signal, from: Role) {
    if (from === this.myRole || this.myRole === null) return;
    if (signal.kind === "media") {
      // The partner joined the call (or switched their camera / mic).
      this.set({
        partnerMedia: { camera: signal.camera, mic: signal.mic, hasMic: signal.hasMic ?? true },
      });
      if (signal.session !== this.partnerSession) {
        // Each new partner session makes us rebuild the call and send setup messages: cap how often.
        const now = Date.now();
        while (this.partnerSessionTimes.length && now - this.partnerSessionTimes[0]! > 60_000) {
          this.partnerSessionTimes.shift();
        }
        if (this.partnerSessionTimes.length >= LIMITS.maxPartnerSessionsPerMinute) {
          // Over the cap: remember only their newest session and connect to it once the minute is up.
          this.deferredPartner = { signal, from };
          this.deferTimer ??= setTimeout(
            () => {
              this.deferTimer = null;
              const next = this.deferredPartner;
              this.deferredPartner = null;
              if (next && !this.destroyed) this.onSignal(next.signal, next.from);
            },
            60_001 - (now - this.partnerSessionTimes[0]!),
          );
          return;
        }
        this.partnerSessionTimes.push(now);
        this.partnerSession = signal.session;
        this.closeLink();
        if (this.mySession) this.announce(); // so their new session knows ours
        this.connectIfBothIn();
      }
      return;
    }
    if (this.link) void this.link.handle(signal);
  }

  /** A video connection only once BOTH of us have joined the call. */
  private connectIfBothIn() {
    if (this.link || !this.mySession || !this.partnerSession || !this.state.local) return;
    let link: LinkHandle | null = null;
    const isCurrent = () => link !== null && this.link === link;
    try {
      link = this.deps.createLink({
        polite: this.myRole === "guest",
        session: this.mySession,
        remoteSession: this.partnerSession,
        send: (signal) => this.room.sendSignal(signal),
        onRemoteStream: (remote) => {
          if (isCurrent()) this.set({ remote });
        },
        onState: (state) => {
          if (isCurrent()) this.set({ link: state });
        },
        // Only the current connection's channel (an older one's is ignored; #18 P4).
        onChannel: (channel) => {
          if (isCurrent()) this.set({ photoChannel: channel });
        },
        // (#36 review: kept off the state, so a flood of these re-renders nothing; read once a second.)
        onPartnerCamera: (camera) => {
          if (isCurrent()) this.partner = { ...this.partner, camera };
        },
        onPartnerHeld: (held) => {
          if (isCurrent()) this.partner = { ...this.partner, held };
        },
      });
    } catch {
      // No video support in this browser (or it refused): say so instead of breaking the room.
      return this.set({ link: "failed" });
    }
    this.link = link;
    this.set({ link: "connecting" });
    link.setLocalStream(this.state.local);
  }

  /** Leaves the call: camera off, nothing more sent, until "Turn on camera" again. */
  private leaveCall() {
    this.attempt++;
    this.forgetPartner();
    stopStream(this.state.local);
    closeAudio(this.state.audio);
    this.mySession = null;
    this.set({
      audio: null,
      local: null,
      camera: false,
      mic: false,
      starting: false,
    });
  }

  private forgetPartner() {
    this.clearDeferred();
    this.partnerSession = null;
    this.closeLink();
    this.set({ partnerMedia: null });
  }

  private clearDeferred() {
    if (this.deferTimer) clearTimeout(this.deferTimer);
    this.deferTimer = null;
    this.deferredPartner = null;
  }

  private closeLink() {
    const link = this.link;
    this.link = null;
    link?.close();
    this.set({
      remote: null,
      link: "idle",
      photoChannel: null,
    });
    this.partner = {};
  }

  /** "I'm in the call (this session), camera on/off, mic on/off." Never sent before you join the call. */
  private announce() {
    if (!this.mySession) return;
    this.room.sendSignal({
      kind: "media",
      session: this.mySession,
      camera: this.state.camera,
      mic: this.state.mic,
      hasMic: this.state.hasMic,
    });
  }

  private set(patch: Partial<CallState>) {
    if (this.destroyed) return;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
}
