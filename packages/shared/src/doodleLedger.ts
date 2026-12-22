import { LIMITS } from "./limits";
import {
  WHITE_PAPER,
  type DoodleAction,
  type DoodleHello,
  type DoodleMessage,
  type Paper,
} from "./doodle";

/**
 * Doodle's numbered list (#80 P7, P8, P10): the page is a list of actions, and the host's browser gives each finished
 * one its number, its own and the guest's. Both browsers hold the same list and apply it in number order, so both
 * pages end up the same. Your own new action shows at once, on top, and takes its place when its number comes back.
 *
 * Pure: no timers, no DOM, no channel. The caller (sync) passes in what arrives and sends what comes out, in order.
 * The channel is ordered and never drops anything while it's open, which is what makes this simple: on a reconnect
 * the two browsers say `hello` (the highest number each has) and the one ahead sends the rest.
 */

export type DoodleRole = "host" | "guest";

/** One action to draw: its number (null: mine, not numbered yet), who did it, their id for it, and the action. */
export interface Entry {
  seq: number | null;
  by: DoodleRole;
  id: number;
  action: DoodleAction;
}

type Act = Extract<DoodleMessage, { t: "act" }>;
export interface DoodleReceive {
  send: DoodleMessage[];
  /** Whether what's on the page may have changed (redraw). */
  changed: boolean;
  /** Why the message was refused (counted toward the cut-off, P12). */
  rejected?: string;
}

/** A numbered action, as the list keeps it. */
interface Numbered {
  seq: number;
  by: DoodleRole;
  id: number;
  action: DoodleAction;
  /** Its place in its author's undo list since the start (1 = their first); 0 for what can't be undone. */
  n: number;
  /** False when it was refused on arrival: it keeps its number (so the order holds) but does nothing. */
  ok: boolean;
  /** About how big it is to send again (for the kept tail's 16 MiB). */
  bytes: number;
}

/** One of my own actions still waiting for its number. */
interface Waiting {
  id: number;
  action: DoodleAction;
  /** An undo's targets, as my own ids: turned into numbers once they have them. */
  targetIds?: number[];
  /** Already sent on this connection (its number is on its way). */
  sent: boolean;
}

/** What Undo can take back (part 2 adds fill, cut and pic). */
const UNDOABLE = new Set<DoodleAction["k"]>(["stroke"]);
/** What's drawn on the page (an undo, a clear or the paper aren't drawn themselves). */
const DRAWN = new Set<DoodleAction["k"]>(["stroke"]);

const MAX_ID = 2 ** 31 - 1;

export class DoodleLedger {
  readonly role: DoodleRole;
  readonly page: number;
  private nextId: number;

  /** The starting point: everything at or below `base.seq` is already in the picture (a catch-up or device copy). */
  private base: { seq: number; paper: Paper } = { seq: 0, paper: WHITE_PAPER };
  /** Numbered actions after the base, in order, with no gaps (the oldest may be forgotten once flattened). */
  private list: Numbered[] = [];
  private listBytes = 0;
  private last = 0;
  /** Undo lists start here: the base, or the last clear. */
  private start = 0;
  /** How many undoable actions each of you has made since the start (the undo window counts back from these). */
  private count = { host: 0, guest: 0 };
  private undone = new Set<number>();
  private currentPaper: Paper = WHITE_PAPER;
  /** The engine has merged everything up to here into its base picture: no need to draw it again. */
  private forgotten = 0;

  /** My own actions without a number yet, oldest first. */
  private pending: Waiting[] = [];
  /** What I undid, newest last: Redo puts it back on top as a new action. */
  private redoStack: DoodleAction[] = [];
  /** My own numbered actions: my id → its number (to send an undo by number). */
  private mine = new Map<number, number>();

  /** Host: the guest's ids already numbered (a copy resent after a reconnect gets the same number back). */
  private guestIds = new Map<number, number>();
  /** Host: the guest's actions that arrived before I'd caught up (numbered once I have). */
  private held: Act[] = [];
  /** Actions that arrived ahead of their turn (a page still being read), by number. */
  private ahead = new Map<
    number,
    { by: DoodleRole; id: number; action: DoodleAction; trusted: boolean }
  >();

  /** Whether I've caught up with my partner. The host numbers only once it has (P10). */
  private caught = false;
  private isConnected = false;
  /** Whether my partner's hello has arrived on this connection (until then, nothing else is sent). */
  private heard = false;
  /** While catching up: the number my partner has, which I'm waiting to reach. */
  private catchingTo: number | null = null;

  /**
   * `firstId`: where my ids start. Random by default, so a reloaded browser's new ids don't look like copies of its
   * old ones to the host.
   */
  constructor({ role, page, firstId }: { role: DoodleRole; page: number; firstId?: number }) {
    this.role = role;
    this.page = page;
    this.nextId = firstId ?? 1 + Math.floor(Math.random() * 2 ** 30);
  }

  // --- Drawing ---

  /**
   * My own finished action (a stroke; the host's clear or paper). Null when it can't be taken now: 300 are already
   * waiting (the tools wait), an undo (use `undo()`), or a clear or paper the host can't number at once (part 1:
   * they need agreeing, part 3, so only the host's own, and only once caught up).
   */
  local(a: DoodleAction): { id: number; send: DoodleMessage[] } | null {
    if (a.k === "undo") return null;
    if ((a.k === "clear" || a.k === "paper") && !(this.role === "host" && this.caught)) return null;
    if (this.pending.length >= LIMITS.doodleWaitingActions) return null;
    // A new action empties Redo (P8).
    this.redoStack = [];
    return this.add(a);
  }

  canUndo(): boolean {
    return this.pending.length < LIMITS.doodleWaitingActions && this.undoTarget() !== null;
  }
  canRedo(): boolean {
    return this.pending.length < LIMITS.doodleWaitingActions && this.redoStack.length > 0;
  }

  /** Takes back my own last action (within my last 100), on both screens. */
  undo(): DoodleMessage[] {
    if (!this.canUndo()) return [];
    const target = this.undoTarget()!;
    this.redoStack.push(target.action);
    return this.add({ k: "undo", targets: [] }, [target.id]).send;
  }

  /** Puts back what I last undid, on top, as a new action. */
  redo(): DoodleMessage[] {
    if (!this.canRedo()) return [];
    return this.add(this.redoStack.pop()!).send;
  }

  // --- What arrives ---

  /** An `act` or `num` from my partner. */
  receive(m: DoodleMessage): DoodleReceive {
    if (m.p !== this.page) return refuse("for another page");
    if (m.t !== "act" && m.t !== "num") return refuse("not an action");
    return this.role === "host" ? this.hostReceive(m) : this.guestReceive(m);
  }

  private hostReceive(m: Act | Extract<DoodleMessage, { t: "num" }>): DoodleReceive {
    if (m.t === "num") return refuse("only the host numbers");
    // Catching up from the guest (I reloaded and it has more): its numbers came from me before, so they count.
    if (this.catchingTo !== null && m.seq !== undefined) return this.incoming(m, m.seq);
    if (m.by !== "guest") return refuse("not the guest's action");
    const had = this.guestIds.get(m.id);
    if (had !== undefined) return { send: [this.numMsg(m.id, had)], changed: false };
    if (!this.caught) {
      if (this.held.some((h) => h.id === m.id)) return { send: [], changed: false };
      if (this.held.length >= LIMITS.doodleWaitingActions) return refuse("too many waiting");
      this.held.push(m);
      return { send: [], changed: false };
    }
    return this.numberGuest(m);
  }

  /** Gives the guest's action the next number (any number it carried is ignored: only the host numbers). */
  private numberGuest(m: Act): DoodleReceive {
    const why = this.check("guest", m.a);
    if (why) return refuse(why);
    const seq = this.last + 1;
    this.apply("guest", m.id, m.a, seq, true);
    return { send: [this.numMsg(m.id, seq)], changed: true };
  }

  private guestReceive(m: Act | Extract<DoodleMessage, { t: "num" }>): DoodleReceive {
    if (m.t === "act") {
      if (m.seq === undefined) return refuse("the host's actions carry their number");
      return this.incoming(m, m.seq);
    }
    // A number for one of mine.
    const w = this.pending.find((p) => p.id === m.id);
    if (!w) return this.mine.has(m.id) ? { send: [], changed: false } : refuse("not one of mine");
    if (m.seq <= this.base.seq) {
      // A copy the host already had, and it's in the page I loaded: drop it, it's already drawn.
      this.pending = this.pending.filter((p) => p !== w);
      return { send: this.flush(), changed: true };
    }
    if (m.seq <= this.last) return refuse("that number is taken");
    if (m.seq > this.last + 1) {
      this.holdAhead(m.seq, "guest", w.id, w.action, true);
      return { send: [], changed: false };
    }
    this.apply("guest", w.id, w.action, m.seq, true);
    const send = this.drainAhead();
    return { send: [...send, ...this.flush()], changed: true };
  }

  /** A numbered action from my partner (the host's, or a catch-up): applied in number order. */
  private incoming(m: Act, seq: number): DoodleReceive {
    if (seq <= this.last) return { send: [], changed: false };
    const trusted = m.by === this.role;
    if (seq > this.last + 1) {
      if (this.ahead.size >= LIMITS.doodleWaitingActions) return refuse("too far ahead");
      this.holdAhead(seq, m.by, m.id, m.a, trusted);
      return { send: [], changed: false };
    }
    const why = this.apply(m.by, m.id, m.a, seq, trusted);
    const send = this.drainAhead();
    return { send: [...send, ...this.flush()], changed: true, ...(why ? { rejected: why } : {}) };
  }

  private holdAhead(
    seq: number,
    by: DoodleRole,
    id: number,
    action: DoodleAction,
    trusted: boolean,
  ) {
    this.ahead.set(seq, { by, id, action, trusted });
  }

  /** Applies what was waiting for its turn; then, if that was the catch-up's end, carries on as caught up. */
  private drainAhead(): DoodleMessage[] {
    for (let a = this.ahead.get(this.last + 1); a; a = this.ahead.get(this.last + 1)) {
      this.ahead.delete(this.last + 1);
      this.apply(a.by, a.id, a.action, this.last + 1, a.trusted);
    }
    if (this.catchingTo !== null && this.last >= this.catchingTo) return this.caughtUp();
    return [];
  }

  // --- Coming back (P10) ---

  /** The channel opened (returns my hello) or closed. What was in flight is lost: it's sent again after the hellos. */
  connected(on: boolean): DoodleMessage[] {
    this.isConnected = on;
    this.heard = false;
    this.catchingTo = null;
    this.held = [];
    this.ahead.clear();
    for (const w of this.pending) w.sent = false;
    return on ? [{ t: "hello", p: this.page, have: this.last, caught: this.caught }] : [];
  }

  /**
   * My partner's hello. If they're behind, `send` has what they missed (when I still keep it all: the last 200, 16
   * MiB), or `sendPage` asks for one whole page instead (send the page first, built from `lastSeq()` and `paper()`
   * after this returns, then `send`). If they're ahead, I wait for theirs. Then my own waiting actions go.
   */
  onHello(h: DoodleHello): { send: DoodleMessage[]; sendPage: boolean } {
    if (h.p !== this.page) return { send: [], sendPage: false };
    this.heard = true;
    if (h.have > this.last) {
      // A host that never reloaded has every number there is, so a guest can't be ahead of it: ignore that.
      if (!(this.role === "host" && this.caught)) this.catchingTo = h.have;
      return { send: [], sendPage: false };
    }
    let send: DoodleMessage[] = [];
    let sendPage = false;
    if (h.have < this.last) {
      if (this.canSendTail(h.have))
        send = this.list.filter((e) => e.seq > h.have).map((e) => this.actMsg(e));
      else sendPage = true;
    }
    // I'm level or ahead: caught up (the higher number wins).
    send.push(...this.caughtUp());
    return { send, sendPage };
  }

  /** Whether a whole page at `seq` from my partner is one I'm waiting for. */
  wantsPage(seq: number): boolean {
    return this.catchingTo !== null && seq >= this.catchingTo && seq > this.last;
  }

  /**
   * A whole page: my partner's (a catch-up) or my device copy. Everything at or below `seq` is now in the picture;
   * both undo lists start again from here (D5). Returns my waiting actions, sent again once I'm caught up.
   */
  loadPage(seq: number, paper: Paper): DoodleMessage[] {
    this.base = { seq, paper };
    this.currentPaper = paper;
    this.list = [];
    this.listBytes = 0;
    this.last = seq;
    this.start = seq;
    this.forgotten = seq;
    this.count = { host: 0, guest: 0 };
    this.undone.clear();
    this.mine.clear();
    this.redoStack = [];
    for (const k of [...this.ahead.keys()]) if (k <= seq) this.ahead.delete(k);
    // An undo of something now in the picture can't be done any more; my waiting actions go again.
    const waitingIds = new Set(this.pending.map((w) => w.id));
    this.pending = this.pending.filter(
      (w) => !w.targetIds || w.targetIds.every((id) => waitingIds.has(id)),
    );
    for (const w of this.pending) w.sent = false;
    const send = this.drainAhead();
    // (A device copy loaded before any hello doesn't count as caught up: its last second may not have been saved.)
    return [...send, ...this.flush()];
  }

  // --- What to draw ---

  /** What to draw, in order: the numbered actions (after the start, minus what's undone), then my waiting ones. */
  visible(): Entry[] {
    const hidden = this.hiddenByMyUndo();
    const out = this.numbered((e) => !(e.by === this.role && hidden.has(e.id)));
    for (const w of this.pending) {
      if (DRAWN.has(w.action.k) && !hidden.has(w.id))
        out.push({ seq: null, by: this.role, id: w.id, action: w.action });
    }
    return out;
  }

  /** Only the numbered part of the page (what a whole-page catch-up or the device copy holds, at `lastSeq()`). */
  committed(): Entry[] {
    return this.numbered(() => true);
  }

  baseline(): { seq: number; paper: Paper } {
    return { ...this.base };
  }
  paper(): Paper {
    return this.currentPaper;
  }
  lastSeq(): number {
    return this.last;
  }
  /** My actions waiting for a number. */
  waiting(): number {
    return this.pending.length;
  }
  isCaught(): boolean {
    return this.caught;
  }

  /**
   * The number at or below which nothing can change any more: every action there is undone already, can't be undone,
   * or is older than its author's last 100. The engine may merge those into its base picture.
   */
  flattenUpTo(): number {
    let upTo = this.last;
    for (const who of ["host", "guest"] as const) {
      const oldest = this.windowOf(who).find((e) => !this.undone.has(e.seq));
      if (oldest) upTo = Math.min(upTo, oldest.seq - 1);
    }
    return Math.max(upTo, this.start);
  }

  /**
   * The engine merged everything up to `upTo` into its base: `visible()` leaves those out from now on, and the list
   * forgets what's also older than the kept tail (the last 200 actions, 16 MiB), so a long page stays small.
   */
  flattened(upTo: number) {
    this.forgotten = Math.max(this.forgotten, Math.min(upTo, this.flattenUpTo()));
    while (
      this.list.length &&
      this.list[0]!.seq <= this.forgotten &&
      (this.list.length > LIMITS.doodleKeptActions || this.listBytes > LIMITS.doodleKeptBytes)
    ) {
      this.listBytes -= this.list.shift()!.bytes;
    }
  }

  // --- Inside ---

  /** Adds one of my own: numbered at once by a caught-up host, otherwise waiting for its number. */
  private add(action: DoodleAction, targetIds?: number[]): { id: number; send: DoodleMessage[] } {
    const id = this.nextId;
    this.nextId = this.nextId >= MAX_ID ? 1 : this.nextId + 1;
    const w: Waiting = { id, action, targetIds, sent: false };
    if (this.role === "host" && this.caught) return { id, send: this.numberMine(w) };
    this.pending.push(w);
    return { id, send: this.flush() };
  }

  /** The host numbers one of its own (keeping its id); an undo's targets are always numbered by then. */
  private numberMine(w: Waiting): DoodleMessage[] {
    const targets = w.targetIds?.flatMap((t) => this.mine.get(t) ?? []);
    if (targets && !targets.length) return [];
    this.apply("host", w.id, targets ? { k: "undo", targets } : w.action, this.last + 1, true);
    return this.ready() ? [this.actMsg(this.list[this.list.length - 1]!)] : [];
  }

  /** Whether I can send now: connected, and my partner's hello has arrived. */
  private ready(): boolean {
    return this.isConnected && this.heard;
  }

  /**
   * The guest sends its waiting actions in order. An undo goes once its targets have numbers; until then it, and
   * everything after it, waits (a tenth of a second or so).
   */
  private flush(): DoodleMessage[] {
    if (this.role === "host" || !this.ready() || this.catchingTo !== null) return [];
    const out: DoodleMessage[] = [];
    for (const w of [...this.pending]) {
      if (w.sent) continue;
      if (w.targetIds) {
        if (w.targetIds.some((id) => this.pending.some((p) => p.id === id))) break;
        const targets = w.targetIds.map((id) => this.mine.get(id));
        if (targets.some((t) => t === undefined || t <= this.start)) {
          // Its target went into the picture (a whole page, a clear): nothing left to undo.
          this.pending = this.pending.filter((p) => p !== w);
          continue;
        }
        w.action = { k: "undo", targets: targets as number[] };
      }
      w.sent = true;
      out.push({ t: "act", p: this.page, id: w.id, by: this.role, a: w.action });
    }
    return out;
  }

  /** Caught up with my partner: the host numbers what was waiting (its own first, then the guest's); the guest sends its own. */
  private caughtUp(): DoodleMessage[] {
    this.catchingTo = null;
    this.caught = true;
    if (this.role === "guest") return this.flush();
    const out: DoodleMessage[] = [];
    const waiting = this.pending;
    this.pending = [];
    for (const w of waiting) out.push(...this.numberMine(w));
    const held = this.held;
    this.held = [];
    for (const m of held) out.push(...this.hostReceive(m).send);
    return out;
  }

  /**
   * Puts a numbered action in the list. A partner's is checked first (`trusted` is for my own, and the ones the host
   * already checked): a refused one keeps its number but does nothing. Returns why it was refused, if it was.
   */
  private apply(by: DoodleRole, id: number, action: DoodleAction, seq: number, trusted: boolean) {
    const why = trusted ? null : this.check(by, action);
    const ok = why === null;
    let n = 0;
    if (ok && UNDOABLE.has(action.k)) n = ++this.count[by];
    if (ok && action.k === "undo") for (const t of action.targets) this.undone.add(t);
    if (ok && action.k === "clear") {
      // A clear starts both undo lists again (P22).
      this.start = seq;
      this.count = { host: 0, guest: 0 };
      this.redoStack = [];
    }
    if (ok && action.k === "paper") this.currentPaper = action.paper;
    const bytes = JSON.stringify(action).length;
    this.list.push({ seq, by, id, action, n, ok, bytes });
    this.listBytes += bytes;
    this.last = seq;
    if (by === this.role) {
      this.mine.set(id, seq);
      this.pending = this.pending.filter((w) => w.id !== id);
    }
    if (this.role === "host" && by === "guest") this.guestIds.set(id, seq);
    return why ?? undefined;
  }

  /** Why a partner's action is refused, or null. Undo: only the sender's own, not undone, within their last 100. */
  private check(by: DoodleRole, a: DoodleAction): string | null {
    if (a.k === "clear" || a.k === "paper")
      return by === this.role ? null : "a clear or paper needs agreeing";
    if (a.k !== "undo") return null;
    if (new Set(a.targets).size !== a.targets.length) return "the same action twice";
    for (const t of a.targets) {
      const e = this.get(t);
      if (!e || e.seq <= this.start) return "nothing to undo there";
      if (e.by !== by) return "not their own action";
      if (!e.ok || !UNDOABLE.has(e.action.k)) return "that can't be undone";
      if (this.undone.has(t)) return "already undone";
      if (e.n <= this.count[by] - LIMITS.doodleUndoDepth) return "past their last 100";
    }
    return null;
  }

  /** The numbered action at `seq`, if it's still kept. */
  private get(seq: number): Numbered | undefined {
    const first = this.list[0];
    return first ? this.list[seq - first.seq] : undefined;
  }

  /** Someone's undo window: their undoable actions since the start, within their last 100, oldest first. */
  private windowOf(who: DoodleRole): Numbered[] {
    return this.list.filter(
      (e) =>
        e.by === who &&
        e.n > 0 &&
        e.seq > this.start &&
        e.n > this.count[who] - LIMITS.doodleUndoDepth,
    );
  }

  /** What my own Undo would take back: my newest action, not undone, within my last 100 (waiting ones count). */
  private undoTarget(): { id: number; action: DoodleAction } | null {
    const hidden = this.hiddenByMyUndo();
    const waiting = this.pending.filter((w) => UNDOABLE.has(w.action.k));
    const total = this.count[this.role] + waiting.length;
    const oldestAllowed = total - LIMITS.doodleUndoDepth;
    for (let k = waiting.length - 1; k >= 0; k--) {
      const w = waiting[k]!;
      if (this.count[this.role] + k + 1 <= oldestAllowed) return null;
      if (!hidden.has(w.id)) return w;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i]!;
      if (e.seq <= this.start) break;
      if (e.by !== this.role || e.n === 0) continue;
      if (e.n <= oldestAllowed) return null;
      if (!this.undone.has(e.seq) && !hidden.has(e.id)) return e;
    }
    return null;
  }

  /** My ids that a waiting undo of mine takes back (hidden at once on my own screen). */
  private hiddenByMyUndo(): Set<number> {
    const ids = new Set<number>();
    for (const w of this.pending) for (const id of w.targetIds ?? []) ids.add(id);
    return ids;
  }

  private numbered(keep: (e: Numbered) => boolean): Entry[] {
    const out: Entry[] = [];
    for (const e of this.list) {
      if (e.seq <= this.start || e.seq <= this.forgotten || !e.ok || !DRAWN.has(e.action.k))
        continue;
      if (this.undone.has(e.seq) || !keep(e)) continue;
      out.push({ seq: e.seq, by: e.by, id: e.id, action: e.action });
    }
    return out;
  }

  /** Whether everything after `have` is still kept (the last 200 actions, at most 16 MiB). */
  private canSendTail(have: number): boolean {
    const first = this.list[0]?.seq ?? this.last + 1;
    if (have < this.base.seq || have < first - 1) return false;
    if (this.last - have > LIMITS.doodleKeptActions) return false;
    let bytes = 0;
    for (const e of this.list) if (e.seq > have) bytes += e.bytes;
    return bytes <= LIMITS.doodleKeptBytes;
  }

  private actMsg(e: Numbered): DoodleMessage {
    return { t: "act", p: this.page, id: e.id, by: e.by, seq: e.seq, a: e.action };
  }
  private numMsg(id: number, seq: number): DoodleMessage {
    return { t: "num", p: this.page, id, seq };
  }
}

function refuse(why: string): DoodleReceive {
  return { send: [], changed: false, rejected: why };
}
