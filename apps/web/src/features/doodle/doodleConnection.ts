import { LIMITS, type Role, type Signal } from "@magnolia/shared";
import { newSessionId } from "@/features/call/peer";
import type { RoomConnection, RoomEvent } from "@/features/rooms/connection";
import { DoodleLink, type DoodleLinkOptions, type DoodleLinkState } from "./link";
import type { DoodleLinkStatus } from "./types";

/**
 * When Doodle's own connection is open (#80 P11): only while the room's step is Doodle's and both seats are taken.
 * Nothing connects (and no setup message is sent) in the lobby or any other step. It closes when the step leaves
 * Doodle or your partner leaves, and starts again on your partner's new session (at most 5 a minute, as the call).
 * A different person in your partner's seat ends it ("new-person") until you press Draw with them.
 *
 * Sessions change only on our own events (coming into Doodle, rejoining the room, the partner rejoining, Try again,
 * Draw with them), and a connection is rebuilt only when either session changes, so the two browsers can never
 * restart each other in a loop (as the call).
 */

export interface DoodleConnectionState {
  status: DoodleLinkStatus;
  /** The drawing channel while it's open. */
  channel: RTCDataChannel | null;
}

/** What the sync needs of it (a test can stand in its own). */
export interface DoodleConnectionLike {
  getState(): DoodleConnectionState;
  subscribe(fn: () => void): () => void;
  retry(): void;
  /** A fresh connection even though it's connected (the catch-up never came, P10). */
  restart(): void;
  drawWithThem(): void;
  destroy(): void;
}

export type DoodleLinkHandle = Pick<DoodleLink, "session" | "handle" | "close">;

export interface DoodleConnectionDeps {
  createLink: (opts: DoodleLinkOptions) => DoodleLinkHandle;
  newSession: () => string;
  now: () => number;
}

export type DoodleRoom = Pick<
  RoomConnection,
  "onRoomEvent" | "onSignal" | "sendSignal" | "getState" | "subscribe"
>;

const MINUTE = 60_000;

export class DoodleConnection implements DoodleConnectionLike {
  private state: DoodleConnectionState = { status: "idle", channel: null };
  private readonly listeners = new Set<() => void>();
  private readonly deps: DoodleConnectionDeps;
  private readonly unsubscribe: Array<() => void> = [];
  private link: DoodleLinkHandle | null = null;
  private channel: RTCDataChannel | null = null;
  /** A session started this very moment (coming into Doodle): the room's event that came with it needs no other. */
  private fresh = false;
  private linkState: DoodleLinkState = "closed";
  private mySession: string | null = null;
  private partnerSession: string | null = null;
  private wasActive = false;
  private newPerson = false;
  /** Whether the other seat was taken at the room's last state (to tell when someone has just arrived in it). */
  private hadPartner = false;
  /**
   * A session waiting for this moment's room event: the room's state comes just before its peer-joined event, so
   * someone arriving in the seat waits for it (a takeover stops it before any hello goes to a new person).
   */
  private pendingStart = false;
  private readonly partnerSessionTimes: number[] = [];
  private deferred: string | null = null;
  private deferTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor(
    private readonly room: DoodleRoom,
    deps: Partial<DoodleConnectionDeps> = {},
  ) {
    this.deps = {
      createLink: (o) => new DoodleLink(o),
      newSession: newSessionId,
      now: () => Date.now(),
      ...deps,
    };
    this.unsubscribe.push(
      room.subscribe(() => this.onRoomState()),
      room.onRoomEvent((e) => this.onRoomEvent(e)),
      room.onSignal((s, from) => this.onSignal(s, from)),
    );
    this.onRoomState();
  }

  getState = (): DoodleConnectionState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** After "failed": a fresh connection (a new session, announced: the partner rebuilds their side too). */
  retry() {
    if (this.state.status !== "failed" || !this.active()) return;
    this.closeLink();
    this.startSession();
  }

  /** A fresh connection whatever its state (a new session, announced), while we're both in Doodle. */
  restart() {
    if (!this.active() || !this.mySession) return;
    this.closeLink();
    this.startSession();
  }

  /** After "new-person": connect to whoever is in the seat now. */
  drawWithThem() {
    if (!this.newPerson) return;
    this.newPerson = false;
    this.wasActive = false;
    this.onRoomState();
  }

  destroy() {
    this.closeLink();
    this.clearDeferred();
    this.unsubscribe.forEach((fn) => fn());
    this.unsubscribe.length = 0;
    this.destroyed = true;
    this.listeners.clear();
  }

  // --- inside ---

  private myRole(): Role | null {
    const s = this.room.getState();
    return s.phase === "in-room" ? s.you.role : null;
  }

  /** Both of us in Doodle: the room's step is Doodle's and the other seat is taken. */
  private bothInDoodle(): boolean {
    const s = this.room.getState();
    if (s.phase !== "in-room" || s.booth.step !== "draw") return false;
    return s.peers.some((p) => p.role !== s.you.role);
  }

  private active(): boolean {
    return !this.destroyed && !this.newPerson && this.bothInDoodle();
  }

  private onRoomState() {
    // Out of Doodle, a new person's notice goes too: coming back in takes both of you pressing Ready.
    const s = this.room.getState();
    if (this.newPerson && !(s.phase === "in-room" && s.booth.step === "draw"))
      this.newPerson = false;
    const partnerHere = s.phase === "in-room" && s.peers.some((p) => p.role !== s.you.role);
    const arrived = partnerHere && !this.hadPartner;
    this.hadPartner = partnerHere;
    const now = this.active();
    if (now === this.wasActive) return this.publish();
    this.wasActive = now;
    if (now && arrived) {
      // Someone just sat down in the other seat: if it's someone new, the takeover event that follows stops this.
      this.pendingStart = true;
      queueMicrotask(() => {
        if (!this.pendingStart) return;
        this.pendingStart = false;
        if (this.active() && this.wasActive) this.beginSession();
      });
      this.publish();
    } else if (now) {
      this.beginSession();
    } else {
      this.pendingStart = false;
      this.forgetPartner();
      this.mySession = null;
      this.publish();
    }
  }

  private beginSession() {
    this.startSession();
    this.fresh = true;
    queueMicrotask(() => (this.fresh = false));
  }

  private onRoomEvent(e: RoomEvent) {
    if (e.type === "peer-joined" && e.takeover && this.bothInDoodle()) {
      // A DIFFERENT person in our partner's seat: nothing more goes to them until Draw with them.
      this.forgetPartner();
      this.mySession = null;
      this.pendingStart = false;
      this.newPerson = true;
      this.wasActive = false;
      this.publish();
      return;
    }
    if (e.type === "welcome" || e.type === "peer-joined") {
      // We (re)joined the room, or our partner came back on a new connection: everything from before is stale.
      // (A start already waiting for this event covers it.)
      if (this.fresh || this.pendingStart) return;
      this.forgetPartner();
      if (this.active()) this.startSession();
      return;
    }
    if (e.type === "peer-left") this.forgetPartner();
  }

  private onSignal(signal: Signal, from: Role) {
    if (!signal.kind.startsWith("doodle-")) return;
    const me = this.myRole();
    if (me === null || from === me || !this.active()) return;
    if (signal.kind === "doodle-hello") {
      if (signal.session !== this.partnerSession) this.partnerSessionArrived(signal.session);
      return;
    }
    if (this.link) void this.link.handle(signal);
  }

  /** The partner's new session: rebuild (capped per minute; over it, only the newest, once the minute is up). */
  private partnerSessionArrived(session: string) {
    const now = this.deps.now();
    while (this.partnerSessionTimes.length && now - this.partnerSessionTimes[0]! > MINUTE)
      this.partnerSessionTimes.shift();
    if (this.partnerSessionTimes.length >= LIMITS.maxPartnerSessionsPerMinute) {
      this.deferred = session;
      this.deferTimer ??= setTimeout(
        () => {
          this.deferTimer = null;
          const next = this.deferred;
          this.deferred = null;
          if (next && this.active() && next !== this.partnerSession)
            this.partnerSessionArrived(next);
        },
        MINUTE + 1 - (now - this.partnerSessionTimes[0]!),
      );
      return;
    }
    this.partnerSessionTimes.push(now);
    this.partnerSession = session;
    this.closeLink();
    this.announce(); // so their new session knows ours
    this.connectIfBoth();
  }

  private startSession() {
    this.mySession = this.deps.newSession();
    this.announce();
    this.connectIfBoth();
    this.publish();
  }

  private announce() {
    if (this.mySession && this.active())
      this.room.sendSignal({ kind: "doodle-hello", session: this.mySession });
  }

  private connectIfBoth() {
    if (this.link || !this.mySession || !this.partnerSession || !this.active()) return;
    let link: DoodleLinkHandle | null = null;
    const current = () => link !== null && this.link === link;
    try {
      link = this.deps.createLink({
        polite: this.myRole() === "guest",
        session: this.mySession,
        remoteSession: this.partnerSession,
        send: (s) => {
          if (current() && this.active()) this.room.sendSignal(s);
        },
        onState: (s) => {
          if (!current()) return;
          this.linkState = s;
          this.publish();
        },
        onChannel: (channel) => {
          if (!current()) return;
          this.channel = channel;
          this.publish();
        },
      });
    } catch {
      // No WebRTC in this browser: it can't connect.
      this.linkState = "failed";
      return this.publish();
    }
    this.link = link;
    this.linkState = "connecting";
    this.publish();
  }

  private forgetPartner() {
    this.clearDeferred();
    this.partnerSession = null;
    this.closeLink();
  }

  private clearDeferred() {
    if (this.deferTimer) clearTimeout(this.deferTimer);
    this.deferTimer = null;
    this.deferred = null;
  }

  private closeLink() {
    const link = this.link;
    this.link = null;
    this.linkState = "closed";
    link?.close();
    this.channel = null;
    this.publish();
  }

  private publish() {
    if (this.destroyed) return;
    const channel = this.channel;
    const status: DoodleLinkStatus = this.newPerson
      ? "new-person"
      : !this.active() || !this.mySession
        ? "idle"
        : channel && channel.readyState === "open"
          ? "connected"
          : this.linkState === "failed"
            ? "failed"
            : "connecting";
    const next = { status, channel: status === "connected" ? channel : null };
    if (next.status === this.state.status && next.channel === this.state.channel) return;
    this.state = next;
    this.listeners.forEach((fn) => fn());
  }
}
