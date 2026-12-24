import {
  DOODLE_H,
  DOODLE_W,
  DoodleActionSchema,
  DoodleLedger,
  DoodleMeter,
  DoodleRequests,
  HexColourSchema,
  LIMITS,
  PixelBoxSchema,
  POINT_SCALE,
  SIZE_MAX,
  SIZE_MIN,
  decodePoints,
  encodeDoodleMessage,
  encodePoints,
  heavyLength,
  parseDoodleMessage,
  roundDoodlePoint,
  type DoodleAction,
  type DoodleMessage,
  type DoodleMeterKind,
  type Entry,
  type HeavyAction,
  type Paper,
  type Pt,
  type RequestKind,
  type RequestMessage,
  type RequestResult,
  type Role,
  type Wanted,
  samePaper,
} from "@magnolia/shared";
import type { RoomConnection } from "@/features/rooms/connection";
import { getSeatKey } from "@/features/rooms/storage";
import { DoodleCopies } from "./copy";
import { DoodleConnection, type DoodleConnectionLike, type DoodleRoom } from "./doodleConnection";
import type {
  DoodleAgreed,
  DoodleStats,
  DoodleSyncLike,
  DoodleView,
  Ink,
  LiveStroke,
  PartnerPointer,
  RequestStart,
  StrokeClip,
} from "./types";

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
/** Asks leave at least this far apart: 1 a second, and a quarter of a second for the network's unevenness (M1). */
const ASK_GAP_MS = 1250;
const POINTER_GAP_MS = 1000 / LIMITS.doodlePointerPerSecond;
/**
 * Before the device copy has loaded (a moment), what arrives waits, up to an honest catch-up's worth: the hello, a
 * tail (200), the waiting actions and their numbers (300 each), a whole page's chunks and a second of live messages.
 * Anything past that is dropped, and counted against the partner once the copy is in (so a flood is cut off).
 */
const EARLY_MAX_MESSAGES =
  1 +
  LIMITS.doodleKeptActions +
  2 * LIMITS.doodleWaitingActions +
  Math.ceil(LIMITS.doodleCatchUpBytes / LIMITS.doodleChunkBytes) +
  // (#82: the pixels of the tail and the waiting actions, in 16 KiB pieces, one more piece each at most.)
  Math.ceil((LIMITS.doodleKeptBytes + LIMITS.doodleWaitingHeavyBytes) / LIMITS.doodleChunkBytes) +
  LIMITS.doodleKeptActions +
  LIMITS.doodleWaitingActions +
  2 * LIMITS.doodleLiveMessagesPerSecond;
// (#82: the tail's 16 MiB counts its pixels, and the waiting ones' 8 MiB fit in the rest.)
const EARLY_MAX_BYTES = LIMITS.doodleKeptBytes + 2 * LIMITS.doodleCatchUpBytes;
/** A partner draws one stroke at a time; a second (a quick new one) may overlap for a moment. */
const PARTNER_LIVE_MAX = 2;
const MAX_ID = 2 ** 31 - 1;
const UNITS_X = DOODLE_W * POINT_SCALE;
const UNITS_Y = DOODLE_H * POINT_SCALE;

/** `free`: part of my catch-up burst (sent before I'd caught up on this connection). */
type Out =
  { m: DoodleMessage; free?: boolean } | { page: { seq: number; paper: Paper; entries: Entry[] } };

interface MyStroke {
  id: number;
  tool: Ink;
  colour: string;
  size: number;
  pts: Pt[];
  /** How many of its points have gone (on this connection). */
  sent: number;
  /** #82: the selection it's clipped to (checked as it started). */
  clip?: StrokeClip | undefined;
}

/** #82: a pixel action's message, waiting for its bytes (exactly `need` of them, before anything else). */
interface IncomingPixels {
  m: Extract<DoodleMessage, { t: "act" }>;
  need: number;
  got: number;
  parts: Uint8Array[];
}

/**
 * #82, the owner (2026-12-23): what my partner sent, waiting to go on my page because their fills, cuts and moves are
 * over 5 a second. Everything after the first one waits behind it (actions, numbers, a page), so nothing changes order.
 */
type Held =
  | { act: Extract<DoodleMessage, { t: "act" }> }
  | { num: Extract<DoodleMessage, { t: "num" }> }
  | { page: { seq: number; paper: Paper; png: Uint8Array<ArrayBuffer> } }
  /** #83: a request message, in its turn with the rest (so a settlement and what follows it keep their order). */
  | { req: RequestMessage };
/** The pixel-area actions: each one reads an area on my screen (a fill's, a wand's cut or move, a wand-clipped line). */
const readsArea = (a: DoodleAction) =>
  a.k === "fill" || a.k === "cut" || a.k === "move" || (a.k === "stroke" && a.area !== undefined);
const heldBytes = (h: Held) =>
  "act" in h ? heavyLength(h.act.a) : "page" in h ? h.page.png.byteLength : 0;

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
  /** #83 P21: the Clear and Paper requests (the host referees; the guest checks it agreed). */
  private readonly requests: DoodleRequests;
  /** #83: the clears and paper changes agreed since the last look (for the base, the toast). */
  private settled: Array<Extract<DoodleAction, { k: "clear" | "paper" }>> = [];
  private agreed: DoodleAgreed | null = null;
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
  private earlyBytes = 0;
  private earlyDropped = 0;
  private ch: RTCDataChannel | null = null;
  private heard = false;
  private cutOff = false;
  /**
   * The catch-up's burst, each way, goes at once (not 20 a second, and its points aren't counted): what the one
   * behind missed (at most 200) and the waiting actions (at most 300). Set by the hellos; it ends when it's used up
   * or at the first live stroke or pointer, which an honest browser sends only once it's caught up (P12).
   */
  private freeIn = 0;
  private freeOut = 0;
  /** Live strokes and the pointer go once I've caught up on this connection. */
  private talking = false;
  /** Waiting for my partner's catch-up and nothing arrived for a while: shown as "failed" (Try again). */
  private stalled = false;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private outbox: Out[] = [];
  private draining = false;
  /** When my last ask left (asks leave at least ASK_GAP_MS apart). */
  private askOutAt = -Infinity;
  private wakers = new Set<() => void>();
  private incoming: IncomingPage | null = null;
  private pixelsIn: IncomingPixels | null = null;
  /** #82: the pixels the catch-up's burst carries free (the kept tail's, if I'm behind, and the waiting ones'). */
  private freeHeavyIn = 0;
  /** #82: my waiting pixels were full (8 MiB) at this many bytes: the pixel tools wait until it drops. */
  private fullAt: number | null = null;
  /**
   * #82, the owner: my partner's fills, cuts and moves go on at most 5 a second after a burst of 5 (a token bucket,
   * kept across connections); what's over waits here, in order (at most 300 things and 8 MiB).
   */
  private held: Held[] = [];
  private heldSize = 0;
  private heldTimer: ReturnType<typeof setTimeout> | null = null;
  private areaTokens: number = LIMITS.doodlePartnerAreaBurst;
  private tokensAt = -Infinity;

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
  /** What the last copy saved held (its number and my waiting ids): a new one is written when this changes. */
  private savedKey = "0|";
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
    this.requests = new DoodleRequests({ role: this.role, page: this.page });
    this.ledger = new DoodleLedger({
      role: this.role,
      page: this.page,
      firstId,
      // (The guest's check: a partner's clear or paper only for a request it agreed to, P21.)
      settles: (a) => {
        const ok = this.requests.settles(a);
        if (ok && (a.k === "clear" || a.k === "paper")) this.settled.push(a);
        return ok;
      },
    });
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

  startStroke(
    tool: Ink,
    colour: string,
    size: number,
    at: Pt,
    clip?: StrokeClip,
  ): "ok" | "busy" | "full" {
    if (this.destroyed || this.ledger.waiting() >= LIMITS.doodleWaitingActions) return "full";
    // Only what my partner's browser would take (P7): anything else would leave our pages different.
    const width = Math.round(size);
    if (!HexColourSchema.safeParse(colour).success || !(width >= SIZE_MIN && width <= SIZE_MAX))
      return "full";
    const c = clip === undefined ? undefined : checkedClip(clip);
    if (c === null) return "full";
    if (this.stroke) this.finishStroke();
    const r = this.begin(tool, colour, width, roundDoodlePoint(at), c);
    this.emit();
    return r;
  }

  addPoint(at: Pt) {
    const s = this.stroke;
    if (!s) return;
    const p = roundDoodlePoint(at);
    if (s.pts.length >= LIMITS.doodleMaxStrokePoints) {
      // A stroke is at most 5,000 points: this one is finished, and a new one carries on from its last point.
      const last = s.pts[s.pts.length - 1]!;
      this.finishStroke();
      // (With the same clip; a wand's is weighed again: if it can't go, the line stops here.)
      if (this.begin(s.tool, s.colour, s.size, last, s.clip) !== "ok") return this.emit();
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

  undo(): number | null {
    // (Not halfway through a line.)
    const id = this.undoNext();
    if (id === null) return null;
    this.takeId();
    this.out(...this.ledger.undo());
    this.changed();
    return id;
  }

  undoNext(): number | null {
    return this.stroke ? null : this.ledger.nextUndoId();
  }

  /**
   * Puts back what I last undid. #82: a pixel action's redo is checked exactly as a new one (`pixels()`): "busy" over
   * the heavy allowance, "full" with 8 MiB of my pixels (or 300 actions) waiting; either way nothing happens and it
   * stays on Redo. Nothing to redo, or halfway through a line: "full" too (nothing happened, nothing to say).
   */
  redo(): "ok" | "busy" | "full" {
    const next = this.ledger.nextRedo();
    if (this.destroyed || this.stroke || !this.ledger.canRedo() || !next) return "full";
    const room = this.roomFor(heavyLength(next));
    if (room !== "ok") return room;
    this.takeId();
    this.out(...this.ledger.redo());
    this.changed();
    return "ok";
  }

  /**
   * #82: a pixel action of mine (a fill, a cut, a picture, a move), its bytes worked out already: "ok" (it's on the
   * page and on its way), "busy" (the heavy allowance, 4 MiB at once then 1 MiB a minute, is used up: nothing
   * happens) or "full" (8 MiB of my pixels, or 300 actions, are waiting for my partner: the tools wait).
   */
  pixels(a: HeavyAction): "ok" | "busy" | "full" {
    if (this.destroyed) return "full";
    // A bug guard: only what my partner's browser would take (the action as the wire allows it, and exactly its
    // bytes), else our pages would differ. Refused as "full" (nothing happens, nothing taken from the allowance).
    if (!DoodleActionSchema.safeParse(a).success) return "full";
    const n = heavyLength(a);
    if (("bin" in a && a.bin instanceof Uint8Array ? a.bin.byteLength : 0) !== n) return "full";
    const room = this.roomFor(n);
    if (room !== "ok") return room;
    const r = this.ledger.local(a);
    if (!r) return "full";
    this.nextId = r.id >= MAX_ID ? 1 : r.id + 1;
    this.out(...r.send);
    this.changed();
    return "ok";
  }

  /**
   * #82: whether an action of mine with `n` bytes of pixels may go now: "full" (300 actions, or 8 MiB of pixels,
   * waiting: the tools wait), "busy" (over the heavy allowance; checking takes them from it when they fit) or "ok".
   */
  private roomFor(n: number): "ok" | "busy" | "full" {
    if (
      this.ledger.waiting() >= LIMITS.doodleWaitingActions ||
      this.ledger.waitingHeavyBytes() + n > LIMITS.doodleWaitingHeavyBytes
    ) {
      this.fullAt = this.ledger.waitingHeavyBytes();
      this.emit();
      return "full";
    }
    if (n > 0 && !this.meter.canSend("heavy", n)) return "busy";
    return "ok";
  }

  /** #82: the engine couldn't draw a partner's pixels (they didn't open): counted toward the cut-off (P12). */
  badPixels() {
    if (!this.cutOff) this.count("live");
  }

  // --- #83 P21: Clear and Paper, agreed by both ---

  request(w: Wanted): RequestStart {
    if (!this.canAsk()) return "off";
    const shown = this.requests.shown();
    // Asking what your partner's waiting request asks is your Agree (no ask, so not held to 1 a second).
    const theirs = w.k === "clear" ? shown.clear.theirs : shown.paper.theirs;
    if (theirs === true || (w.k === "paper" && theirs && samePaper(theirs, w.paper))) {
      this.handle(this.requests.agree(w.k));
      return "ok";
    }
    // The paper you already have takes your request back.
    if (w.k === "paper" && samePaper(w.paper, this.ledger.paper())) {
      this.handle(this.requests.cancel("paper"));
      return "ok";
    }
    const mine = w.k === "clear" ? shown.clear.mine : shown.paper.mine;
    if (mine === true || (w.k === "paper" && mine && samePaper(mine, w.paper))) return "ok";
    // 1 ask a second (P12): a second within the second does nothing.
    if (!this.meter.canSend("request")) return "busy";
    this.handle(this.requests.ask(w));
    return "ok";
  }

  agree(k: RequestKind) {
    if (this.canAsk()) this.handle(this.requests.agree(k));
  }

  notNow(k: RequestKind) {
    if (this.canAsk()) this.handle(this.requests.notNow(k));
  }

  cancel(k: RequestKind) {
    if (this.canAsk()) this.handle(this.requests.cancel(k));
  }

  stats(): DoodleStats {
    return { ...this.ledger.stats(), paper: this.ledger.paper() };
  }

  /** Clear and Paper work only with your partner here: connected, caught up, and not cut off (D11). */
  private canAsk(): boolean {
    return this.canTalk() && !this.cutOff && !this.destroyed;
  }

  /** What a request did: its messages go (in order with the actions); the host numbers what it settled. */
  private handle(r: RequestResult) {
    this.out(...r.send);
    if (r.settle) {
      const n = this.ledger.local(r.settle);
      if (n) {
        this.out(...n.send);
        this.settled.push(r.settle);
      }
    }
    this.afterSettled();
    if (r.changed || r.settle) this.changed();
  }

  /**
   * A clear or paper change just went in the list (P22, P23): a clear empties the page's starting picture too (the
   * engine's base and any whole page), and both screens get the toast's cue.
   */
  private afterSettled() {
    const done = this.settled;
    if (!done.length) return;
    this.settled = [];
    for (const a of done) {
      if (a.k === "clear") this.setBase(null);
      const n = (this.agreed?.n ?? 0) + 1;
      this.agreed = a.k === "clear" ? { n, k: "clear" } : { n, k: "paper", paper: a.paper };
    }
  }

  /** A request message from my partner, in its turn. */
  private takeReq(m: RequestMessage) {
    // (Only once we've both caught up: an honest partner asks only then.)
    if (!this.ledger.joined()) return void this.count("live");
    const r = this.requests.receive(m);
    if (r.rejected && this.count("live") === "cut") return;
    this.handle(r);
  }

  retry() {
    if (this.stalled) {
      // The catch-up never came: start a fresh connection (both say hello again).
      this.stalled = false;
      this.deps.connection.restart();
      return this.emit();
    }
    this.deps.connection.retry();
  }

  drawWithThem() {
    this.deps.connection.drawWithThem();
  }

  setPagePicture(make: (entries: readonly Entry[]) => Promise<Blob>) {
    this.makePicture = make;
    this.wake(); // (a whole page waiting for it)
    this.scheduleCopy();
  }

  /** For tests: what's held until the device copy has loaded. */
  earlyQueued(): { messages: number; bytes: number } {
    return { messages: this.early.length, bytes: this.earlyBytes };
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
    this.clearStall();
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
      // My waiting actions go again once I've caught up (P10); a host knows which guest ids it numbered.
      this.ledger.restore({ waiting: c.waiting ?? [], numbered: c.numbered ?? [] });
      this.setBase(c.png);
      this.savedKey = this.copyKey();
    }
    this.restored = true;
    this.emit();
    if (this.ch) {
      this.sayHello();
      const early = this.early;
      const dropped = this.earlyDropped;
      this.early = [];
      this.earlyBytes = 0;
      this.earlyDropped = 0;
      for (const d of early) this.onData(d);
      if (dropped && !this.cutOff) this.count("live", dropped);
    }
  }

  /** What a copy would hold now: its number and my waiting actions. */
  private copyKey(): string {
    return `${this.ledger.lastSeq()}|${this.ledger
      .waitingActions()
      .map((w) => w.id)
      .join(",")}`;
  }

  private setBase(png: Blob | null) {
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
    if (this.copyKey() === this.savedKey) return;
    const wait = Math.max(0, this.lastCopyAt + LIMITS.doodleCopyWriteGapMs - this.deps.now());
    this.copyTimer = setTimeout(() => {
      this.copyTimer = null;
      void this.writeCopy();
    }, wait);
  }

  private async writeCopy() {
    const make = this.makePicture;
    const seq = this.ledger.lastSeq();
    const key = this.copyKey();
    if (!make || key === this.savedKey) return;
    const paper = this.ledger.paper();
    const waiting = this.ledger.waitingActions();
    const numbered = this.ledger.numberedGuestIds();
    this.lastCopyAt = this.deps.now();
    let png: Blob;
    try {
      png = await make(this.numberedEntries());
    } catch {
      return;
    }
    if (this.destroyed || this.copyCleared) return;
    this.lastCopyAt = this.deps.now();
    this.savedKey = key;
    this.deps.copies.save({
      code: this.code,
      seat: this.role,
      page: this.page,
      seq,
      paper,
      png,
      at: this.deps.now(),
      waiting,
      numbered,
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
    this.talking = false;
    this.stalled = false;
    this.clearStall();
    this.freeIn = 0;
    this.freeOut = 0;
    this.freeHeavyIn = 0;
    this.pixelsIn = null;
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
    // #83 P21: every Clear and Paper request goes (on both screens: each browser drops its own copy).
    this.requests.drop();
    this.outbox = [];
    this.incoming = null;
    this.pixelsIn = null;
    this.dropHeld();
    this.early = [];
    this.earlyBytes = 0;
    this.earlyDropped = 0;
    this.heard = false;
    this.talking = false;
    this.stalled = false;
    this.clearStall();
    this.partnerLive.clear();
    this.partnerPointer = null;
    this.wake();
  }

  private sayHello() {
    this.out(...this.ledger.connected(true));
  }

  /**
   * May I send live things now: the channel's open, my partner has said hello and I've caught up with them (so my
   * own catch-up burst, before it, is over by then: P12).
   */
  private canTalk(): boolean {
    return this.ch !== null && this.heard && this.ledger.joined();
  }

  /** After anything that may have finished my catch-up: start talking, or keep waiting (and watching for a stall). */
  private progress() {
    if (!this.ch || !this.heard) return;
    if (this.ledger.joined()) {
      this.clearStall();
      if (!this.talking) {
        this.talking = true;
        this.scheduleLive();
        this.schedulePointer();
      }
      return;
    }
    // Still catching up: if nothing more arrives for a while, it isn't coming (P10: never wait forever).
    this.clearStall();
    const ch = this.ch;
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null;
      if (this.ch !== ch || this.ledger.joined()) return;
      this.stalled = true;
      this.emit();
    }, LIMITS.doodleCatchUpStallMs);
  }

  private clearStall() {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }

  // --- What arrives ---

  private onData(data: unknown) {
    if (!this.restored) {
      const bytes = (data as { byteLength?: unknown } | null)?.byteLength;
      const size = typeof data === "string" ? data.length : typeof bytes === "number" ? bytes : 1;
      if (this.early.length >= EARLY_MAX_MESSAGES || this.earlyBytes + size > EARLY_MAX_BYTES) {
        this.earlyDropped++;
        return;
      }
      this.early.push(data);
      this.earlyBytes += size;
      return;
    }
    if (this.cutOff) return;
    if (this.pixelsIn) {
      if (data instanceof ArrayBuffer) return this.pixelBytes(new Uint8Array(data));
      // Something else before all of an action's bytes came: that action is broken.
      this.brokenPixels();
      if (this.cutOff) return;
    }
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
        // The burst each way: what the one behind missed (at most 200), and the waiting actions (at most 300).
        const gap = m.have - this.ledger.lastSeq();
        const tail = (n: number) => Math.min(Math.max(n, 0), LIMITS.doodleKeptActions);
        this.freeIn = tail(gap) + LIMITS.doodleWaitingActions;
        this.freeOut = tail(-gap) + LIMITS.doodleWaitingActions;
        // (#82: and their pixels: the kept tail's 16 MiB if I'm behind, the waiting ones' 8 MiB.)
        this.freeHeavyIn = (gap > 0 ? LIMITS.doodleKeptBytes : 0) + LIMITS.doodleWaitingHeavyBytes;
        const r = this.ledger.onHello(m);
        // A whole page only if it can really go (P10): decided before anything changes here. If it can't (the 5th
        // in an hour), nothing changes on my page, and my partner stops waiting and offers Try again.
        if (r.sendPage && this.meter.canSend("catchUp")) {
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
        this.progress();
        return this.changed();
      }
      case "live": {
        this.freeIn = 0; // (my partner's catch-up burst is over)
        this.freeHeavyIn = 0;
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
          // (#82: its selection's box, to preview it clipped; exact once the action arrives.)
          ...(m.clip ? { clip: { box: m.clip } } : {}),
        });
        while (this.partnerLive.size > PARTNER_LIVE_MAX)
          this.partnerLive.delete(this.partnerLive.keys().next().value!);
        // Their pen is where their line is.
        const [x, y] = all[all.length - 1]!;
        this.partnerPointer = { x, y, colour: m.colour, tool: m.tool, movedAt: this.deps.now() };
        return this.emit();
      }
      case "drop":
        this.freeIn = 0;
        this.freeHeavyIn = 0;
        if (this.count("live") !== "ok" || m.p !== this.page) return;
        this.partnerLive.delete(m.id);
        return this.emit();
      case "pt":
        this.freeIn = 0;
        this.freeHeavyIn = 0;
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
        // (The catch-up's burst is free; after it, at most 20 a second and 20,000 points in 10 s. Over is still
        // applied: it's the page. Past twice either, cut off.)
        if (this.freeIn > 0) this.freeIn--;
        else if (
          this.count("action") === "cut" ||
          this.count("actionPoints", pointsOf(m.a)) === "cut"
        )
          return;
        // #82: a pixel action's bytes come next (exactly this many): counted before a byte is read.
        const need = heavyLength(m.a);
        if (need > 0) {
          const free = Math.min(need, this.freeHeavyIn);
          this.freeHeavyIn -= free;
          if (need > free && this.count("heavy", need - free) === "cut") return;
          this.pixelsIn = { m, need, got: 0, parts: [] };
          return this.progress();
        }
        return this.land({ act: m });
      }
      case "num":
        return this.land({ num: m });
      case "ask":
      case "agree":
      case "no":
      case "cancel":
        if (m.p !== this.page) return void this.count("live");
        // (1 ask a second, counted as it arrives: one waiting behind fills isn't counted again when it goes on.
        // Review M1.)
        if (m.t === "ask" && this.ledger.joined() && this.count("request") !== "ok") return;
        return this.land({ req: m });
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
        return this.progress();
      }
    }
  }

  /**
   * #82, the owner: what changes my page arrives here, in order. My partner's fills, cuts and moves go on at most 5 a
   * second after a burst of 5; anything after one that's waiting waits too. Past 300 waiting, or 8 MiB, the oldest
   * goes on at once (so what waits stays bounded; nothing is dropped, and it falls back to the 20 a second limit).
   */
  private land(h: Held) {
    this.held.push(h);
    this.heldSize += heldBytes(h);
    while (
      this.held.length > LIMITS.doodleWaitingActions ||
      this.heldSize > LIMITS.doodleWaitingHeavyBytes
    )
      this.apply(this.held.shift()!);
    this.release();
  }

  /** Puts on my page what the budget allows, in order; then waits for the next token. */
  private release() {
    if (this.heldTimer) clearTimeout(this.heldTimer);
    this.heldTimer = null;
    while (this.held.length) {
      const h = this.held[0]!;
      if ("act" in h && readsArea(h.act.a) && !this.takeToken()) {
        const wait = ((1 - this.areaTokens) * 1000) / LIMITS.doodlePartnerAreasPerSecond;
        this.heldTimer = setTimeout(() => this.release(), Math.max(1, Math.ceil(wait)));
        // (Still catching up: what's waiting is on its way, so it isn't a stall.)
        return this.progress();
      }
      this.apply(this.held.shift()!);
    }
  }

  private takeToken(): boolean {
    const now = this.deps.now();
    const rate = LIMITS.doodlePartnerAreasPerSecond / 1000;
    this.areaTokens = Math.min(
      LIMITS.doodlePartnerAreaBurst,
      this.areaTokens + Math.max(0, now - this.tokensAt) * rate,
    );
    this.tokensAt = now;
    if (this.areaTokens < 1) return false;
    this.areaTokens--;
    return true;
  }

  private apply(h: Held) {
    this.heldSize -= heldBytes(h);
    if ("act" in h) return this.takeAct(h.act);
    if ("num" in h) return this.takeNum(h.num);
    if ("req" in h) return this.takeReq(h.req);
    return this.takePage(h.page.seq, h.page.paper, h.page.png);
  }

  /** What's waiting is for this connection: a new one starts with hellos, and it all comes again. */
  private dropHeld() {
    if (this.heldTimer) clearTimeout(this.heldTimer);
    this.heldTimer = null;
    this.held = [];
    this.heldSize = 0;
  }

  /** A number for one of my own actions. */
  private takeNum(m: Extract<DoodleMessage, { t: "num" }>) {
    // (Numbers for my own actions come no faster than I make them; ones that change nothing are counted.)
    const r = this.ledger.receive(m);
    if (!r.changed) {
      if (this.freeIn > 0) this.freeIn--;
      else if (this.count("live") === "cut") return;
    }
    this.out(...r.send);
    this.progress();
    if (r.changed) this.changed();
  }

  /** A finished action from my partner (with its bytes, for a pixel action), into the numbered list. */
  private takeAct(m: Extract<DoodleMessage, { t: "act" }>) {
    if (m.by === this.partner && m.p === this.page) this.partnerLive.delete(m.id);
    const r = this.ledger.receive(m);
    this.out(...r.send);
    this.afterSettled();
    this.progress();
    return r.changed ? this.changed() : this.emit();
  }

  /** #82: the next piece of a pixel action's bytes; once they're all here, the action goes in. */
  private pixelBytes(bytes: Uint8Array) {
    const inc = this.pixelsIn!;
    // (Exactly as they're sent: whole 16 KiB pieces, the last one shorter. An empty or short piece, or one too
    // many bytes, breaks the action: never kept, and counted.)
    if (bytes.byteLength !== nextPiece(inc.need - inc.got)) return this.brokenPixels();
    inc.parts.push(bytes);
    inc.got += bytes.byteLength;
    if (inc.got < inc.need) return this.progress();
    this.pixelsIn = null;
    const bin = new Uint8Array(inc.need);
    let at = 0;
    for (const p of inc.parts) {
      bin.set(p, at);
      at += p.byteLength;
    }
    this.land({ act: { ...inc.m, a: { ...inc.m.a, bin } as DoodleAction } });
  }

  /**
   * #82: a pixel action whose bytes broke off (something else came first, or more than it said): counted, and it
   * goes in with no bytes, so it keeps its number (if it had one) but does nothing, on both screens.
   */
  private brokenPixels() {
    const inc = this.pixelsIn!;
    this.pixelsIn = null;
    if (this.count("live") === "cut") return;
    this.land({ act: { ...inc.m, a: { ...inc.m.a, bin: new Uint8Array(0) } as DoodleAction } });
  }

  private pageBytes(bytes: Uint8Array) {
    const inc = this.incoming!;
    if (bytes.byteLength !== nextPiece(inc.size - inc.got)) {
      // Not a whole 16 KiB piece (the last one shorter), or more than it said: refused, and counted.
      this.incoming = null;
      return void this.count("live");
    }
    if (inc.use) inc.parts.push(bytes);
    inc.got += bytes.byteLength;
    if (inc.got < inc.size) return this.progress();
    this.incoming = null;
    if (!inc.use) return;
    const all = new Uint8Array(inc.size);
    let at = 0;
    for (const p of inc.parts) {
      all.set(p, at);
      at += p.byteLength;
    }
    if (!isPagePng(all) || !this.ledger.wantsPage(inc.seq)) return void this.count("live");
    this.land({ page: { seq: inc.seq, paper: inc.paper, png: all } });
  }

  /** A whole page from my partner, in its turn (#82: after anything of theirs waiting before it). */
  private takePage(seq: number, paper: Paper, all: Uint8Array<ArrayBuffer>) {
    if (!this.ledger.wantsPage(seq)) return;
    const inc = { seq, paper };
    const sends = this.ledger.loadPage(inc.seq, inc.paper);
    const png = new Blob([all], { type: "image/png" });
    this.setBase(png);
    this.out(...sends);
    this.progress();
    this.emit();
    // The copy on this device is that page now (with whatever of mine is still waiting).
    if (!this.copyCleared) {
      this.savedKey = this.copyKey();
      this.lastCopyAt = this.deps.now();
      this.deps.copies.save({
        code: this.code,
        seat: this.role,
        page: this.page,
        seq: inc.seq,
        paper: inc.paper,
        png,
        at: this.deps.now(),
        waiting: this.ledger.waitingActions(),
        numbered: this.ledger.numberedGuestIds(),
      });
    }
  }

  /** Counts what arrived from my partner; past twice a limit, stop listening for the rest of this connection. */
  private count(kind: DoodleMeterKind, n = 1): "ok" | "over" | "cut" {
    const r = this.meter.arrived(kind, n);
    if (r === "cut" && !this.cutOff) {
      this.cutOff = true;
      this.incoming = null;
      this.pixelsIn = null;
      this.partnerLive.clear();
      this.partnerPointer = null;
      // (Nothing more is heard from them on this connection: their requests and mine can't be answered.)
      this.requests.drop();
      this.emit();
    }
    return r;
  }

  // --- What goes out ---

  private out(...ms: DoodleMessage[]) {
    if (!this.ch || !ms.length) return;
    // (What goes before I've caught up on this connection is my catch-up burst: my tail and my waiting actions.)
    for (const m of ms) this.outbox.push({ m, free: !this.talking });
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
        if (item.m.t === "act" && !this.actionAllowed(item.m.a, item.free === true)) {
          await this.sleep(LIVE_GAP_MS);
          continue;
        }
        // An ask leaves at least ASK_GAP_MS after the last (asks that waited behind actions don't go back to back:
        // my partner's browser counts 1 a second as they arrive. Review M1).
        if (item.m.t === "ask") {
          const wait = this.askOutAt + ASK_GAP_MS - this.deps.now();
          if (wait > 0) {
            await this.sleep(wait);
            continue;
          }
          this.askOutAt = this.deps.now();
        }
        this.outbox.shift();
        ch.send(encodeDoodleMessage(item.m));
        // #82: a pixel action's bytes straight after it, in 16 KiB pieces (nothing else in between).
        if (item.m.t === "act" && heavyLength(item.m.a) > 0 && "bin" in item.m.a && item.m.a.bin)
          await this.sendBytes(ch, item.m.a.bin);
      }
    } catch {
      // The channel closed: the next one starts with hellos and sends what's missing.
    } finally {
      this.draining = false;
      if (this.ch && this.ch !== ch && this.outbox.length) void this.drain();
    }
  }

  /** My burst goes at once (at most what my partner's browser lets through free); after it, the limits. */
  private actionAllowed(a: DoodleAction, burst: boolean): boolean {
    if (burst && this.freeOut > 0) {
      this.freeOut--;
      return true;
    }
    return this.meter.canSendAll([
      ["action", 1],
      ["actionPoints", pointsOf(a)],
    ]);
  }

  /** A whole page: the `page` message, then exactly its bytes in 16 KiB chunks, never more than 1 MiB waiting. */
  private async sendPage(
    ch: RTCDataChannel,
    page: { seq: number; paper: Paper; entries: Entry[] },
  ) {
    // (Already allowed by the meter when it was decided. No picture maker yet: wait for the engine's.)
    while (!this.makePicture) {
      await new Promise<void>((resolve) => {
        const done = () => {
          this.wakers.delete(done);
          resolve();
        };
        this.wakers.add(done);
      });
      if (this.ch !== ch || this.destroyed) return;
    }
    const make = this.makePicture;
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
    await this.sendBytes(ch, bytes);
  }

  /** Bytes in 16 KiB pieces, never more than 1 MiB waiting in the channel. */
  private async sendBytes(ch: RTCDataChannel, bytes: Uint8Array) {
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

  /**
   * A new live stroke with my next id: "full" when 300 are waiting. #82: a wand's clip is a pixel action, weighed now
   * as `pixels()` weighs one (the heavy allowance, taken if it fits: "busy"; 8 MiB of my pixels waiting: "full").
   */
  private begin(
    tool: Ink,
    colour: string,
    size: number,
    at: Pt,
    clip?: StrokeClip,
  ): "ok" | "busy" | "full" {
    if (this.ledger.waiting() >= LIMITS.doodleWaitingActions) return "full";
    if (clip?.area) {
      const room = this.roomFor(clip.area.byteLength);
      if (room !== "ok") return room;
    }
    this.stroke = { id: this.nextId, tool, colour, size, pts: [at], sent: 0, clip };
    this.scheduleLive();
    return "ok";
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
      // #82: its clip goes with it: a box in the message; a wand's area as its pixels, straight after it.
      ...(s.clip?.area
        ? { area: s.clip.area.byteLength, bin: s.clip.area }
        : s.clip
          ? { clip: s.clip.box }
          : {}),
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
      // (#82: the box it's clipped to, a wand's too: my partner previews it clipped.)
      ...(s.clip ? { clip: s.clip.box } : {}),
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
            ...(this.stroke.clip ? { clip: this.stroke.clip } : {}),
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
      status: this.stalled ? "failed" : this.deps.connection.getState().status,
      cutOff: this.cutOff,
      waitingFull: this.ledger.waiting() >= LIMITS.doodleWaitingActions,
      pixelsFull: this.isPixelsFull(),
      canUndo: this.ledger.canUndo(),
      canRedo: this.ledger.canRedo(),
      requests: { ...this.requests.shown(), ready: this.canAsk() },
      agreed: this.agreed,
    };
  }

  /** #82: my waiting pixels were full, and haven't gone down since. */
  private isPixelsFull(): boolean {
    if (this.fullAt === null) return false;
    if (this.ledger.waitingHeavyBytes() < this.fullAt || this.ledger.waitingHeavyBytes() === 0)
      this.fullAt = null;
    return this.fullAt !== null;
  }

  private emit() {
    if (this.destroyed) return;
    this.view = this.makeView();
    this.listeners.forEach((fn) => fn());
  }
}

/**
 * #82: a stroke's clip as my partner's browser would take it (P7), or null: its box whole page pixels inside the page,
 * at least 1 × 1; a wand's area bytes, 2 bytes to 240 KiB (whether they read is checked where a fill's are: an area
 * that doesn't read draws nothing, on both screens). The bytes are kept as given (not copied: the screen must not
 * change them), so the engine reads a selection's area once however many strokes use it.
 */
function checkedClip(clip: StrokeClip): StrokeClip | null {
  const box = PixelBoxSchema.safeParse((clip as { box?: unknown } | null)?.box);
  if (!box.success) return null;
  const area: unknown = clip.area;
  if (area === undefined) return { box: box.data };
  if (
    !(area instanceof Uint8Array) ||
    area.byteLength < 2 ||
    area.byteLength > LIMITS.doodleAreaBytes
  )
    return null;
  return { box: box.data, area };
}

/** The size the next piece of bytes must be: a whole 16 KiB, or what's left if less (as `sendBytes` sends them). */
function nextPiece(left: number): number {
  return Math.min(LIMITS.doodleChunkBytes, left);
}

/** How many points a finished action carries (a stroke's; nothing else has any in part 1). */
function pointsOf(a: DoodleAction): number {
  if (a.k !== "stroke") return 0;
  const pad = a.pts.endsWith("==") ? 2 : a.pts.endsWith("=") ? 1 : 0;
  return Math.floor(((a.pts.length / 4) * 3 - pad) / 4);
}

/** A real PNG by its first bytes, exactly the page's size by its header (P10: checked before it's opened). */
export function isPagePng(b: Uint8Array): boolean {
  if (b.byteLength < 24) return false;
  if (PNG_SIGNATURE.some((v, i) => b[i] !== v)) return false;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (view.getUint32(8) !== 13 || IHDR.some((v, i) => b[12 + i] !== v)) return false;
  return view.getUint32(16) === DOODLE_W && view.getUint32(20) === DOODLE_H;
}
