import { LIMITS, type Role, type Signal } from "@magnolia/shared";
import { getBooth, track } from "@/lib/analytics";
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
import { QualityStepper, devUploadOverride, isPhone, type CallSize } from "./quality";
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
  /** #48 P7: the video has connected at least once on this page (so "connecting" now means it dropped). */
  linkedOnce: boolean;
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
  linkedOnce: false,
  photoChannel: null,
  notice: null,
};

/** A camera size switch is given up after this; the call is fitted again this long after each switch (#27). */
const SWITCH_GIVE_UP_MS = 3_000;
const REFIT_AFTER_MS = 1_000;

export type LinkHandle = Pick<PeerLink, "session" | "setLocalStream" | "handle" | "close"> &
  Partial<
    Pick<
      PeerLink,
      | "fitVideo"
      | "videoSample"
      | "sendingSample"
      | "cameraShort"
      | "uploadBps"
      | "setCallSize"
      | "setKeepSize"
      | "setProbe"
      | "relay"
      | "route"
    >
  >;

export interface CallDeps {
  openCamera: () => Promise<OpenResult>;
  createLink: (opts: PeerLinkOptions) => LinkHandle;
  newSession: () => string;
  createAudioContext: () => AudioContext | null;
  /** Phones stay at 720p (#38 P5). */
  isPhone: () => boolean;
  /** The clock (#52: how long the video took to connect). */
  now: () => number;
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
  now: () => Date.now(),
  createAudioContext: browserAudioContext,
  isPhone: () => isPhone(),
};

/** How often the call's size is reconsidered (#38: readings once a second). */
const QUALITY_EVERY_MS = 1_000;
/** A camera that refused 1080p this many times isn't asked again (#38 P2): no camera switch every 15 s. */
const MAX_REFUSALS = 3;
/** Full size from the start for this long (#38 P12), then the browser's usual way. */
const KEEP_SIZE_MS = 10_000;
/** A speed reading that hasn't answered by then is skipped (#38 review). */
const READING_GIVE_UP_MS = 2_000;

/** The camera really gives 1080p, smoothly enough (24+ frames a second, as #27 P2b). */
function atPhotoSize(track: MediaStreamTrack | undefined): boolean {
  const s = track?.getSettings?.() ?? {};
  return Math.min(s.width ?? 0, s.height ?? 0) >= 1080 && (s.frameRate ?? 30) >= 24;
}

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
  /** #52 P4: for the stats: when the current link started, whether the video dropped, gave up, its best size. */
  private linkStartedAt = 0;
  private dropped = false;
  private failedSent = false;
  private bestShort = 0;
  /** The booth when the video connected (the room's stats may have ended first when you leave: review). */
  private statsBooth: string | null = null;
  private qualitySent = false;
  private readonly pageHidden = () => this.sendQuality();
  private partner: { camera?: number; held?: boolean } = {};
  /** The camera's size for this step (#27 P1): 1080p on the Shoot step, else 720p. */
  private cameraSize: CameraSize = "call";
  /** Camera size changes, one at a time, the latest wins. */
  private sizing: Promise<void> = Promise.resolve();
  /** The call's own size (#38): 720p to start, 1080p when the upload has room; decided once a second. */
  private callSize: CallSize = 720;
  private readonly stepper: QualityStepper;
  private qualityTimer: ReturnType<typeof setInterval> | null = null;
  private keepTimer: ReturnType<typeof setTimeout> | null = null;
  private stepping = false;
  /** Times this camera refused 1080p (#38 P2); after 3, the call stays at 720p with it. */
  private refusals = 0;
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
    this.stepper = new QualityStepper({ phone: this.deps.isPhone() });
    // (#52 review: the call's quality is sent when the tab closes, too.)
    if (typeof window !== "undefined") window.addEventListener("pagehide", this.pageHidden);
    this.unsubscribe.push(
      room.onRoomEvent((e) => this.onRoomEvent(e)),
      room.onSignal((s, from) => this.onSignal(s, from)),
      // The booth ended (session over, opened elsewhere, seat taken…): the call ends, camera off.
      room.subscribe(() => {
        if (room.getState().phase === "ended") {
          this.sendQuality(); // (#52: when the room ends, not only when the tab closes)
          this.leaveCall();
        }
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
    // #52 P4: what the camera ask came to.
    track("camera_result", { result: cameraResultName(result) });
    if (!result.ok) {
      closeAudio(audio);
      return this.set({ starting: false, problem: result.problem });
    }
    this.refusals = 0;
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
    this.watchCamera(result.stream);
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

  /** The camera's size: 1080p on the Shoot step (#27) or while the call is at 1080p (#38), else 720p. */
  private wantedCamera(): CameraSize {
    return this.cameraSize === "photo" || this.callSize === 1080 ? "photo" : "call";
  }

  private applyCameraSize(then?: (got: CameraSize) => void) {
    this.sizing = this.sizing.then(async () => {
      const track = this.state.local?.getVideoTracks()[0];
      if (!track || this.destroyed) return;
      // (A switch that never finishes, e.g. on a backgrounded phone, is given up after 3 s: #27 review.)
      const got = await Promise.race([
        setCameraSize(track, this.wantedCamera()),
        new Promise<CameraSize>((r) => setTimeout(() => r("call"), SWITCH_GIVE_UP_MS)),
      ]);
      if (this.destroyed) return;
      then?.(got);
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
    const sample = (await this.link?.videoSample?.()) ?? null;
    if (sample) {
      this.bestShort = Math.max(this.bestShort, sample.shortSide);
      this.statsBooth ??= getBooth();
    }
    return sample;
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

  /**
   * A camera that stops by itself (a phone call, unplugged, permission taken away) is camera off (#42 P4): your
   * partner is told, a shoot in progress stops (RoomView), and the call stays, so the photos still go over it (review).
   * Your camera button opens it again.
   */
  private watchCamera(stream: MediaStream) {
    stream.getVideoTracks()[0]?.addEventListener("ended", () => {
      if (this.destroyed || this.state.local !== stream) return;
      this.setCamera(false);
    });
  }

  /** The camera stopped by itself: open it again, and send it on the same call (#42 P4). */
  private async reopenCamera() {
    if (this.state.starting || this.destroyed) return;
    this.set({ starting: true, problem: null });
    const result = await this.deps.openCamera();
    if (this.destroyed || !this.state.local) {
      if (result.ok) stopStream(result.stream);
      return;
    }
    if (!result.ok) return this.set({ starting: false, problem: result.problem });
    const old = this.state.local;
    for (const t of result.stream.getAudioTracks()) t.enabled = this.state.mic;
    this.set({ starting: false, local: result.stream, hasMic: result.hasMic });
    stopStream(old);
    this.watchCamera(result.stream);
    this.link?.setLocalStream(result.stream);
    if (this.cameraSize === "photo") this.applyCameraSize();
    this.setCamera(true);
  }

  setCamera(on: boolean) {
    const local = this.state.local;
    if (!local) return;
    if (on && local.getVideoTracks()[0]?.readyState === "ended") {
      void this.reopenCamera();
      return;
    }
    for (const t of local.getVideoTracks()) t.enabled = on;
    this.set({ camera: on });
    this.announce();
    // Camera back on (#38 P4): 720p again, with the same rules as a new call; it may be asked for 1080p again.
    if (on) this.refusals = 0;
    if (on && this.qualityTimer) {
      this.stepper.restart(Date.now());
      this.stepTo(720);
      this.keepSizeFor10s();
    }
  }

  /** After the video gave up connecting: a fresh connection (same sessions). */
  retry() {
    if (!this.mySession) return;
    track("try_again_pressed");
    // A new session, announced: the partner rebuilds their side too (the host then starts a fresh setup).
    this.closeLink();
    this.mySession = this.deps.newSession();
    this.announce();
    this.connectIfBothIn();
  }

  /** Leaving the page: turns the camera light off and closes the call. */
  destroy() {
    if (!this.destroyed) this.sendQuality();
    if (typeof window !== "undefined") window.removeEventListener("pagehide", this.pageHidden);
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
    // Doodle's own connection (#80) handles its setup messages itself.
    if (signal.kind.startsWith("doodle-")) return;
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

  /** #52 P4: the best your partner's video reached on this page (from the signal bars' readings), once. */
  private sendQuality() {
    if (this.qualitySent || this.bestShort <= 0) return;
    this.qualitySent = true;
    const best = this.bestShort >= 1000 ? "1080" : this.bestShort >= 700 ? "720" : "480";
    track("call_quality", { best, booth: this.statsBooth ?? getBooth() }, { leaving: true });
  }

  /** #52 P4: the video's events: connected (once a page), dropped and back, gave up (once a page). */
  private statsFor(state: LinkState, link: LinkHandle | null) {
    const was = this.state.link;
    if (state === "connected" && was !== "connected") {
      if (!this.state.linkedOnce) {
        const connect_s = Math.max(0, Math.round((this.deps.now() - this.linkStartedAt) / 1000));
        void Promise.resolve(link?.route?.())
          .catch(() => null)
          .then((r) => track("video_connected", { connect_s, route: routeName(r ?? null) }));
      } else if (this.dropped) track("video_back");
      this.dropped = false;
    } else if (state !== "connected" && was === "connected" && !this.dropped) {
      this.dropped = true;
      track("video_dropped");
    }
    if (state === "failed" && !this.failedSent && !this.state.linkedOnce) {
      this.failedSent = true;
      track("video_failed");
    }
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
          if (!isCurrent()) return;
          this.statsFor(state, link);
          // A new or reconnected call (#38 P2): 720p, and the stepping starts again.
          if (state === "connected" && this.state.link !== "connected") this.startQuality();
          else if (state !== "connected") this.stopQuality();
          this.set({
            link: state,
            ...(state === "connected" && !this.state.linkedOnce ? { linkedOnce: true } : {}),
          });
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
    this.linkStartedAt = this.deps.now();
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
    this.stopQuality();
    // The call is over: back to 720p, so the camera isn't left at 1080p with nobody to send to (#38 review).
    if (this.callSize === 1080) this.stepTo(720);
    this.link = null;
    link?.close();
    this.set({
      remote: null,
      link: "idle",
      photoChannel: null,
    });
    this.partner = {};
  }

  /** Starts deciding the call's size once a second (#38 P1–P5), from 720p. */
  private startQuality() {
    this.stopQuality();
    this.stepper.restart(Date.now());
    this.stepTo(720);
    this.keepSizeFor10s();
    this.qualityTimer = setInterval(() => void this.stepOnce(), QUALITY_EVERY_MS);
  }

  private stopQuality() {
    if (this.qualityTimer) clearInterval(this.qualityTimer);
    this.qualityTimer = null;
    if (this.keepTimer) clearTimeout(this.keepTimer);
    this.keepTimer = null;
  }

  /** Full size from the first second (#38 P12): for 10 s, then the browser's usual way. */
  private keepSizeFor10s() {
    const link = this.link;
    if (this.keepTimer) clearTimeout(this.keepTimer);
    link?.setKeepSize?.(true);
    this.keepTimer = setTimeout(() => {
      this.keepTimer = null;
      if (this.link === link && !this.destroyed) link?.setKeepSize?.(false);
    }, KEEP_SIZE_MS);
  }

  private async stepOnce() {
    const link = this.link;
    if (!link || this.stepping || !this.state.camera) return;
    this.stepping = true;
    try {
      // (On the development server only, a pretend upload speed can stand in: devUploadOverride.)
      const bps =
        devUploadOverride() ??
        (await Promise.race([
          link.uploadBps?.() ?? Promise.resolve(null),
          // (A reading that never answers is given up, so stepping carries on: #38 review.)
          new Promise<null>((r) => setTimeout(() => r(null), READING_GIVE_UP_MS)),
        ]));
      if (link !== this.link || this.destroyed || !this.qualityTimer) return;
      // #84 P11: a call stuck at 720p may raise its cap for a moment (never on a relay, nor before the route is known).
      const size = this.stepper.next(Date.now(), bps, { relay: link.relay ?? true });
      link.setProbe?.(this.stepper.probing);
      if (size !== this.callSize && !(size === 1080 && this.refusals >= MAX_REFUSALS))
        this.stepTo(size);
    } finally {
      this.stepping = false;
    }
  }

  /** Sends the call at this size: 1080p only once the camera really gives it (else it stays at 720p). */
  private stepTo(size: CallSize) {
    const link = this.link;
    if (size === 720) {
      const was = this.wantedCamera();
      this.callSize = 720;
      link?.setCallSize?.(720);
      // Off the Shoot step the camera goes back to 720p too (on it, it stays at 1080p for the photos: #27).
      if (was !== this.wantedCamera()) this.applyCameraSize();
      return;
    }
    this.callSize = 1080;
    const still = () => this.callSize === 1080 && this.link === link && !this.destroyed;
    this.applyCameraSize((got) => {
      if (!still()) return;
      if (got === "photo") return this.steppedUp(link);
      // Some browsers report the new size late: look again in a moment before giving up.
      setTimeout(() => {
        if (!still()) return;
        if (atPhotoSize(this.state.local?.getVideoTracks()[0])) return this.steppedUp(link);
        // Refused (busy in another window, or a camera that can't): 720p, and another try after the 10 s wait;
        // after 3 refusals, not with this camera again.
        this.refusals++;
        this.stepper.refused(Date.now());
        this.stepTo(720);
      }, REFIT_AFTER_MS);
    });
  }

  /** Now at 1080p: sent at its size, full size from the first frame for 10 s (#38 P12). */
  private steppedUp(link: LinkHandle | null) {
    link?.setCallSize?.(1080);
    this.keepSizeFor10s();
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

/** #52 P4: the camera ask's result, for the stats. */
function cameraResultName(result: OpenResult): "allowed" | "refused" | "none" | "error" {
  if (result.ok) return "allowed";
  if (result.problem === "denied") return "refused";
  if (result.problem === "no-camera") return "none";
  return "error";
}

/** #52 P4: the route's name, from the chosen connection's own end. */
function routeName(type: string | null): "direct" | "through-a-router" | "relay" | undefined {
  if (type === "host") return "direct";
  if (type === "srflx" || type === "prflx") return "through-a-router";
  if (type === "relay") return "relay";
  return undefined;
}
