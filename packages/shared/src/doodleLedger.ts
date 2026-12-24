import { LIMITS } from "./limits";
import { actionBytes, checkHeavy } from "./doodleHeavy";
import {
  heavyLength,
  DoodleActionSchema,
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

/**
 * One of my own waiting actions, as the device copy keeps it (P10): its id (so a copy the host already numbered is
 * known), the action, and for an undo whose targets are still waiting too, their ids.
 */
export interface SavedWaiting {
  id: number;
  action: DoodleAction;
  targetIds?: number[];
}

/**
 * How a numbered action is taken: my own (from my own records: no check), one the host already checked (the guest's,
 * on the host), my partner's (checked), one that says it's mine but isn't in my records (checked, a bit more
 * strictly: from before a reload, or forged), or refused outright (it keeps its number but does nothing).
 */
type Trust = "own" | "checked" | "partner" | "claimed" | "refused";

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
  /** Mine by my own records (not just because it says so): only these are safe from an undo that claims to be mine. */
  own: boolean;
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

/** What Undo can take back (#82 adds the pixel actions: a fill, a cut, a picture, a move). */
const UNDOABLE = new Set<DoodleAction["k"]>(["stroke", "fill", "cut", "pic", "move"]);
/** What's drawn on the page (an undo, a clear or the paper aren't drawn themselves). */
const DRAWN = UNDOABLE;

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

  /**
   * Host: the guest's ids already numbered, the last 500 (a copy resent after a reconnect, or after I reloaded with
   * them in my device copy, gets the same number back).
   */
  private guestIds = new Map<number, number>();
  /** Host: the guest's actions that arrived before I'd caught up (numbered once I have). */
  private held: Act[] = [];
  /** Actions that arrived ahead of their turn (a page still being read), by number. */
  private ahead = new Map<
    number,
    { by: DoodleRole; id: number; action: DoodleAction; mine: boolean }
  >();

  /** #83: whether a partner's numbered clear or paper settles a request I agreed to (the requests' check). */
  private readonly settles: ((a: DoodleAction) => boolean) | undefined;
  /** #83 P28: what was numbered on this page since this browser opened it (for `doodle_done`). */
  private tally = { actions: { host: 0, guest: 0 }, pictures: { host: 0, guest: 0 }, clears: 0 };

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
  constructor({
    role,
    page,
    firstId,
    settles,
  }: {
    role: DoodleRole;
    page: number;
    firstId?: number;
    /**
     * #83: the guest's check that a partner's numbered clear or paper settles a request it agreed to (it settles it).
     * Without it (or on the host, where only the host numbers), a partner's clear or paper is always refused.
     */
    settles?: (a: DoodleAction) => boolean;
  }) {
    this.role = role;
    this.settles = settles;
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
    // (#82: my waiting pixels, at most 8 MiB: then the pixel tools wait.)
    const heavy = heavyLength(a);
    if (heavy && this.waitingHeavyBytes() + heavy > LIMITS.doodleWaitingHeavyBytes) return null;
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

  /** The id of my action Undo would take back now, or null (#82). */
  nextUndoId(): number | null {
    return this.canUndo() ? this.undoTarget()!.id : null;
  }

  /** What Redo would put back (to weigh its pixels first, #82), or null. */
  nextRedo(): DoodleAction | null {
    return this.redoStack[this.redoStack.length - 1] ?? null;
  }

  /**
   * Puts back what I last undid, on top, as a new action. A pixel action's redo is held to my waiting pixels' 8 MiB,
   * as a new one is (#82): over it, nothing happens and it stays on Redo.
   */
  redo(): DoodleMessage[] {
    if (!this.canRedo()) return [];
    const heavy = heavyLength(this.nextRedo()!);
    if (heavy && this.waitingHeavyBytes() + heavy > LIMITS.doodleWaitingHeavyBytes) return [];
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
    const why = this.check("guest", m.a, "partner");
    if (why) return refuse(why);
    const seq = this.last + 1;
    this.apply("guest", m.id, m.a, seq, "checked");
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
    this.apply("guest", w.id, w.action, m.seq, "own");
    const send = this.drainAhead();
    return { send: [...send, ...this.flush()], changed: true };
  }

  /** A numbered action from my partner (the host's, or a catch-up): applied in number order. */
  private incoming(m: Act, seq: number): DoodleReceive {
    if (seq <= this.last) return { send: [], changed: false };
    if (seq > this.last + 1) {
      if (this.ahead.size >= LIMITS.doodleWaitingActions) return refuse("too far ahead");
      this.holdAhead(seq, m.by, m.id, m.a, false);
      return { send: [], changed: false };
    }
    const why = this.applyArrived(m.by, m.id, m.a, seq);
    const send = this.drainAhead();
    return { send: [...send, ...this.flush()], changed: true, ...(why ? { rejected: why } : {}) };
  }

  private holdAhead(seq: number, by: DoodleRole, id: number, action: DoodleAction, mine: boolean) {
    this.ahead.set(seq, { by, id, action, mine });
  }

  /**
   * A numbered action from my partner. One that says it's mine is trusted only if it's one of my own waiting ones,
   * exactly as I sent it: never because of its `by` (a modified partner could send "mine" to clear my page or undo
   * my strokes). One that says it's mine but isn't in my records (from before a reload) is checked like a partner's,
   * and can't undo anything that is in my records.
   */
  private applyArrived(by: DoodleRole, id: number, action: DoodleAction, seq: number) {
    if (by !== this.role) return this.apply(by, id, action, seq, "partner");
    const w = this.pending.find((p) => p.id === id);
    if (
      w &&
      !w.targetIds?.some((t) => this.pending.some((p) => p.id === t)) &&
      same(w.action, action)
    )
      return this.apply(by, id, w.action, seq, "own");
    if (w || this.mine.has(id)) return this.apply(by, id, action, seq, "refused");
    return this.apply(by, id, action, seq, "claimed");
  }

  /** Applies what was waiting for its turn; then, if that was the catch-up's end, carries on as caught up. */
  private drainAhead(): DoodleMessage[] {
    for (let a = this.ahead.get(this.last + 1); a; a = this.ahead.get(this.last + 1)) {
      this.ahead.delete(this.last + 1);
      if (a.mine) this.apply(a.by, a.id, a.action, this.last + 1, "own");
      else this.applyArrived(a.by, a.id, a.action, this.last + 1);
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
    this.pending = this.pending.filter((w) =>
      w.targetIds
        ? w.targetIds.every((id) => waitingIds.has(id))
        : w.action.k !== "undo" || w.action.targets.every((t) => t > seq),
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
  /** The bytes of my waiting actions' pixels (#82: at most 8 MiB). */
  waitingHeavyBytes(): number {
    let n = 0;
    for (const w of this.pending) n += heavyLength(w.action);
    return n;
  }
  isCaught(): boolean {
    return this.caught;
  }
  /** My partner's hello has arrived on this connection and I've caught up with it (their burst comes before more). */
  joined(): boolean {
    return this.heard && this.catchingTo === null;
  }

  /** My waiting actions, for the device copy (P10): restored with `restore` after a reload. */
  waitingActions(): SavedWaiting[] {
    return this.pending.map((w) => {
      if (!w.targetIds) return { id: w.id, action: w.action };
      const targets = w.targetIds.map((t) => this.mine.get(t));
      // An undo whose targets have numbers: kept by number (my ids for them are forgotten on a reload).
      if (targets.every((t) => t !== undefined))
        return { id: w.id, action: { k: "undo", targets: targets as number[] } };
      return { id: w.id, action: { k: "undo", targets: [] } as never, targetIds: [...w.targetIds] };
    });
  }

  /** Host: the guest ids I numbered last (at most 500, oldest first), for the device copy. */
  numberedGuestIds(): Array<[number, number]> {
    return this.role === "host" ? [...this.guestIds] : [];
  }

  /**
   * What the device copy kept besides the picture (after `loadPage` with its number): my waiting actions (sent again
   * once I've caught up; at most 300) and, for the host, the guest ids it numbered. What's malformed is dropped.
   */
  restore({
    waiting = [],
    numbered = [],
  }: {
    waiting?: readonly SavedWaiting[];
    numbered?: ReadonlyArray<readonly [number, number]>;
  }) {
    if (this.role === "host")
      for (const [id, seq] of numbered) if (isId(id) && isId(seq)) this.rememberGuest(id, seq);
    for (const w of waiting) {
      if (this.pending.length >= LIMITS.doodleWaitingActions) break;
      if (!w || !isId(w.id) || this.pending.some((p) => p.id === w.id) || this.mine.has(w.id))
        continue;
      if (w.targetIds !== undefined) {
        const ids = w.targetIds;
        const ok =
          Array.isArray(ids) &&
          ids.length >= 1 &&
          ids.length <= 8 &&
          ids.every((t) => this.pending.some((p) => p.id === t && p.action.k !== "undo"));
        if (ok)
          this.pending.push({
            id: w.id,
            action: { k: "undo", targets: [] } as never,
            targetIds: [...ids],
            sent: false,
          });
        continue;
      }
      const a = DoodleActionSchema.safeParse(w.action);
      // (#82: a pixel action's bytes must check out too: a copy is only as good as what's in it.)
      if (a.success && a.data.k !== "undo" && !checkHeavy(a.data))
        this.pending.push({ id: w.id, action: a.data, sent: false });
    }
  }

  /**
   * #83 P28: finished drawing actions (strokes, fills, cuts, pictures, moves; not undos, clears or paper) and pictures
   * numbered on this page since this browser opened it, by who made them, each counted once as it got its number; and
   * how many clears.
   */
  stats(): {
    actions: { host: number; guest: number };
    pictures: { host: number; guest: number };
    clears: number;
  } {
    return {
      actions: { ...this.tally.actions },
      pictures: { ...this.tally.pictures },
      clears: this.tally.clears,
    };
  }

  /** Every numbered action still kept, refused ones too (`ok` false), in order (for tests). */
  history(): Array<Entry & { seq: number; ok: boolean }> {
    return this.list.map((e) => ({ seq: e.seq, by: e.by, id: e.id, action: e.action, ok: e.ok }));
  }

  /** How much is kept (for tests: everything stays bounded over a long page). */
  memory() {
    return {
      list: this.list.length,
      mine: this.mine.size,
      undone: this.undone.size,
      guestIds: this.guestIds.size,
      pending: this.pending.length,
      held: this.held.length,
      ahead: this.ahead.size,
    };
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
    // What's no longer in the list can never be undone or sent again: forget my ids and undos for it.
    const first = this.list[0]?.seq ?? this.last + 1;
    for (const [id, seq] of this.mine) if (seq < first) this.mine.delete(id);
    for (const seq of this.undone) if (seq < first) this.undone.delete(seq);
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
    const action: DoodleAction = targets ? { k: "undo", targets } : w.action;
    // (A restored undo by number is checked first: its targets may be in the picture now.)
    if (!targets && action.k === "undo" && this.check(this.role, action, "self")) return [];
    this.apply("host", w.id, action, this.last + 1, "own");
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
      if (!w.targetIds && w.action.k === "undo" && w.action.targets.some((t) => t <= this.start)) {
        // A restored undo by number whose target is in the picture now: nothing left to undo.
        this.pending = this.pending.filter((p) => p !== w);
        continue;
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
   * Puts a numbered action in the list. A partner's is checked first (not my own, nor the ones the host already
   * checked): a refused one keeps its number but does nothing. Returns why it was refused, if it was.
   */
  private apply(by: DoodleRole, id: number, action: DoodleAction, seq: number, trust: Trust) {
    const why =
      trust === "refused"
        ? "not what I sent"
        : trust === "partner" || trust === "claimed"
          ? this.check(by, action, trust)
          : null;
    const ok = why === null;
    let n = 0;
    if (ok && UNDOABLE.has(action.k)) {
      n = ++this.count[by];
      // #83 P28: counted once, as it gets its number (an undone one stays counted).
      this.tally.actions[by]++;
      if (action.k === "pic") this.tally.pictures[by]++;
    }
    if (ok && action.k === "clear") this.tally.clears++;
    if (ok && action.k === "undo") for (const t of action.targets) this.undone.add(t);
    if (ok && action.k === "clear") {
      // A clear starts both undo lists again (P22).
      this.start = seq;
      this.count = { host: 0, guest: 0 };
      this.redoStack = [];
    }
    if (ok && action.k === "paper") this.currentPaper = action.paper;
    const bytes = actionBytes(action);
    const own = trust === "own";
    this.list.push({ seq, by, id, action, n, ok, own, bytes });
    this.listBytes += bytes;
    this.last = seq;
    if (own) this.pending = this.pending.filter((w) => w.id !== id);
    // (Mine from before a reload can still be undone by me: it's in the list as mine on both screens.)
    if (ok && by === this.role && (own || trust === "claimed")) this.mine.set(id, seq);
    if (this.role === "host" && by === "guest") this.rememberGuest(id, seq);
    return why ?? undefined;
  }

  /** Host: one more of the guest's ids numbered (the last 500 kept, oldest dropped first). */
  private rememberGuest(id: number, seq: number) {
    this.guestIds.delete(id);
    this.guestIds.set(id, seq);
    while (this.guestIds.size > LIMITS.doodleNumberedIdsKept)
      this.guestIds.delete(this.guestIds.keys().next().value!);
  }

  /**
   * Why an action is refused, or null. A partner's (or one that only says it's mine) clear or paper: always (part 1:
   * it needs agreeing, part 3). Undo: only the sender's own, not undone, within their last 100; one that only says
   * it's mine can't take back what's mine by my own records. ("self": my own restored undo, checked before it goes.)
   */
  private check(
    by: DoodleRole,
    a: DoodleAction,
    from: "partner" | "claimed" | "self",
  ): string | null {
    if (a.k === "clear" || a.k === "paper") {
      if (from === "self") return null;
      // #83 P21: only the host numbers one; the guest takes it only for a request it agreed to (its own check).
      if (this.role === "host") return "only the host numbers a clear or paper";
      return this.settles?.(a) ? null : "a clear or paper needs agreeing";
    }
    if (a.k !== "undo") return checkHeavy(a);
    if (new Set(a.targets).size !== a.targets.length) return "the same action twice";
    for (const t of a.targets) {
      const e = this.get(t);
      if (!e || e.seq <= this.start) return "nothing to undo there";
      if (e.by !== by || (from === "claimed" && e.own)) return "not their own action";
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
    // #83: a clear or paper change goes in a whole page: my partner can't check a request it missed (P10 trusts the
    // page, as before).
    if (
      this.list.some(
        (e) => e.seq > have && e.ok && (e.action.k === "clear" || e.action.k === "paper"),
      )
    )
      return false;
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

const isId = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_ID;

/** The same action (as sent and as echoed back: key order aside; a pixel action's bytes too, byte for byte). */
function same(a: DoodleAction, b: DoodleAction): boolean {
  return canon(a) === canon(b) && sameBytes(binOf(a), binOf(b));
}
const binOf = (a: DoodleAction) => ("bin" in a ? a.bin : undefined);
function sameBytes(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}
function canon(v: unknown): string {
  if (v instanceof Uint8Array) return "bin";
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

function refuse(why: string): DoodleReceive {
  return { send: [], changed: false, rejected: why };
}
