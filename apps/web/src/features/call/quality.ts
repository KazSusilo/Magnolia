import { LIMITS } from "@magnolia/shared";

/**
 * Call quality that adapts (#38 P1–P6). Direct video costs nothing, so a call looks as good as the connection
 * allows: 720p to start, 1080p once the upload has room, back to 720p when it doesn't. Pure rules, fed once a
 * second; the call controller applies them.
 */
export type CallSize = 720 | 1080;

export class QualityStepper {
  private current: CallSize = 720;
  private startedAt = 0;
  private fastSince: number | null = null;
  private slowSince: number | null = null;
  private downAt: number | null = null;
  /** #84 P11: the probes (the cap raised for 3 s): how many this call, the current one's start, the next's earliest. */
  private probes = 0;
  private probeAt: number | null = null;
  private probeNotBefore = 0;
  private readonly phone: boolean;

  constructor({ phone = false }: { phone?: boolean } = {}) {
    this.phone = phone;
  }

  get size(): CallSize {
    return this.current;
  }

  /** #84 P11: the 720p cap raised over the step-up for now, so the browser measures your upload again. */
  get probing(): boolean {
    return this.probeAt !== null;
  }

  /** A new or reconnected call, or the camera back on: 720p, and the settle time starts again. */
  restart(at: number) {
    this.current = 720;
    this.startedAt = at;
    this.fastSince = this.slowSince = this.downAt = null;
    this.probes = 0;
    this.probeAt = null;
    this.probeNotBefore = at + LIMITS.qualityProbeAfterMs;
  }

  /** The camera refused 1080p (#38 P2): back to 720p, and the same 10 s wait as after a step down. */
  refused(at: number) {
    this.current = 720;
    this.downAt = at;
    this.fastSince = this.slowSince = null;
    this.noMoreProbes();
  }

  private noMoreProbes() {
    this.probes = LIMITS.qualityProbes;
    this.probeAt = null;
  }

  /** The next reading: how fast the browser says it can send (null: it doesn't say). Returns the size to send. */
  next(
    at: number,
    uploadBps: number | null,
    { relay = false }: { relay?: boolean } = {},
  ): CallSize {
    if (this.phone) return this.current;
    if (uploadBps === null) {
      this.fastSince = this.slowSince = null;
      this.probe(at, false);
      return this.current;
    }
    if (uploadBps > LIMITS.stepUpOverBps) {
      this.fastSince ??= at;
      this.slowSince = null;
    } else if (uploadBps < LIMITS.stepDownUnderBps) {
      this.slowSince ??= at;
      this.fastSince = null;
    } else {
      this.fastSince = this.slowSince = null;
    }
    if (
      this.current === 720 &&
      this.fastSince !== null &&
      at - this.fastSince >= LIMITS.stepUpAfterMs &&
      at - this.startedAt >= LIMITS.stepUpNotBeforeMs &&
      (this.downAt === null || at - this.downAt >= LIMITS.stepUpHoldMs)
    ) {
      this.current = 1080;
    } else if (
      this.current === 1080 &&
      this.slowSince !== null &&
      at - this.slowSince >= LIMITS.stepDownAfterMs
    ) {
      this.current = 720;
      this.downAt = at;
      this.slowSince = null;
      // (Its connection proved slow: no asking again in this call.)
      this.noMoreProbes();
    }
    // A probe only when stuck: at 720p, the picture fits (at least the 720p cap) but not over the step-up.
    const stuck =
      this.current === 720 &&
      !relay &&
      uploadBps >= LIMITS.callBitrate720Bps &&
      uploadBps <= LIMITS.stepUpOverBps;
    this.probe(at, stuck);
    return this.current;
  }

  /**
   * #84 P11: start a probe when stuck and one is due; end it after 3 s, or at once when no longer stuck. It never
   * changes the size: the readings it brings go through the usual rule.
   */
  private probe(at: number, stuck: boolean) {
    if (this.probeAt !== null && (!stuck || at - this.probeAt >= LIMITS.qualityProbeMs)) {
      this.probeAt = null;
      this.probeNotBefore = at + LIMITS.qualityProbeBackoffMs * 2 ** (this.probes - 1);
    }
    if (
      stuck &&
      this.probeAt === null &&
      this.probes < LIMITS.qualityProbes &&
      at >= this.probeNotBefore
    ) {
      this.probes++;
      this.probeAt = at;
    }
  }
}

export type SizeLabelText = "1080p" | "720p";

/** Which label a picture's short side counts as; under 720 is the signal bars' job (no label). */
function classOf(shortSide: number): SizeLabelText | null {
  if (shortSide >= 1080) return "1080p";
  if (shortSide >= 720) return "720p";
  return null;
}

/**
 * The "1080p" / "720p" label on your partner's video (#38 P6): shown for 3 s when the picture you receive steps
 * between the two. Every call starts at 720p, so that's where a picture counts from (it arrives tiny and sharpens:
 * reaching 720p says nothing; reaching 1080p is the step up).
 */
export class SizeLabel {
  private last: SizeLabelText = "720p";
  /** A new size seen once: it counts once it holds for a second reading (#38 review: no label for a blip). */
  private pending: SizeLabelText | null = null;
  private shown: { text: SizeLabelText; at: number } | null = null;
  private lastShownAt: number | null = null;

  /** A new picture (their camera back on, a new call): it counts from 720p again. */
  restart() {
    this.last = "720p";
    this.pending = this.shown = this.lastShownAt = null;
  }

  /** The next reading (null: none this second); returns the label to show now, or null. */
  next(shortSide: number | null, at: number): SizeLabelText | null {
    const c = shortSide === null ? null : classOf(shortSide);
    if (c !== null) {
      if (c === this.last) {
        this.pending = null;
      } else if (c !== this.pending) {
        this.pending = c;
      } else {
        // Held for 2 readings: it's a step. Labelled at most once every 10 s (a partner flipping sizes can't keep
        // it showing).
        this.last = c;
        this.pending = null;
        if (this.lastShownAt === null || at - this.lastShownAt >= LABEL_GAP_MS) {
          this.shown = { text: c, at };
          this.lastShownAt = at;
        }
      }
    }
    if (this.shown && at - this.shown.at >= LIMITS.sizeLabelMs) this.shown = null;
    return this.shown?.text ?? null;
  }
}

/** At most one label every this long (#38 review). */
const LABEL_GAP_MS = 10_000;

/**
 * A testing aid for the development server only (#38): pretend your upload is this many Mbit/s, to see the call
 * step down and the label on the other screen. Set it in the browser console with
 * `localStorage.setItem("magnolia:dev:uploadMbps", "3")` (remove it to go back). The real site ignores it.
 */
export function devUploadOverride(): number | null {
  if (process.env.NODE_ENV !== "development") return null;
  try {
    const raw = globalThis.localStorage?.getItem("magnolia:dev:uploadMbps");
    if (!raw) return null;
    const mbps = Number(raw);
    return Number.isFinite(mbps) && mbps > 0 && mbps <= 1000 ? mbps * 1_000_000 : null;
  } catch {
    return null;
  }
}

type NavigatorLike = { userAgent: string; userAgentData?: { mobile?: boolean } };

/** Phones stay at 720p (#38 P5): their uploads and batteries are the tight ones. */
export function isPhone(nav: NavigatorLike | undefined = globalThis.navigator): boolean {
  if (!nav) return false;
  if (typeof nav.userAgentData?.mobile === "boolean" && nav.userAgentData.mobile) return true;
  return /iPhone|iPod|Android.*Mobile|Mobile Safari|Windows Phone/i.test(nav.userAgent);
}
