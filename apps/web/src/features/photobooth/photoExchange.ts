import { LIMITS, parsePhotoChannelMessage } from "@magnolia/shared";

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
 * Everything that arrives is checked (P4): only photos the room counts, at most 2 MB and 1920×1080, real JPEGs,
 * at most 2 copies of each. A partner who sends more than they said, bytes with no header, or a photo over the
 * size cap gets the channel closed (what already arrived is kept).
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
  private queue: Array<{ i: number; whose: Whose; photo: Blob }> = [];
  private sending = false;
  private incoming: Incoming | null = null;
  /** Photos received in this tab (kept until the page saves them into the state). */
  private got = { mine: new Map<number, Blob>(), theirs: new Map<number, Blob>() };
  /** Copies accepted per photo, in all (across reconnects). */
  private copies = new Map<string, number>();
  private destroyed = false;

  constructor(private readonly opts: ExchangeOptions) {}

  /** What this browser holds now (after each photo, a new booth state, a load). */
  update(state: ExchangeState) {
    if (this.destroyed) return;
    this.state = state;
    // Holding something new (a photo taken, or loaded from this browser): tell the partner, so they don't send it.
    if (this.haveKey() !== this.saidHave) this.sayHave();
    this.pump();
  }

  /** Starting over (a new shoot reuses the photo numbers): forget what was received and sent. */
  reset() {
    this.got = { mine: new Map(), theirs: new Map() };
    this.copies.clear();
    this.sent.clear();
    this.queue = [];
    this.incoming = null;
  }

  /** The channel to your partner (a new one after a reconnect), or null. */
  attach(ch: PhotoChannelLike | null) {
    if (this.destroyed || ch === this.ch) return;
    this.detach();
    if (!ch) return;
    this.ch = ch;
    ch.binaryType = "arraybuffer";
    ch.bufferedAmountLowThreshold = LIMITS.photoBufferBytes / 4;
    ch.onmessage = (e) => this.onMessage(ch, e.data);
    ch.onclose = () => {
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

  private detach() {
    const ch = this.ch;
    if (ch) {
      ch.onmessage = null;
      ch.onclose = null;
      ch.onbufferedamountlow = null;
    }
    this.ch = null;
    this.partner = null;
    this.sent.clear();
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
    this.saidHave = this.haveKey();
    this.sendText({ t: "have", mine: [...this.holds("mine")], theirs: [...this.holds("theirs")] });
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
    if (!this.ch || !this.partner) return;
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
    if (this.sent.has(key)) return;
    this.sent.add(key);
    this.queue.push({ i, whose, photo });
  }

  private async drain() {
    if (this.sending) return;
    const ch = this.ch;
    if (!ch) return;
    this.sending = true;
    try {
      while (this.ch === ch && this.queue.length > 0) {
        const { i, whose, photo } = this.queue.shift()!;
        const bytes = await photo.arrayBuffer();
        if (this.ch !== ch) return;
        ch.send(JSON.stringify({ t: "photo", i, whose, size: bytes.byteLength }));
        for (let at = 0; at < bytes.byteLength; at += LIMITS.photoChunkBytes) {
          // Don't overfill the channel: wait for it to drain (big photos would otherwise sit in memory twice).
          while (this.ch === ch && ch.bufferedAmount > LIMITS.photoBufferBytes)
            await this.drained(ch);
          if (this.ch !== ch) return;
          ch.send(bytes.slice(at, at + LIMITS.photoChunkBytes));
        }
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
      this.partner = { mine: new Set(parsed.mine), theirs: new Set(parsed.theirs) };
      this.opts.onPartnerHas?.(this.partner);
      this.pump();
      return;
    }
    // A new photo while one is still arriving, or one over the cap: cut off.
    if (this.incoming || parsed.size > LIMITS.maxPhotoBytes) return this.cutOff(ch);
    const { i, whose, size } = parsed;
    const key = `${i}:${whose}`;
    const keep =
      i >= 0 &&
      i < this.state.counting &&
      (this.copies.get(key) ?? 0) < LIMITS.maxPhotoCopies &&
      // Your own half only if you've lost it: a partner can't replace your photo.
      (whose === "sender" || !this.holds("mine").has(i));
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
    if (incoming.keep) void this.accept(ch, incoming);
  }

  private async accept(ch: PhotoChannelLike, { i, whose, pieces }: Incoming) {
    const photo = new Blob(pieces, { type: "image/jpeg" });
    if (!(await isJpeg(photo))) return;
    const size = await (this.opts.decode ?? decodeImage)(photo);
    if (
      !size ||
      size.width > LIMITS.maxPhotoWidth ||
      size.height > LIMITS.maxPhotoHeight ||
      this.destroyed
    ) {
      return;
    }
    const key = `${i}:${whose}`;
    const copies = this.copies.get(key) ?? 0;
    if (copies >= LIMITS.maxPhotoCopies) return;
    this.copies.set(key, copies + 1);
    // Theirs ("sender" from their side) is your partner's half; "receiver" is your own, sent back.
    if (whose === "sender") this.got.theirs.set(i, photo);
    else this.got.mine.set(i, photo);
    this.opts.onPhoto(i, whose === "sender" ? "partner" : "you", photo);
    if (this.ch === ch) this.sayHave();
  }
}

/** A JPEG starts with FF D8 FF. */
async function isJpeg(photo: Blob): Promise<boolean> {
  const head = new Uint8Array(await photo.slice(0, 3).arrayBuffer());
  return head.length === 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
}
