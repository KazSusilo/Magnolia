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
  private phase: "start" | "showing" | "green" | "hidden" = "start";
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
      if (now - this.since >= GREEN_FOR_MS) {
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

type Step = "lobby" | "layout" | "shoot" | "pick" | "style" | "done";

/** What the bars say, in words (the note and screen readers; changed after trying it: weak, okay, good). */
export const BARS_SAID: Record<Bars, string> = { 1: "weak", 2: "okay", 3: "good" };

/**
 * The bars' note (P11): what they say; in the photobooth, red and yellow add that photos aren't affected. On the
 * Shoot step it opens by itself for red or yellow.
 */
export function signalNote(
  who: string,
  step: Step,
  bars: Bars,
): { text: string; autoOpen: boolean } {
  const said = `${who}'s connection is ${BARS_SAID[bars]}`;
  const photos = step !== "lobby" && bars < 3;
  return {
    text: photos ? `${said}, photos aren't affected` : said,
    autoOpen: step === "shoot" && bars < 3,
  };
}
