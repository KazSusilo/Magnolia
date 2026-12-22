import {
  DOODLE_H,
  DOODLE_W,
  DoodleLedger,
  DoodleMeter,
  HexColourSchema,
  LIMITS,
  POINT_SCALE,
  SIZE_MAX,
  SIZE_MIN,
  decodePoints,
  encodeDoodleMessage,
  encodePoints,
  parseDoodleMessage,
  roundDoodlePoint,
  type DoodleAction,
  type DoodleMessage,
  type DoodleMeterKind,
  type Entry,
  type Paper,
  type Pt,
  type Role,
} from "@magnolia/shared";
import type { RoomConnection } from "@/features/rooms/connection";
import { getSeatKey } from "@/features/rooms/storage";
import { DoodleCopies } from "./copy";
import { DoodleConnection, type DoodleConnectionLike, type DoodleRoom } from "./doodleConnection";
import type { DoodleSyncLike, DoodleView, Ink, LiveStroke, PartnerPointer } from "./types";

/**
 * Keeps the two browsers' pages together (#80 P6, P7, P8, P10, P12): the numbered list (`DoodleLedger`), the
 * channel's limits both ways (`DoodleMeter`), your stroke streaming while you draw, your pointer, the catch-up after
 * a reload or a drop (the missed actions, or one picture of the whole page sent in chunks), and the device copy.
 *
 * One sync per page: the screen makes a new one when the room's page number changes.
 */

export type SyncRoom = DoodleRoom & Pick<RoomConnection, "code">;

export interface DoodleSyncDeps {
  /** Doodle's own direct connection (made from the room by default). */
  connection: DoodleConnectionLike;
  copies: DoodleCopies;
  /** The clock (ms): the pointer's `movedAt`, the limits' windows. */
  now: () => number;
  /** Where my own ids start (random by default). */
  firstId: number;
  /** Whether this browser still holds a seat key for that room (no key: the room is over for us). */
  hasSeatKey: (code: string) => boolean;
}

/** A picture's first bytes: the PNG signature, then the IHDR chunk (length 13) with the width and height. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = [0x49, 0x48, 0x44, 0x52];
/** Live batches go at most this often (20 a second). */
const LIVE_GAP_MS = 1000 / LIMITS.doodleLiveMessagesPerSecond;
const POINTER_GAP_MS = 1000 / LIMITS.doodlePointerPerSecond;
/**
 * Each connection opens with a catch-up that goes at once, not 20 a second: my kept tail (200) and my waiting actions
 * (300) out; in, the partner's tail and waiting actions, and the host's numbers for my own waiting ones (300).
 */
const CATCH_UP_OUT = LIMITS.doodleKeptActions + LIMITS.doodleWaitingActions;
const CATCH_UP_IN = LIMITS.doodleKeptActions + 2 * LIMITS.doodleWaitingActions;
/** A partner draws one stroke at a time; a second (a quick new one) may overlap for a moment. */
const PARTNER_LIVE_MAX = 2;
const MAX_ID = 2 ** 31 - 1;
const UNITS_X = DOODLE_W * POINT_SCALE;
const UNITS_Y = DOODLE_H * POINT_SCALE;

type Out = { m: DoodleMessage } | { page: { seq: number; paper: Paper; entries: Entry[] } };

interface MyStroke {
  id: number;
  tool: Ink;
  colour: string;
  size: number;
  pts: Pt[];
  /** How many of its points have gone (on this connection). */
  sent: number;
}

interface IncomingPage {
  seq: number;
  paper: Paper;
  size: number;
  got: number;
  parts: Uint8Array[];
  /** False: read past its bytes, but don't use it (over the limit, or not one I'm waiting for). */
  use: boolean;
}

export class DoodleSync implements DoodleSyncLike {
  readonly role: Role;
  readonly page: number;
  readonly code: string;
  private readonly partner: Role;
  private readonly deps: DoodleSyncDeps;
  private readonly ledger: DoodleLedger;
  private readonly meter: DoodleMeter;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: Array<() => void> = [];
  private view: DoodleView;
  private destroyed = false;

  private base: Blob | null = null;
  private baseKey = 0;
  /** After I sent a whole page: what's in it, drawn until the engine says it merged it (both start again from it). */
  private prefix: Entry[] = [];
  private makePicture: ((entries: readonly Entry[]) => Promise<Blob>) | null = null;
  /** My next id (the ledger's, followed here so a live stroke has its finished action's id). */
  private nextId: number;

  // The connection.
  private restored = false;
  private early: unknown[] = [];
  private ch: RTCDataChannel | null = null;
  private heard = false;
  private cutOff = false;
  private freeIn = 0;
  private freeOut = 0;
  private outbox: Out[] = [];
  private draining = false;
  private wakers = new Set<() => void>();
  private incoming: IncomingPage | null = null;

  // My stroke and pointer.
  private stroke: MyStroke | null = null;
  private liveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastLiveAt = -Infinity;
  private pointsSent: Array<{ at: number; n: number }> = [];
  private ptWanted: { x: number; y: number; colour: string; tool: Ink } | null = null;
  private ptSentKey = "away";
  private ptTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPtAt = -Infinity;

  // My partner's.
  private partnerLive = new Map<number, LiveStroke>();
  private partnerPointer: PartnerPointer | null = null;

  // The device copy.
  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCopyAt = -Infinity;
  private savedSeq = 0;
  private copyCleared = false;

  constructor(room: SyncRoom, deps: Partial<DoodleSyncDeps> = {}) {
    const s = room.getState();
    if (s.phase !== "in-room" || !s.booth.doodle) throw new Error("DoodleSync: not in Doodle");
    this.role = s.you.role;
    this.partner = this.role === "host" ? "guest" : "host";
    this.page = s.booth.doodle.page;
    this.code = room.code;
    const firstId = deps.firstId ?? 1 + Math.floor(Math.random() * 2 ** 30);
    this.deps = {
      connection: deps.connection ?? new DoodleConnection(room),
      copies: deps.copies ?? new DoodleCopies(),
      now: deps.now ?? (() => Date.now()),
      firstId,
      hasSeatKey: deps.hasSeatKey ?? ((code) => getSeatKey(code) !== null),
    };
    this.nextId = firstId;
    this.ledger = new DoodleLedger({ role: this.role, page: this.page, firstId });
    this.meter = new DoodleMeter({ now: this.deps.now });
    this.view = this.makeView();
    this.unsubscribe.push(
      room.subscribe(() => this.onRoom(room)),
      this.deps.connection.subscribe(() => this.onConnection()),
    );
    this.onConnection();
    void this.restore();
  }

  // --- DoodleSyncLike ---

  getView = (): DoodleView => this.view;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  startStroke(tool: Ink, colour: string, size: number, at: Pt) {
    if (this.destroyed || this.ledger.waiting() >= LIMITS.doodleWaitingActions) return;
    // Only what my partner's browser would take (P7): anything else would leave our pages different.
    const width = Math.round(size);
    if (!HexColourSchema.safeParse(colour).success || !(width >= SIZE_MIN && width <= SIZE_MAX))
      return;
    if (this.stroke) this.finishStroke();
    this.begin(tool, colour, width, roundDoodlePoint(at));
    this.emit();
  }

  addPoint(at: Pt) {
    const s = this.stroke;
    if (!s) return;
    const p = roundDoodlePoint(at);
    if (s.pts.length >= LIMITS.doodleMaxStrokePoints) {
      // A stroke is at most 5,000 points: this one is finished, and a new one carries on from its last point.
      const last = s.pts[s.pts.length - 1]!;
      this.finishStroke();
      if (!this.begin(s.tool, s.colour, s.size, last)) return this.emit();
    }
    this.stroke!.pts.push(p);
    this.scheduleLive();
    this.emit();
  }

  endStroke() {
    if (!this.stroke) return;
    this.finishStroke();
    this.schedulePointer();
    this.emit();
  }

  dropStroke() {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    this.clearLiveTimer();
    if (s.sent > 0) this.out({ t: "drop", p: this.page, id: s.id });
    this.emit();
  }

  pointer(at: Pt | null, colour: string, tool: Ink) {
    if (at === null) this.ptWanted = null;
    else {
      const [x, y] = roundDoodlePoint(at);
      this.ptWanted = { x: Math.round(x * UNITS_X), y: Math.round(y * UNITS_Y), colour, tool };
    }
    this.schedulePointer();
  }

  undo() {
    // (Not halfway through a line.)
    if (this.stroke || !this.ledger.canUndo()) return;
    this.takeId();
    this.out(...this.ledger.undo());
    this.changed();
  }

  redo() {
    if (this.stroke || !this.ledger.canRedo()) return;
    this.takeId();
    this.out(...this.ledger.redo());
    this.changed();
  }

  retry() {
    this.deps.connection.retry();
  }

  drawWithThem() {
    this.deps.connection.drawWithThem();
  }

  setPagePicture(make: (entries: readonly Entry[]) => Promise<Blob>) {
    this.makePicture = make;
    this.scheduleCopy();
  }

  flattened(upTo: number) {
    const before = this.view.entries.length;
    this.ledger.flattened(upTo);
    this.prefix = this.prefix.filter((e) => e.seq! > upTo);
    const v = this.makeView();
    if (v.entries.length !== before) this.emit();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.detach();
    this.clearLiveTimer();
    if (this.ptTimer) clearTimeout(this.ptTimer);
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.unsubscribe.forEach((fn) => fn());
    this.unsubscribe.length = 0;
    this.deps.connection.destroy();
    this.listeners.clear();
  }

  // --- The page ---

  /** The device copy, if this room, seat and page has one: a whole-page starting point (P10). */
  private async restore() {
    const c = await this.deps.copies.load(this.code, this.role, this.page);
    if (this.destroyed) return;
    if (c) {
      this.ledger.loadPage(c.seq, c.paper);
      this.setBase(c.png);
      this.savedSeq = c.seq;
    }
    this.restored = true;
    this.emit();
    if (this.ch) {
      this.sayHello();
      const early = this.early;
      this.early = [];
      for (const d of early) this.onData(d);
    }
  }

  private setBase(png: Blob) {
    this.base = png;
    this.baseKey++;
    this.prefix = [];
  }

  private changed() {
    this.emit();
    this.scheduleCopy();
  }

  /** The numbered page, at most once a second after a change (the engine makes the picture). */
  private scheduleCopy() {
    if (this.copyTimer || !this.makePicture || this.copyCleared || this.destroyed) return;
    if (this.ledger.lastSeq() === this.savedSeq) return;
    const wait = Math.max(0, this.lastCopyAt + LIMITS.doodleCopyWriteGapMs - this.deps.now());
    this.copyTimer = setTimeout(() => {
      this.copyTimer = null;
      void this.writeCopy();
    }, wait);
  }

  private async writeCopy() {
    const make = this.makePicture;
    const seq = this.ledger.lastSeq();
    if (!make || seq === this.savedSeq) return;
    const paper = this.ledger.paper();
    this.lastCopyAt = this.deps.now();
    let png: Blob;
    try {
      png = await make(this.numberedEntries());
    } catch {
      return;
    }
    if (this.destroyed || this.copyCleared) return;
    this.lastCopyAt = this.deps.now();
    this.savedSeq = seq;
    this.deps.copies.save({
      code: this.code,
      seat: this.role,
      page: this.page,
      seq,
      paper,
      png,
      at: this.deps.now(),
    });
    this.scheduleCopy(); // (anything that changed meanwhile)
  }

  private clearCopy() {
    if (this.copyCleared) return;
    this.copyCleared = true;
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = null;
    void this.deps.copies.clear(this.code, this.role);
  }

  /** What's in a whole-page picture: the numbered page at `lastSeq()` (never my waiting strokes). */
  private numberedEntries(): Entry[] {
    return [...this.prefix, ...this.ledger.committed()];
  }

  private onRoom(room: SyncRoom) {
    const s = room.getState();
    // Leave, or the room ended (our seat key's gone with it): the copy goes. A dropped connection keeps it.
    if (s.phase === "ended" && (s.reason === "left" || !this.deps.hasSeatKey(this.code)))
      this.clearCopy();
    // The room moved on from this page (the lobby, a new page): it can never come back.
    if (s.phase === "in-room" && s.booth.doodle?.page !== this.page) this.clearCopy();
  }

  // --- The connection ---

  private onConnection() {
    const ch = this.deps.connection.getState().channel;
    if (ch !== this.ch) {
      this.detach();
      if (ch && !this.destroyed) this.attach(ch);
    }
    this.emit();
  }

  private attach(ch: RTCDataChannel) {
    this.ch = ch;
    ch.binaryType = "arraybuffer";
    ch.bufferedAmountLowThreshold = LIMITS.doodleBufferBytes / 2;
    ch.onmessage = (e: MessageEvent) => {
      if (this.ch === ch) this.onData(e.data);
    };
    this.meter.opened();
    this.cutOff = false;
    this.heard = false;
    this.freeIn = 0;
    this.freeOut = 0;
    this.ptSentKey = "away";
    if (this.stroke) this.stroke.sent = 0;
    if (this.restored) this.sayHello();
  }

  private detach() {
    const ch = this.ch;
    if (!ch) return;
    ch.onmessage = null;
    ch.onbufferedamountlow = null;
    this.ch = null;
    this.ledger.connected(false);
    this.outbox = [];
    this.incoming = null;
    this.early = [];
    this.heard = false;
    this.partnerLive.clear();
    this.partnerPointer = null;
    this.wake();
  }

  private sayHello() {
    this.out(...this.ledger.connected(true));
  }

  /** May I send live things now (the channel's open and my partner has said hello)? */
  private canTalk(): boolean {
    return this.ch !== null && this.heard;
  }

  // --- What arrives ---

  private onData(data: unknown) {
    if (!this.restored) {
      this.early.push(data);
      return;
    }
    if (this.cutOff) return;
    if (this.incoming) {
      if (data instanceof ArrayBuffer) return this.pageBytes(new Uint8Array(data));
      // Something else in the middle of a page's bytes: that page is broken.
      this.incoming = null;
      if (this.count("live") === "cut") return;
    }
    if (typeof data !== "string") return void this.count("live");
    const m = parseDoodleMessage(data);
    if (!m) return void this.count("live");
    this.onMessage(m);
  }

  private onMessage(m: DoodleMessage) {
    switch (m.t) {
      case "hello": {
        if (this.heard || m.p !== this.page) return void this.count("live");
        this.heard = true;
        const r = this.ledger.onHello(m);
        if (r.sendPage) {
          // The whole page, made from the numbered list now; then both of us start again from it (D5).
          const page = {
            seq: this.ledger.lastSeq(),
            paper: this.ledger.paper(),
            entries: this.numberedEntries(),
          };
          this.ledger.loadPage(page.seq, page.paper); // (what it would send again is in `r.send` already)
          this.prefix = page.entries;
          this.outbox.push({ page });
          void this.drain();
        }
        this.out(...r.send);
        this.scheduleLive();
        this.schedulePointer();
        return this.changed();
      }
      case "live": {
        const pts = decodePoints(m.pts) ?? [];
        if (this.count("live") !== "ok" || this.count("points", pts.length) !== "ok") return;
        if (m.p !== this.page) return;
        const had = this.partnerLive.get(m.id);
        const kept = had ? had.pts.slice(0, Math.min(m.from, had.pts.length)) : [];
        const all = [...kept, ...pts].slice(0, LIMITS.doodleMaxStrokePoints);
        this.partnerLive.delete(m.id);
        this.partnerLive.set(m.id, {
          id: m.id,
          by: this.partner,
          tool: m.tool,
          colour: m.colour,
          size: m.size,
          pts: all,
        });
        while (this.partnerLive.size > PARTNER_LIVE_MAX)
          this.partnerLive.delete(this.partnerLive.keys().next().value!);
        // Their pen is where their line is.
        const [x, y] = all[all.length - 1]!;
        this.partnerPointer = { x, y, colour: m.colour, tool: m.tool, movedAt: this.deps.now() };
        return this.emit();
      }
      case "drop":
        if (this.count("live") !== "ok" || m.p !== this.page) return;
        this.partnerLive.delete(m.id);
        return this.emit();
      case "pt":
        if (this.count("live") !== "ok" || m.p !== this.page) return;
        this.partnerPointer =
          "away" in m
            ? null
            : {
                x: m.x / UNITS_X,
                y: m.y / UNITS_Y,
                colour: m.colour,
                tool: m.tool,
                movedAt: this.deps.now(),
              };
        return this.emit();
      case "act": {
        // (The catch-up's first burst is free; after it, at most 20 a second. Over is still applied: it's the page.)
        if (this.freeIn < CATCH_UP_IN) this.freeIn++;
        else if (this.count("action") === "cut") return;
        if (m.by === this.partner && m.p === this.page) this.partnerLive.delete(m.id);
        const r = this.ledger.receive(m);
        this.out(...r.send);
        return r.changed ? this.changed() : this.emit();
      }
      case "num": {
        // (Numbers for my own actions come no faster than I make them; ones that change nothing are counted.)
        const r = this.ledger.receive(m);
        if (!r.changed) {
          if (this.freeIn < CATCH_UP_IN) this.freeIn++;
          else if (this.count("live") === "cut") return;
        }
        this.out(...r.send);
        if (r.changed) this.changed();
        return;
      }
      case "page": {
        const verdict = this.count("catchUp");
        if (verdict === "cut") return;
        this.incoming = {
          seq: m.seq,
          paper: m.paper,
          size: m.size,
          got: 0,
          parts: [],
          use: verdict === "ok" && m.p === this.page && this.ledger.wantsPage(m.seq),
        };
        return;
      }
    }
  }

  private pageBytes(bytes: Uint8Array) {
    const inc = this.incoming!;
    if (inc.got + bytes.byteLength > inc.size) {
      // More than it said: refused.
      this.incoming = null;
      return void this.count("live");
    }
    if (inc.use) inc.parts.push(bytes);
    inc.got += bytes.byteLength;
    if (inc.got < inc.size) return;
    this.incoming = null;
    if (!inc.use) return;
    const all = new Uint8Array(inc.size);
    let at = 0;
    for (const p of inc.parts) {
      all.set(p, at);
      at += p.byteLength;
    }
    if (!isPagePng(all) || !this.ledger.wantsPage(inc.seq)) return void this.count("live");
    const sends = this.ledger.loadPage(inc.seq, inc.paper);
    const png = new Blob([all], { type: "image/png" });
    this.setBase(png);
    this.out(...sends);
    this.emit();
    // The copy on this device is that page now.
    if (!this.copyCleared) {
      this.savedSeq = inc.seq;
      this.lastCopyAt = this.deps.now();
      this.deps.copies.save({
        code: this.code,
        seat: this.role,
        page: this.page,
        seq: inc.seq,
        paper: inc.paper,
        png,
        at: this.deps.now(),
      });
    }
  }

  /** Counts what arrived from my partner; past twice a limit, stop listening for the rest of this connection. */
  private count(kind: DoodleMeterKind, n = 1): "ok" | "over" | "cut" {
    const r = this.meter.arrived(kind, n);
    if (r === "cut" && !this.cutOff) {
      this.cutOff = true;
      this.incoming = null;
      this.partnerLive.clear();
      this.partnerPointer = null;
      this.emit();
    }
    return r;
  }

  // --- What goes out ---

  private out(...ms: DoodleMessage[]) {
    if (!this.ch || !ms.length) return;
    for (const m of ms) this.outbox.push({ m });
    void this.drain();
  }

  /** Sends in order: the actions at most 20 a second (after the catch-up's burst), a whole page in chunks. */
  private async drain() {
    if (this.draining) return;
    const ch = this.ch;
    if (!ch) return;
    this.draining = true;
    try {
      while (this.ch === ch && this.outbox.length) {
        const item = this.outbox[0]!;
        if ("page" in item) {
          this.outbox.shift();
          await this.sendPage(ch, item.page);
          continue;
        }
        if (item.m.t === "act" && !this.actionAllowed()) {
          await this.sleep(LIVE_GAP_MS);
          continue;
        }
        this.outbox.shift();
        ch.send(encodeDoodleMessage(item.m));
      }
    } catch {
      // The channel closed: the next one starts with hellos and sends what's missing.
    } finally {
      this.draining = false;
      if (this.ch && this.ch !== ch && this.outbox.length) void this.drain();
    }
  }

  private actionAllowed(): boolean {
    if (this.freeOut < CATCH_UP_OUT) {
      this.freeOut++;
      return true;
    }
    return this.meter.canSend("action");
  }

  /** A whole page: the `page` message, then exactly its bytes in 16 KiB chunks, never more than 1 MiB waiting. */
  private async sendPage(
    ch: RTCDataChannel,
    page: { seq: number; paper: Paper; entries: Entry[] },
  ) {
    const make = this.makePicture;
    if (!make || !this.meter.canSend("catchUp")) return;
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await (await make(page.entries)).arrayBuffer());
    } catch {
      return;
    }
    if (this.ch !== ch || bytes.byteLength < 1 || bytes.byteLength > LIMITS.doodleCatchUpBytes)
      return;
    ch.send(
      encodeDoodleMessage({
        t: "page",
        p: this.page,
        seq: page.seq,
        size: bytes.byteLength,
        paper: page.paper,
      }),
    );
    for (let at = 0; at < bytes.byteLength; at += LIMITS.doodleChunkBytes) {
      const chunk = bytes.slice(at, at + LIMITS.doodleChunkBytes);
      while (this.ch === ch && ch.bufferedAmount + chunk.byteLength > LIMITS.doodleBufferBytes)
        await this.drained(ch);
      if (this.ch !== ch) return;
      ch.send(chunk.buffer);
    }
  }

  /** Until the channel's buffer has room (or it closes; checked again every little while, in case). */
  private drained(ch: RTCDataChannel): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(t);
        this.wakers.delete(done);
        if (ch.onbufferedamountlow === done) ch.onbufferedamountlow = null;
        resolve();
      };
      const t = setTimeout(done, 50);
      this.wakers.add(done);
      ch.onbufferedamountlow = done;
    });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(t);
        this.wakers.delete(done);
        resolve();
      };
      const t = setTimeout(done, ms);
      this.wakers.add(done);
    });
  }

  private wake() {
    for (const w of [...this.wakers]) w();
  }

  // --- My stroke ---

  /** A new live stroke with my next id (false when 300 are waiting). */
  private begin(tool: Ink, colour: string, size: number, at: Pt): boolean {
    if (this.ledger.waiting() >= LIMITS.doodleWaitingActions) return false;
    this.stroke = { id: this.nextId, tool, colour, size, pts: [at], sent: 0 };
    this.scheduleLive();
    return true;
  }

  /** The stroke becomes an action (P6): numbered by a caught-up host at once, else waiting for its number. */
  private finishStroke() {
    const s = this.stroke!;
    this.stroke = null;
    this.clearLiveTimer();
    const action: DoodleAction = {
      k: "stroke",
      tool: s.tool,
      colour: s.colour,
      size: s.size,
      pts: encodePoints(s.pts),
    };
    const r = this.ledger.local(action);
    if (!r) {
      if (s.sent > 0) this.out({ t: "drop", p: this.page, id: s.id });
      return;
    }
    this.nextId = r.id >= MAX_ID ? 1 : r.id + 1;
    // (Its live copy has the same id, so it's replaced on my partner's screen; if not, it goes.)
    if (r.id !== s.id && s.sent > 0) this.out({ t: "drop", p: this.page, id: s.id });
    this.out(...r.send);
    this.scheduleCopy();
  }

  /** The ledger used my next id (an undo or redo). */
  private takeId() {
    this.nextId = this.nextId >= MAX_ID ? 1 : this.nextId + 1;
  }

  private clearLiveTimer() {
    if (this.liveTimer) clearTimeout(this.liveTimer);
    this.liveTimer = null;
  }

  private scheduleLive() {
    if (this.liveTimer || !this.stroke || !this.canTalk()) return;
    const wait = Math.max(0, this.lastLiveAt + LIVE_GAP_MS - this.deps.now());
    this.liveTimer = setTimeout(() => this.flushLive(), wait);
  }

  /** The next batch of my stroke's points: at most 20 batches and 120 points a second. */
  private flushLive() {
    this.liveTimer = null;
    const s = this.stroke;
    if (!s || !this.canTalk()) return;
    const unsent = s.pts.length - s.sent;
    if (unsent <= 0) return;
    const now = this.deps.now();
    this.pointsSent = this.pointsSent.filter((p) => now - p.at < 1000);
    const used = this.pointsSent.reduce((sum, p) => sum + p.n, 0);
    const n = Math.min(unsent, LIMITS.doodleLivePointsPerSecond - used);
    if (n <= 0 || !this.meter.canSend("live")) {
      this.liveTimer = setTimeout(() => this.flushLive(), LIVE_GAP_MS);
      return;
    }
    this.meter.canSend("points", n);
    this.pointsSent.push({ at: now, n });
    this.lastLiveAt = now;
    this.out({
      t: "live",
      p: this.page,
      id: s.id,
      tool: s.tool,
      colour: s.colour,
      size: s.size,
      pts: encodePoints(s.pts.slice(s.sent, s.sent + n)),
      from: s.sent,
    });
    s.sent += n;
    if (s.sent < s.pts.length) this.scheduleLive();
  }

  // --- My pointer ---

  private schedulePointer() {
    if (this.ptTimer || !this.canTalk()) return;
    const wait = Math.max(0, this.lastPtAt + POINTER_GAP_MS - this.deps.now());
    this.ptTimer = setTimeout(() => this.flushPointer(), wait);
  }

  /** Where my pointer is, at most 20 a second, only when it moved (not while drawing: the line shows where). */
  private flushPointer() {
    this.ptTimer = null;
    if (!this.canTalk()) return;
    const w = this.ptWanted;
    if (w && this.stroke) return;
    const key = w ? `${w.x},${w.y},${w.colour},${w.tool}` : "away";
    if (key === this.ptSentKey) return;
    if (!this.meter.canSend("live")) {
      this.ptTimer = setTimeout(() => this.flushPointer(), POINTER_GAP_MS);
      return;
    }
    this.ptSentKey = key;
    this.lastPtAt = this.deps.now();
    this.out(w ? { t: "pt", p: this.page, ...w } : { t: "pt", p: this.page, away: true });
  }

  // --- The view ---

  private makeView(): DoodleView {
    const mine: LiveStroke[] = this.stroke
      ? [
          {
            id: this.stroke.id,
            by: this.role,
            tool: this.stroke.tool,
            colour: this.stroke.colour,
            size: this.stroke.size,
            pts: [...this.stroke.pts],
          },
        ]
      : [];
    return {
      page: this.page,
      paper: this.ledger.paper(),
      base: this.base,
      baseKey: this.baseKey,
      entries: [...this.prefix, ...this.ledger.visible()],
      flattenUpTo: this.ledger.flattenUpTo(),
      live: [...[...this.partnerLive.values()], ...mine],
      pointer: this.partnerPointer,
      status: this.deps.connection.getState().status,
      cutOff: this.cutOff,
      waitingFull: this.ledger.waiting() >= LIMITS.doodleWaitingActions,
      canUndo: this.ledger.canUndo(),
      canRedo: this.ledger.canRedo(),
    };
  }

  private emit() {
    if (this.destroyed) return;
    this.view = this.makeView();
    this.listeners.forEach((fn) => fn());
  }
}

/** A real PNG by its first bytes, exactly the page's size by its header (P10: checked before it's opened). */
export function isPagePng(b: Uint8Array): boolean {
  if (b.byteLength < 24) return false;
  if (PNG_SIGNATURE.some((v, i) => b[i] !== v)) return false;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (view.getUint32(8) !== 13 || IHDR.some((v, i) => b[12 + i] !== v)) return false;
  return view.getUint32(16) === DOODLE_W && view.getUint32(20) === DOODLE_H;
}
