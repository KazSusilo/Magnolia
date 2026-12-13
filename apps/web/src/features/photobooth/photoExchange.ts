import { LIMITS, MAX_PHOTOS, parsePhotoChannelMessage } from "@magnolia/shared";

/**
 * Sending the photos to your partner (#18 P1–P4), straight between your two browsers over the video
 * connection's data channel: nothing goes through our server.
 *
 * Each browser says what it already holds (`have`); each then sends what the other is missing: your own halves,
 * and copies of your partner's halves they've lost (a new device, a cleared browser). A photo is sent as a text
 * header, then its JPEG in binary pieces:
 *
 *   {"t":"have","mine":[0,1],"theirs":[0]}          what I hold: my own halves, and copies of yours
 *   {"t":"photo","i":0,"whose":"sender","size":N}   then N bytes: photo 0, my half ("receiver": your own half, back)
 *
 * Everything that arrives is checked (P4): only photos the room counts, at most 2 MB and 1920×1080 (read from the
 * JPEG's own header before it's opened, so a small file claiming a huge picture is never decoded), real JPEGs,
 * opened one at a time, at most 2 copies of each. A partner who sends more than they said, bytes with no header,
 * a photo over the size cap, a photo number no shoot has, a third copy or a flood of messages gets the channel
 * closed (what already arrived is kept).
 */

/** The parts of an RTCDataChannel this uses (a pretend one in tests). */
export interface PhotoChannelLike {
  readonly readyState: string;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  binaryType: string;
  send(data: string | ArrayBuffer): void;
  close(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onbufferedamountlow: (() => void) | null;
}

export interface ExchangeState {
  /** Photos the room has counted for good (1 s after each): only these are sent. */
  taken: number;
  /** Photos the room counts or is taking right now: only these are accepted. */
  counting: number;
  /** Your own halves this browser holds. */
  mine: ReadonlyMap<number, Blob>;
  /** Your partner's real halves (not the previews) this browser holds. */
  theirs: ReadonlyMap<number, Blob>;
  /**
   * Someone new took your partner's seat this round (#25 P9, the room says so): send them nothing of it (not
   * your halves, not copies of your partner's), and accept nothing from them (they can't replace your
   * partner's halves on your card).
   */
  withhold?: boolean;
}

/** What your partner's browser said it holds. */
export interface PartnerHas {
  mine: ReadonlySet<number>;
  theirs: ReadonlySet<number>;
}

export interface ExchangeOptions {
  /** A photo arrived and passed the checks: your partner's half, or your own sent back. */
  onPhoto: (index: number, whose: "partner" | "you", photo: Blob) => void;
  /** Your partner's browser said what it holds (null: not connected). */
  onPartnerHas?: (has: PartnerHas | null) => void;
  /** The picture's size in pixels, or null if it doesn't open as an image. */
  decode?: (photo: Blob) => Promise<{ width: number; height: number } | null>;
}

type Whose = "sender" | "receiver";
interface Incoming {
  i: number;
  whose: Whose;
  size: number;
  bytes: number;
  pieces: ArrayBuffer[];
  keep: boolean;
}

/** In the browser: the picture's size (it must really open). */
export async function decodeImage(photo: Blob) {
  try {
    const bitmap = await createImageBitmap(photo);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

export class PhotoExchange {
  private state: ExchangeState = { taken: 0, counting: 0, mine: new Map(), theirs: new Map() };
  private ch: PhotoChannelLike | null = null;
  /** What the partner holds, as they said on this channel (nothing is sent before they've said). */
  private partner: { mine: Set<number>; theirs: Set<number> } | null = null;
  /** Sent (or queued) on this channel: `${i}:${whose}`. */
  private sent = new Set<string>();
  /** Being sent right now, or waiting to be (not to be sent again meanwhile). */
  private inFlight = new Set<string>();
  /** Times each photo was sent on this channel (a photo your partner dropped is sent once more). */
  private tries = new Map<string, number>();
  /**
   * #48 P8: times your partner confirmed each photo arrived (their "have" says they've finished with it), in all
   * across reconnects this round: at most 2. A send that dropped before that doesn't count, so flaky Wi-Fi still
   * delivers it; and at most `MAX_TRIES` sends per photo in all, so a partner who never confirms can't loop you.
   */
  private fullSends = new Map<string, number>();
  private allTries = new Map<string, number>();
  /** Sends on this channel already counted as confirmed. */
  private confirmed = new Set<string>();
  /** Copies that started arriving per photo, in all this round: at most `MAX_TRIES` (review: cut off and resent). */
  private started = new Map<string, number>();
  /** Photos fully sent on this channel, in order (`key` → its number), and how many: to tell a drop. */
  private sentAs = new Map<string, number>();
  private sentCount = 0;
  /** Photos from the partner finished with here, on this channel (kept or dropped). */
  private seen = 0;
  /** "have" messages from the partner on this channel (a real one sends a few dozen at most). */
  private haves = 0;
  /** Photos are opened one at a time. */
  private opening: Promise<void> = Promise.resolve();
  private queue: Array<{ i: number; whose: Whose; photo: Blob }> = [];
  private sending = false;
  private incoming: Incoming | null = null;
  /** Photos received in this tab (kept until the page saves them into the state). */
  private got = { mine: new Map<number, Blob>(), theirs: new Map<number, Blob>() };
  /** Copies that arrived whole per photo, in all (across reconnects): at most 2 (#48 P8: cut-off ones don't count). */
  private arrivals = new Map<string, number>();
  private destroyed = false;

  constructor(private readonly opts: ExchangeOptions) {}

  /** What this browser holds now (after each photo, a new booth state, a load). */
  update(state: ExchangeState) {
    if (this.destroyed) return;
    // Photos the room dropped (a Stop right after them) will be taken again under the same numbers: forget them.
    if (state.counting < this.state.counting) this.forgetFrom(state.counting);
    // Someone new in your partner's seat (#25 P9): nothing waiting to be sent goes to them.
    if (state.withhold && !this.state.withhold) {
      for (const q of this.queue) this.inFlight.delete(`${q.i}:${q.whose}`);
      this.queue = [];
    }
    this.state = state;
    // Holding something new (a photo taken, or loaded from this browser): tell the partner, so they don't send it.
    if (this.haveKey() !== this.saidHave) this.sayHave();
    this.pump();
  }

  /** Starting over (a new shoot reuses the photo numbers): forget what was received and sent. */
  reset() {
    this.forgetFrom(0);
    // A photo still arriving is let through and dropped (the partner is honest: it was sent last round).
    if (this.incoming) this.incoming.keep = false;
    // What they said they held was last round's; and the "have" cap is per round (#19 P10).
    this.partner = null;
    this.haves = 0;
    this.opts.onPartnerHas?.(null);
  }

  /** The channel's close handler from before it was attached (the video code's), to run and put back. */
  private channelClose: (() => void) | null = null;

  /** The channel to your partner (a new one after a reconnect), or null. */
  attach(ch: PhotoChannelLike | null) {
    if (this.destroyed || ch === this.ch) return;
    this.detach();
    if (!ch) return;
    this.ch = ch;
    ch.binaryType = "arraybuffer";
    ch.bufferedAmountLowThreshold = LIMITS.photoBufferBytes / 4;
    ch.onmessage = (e) => this.onMessage(ch, e.data);
    // (#42 P15: the video code's own close handler, if any, still runs, and is put back on detach.)
    const before = ch.onclose;
    this.channelClose = before;
    ch.onclose = () => {
      before?.();
      if (this.ch === ch) this.detach();
    };
    this.sayHave();
  }

  /** Leaving: nothing more is sent or accepted (the channel belongs to the call, which closes it). */
  destroy() {
    this.detach();
    this.destroyed = true;
  }

  // --- internals ---

  /** Forgets photos from number `from` on: received, sent, and their copy counts. */
  private forgetFrom(from: number) {
    const later = (key: string) => Number(key.split(":")[0]) >= from;
    for (const m of [this.got.mine, this.got.theirs])
      for (const i of [...m.keys()]) if (i >= from) m.delete(i);
    for (const k of [...this.arrivals.keys()]) if (later(k)) this.arrivals.delete(k);
    for (const k of [...this.sent]) if (later(k)) this.sent.delete(k);
    for (const k of [...this.tries.keys()]) if (later(k)) this.tries.delete(k);
    for (const k of [...this.fullSends.keys()]) if (later(k)) this.fullSends.delete(k);
    for (const k of [...this.allTries.keys()]) if (later(k)) this.allTries.delete(k);
    for (const k of [...this.started.keys()]) if (later(k)) this.started.delete(k);
    for (const k of [...this.sentAs.keys()]) if (later(k)) this.sentAs.delete(k);
    for (const k of [...this.inFlight]) if (later(k)) this.inFlight.delete(k);
    this.queue = this.queue.filter((q) => q.i < from);
  }

  private detach() {
    const ch = this.ch;
    if (ch) {
      ch.onmessage = null;
      ch.onclose = this.channelClose;
      ch.onbufferedamountlow = null;
    }
    this.channelClose = null;
    this.ch = null;
    this.partner = null;
    this.sent.clear();
    this.inFlight.clear();
    this.tries.clear();
    this.sentAs.clear();
    this.confirmed.clear();
    this.sentCount = 0;
    this.seen = 0;
    this.haves = 0;
    this.queue = [];
    this.incoming = null;
    this.opts.onPartnerHas?.(null);
  }

  /** Cuts off a partner who broke the rules (what already arrived is kept). */
  private cutOff(ch: PhotoChannelLike) {
    if (this.ch === ch) this.detach();
    try {
      ch.close();
    } catch {
      // already closed
    }
  }

  private holds(whose: "mine" | "theirs"): Set<number> {
    return new Set([...this.state[whose].keys(), ...this.got[whose].keys()]);
  }

  private saidHave = "";
  private haveKey() {
    return `${[...this.holds("mine")].sort().join()}|${[...this.holds("theirs")].sort().join()}`;
  }

  private sayHave() {
    if (!this.ch) return;
    // (Also after a photo was dropped here: the partner sees it's still missing and sends it once more.)
    this.saidHave = this.haveKey();
    this.sendText({
      t: "have",
      mine: [...this.holds("mine")],
      theirs: [...this.holds("theirs")],
      seen: this.seen,
    });
  }

  private sendText(message: object) {
    const ch = this.ch;
    if (!ch || ch.readyState !== "open") return;
    try {
      ch.send(JSON.stringify(message));
    } catch {
      // closing: the next channel starts over
    }
  }

  /** Queues what the partner is missing, then sends it. */
  private pump() {
    if (!this.ch || !this.partner || this.state.withhold) return;
    const mine = new Map([...this.state.mine, ...this.got.mine]);
    const theirs = new Map([...this.state.theirs, ...this.got.theirs]);
    for (let i = 0; i < this.state.taken; i++) {
      // My half, if they don't have it yet; their own half back, if they've lost it.
      const mineToSend = mine.get(i);
      if (mineToSend && !this.partner.theirs.has(i)) this.enqueue(i, "sender", mineToSend);
      const theirsBack = theirs.get(i);
      if (theirsBack && !this.partner.mine.has(i)) this.enqueue(i, "receiver", theirsBack);
    }
    void this.drain();
  }

  private enqueue(i: number, whose: Whose, photo: Blob) {
    const key = `${i}:${whose}`;
    if (
      this.sent.has(key) ||
      (this.tries.get(key) ?? 0) >= LIMITS.maxPhotoCopies ||
      (this.fullSends.get(key) ?? 0) >= LIMITS.maxPhotoCopies ||
      (this.allTries.get(key) ?? 0) >= MAX_TRIES
    )
      return;
    this.allTries.set(key, (this.allTries.get(key) ?? 0) + 1);
    this.sent.add(key);
    this.inFlight.add(key);
    this.tries.set(key, (this.tries.get(key) ?? 0) + 1);
    this.queue.push({ i, whose, photo });
  }

  private async drain() {
    if (this.sending) return;
    const ch = this.ch;
    if (!ch) return;
    this.sending = true;
    try {
      while (this.ch === ch && this.queue.length > 0 && !this.state.withhold) {
        const item = this.queue[0]!;
        const { i, whose, photo } = item;
        const bytes = await photo.arrayBuffer();
        // (Someone new in your partner's seat since it was queued: #25 P9.)
        if (this.ch !== ch || this.state.withhold) return;
        ch.send(JSON.stringify({ t: "photo", i, whose, size: bytes.byteLength }));
        for (let at = 0; at < bytes.byteLength; at += LIMITS.photoChunkBytes) {
          // Don't overfill the channel: wait for it to drain (big photos would otherwise sit in memory twice).
          while (this.ch === ch && ch.bufferedAmount > LIMITS.photoBufferBytes)
            await this.drained(ch);
          if (this.ch !== ch) return;
          ch.send(bytes.slice(at, at + LIMITS.photoChunkBytes));
        }
        this.queue = this.queue.filter((q) => q !== item);
        this.inFlight.delete(`${i}:${whose}`);
        this.sentAs.set(`${i}:${whose}`, ++this.sentCount);
      }
    } catch {
      // The channel closed mid-photo: a new one sends it again.
    } finally {
      this.sending = false;
      if (this.ch && this.ch !== ch) void this.drain();
    }
  }

  private drained(ch: PhotoChannelLike): Promise<void> {
    return new Promise((resolve) => {
      ch.onbufferedamountlow = () => {
        ch.onbufferedamountlow = null;
        resolve();
      };
      const closed = ch.onclose;
      ch.onclose = () => {
        closed?.();
        resolve();
      };
    });
  }

  /** A real JPEG, no bigger than 1920×1080 as it says and as it opens (it's never opened if it says bigger). */
  private async isPhoto(photo: Blob): Promise<boolean> {
    const fits = (s: { width: number; height: number } | null) =>
      !!s &&
      s.width > 0 &&
      s.height > 0 &&
      s.width <= LIMITS.maxPhotoWidth &&
      s.height <= LIMITS.maxPhotoHeight;
    // (The frame header is near the start: the first 64 KB is plenty.)
    if (!fits(jpegSize(new Uint8Array(await photo.slice(0, 64 * 1024).arrayBuffer()))))
      return false;
    return fits(await (this.opts.decode ?? decodeImage)(photo));
  }

  private onMessage(ch: PhotoChannelLike, data: unknown) {
    if (this.ch !== ch) return;
    if (typeof data === "string") return this.onText(ch, data);
    if (data instanceof ArrayBuffer) return this.onBytes(ch, data);
    this.cutOff(ch); // (nothing else is ever sent)
  }

  private onText(ch: PhotoChannelLike, text: string) {
    const parsed = parsePhotoChannelMessage(text);
    if (!parsed) return;
    if (parsed.t === "have") {
      if (++this.haves > MAX_HAVES) return this.cutOff(ch);
      this.partner = { mine: new Set(parsed.mine), theirs: new Set(parsed.theirs) };
      // Something sent here that they've finished with but still don't have (it didn't open there, or the room had
      // dropped it): once more (at most 2 tries). One they haven't got to yet is still arriving: not again.
      const seen = parsed.seen ?? 0;
      for (const key of [...this.sent]) {
        const [i, whose] = key.split(":");
        const has = whose === "sender" ? this.partner.theirs : this.partner.mine;
        const finished = (this.sentAs.get(key) ?? Infinity) <= seen;
        // (#48 P8: it arrived there: one of the 2.)
        const copy = `${key}#${this.sentAs.get(key)}`;
        if (finished && !this.confirmed.has(copy)) {
          this.confirmed.add(copy);
          this.fullSends.set(key, (this.fullSends.get(key) ?? 0) + 1);
        }
        if (finished && !has.has(Number(i))) this.sent.delete(key);
      }
      this.opts.onPartnerHas?.(this.partner);
      this.pump();
      return;
    }
    const { i, whose, size } = parsed;
    const key = `${i}:${whose}`;
    // Cut off: a new photo while one is still arriving, one over the cap, a number no shoot has, a third copy.
    if (
      this.incoming ||
      size > LIMITS.maxPhotoBytes ||
      i < 0 ||
      i >= MAX_PHOTOS ||
      (this.arrivals.get(key) ?? 0) >= LIMITS.maxPhotoCopies ||
      (this.started.get(key) ?? 0) >= MAX_TRIES
    ) {
      return this.cutOff(ch);
    }
    this.started.set(key, (this.started.get(key) ?? 0) + 1);
    const keep =
      // Nothing from someone new in your partner's seat this round (#25 P9).
      !this.state.withhold &&
      i < this.state.counting &&
      // Your own half only for a photo that counts for good, and only if you've lost it: a partner can't
      // replace your photo (not even while your camera's photo is still landing). #48 P9: and theirs only if you
      // don't have it yet (a second copy can't swap the one on your card).
      (whose === "sender"
        ? !this.holds("theirs").has(i)
        : i < this.state.taken && !this.holds("mine").has(i));
    this.incoming = { i, whose, size, bytes: 0, pieces: [], keep };
  }

  private onBytes(ch: PhotoChannelLike, piece: ArrayBuffer) {
    const incoming = this.incoming;
    if (!incoming) return this.cutOff(ch);
    incoming.bytes += piece.byteLength;
    if (incoming.bytes > incoming.size) return this.cutOff(ch);
    if (incoming.keep) incoming.pieces.push(piece);
    if (incoming.bytes < incoming.size) return;
    this.incoming = null;
    // (#48 P8: counted once it's whole; a copy cut off halfway isn't one of the 2.)
    const key = `${incoming.i}:${incoming.whose}`;
    this.arrivals.set(key, (this.arrivals.get(key) ?? 0) + 1);
    // In order, one at a time; then say what we hold (and that we've finished with this one).
    this.opening = this.opening.then(async () => {
      if (incoming.keep && !this.state.withhold) await this.accept(ch, incoming);
      if (this.ch !== ch) return;
      this.seen++;
      this.sayHave();
    });
  }

  private async accept(ch: PhotoChannelLike, { i, whose, pieces }: Incoming) {
    const photo = new Blob(pieces, { type: "image/jpeg" });
    if (!(await this.isPhoto(photo)) || this.destroyed) return;
    // (Checked again: your own photo may have been saved while this one was being opened.)
    if (whose === "receiver" && this.holds("mine").has(i)) return;
    if (whose === "sender" && this.holds("theirs").has(i)) return; // (#48 P9)
    if (i >= this.state.counting) return; // (the room dropped it meanwhile)
    // Theirs ("sender" from their side) is your partner's half; "receiver" is your own, sent back.
    if (whose === "sender") this.got.theirs.set(i, photo);
    else this.got.mine.set(i, photo);
    this.opts.onPhoto(i, whose === "sender" ? "partner" : "you", photo);
  }
}

/** #48 P8: sends (and copies arriving) per photo per round in all, finished or not (2 copies, 2 cut off). */
const MAX_TRIES = 4;

/** "have" messages accepted per channel (a real browser sends one when connecting and after each change). */
const MAX_HAVES = 100;

/**
 * A JPEG's size as its own header says (its frame header, "SOF"), without opening it; null if it isn't a JPEG or
 * has no frame header before its picture data.
 */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 3 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at++; // (padding)
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // the end, or the picture data: no frame header
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC), which aren't frame headers.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (at + 8 >= bytes.length) return null;
      return {
        height: (bytes[at + 5]! << 8) | bytes[at + 6]!,
        width: (bytes[at + 7]! << 8) | bytes[at + 8]!,
      };
    }
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}
