/**
 * The cursors (#20 P18–P20). Your pointer's position goes straight to your partner's browser over the direct
 * connection's cursor channel (nothing through our server), as shares of the room page (0 to 1), so different
 * window sizes land in about the same place:
 *
 *   {"t":"move","x":0.25,"y":0.5}   your pointer is here
 *   {"t":"out"}                      your pointer left the page
 *
 * At most 30 positions a second are sent, only while you move, only from a mouse or trackpad. What arrives is
 * checked: only two numbers from 0 to 1 are shown, and more than 60 a second are dropped (not shown, no error).
 * The arrow's colour is the one the room has for your partner, never anything in the message.
 */

/** At most this many positions a second are sent (P20). */
const SEND_PER_SECOND = 30;
/** (Rounded up: 33.3 ms with timer rounding could let a 31st into a second.) */
const SEND_GAP_MS = Math.ceil(1000 / SEND_PER_SECOND);
/** More than this many a second from your partner are dropped (P20). */
const SHOW_PER_SECOND = 60;
/** Your partner's arrow fades this long after they stop moving (P19). */
const FADE_MS = 3000;
/** Anything longer than this can't be a position. */
const MAX_MESSAGE_LENGTH = 100;

export interface Position {
  x: number;
  y: number;
}

/** A position on the page as shares of its width and height, kept inside 0 to 1. */
export function toShare(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): Position {
  const share = (v: number) => Math.min(1, Math.max(0, v));
  return {
    x: rect.width > 0 ? share((clientX - rect.left) / rect.width) : 0,
    y: rect.height > 0 ? share((clientY - rect.top) / rect.height) : 0,
  };
}

/** An arrow (or, over buttons, a hand) in your colour, as a CSS cursor, with the usual one as the fallback (P18). */
export function ownCursor(colour: string, kind: "arrow" | "hand"): string {
  const svg =
    kind === "arrow"
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.4L20 11z" fill="${colour}" stroke="#1f1b24" stroke-width="1.5" stroke-linejoin="round"/></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9 11V4.5a1.5 1.5 0 0 1 3 0V10l.1-1.6a1.5 1.5 0 0 1 3 .1V11a1.5 1.5 0 0 1 3 0v4.5A6.5 6.5 0 0 1 11.6 22h-.4a6 6 0 0 1-4.6-2.2L3.4 15.6a1.6 1.6 0 0 1 2.4-2.1L9 16z" fill="${colour}" stroke="#1f1b24" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
  const hotspot = kind === "arrow" ? "3 2" : "10 3";
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotspot}, ${kind === "arrow" ? "auto" : "pointer"}`;
}

/** Sends your pointer: at most 30 a second, the latest one always arriving (P19, P20). */
export class CursorSender {
  private lastSentAt = -Infinity;
  private pending: Position | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly send: (text: string) => void) {}

  /** Your pointer moved (on the page). Only a mouse or trackpad counts: a finger isn't a pointer. */
  move(p: Position & { pointerType: string }) {
    if (p.pointerType !== "mouse") return;
    this.pending = { x: p.x, y: p.y };
    if (this.timer !== null) return; // the latest goes when it's its turn
    const wait = this.lastSentAt + SEND_GAP_MS - Date.now();
    if (wait <= 0) return this.flush();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, wait);
  }

  /** Your pointer left the page: say so (the arrow fades at once), dropping any position still waiting. */
  out() {
    this.cancel();
    this.pending = null;
    this.write(JSON.stringify({ t: "out" }));
  }

  destroy() {
    this.cancel();
    this.pending = null;
  }

  private flush() {
    const p = this.pending;
    this.pending = null;
    if (!p) return;
    this.lastSentAt = Date.now();
    this.write(JSON.stringify({ t: "move", x: p.x, y: p.y }));
  }

  private cancel() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private write(text: string) {
    try {
      this.send(text);
    } catch {
      // The channel closed: nothing to do (a new one comes with the next video connection).
    }
  }
}

/** Reads one message: a position (two numbers from 0 to 1), "out", or null for anything else. */
function parse(data: unknown): Position | "out" | null {
  if (typeof data !== "string" || data.length > MAX_MESSAGE_LENGTH) return null;
  let m: unknown;
  try {
    m = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof m !== "object" || m === null || Array.isArray(m)) return null;
  const keys = Object.keys(m).sort().join(",");
  const o = m as Record<string, unknown>;
  if (o.t === "out" && keys === "t") return "out";
  if (o.t !== "move" || keys !== "t,x,y") return null;
  const ok = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
  return ok(o.x) && ok(o.y) ? { x: o.x, y: o.y } : null;
}

/** The parts of the cursor channel this uses (a pretend one in tests). */
export interface CursorChannelLike {
  send(text: string): void;
  onmessage: ((e: { data: unknown }) => void) | null;
}

/**
 * Both ends of the cursors on one channel: your moves go out (`sender`), your partner's come in (`onPartner`).
 * `stop` lets go of the channel.
 */
export function connectCursors(
  channel: CursorChannelLike,
  onPartner: (p: Position | null) => void,
): { sender: CursorSender; stop: () => void } {
  const receiver = new CursorReceiver(onPartner);
  const sender = new CursorSender((text) => channel.send(text));
  channel.onmessage = (e) => receiver.receive(e.data);
  return {
    sender,
    stop() {
      channel.onmessage = null;
      receiver.destroy();
      sender.destroy();
    },
  };
}

/** Shows your partner's pointer (null: hidden), fading 3 s after they stop moving (P19, P20). */
export class CursorReceiver {
  private times: number[] = [];
  private fade: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly onChange: (p: Position | null) => void) {}

  receive(data: unknown) {
    const now = Date.now();
    // More than 60 in any second are dropped (nothing shown, no error).
    this.times = this.times.filter((t) => now - t < 1000);
    if (this.times.length >= SHOW_PER_SECOND) return;
    const p = parse(data);
    if (!p) return;
    this.times.push(now);
    this.stopFade();
    if (p === "out") return this.onChange(null);
    this.onChange(p);
    this.fade = setTimeout(() => {
      this.fade = null;
      this.onChange(null);
    }, FADE_MS);
  }

  destroy() {
    this.stopFade();
  }

  private stopFade() {
    if (this.fade !== null) clearTimeout(this.fade);
    this.fade = null;
  }
}
