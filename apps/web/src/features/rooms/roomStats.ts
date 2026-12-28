import {
  dialedOutcome,
  matchOutcome,
  stackedOutcome,
  stackedSeconds,
  type BoothState,
  type Peer,
} from "@magnolia/shared";
import { getBooth, setBooth, track } from "@/lib/analytics";
import type { RoomState } from "./connection";
import { shownStackedRounds } from "./gameClock";

/** #52 P4: you typed the code (Join a booth) for the room you're about to enter (in memory: P2). */
let arrivedByCode = false;
export function noteArrivedByCode(): void {
  arrivedByCode = true;
}

/** #83 (#80 P28): doodle_done's counts are held to these (a room lasts 8 hours: 480 minutes). */
const DOODLE_COUNT_MAX = 9999;
const DOODLE_CLEARS_MAX = 100;
const DOODLE_MINUTES_MAX = 480;

/** #83: what doodle_done counts, from the host's Doodle screen (its sync's numbered list). */
export interface DoodleStats {
  /** Finished drawing actions (strokes, fills, cuts, pictures, moves), by who made them. */
  actions: { host: number; guest: number };
  /** Pictures placed, by who placed them. */
  pictures: { host: number; guest: number };
  clears: number;
  paper: { tone: "white" | "night"; pattern: "blank" | "grid" | "lined" };
}
let doodleSource: (() => DoodleStats) | null = null;
/** #83: Doodle's screen says where its counts are while it's open (null when it closes). */
export function setDoodleStatsSource(fn: (() => DoodleStats) | null): void {
  doodleSource = fn;
}

/** Booths this page has already said these for (once each). */
const joinedSent = new Set<string>();
const apartSent = new Set<string>();

type Step = BoothState["step"];
/**
 * Where you are, for the stats: the step, Colour Match's screen (#58 P9), or Suit Yourself's game or who won (#62).
 */
type Where =
  | Exclude<Step, "colour-match" | "suit-yourself" | "dialed-in" | "stacked">
  // (#83: Doodle's page is `draw`, its last look `end`, as the games' who-won screens.)
  | "settings"
  | "round"
  | "reveal"
  | "game"
  | "end";
const inActivity = (w: Where) => w !== "lobby" && w !== "done" && w !== "end";
const whereIn = (b: BoothState): Where =>
  b.step === "colour-match"
    ? (b.colourMatch?.screen ?? "settings")
    : b.step === "suit-yourself"
      ? b.suitYourself?.outcome
        ? "end"
        : "game"
      : b.step === "dialed-in"
        ? (b.dialedIn?.screen ?? "settings")
        : b.step === "stacked"
          ? (b.stacked?.screen ?? "settings")
          : b.step === "draw" && b.doodle?.screen === "done"
            ? "end"
            : b.step;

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
  private step: Where | null = null;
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
    const here = whereIn(b);
    const from = prev.phase === "in-room" ? whereIn(prev.booth) : (this.step ?? here);
    this.step = here;
    this.activity = b.activity;
    // Stopped mid-shoot, to be started again (remembered across reconnects: review).
    const stopped = b.step === "shoot" && b.shoot.stopped !== null;
    if (stopped && !this.wasStopped) this.retakes++;
    this.wasStopped = stopped;
    if (from === here) return;
    if (from === "lobby" && here !== "lobby") this.start();
    else if (b.step === "colour-match") this.colourMatch(b, from, here);
    else if (b.step === "suit-yourself") this.suitYourself(b, from, here);
    else if (b.step === "dialed-in") this.dialedIn(b, from, here);
    else if (b.step === "stacked") this.stacked(b, from, here);
    else if (b.step === "draw") this.doodle(here);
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

  /** #62 P20: Suit Yourself: Again; who won (finished, and the game's summary, once, from the host). */
  private suitYourself(b: BoothState, from: Where, here: Where) {
    const g = b.suitYourself;
    if (!g) return;
    if (from === "end" && here === "game") {
      track("played_again", { activity: b.activity });
      this.start();
      return;
    }
    if (here !== "end") return;
    track("activity_finished", {
      activity: b.activity,
      seconds: this.startedAt
        ? Math.max(0, Math.round((this.now() - this.startedAt) / 1000))
        : undefined,
    });
    if (this.role !== "host") return;
    track("suit_yourself_done", {
      turns: g.turns,
      timeouts: g.timeoutsTotal,
      result: g.outcome === "draw" ? "draw" : "win",
    });
  }

  /** #66 (#63 P20): Dialed In: Again; who won (finished, and the match's summary, once, from the host). */
  private dialedIn(b: BoothState, from: Where, here: Where) {
    const m = b.dialedIn;
    if (!m) return;
    if (from === "end" && here === "settings") {
      track("played_again", { activity: b.activity });
      this.start();
      return;
    }
    if (here !== "end") return;
    track("activity_finished", {
      activity: b.activity,
      seconds: this.startedAt
        ? Math.max(0, Math.round((this.now() - this.startedAt) / 1000))
        : undefined,
    });
    if (this.role !== "host") return;
    track("dialed_in_done", {
      hear: m.settings.hear,
      answer: m.settings.answer ?? 0,
      first_to: m.settings.firstTo,
      rounds: m.rounds.length,
      draw:
        dialedOutcome(
          m.rounds.map((r) => r.point),
          m.settings.firstTo,
        ) === "draw",
      // (A round someone didn't answer: two bad misses score nobody too, but they answered.)
      no_answers: m.rounds.filter((r) => r.guesses.host === null || r.guesses.guest === null)
        .length,
      scores: m.rounds
        .map((r) => `${Math.round(r.scores.host)}-${Math.round(r.scores.guest)}`)
        .join(","),
    });
  }

  /** #73 (#68 P18): Stacked: Again; who won (finished, and the game's summary, once, from the host). */
  private stacked(b: BoothState, from: Where, here: Where) {
    const g = b.stacked;
    if (!g) return;
    if (from === "end" && here === "settings") {
      track("played_again", { activity: b.activity });
      this.start();
      return;
    }
    if (here !== "end") return;
    track("activity_finished", {
      activity: b.activity,
      seconds: this.startedAt
        ? Math.max(0, Math.round((this.now() - this.startedAt) / 1000))
        : undefined,
    });
    if (this.role !== "host") return;
    const miss = (r: (typeof g.rounds)[number], who: "host" | "guest") =>
      Math.abs(r.counts[who] - r.count);
    const perfects = (who: "host" | "guest") => g.rounds.filter((r) => miss(r, who) === 0).length;
    track("stacked_done", {
      level: g.settings.level,
      perfects: `${perfects("host")}-${perfects("guest")}`,
      off: g.rounds.map((r) => `${miss(r, "host")}-${miss(r, "guest")}`).join(","),
      seconds: g.rounds
        .map(
          (r) => `${stackedSeconds(r.ms.host).toFixed(1)}-${stackedSeconds(r.ms.guest).toFixed(1)}`,
        )
        .join(","),
      draw: stackedOutcome(g.rounds, shownStackedRounds(g)) === "draw",
      auto_locked: g.rounds.filter((r) => r.auto.host || r.auto.guest).length,
      // #74 P7: rounds whose pile came from the bank (the room's wasn't built in time).
      banked: g.rounds.filter((r) => r.from === "bank").length,
    });
  }

  /**
   * #83 (#80 P28, D14): Doodle: finished when the last look opens (Keep drawing goes back to the same page: no new
   * start); one doodle_done per last look, from the host, with the counts its Doodle screen keeps.
   */
  private doodle(here: Where) {
    if (here !== "end") return;
    track("activity_finished", {
      activity: "draw",
      seconds: this.startedAt
        ? Math.max(0, Math.round((this.now() - this.startedAt) / 1000))
        : undefined,
    });
    if (this.role !== "host" || !doodleSource) return;
    const d = doodleSource();
    const n = (x: number) => Math.max(0, Math.min(DOODLE_COUNT_MAX, Math.floor(x)));
    track("doodle_done", {
      minutes: this.startedAt
        ? Math.min(DOODLE_MINUTES_MAX, Math.floor((this.now() - this.startedAt) / 60_000))
        : undefined,
      actions: `${n(d.actions.host)}-${n(d.actions.guest)}`,
      pictures: `${n(d.pictures.host)}-${n(d.pictures.guest)}`,
      paper: d.paper.pattern === "blank" ? d.paper.tone : `${d.paper.tone}-${d.paper.pattern}`,
      clears: Math.max(0, Math.min(DOODLE_CLEARS_MAX, Math.floor(d.clears))),
    });
  }

  /** #58 P9: Colour Match: Again; who won (finished, and the match's summary, once). */
  private colourMatch(b: BoothState, from: Where, here: Where) {
    const m = b.colourMatch;
    if (!m) return;
    if (from === "end" && here === "settings") {
      track("played_again", { activity: b.activity });
      this.start();
      return;
    }
    if (here !== "end") return;
    track("activity_finished", {
      activity: b.activity,
      seconds: this.startedAt
        ? Math.max(0, Math.round((this.now() - this.startedAt) / 1000))
        : undefined,
    });
    // One a match (P9): the host's browser sends it, the host's scores first (review L5: both used to).
    if (this.role !== "host") return;
    track("colour_match_done", {
      see: m.settings.see,
      answer: m.settings.answer ?? 0,
      best_of: m.settings.bestOf,
      rounds: m.rounds.length,
      draw:
        matchOutcome(
          m.rounds.map((r) => r.point),
          m.settings.bestOf,
        ) === "draw",
      no_answers: m.rounds.filter((r) => r.point === "none").length,
      scores: m.rounds
        .map((r) => `${Math.round(r.scores.host)}-${Math.round(r.scores.guest)}`)
        .join(","),
    });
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
