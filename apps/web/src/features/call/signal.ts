/**
 * Signal bars (#36 P10, P11): how good your partner's picture is, from your browser's own call statistics, read
 * once a second. Nothing is sent anywhere for it; it costs nothing.
 */

/** One reading of your partner's incoming video. */
export interface VideoSample {
  /** The picture's short side in pixels (a phone held upright counts the same as a laptop). */
  shortSide: number;
  /** Frames a second arriving. */
  fps: number;
  /** How long since a new frame arrived (0 while frames keep coming). */
  msSinceFrame: number;
}

export type Bars = 1 | 2 | 3;

/** The call is sent at 720p at most (#27), so "full" is never more than that. */
const FULL_CAP = 720;
const SMALL = 360;
const SMOOTH_FPS = 20;
const JERKY_FPS = 12;
const FROZEN_MS = 1_000;
/** A drop must last this long before the bars show (no flicker for a blip). */
export const SHOW_AFTER_MS = 2_000;
/** Once good again: green for this long, then gone. */
export const GREEN_FOR_MS = 2_000;

/**
 * 1 (red): under 360p, under 12 frames a second, or no new frame for 1 s. 3 (green): full size at 20+ frames a
 * second. 2 (yellow): in between. "Full" is 720p, or the most your partner's camera gives if that's less
 * (Decision 4). The worse of size and smoothness wins.
 */
export function gradeOf(s: VideoSample, partnerCamera: number): Bars {
  const full = Math.min(FULL_CAP, partnerCamera);
  if (s.shortSide < Math.min(SMALL, full) || s.fps < JERKY_FPS || s.msSinceFrame >= FROZEN_MS)
    return 1;
  if (s.shortSide >= full && s.fps >= SMOOTH_FPS) return 3;
  return 2;
}

/**
 * When the bars show. A new picture (the call starting, or their camera back on): straight away, until it's good.
 * Good: green for 2 s, then gone. Then a drop shows only once it has lasted 2 s; while shown, the bars follow the
 * picture.
 */
export class SignalMeter {
  private phase: "start" | "showing" | "green" | "hidden";
  /** `startHidden`: no showing straight away at the start (your own upload: nothing until it's held back 2 s). */
  constructor({ startHidden = false }: { startHidden?: boolean } = {}) {
    this.phase = startHidden ? "hidden" : "start";
  }
  private since = 0;
  private badSince: number | null = null;
  private shown: Bars | null = null;

  /**
   * The next reading (null: none this second, e.g. the statistics skipped a beat: what's shown stays, nothing
   * restarts). Their camera off or the call ending is the caller's to handle (a new meter for the next picture).
   */
  next(sample: VideoSample | null, now: number, partnerCamera: number): Bars | null {
    if (!sample) return this.shown;
    this.shown = this.step(gradeOf(sample, partnerCamera), now);
    return this.shown;
  }

  private step(grade: Bars, now: number): Bars | null {
    if (this.phase === "hidden") {
      if (grade === 3) {
        this.badSince = null;
        return null;
      }
      this.badSince ??= now;
      if (now - this.badSince < SHOW_AFTER_MS) return null;
      this.phase = "showing";
      this.badSince = null;
    }
    if (this.phase === "green") {
      if (grade < 3) {
        this.phase = "showing";
        return grade;
      }
      if (now - this.since >= GREEN_FOR_MS && false) {
        this.phase = "hidden";
        return null;
      }
      return 3;
    }
    // "start" or "showing": follow the picture; once good, green from now.
    if (grade === 3) {
      this.phase = "green";
      this.since = now;
    }
    return grade;
  }
}

type Step =
  | "lobby"
  | "layout"
  | "shoot"
  | "pick"
  | "style"
  | "done"
  | "colour-match"
  | "suit-yourself"
  | "dialed-in"
  | "stacked"
  | "draw";

/** What the bars say, in words (the note and screen readers; changed after trying it: weak, okay, good). */
export const BARS_SAID: Record<Bars, string> = { 1: "weak", 2: "okay", 3: "good" };

/** Whose connection the bars are about (P10): yours, your partner's, or not known yet. */
export type Whose = "you" | "partner" | "unknown";
export interface Placed {
  bars: Bars;
  whose: Whose;
}

/**
 * The bars' note (P11): whose connection and what the bars say; on the Shoot step, where photos are taken, red and
 * yellow add that photos aren't affected (#38 P11: only there), and it opens by itself.
 */
export function signalNote(
  who: string,
  step: Step,
  bars: Bars,
  whose: Whose,
): { text: string; autoOpen: boolean } {
  const name = whose === "you" ? "Your" : whose === "unknown" ? "The" : `${who}'s`;
  const said = `${name} connection is ${BARS_SAID[bars]}`;
  const photos = step === "shoot" && bars < 3;
  return {
    text: photos ? `${said}, photos aren't affected` : said,
    autoOpen: step === "shoot" && bars < 3,
  };
}

const worse = (a: Bars | null, b: Bars | null): Bars | null =>
  a === null ? b : b === null ? a : (Math.min(a, b) as Bars);

/**
 * Which tile the bars go on (P10), whoever's connection is the problem. `incoming`: what you receive of your
 * partner; `outgoing`: what you send, only while your browser holds it back for bandwidth; `partnerHeld`: what
 * their browser said about its own upload (undefined: not said yet).
 */
export function placeBars({
  incoming,
  outgoing,
  partnerHeld,
}: {
  incoming: Bars | null;
  outgoing: Bars | null;
  partnerHeld: boolean | undefined;
}): { you: Placed | null; partner: Placed | null } {
  // Poor arriving while they're sending fine: your download. Not known: both of you.
  const yourDownload = incoming !== null && partnerHeld === false ? incoming : null;
  const unknown = incoming !== null && partnerHeld === undefined ? incoming : null;
  const yours = worse(outgoing, worse(yourDownload, unknown));
  return {
    you:
      yours === null
        ? null
        : { bars: yours, whose: outgoing !== null || yourDownload !== null ? "you" : "unknown" },
    partner:
      incoming === null || partnerHeld === false
        ? null
        : { bars: incoming, whose: partnerHeld ? "partner" : "unknown" },
  };
}
