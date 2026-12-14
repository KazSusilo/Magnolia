import type { BoothState, Peer } from "@magnolia/shared";
import { getBooth, setBooth, track } from "@/lib/analytics";
import type { RoomState } from "./connection";

/** #52 P4: you typed the code (Join a booth) for the room you're about to enter (in memory: P2). */
let arrivedByCode = false;
export function noteArrivedByCode(): void {
  arrivedByCode = true;
}

/** Booths this page has already said these for (once each). */
const joinedSent = new Set<string>();
const apartSent = new Set<string>();

type Step = BoothState["step"];
const inActivity = (step: Step) => step !== "lobby" && step !== "done";

function waitBucket(ms: number) {
  if (ms < 30_000) return "under 30 s";
  if (ms < 120_000) return "under 2 min";
  if (ms < 600_000) return "under 10 min";
  return "longer";
}

/**
 * #52 P4: the date's events, worked out from the room's welcome and from how its state changes (the connection
 * calls these). Both browsers send the activity's events; `partner_joined` is the joiner's, `hours_apart` the host's.
 */
export class RoomStats {
  private firstIn: number | null = null;
  private role: Peer["role"] | null = null;
  private step: Step | null = null;
  private activity = "photobooth";
  private startedAt = 0;
  private retakes = 0;
  private ended = false;
  /** The booth this page's stats set (only that one is cleared at the end: review). */
  private booth: string | null = null;
  /** Joined on a new seat on this page: this page says hours_apart (review: once a booth, not each reload). */
  private freshSeat = false;
  private wasStopped = false;
  private dateSent = false;

  constructor(private readonly now: () => number = () => Date.now()) {}

  welcome(w: { you: Peer; seatKey?: string; boothId?: string; openedAt?: number; at: number }) {
    setBooth(w.boothId);
    this.booth = getBooth();
    this.role = w.you.role;
    if (this.firstIn === null) this.firstIn = this.now();
    const byCode = arrivedByCode;
    arrivedByCode = false;
    // The one who joined, on a new seat (a new key), once a booth.
    if (w.you.role === "guest" && w.seatKey && w.boothId && w.openedAt !== undefined) {
      this.freshSeat = true;
      if (joinedSent.has(w.boothId)) return;
      joinedSent.add(w.boothId);
      track("partner_joined", {
        wait: waitBucket(w.at - w.openedAt),
        arrived_by: byCode ? "code" : "link",
      });
    }
  }

  update(prev: RoomState, next: RoomState) {
    if (next.phase === "challenge" && prev.phase !== "challenge") {
      track("problem_shown", { problem: "challenge-required" });
    }
    if (next.phase === "ended" && prev.phase !== "ended") {
      if (next.reason !== "left") {
        track("problem_shown", {
          problem: next.reason === "failed" ? (next.failure?.problem ?? "unknown") : next.reason,
        });
      }
      this.leftMidActivity();
      // The room is over for good (the 8 hours, it ended while you were away, you left): the date's length now, not
      // when the tab closes (that may be the next morning, or never). (A connection that gave up may come back.)
      const over =
        next.reason === "session-ended" ||
        next.reason === "left" ||
        (next.reason === "failed" && next.failure?.problem === "room-ended");
      if (over) this.dateEnded();
      return;
    }
    if (next.phase !== "in-room") return;
    const b = next.booth;
    this.hoursApart(b);
    const from = prev.phase === "in-room" ? prev.booth.step : (this.step ?? b.step);
    this.step = b.step;
    this.activity = b.activity;
    // Stopped mid-shoot, to be started again (remembered across reconnects: review).
    const stopped = b.step === "shoot" && b.shoot.stopped !== null;
    if (stopped && !this.wasStopped) this.retakes++;
    this.wasStopped = stopped;
    if (from === b.step) return;
    if (from === "lobby" && b.step !== "lobby") this.start();
    else if (from === "done" && b.step === "layout") {
      track("played_again", { activity: b.activity });
      this.start();
    } else if (b.step === "done") {
      track("activity_finished", {
        activity: b.activity,
        // (Not when it started on an earlier page load: review.)
        seconds: this.startedAt
          ? Math.max(0, Math.round((this.now() - this.startedAt) / 1000))
          : undefined,
      });
      track("photobooth_done", {
        layout: b.layout,
        frame: b.frame,
        timer: b.shoot.timer,
        one_by_one: b.shoot.oneByOne,
        retakes: this.retakes,
      });
    } else if (b.step === "lobby" && inActivity(from)) {
      track("activity_left", { activity: b.activity, step: from });
    }
  }

  /** Leaving the page or the booth (once). */
  end() {
    if (this.ended) return;
    this.ended = true;
    if (this.firstIn !== null) {
      this.leftMidActivity();
      this.dateEnded();
    }
    if (this.booth && getBooth() === this.booth) setBooth(null);
  }

  /** How long the date was (once). */
  private dateEnded() {
    if (this.firstIn === null || this.dateSent) return;
    this.dateSent = true;
    track(
      "date_ended",
      { minutes: Math.max(0, Math.floor((this.now() - this.firstIn) / 60_000)) },
      { leaving: true },
    );
  }

  /** Whether `end()` has run (a connection started again makes new stats: React's strict mode, review). */
  get isEnded(): boolean {
    return this.ended;
  }

  private start() {
    this.startedAt = this.now();
    this.retakes = 0;
    track("activity_started", { activity: this.activity });
  }

  private leftMidActivity() {
    if (this.step && inActivity(this.step)) {
      track("activity_left", { activity: this.activity, step: this.step }, { leaving: true });
      this.step = null;
    }
  }

  private hoursApart(b: BoothState) {
    if (this.role !== "guest" || !this.freshSeat) return;
    const { host, guest } = b.times;
    if (host === null || guest === null) return;
    const id = getBooth();
    if (!id || apartSent.has(id)) return;
    apartSent.add(id);
    const h = Math.round(Math.abs(host - guest) / 60) % 24;
    track("hours_apart", { hours: Math.min(14, Math.min(h, 24 - h)) });
  }
}

/** Tests only. */
export function resetRoomStats(): void {
  arrivedByCode = false;
  joinedSent.clear();
  apartSent.clear();
}
