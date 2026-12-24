import {
  samePaper,
  type DoodleAction,
  type DoodleMessage,
  type Paper,
  type RequestKind,
  type Wanted,
} from "./doodle";

/**
 * Doodle's Clear and Paper requests (#83 P21–P23, "Clear and Paper: requests over the direct channel" in
 * docs/specs/83-doodle-live.md). Pure: no timers, no channel. The caller (sync) passes in what arrives and sends what
 * comes out, in order with the rest of the channel's messages; the 1-a-second limit is the meter's, in the caller.
 *
 * - One request of each kind (Clear, Paper) at a time: a newer ask of the same kind, yours or theirs, replaces the
 *   waiting one. Both asking the same thing is agreed (pressing Clear while theirs waits is your Agree).
 * - The host's browser referees: when it has seen a request and an Agree (its own request and the guest's `agree`,
 *   the guest's request and its own Agree, or both asking the same), `settle` is the clear or paper to number now,
 *   naming the request it settles. The host never sends `agree`: its numbering is its Agree.
 * - The guest's browser checks it agreed (`settles`): a numbered clear or paper counts only for a host request it
 *   agreed to, or one of its own with exactly those words; each at most once.
 * - The host's order decides every race. So a guest's own request it took back or replaced can still be settled if
 *   the host numbered it before it heard (it's the guest's own words: "a Cancel after it was numbered is too late");
 *   once the host's order has passed it (a settlement of that kind, the host's Not now), never again.
 */

type Settling = Extract<DoodleAction, { k: "clear" | "paper" }>;
type Role = "host" | "guest";
export type RequestMessage = Extract<DoodleMessage, { t: "ask" | "agree" | "no" | "cancel" }>;

export interface RequestResult {
  /** Messages to send, in order. */
  send: DoodleMessage[];
  /** Host: the clear or paper to number now (`ledger.local`): it settles an agreed request. */
  settle?: Settling;
  /** Whether what's shown changed. */
  changed: boolean;
  /** Why what arrived was ignored (counted toward the cut-off, P7). */
  rejected?: string;
}

/** What each screen shows: your own waiting request (Waiting…, Cancel) and your partner's (Not now, Agree). */
export interface RequestsShown {
  clear: { mine: boolean; theirs: boolean };
  paper: { mine: Paper | null; theirs: Paper | null };
}

interface Req {
  id: number;
  what: Wanted;
}
/** A host request the guest agreed to, and the guest's own newest id of that kind then (what the agree passes). */
interface Agreed extends Req {
  ownUpTo: number;
}

const KINDS: readonly RequestKind[] = ["clear", "paper"];
/** The guest's own requests still open for the host to settle (in a race), and agreed ones, each kind: at most. */
const KEPT = 8;
const MAX_ID = 2 ** 31 - 1;

const sameWhat = (a: Wanted, b: Wanted) =>
  a.k === b.k && (a.k === "clear" || samePaper(a.paper, (b as { paper: Paper }).paper));

const none = (): RequestResult => ({ send: [], changed: false });
const ignore = (why: string): RequestResult => ({ send: [], changed: false, rejected: why });

export class DoodleRequests {
  readonly role: Role;
  readonly page: number;
  private nextId: number;
  /** The partner's ask ids only grow (on one connection): the last one seen. */
  private lastTheirs = 0;
  private mine: Record<RequestKind, Req | null> = { clear: null, paper: null };
  private theirs: Record<RequestKind, Req | null> = { clear: null, paper: null };
  /** Guest: my own asks the host may still settle (not yet passed in its order), oldest first. */
  private open: Record<RequestKind, Req[]> = { clear: [], paper: [] };
  /** Guest: the host's requests I agreed to (an Agree, or asking the same), not yet settled or taken back. */
  private agreed: Record<RequestKind, Agreed[]> = { clear: [], paper: [] };

  constructor({ role, page, firstId }: { role: Role; page: number; firstId?: number }) {
    this.role = role;
    this.page = page;
    this.nextId = firstId ?? 1 + Math.floor(Math.random() * 2 ** 30);
  }

  // --- What I press ---

  /** Clear, or "Change the paper": asks (or, if my partner's same request waits, agrees to it). */
  ask(what: Wanted): RequestResult {
    const k = what.k;
    const t = this.theirs[k];
    if (t && sameWhat(t.what, what)) return this.agree(k);
    const m = this.mine[k];
    if (m && sameWhat(m.what, what)) return none();
    const id = this.takeId();
    this.mine[k] = { id, what };
    // A newer ask replaces the waiting one, yours or theirs (theirs isn't agreed to).
    this.theirs[k] = null;
    if (this.role === "guest") this.keep(this.open[k], { id, what });
    return { send: [{ t: "ask", p: this.page, id, what }], changed: true };
  }

  /** Agree to my partner's waiting request of this kind. */
  agree(k: RequestKind): RequestResult {
    const t = this.theirs[k];
    if (!t) return none();
    this.theirs[k] = null;
    if (this.role === "host") {
      this.mine[k] = null;
      return { send: [], changed: true, settle: settling(t, "guest") };
    }
    this.keep(this.agreed[k], { ...t, ownUpTo: this.ownNewest(k) });
    return { send: [{ t: "agree", p: this.page, id: t.id }], changed: true };
  }

  /** Not now: my partner's waiting request goes, on both screens. */
  notNow(k: RequestKind): RequestResult {
    const t = this.theirs[k];
    if (!t) return none();
    this.theirs[k] = null;
    return { send: [{ t: "no", p: this.page, id: t.id }], changed: true };
  }

  /** Cancel: my own waiting request goes, on both screens. */
  cancel(k: RequestKind): RequestResult {
    const m = this.mine[k];
    if (!m) return none();
    this.mine[k] = null;
    // (Guest: it stays open for the host to settle, if it already had: the host's order decides.)
    return { send: [{ t: "cancel", p: this.page, id: m.id }], changed: true };
  }

  // --- What arrives ---

  receive(m: RequestMessage): RequestResult {
    if (m.p !== this.page) return ignore("for another page");
    switch (m.t) {
      case "ask":
        return this.theirAsk(m.id, m.what);
      case "agree":
        return this.theirAgree(m.id);
      case "no":
        return this.theirNo(m.id);
      case "cancel":
        return this.theirCancel(m.id);
    }
  }

  private theirAsk(id: number, what: Wanted): RequestResult {
    if (id <= this.lastTheirs) return ignore("a request id that went back");
    this.lastTheirs = id;
    const k = what.k;
    const m = this.mine[k];
    const same = m !== null && sameWhat(m.what, what);
    if (this.role === "host") {
      if (same) {
        // Both asked the same thing: agreed. (The guest's request is settled: its own words, always taken.)
        this.mine[k] = null;
        this.theirs[k] = null;
        return { send: [], changed: true, settle: settling({ id, what }, "guest") };
      }
      this.theirs[k] = { id, what };
      this.mine[k] = null;
      return { send: [], changed: true };
    }
    // Guest: the host's older requests of this kind are gone in its order.
    this.agreed[k] = [];
    if (same) {
      // Crossing asks for the same thing: agreed; the host numbers mine when mine reaches it. (Mine stays shown.)
      this.keep(this.agreed[k], { id, what, ownUpTo: this.ownNewest(k) });
      this.theirs[k] = null;
      return { send: [], changed: false };
    }
    this.theirs[k] = { id, what };
    this.mine[k] = null; // (shown replaced; still open, in case the host settled it first)
    return { send: [], changed: true };
  }

  private theirAgree(id: number): RequestResult {
    if (this.role === "guest") return ignore("the host's numbering is its agree");
    for (const k of KINDS) {
      const m = this.mine[k];
      if (m?.id === id) {
        this.mine[k] = null;
        this.theirs[k] = null;
        return { send: [], changed: true, settle: settling(m, "host") };
      }
    }
    return ignore("an agree for no request that's waiting");
  }

  private theirNo(id: number): RequestResult {
    for (const k of KINDS) {
      // (The host said Not now: passed in its order, so never settled after.)
      if (this.role === "guest") this.open[k] = this.open[k].filter((o) => o.id !== id);
      if (this.mine[k]?.id === id) {
        this.mine[k] = null;
        return { send: [], changed: true };
      }
    }
    return ignore("a no for no request that's waiting");
  }

  private theirCancel(id: number): RequestResult {
    let agreed = false;
    for (const k of KINDS) {
      const before = this.agreed[k].length;
      this.agreed[k] = this.agreed[k].filter((a) => a.id !== id);
      agreed ||= this.agreed[k].length !== before;
      if (this.theirs[k]?.id === id) {
        this.theirs[k] = null;
        return { send: [], changed: true };
      }
    }
    return agreed ? none() : ignore("a cancel for no request that's waiting");
  }

  // --- The guest's check ---

  /**
   * Guest: whether a numbered clear or paper settles a request I agreed to (a host request I agreed to, or my own
   * with exactly those words). Yes settles it: never again, nor anything older of that kind. The host: never (only
   * the host numbers).
   */
  settles(a: DoodleAction): boolean {
    if (this.role !== "guest" || (a.k !== "clear" && a.k !== "paper") || !a.req) return false;
    const k = a.k;
    const what: Wanted = a.k === "clear" ? { k: "clear" } : { k: "paper", paper: a.paper };
    const { by, id } = a.req;
    let upTo: number;
    if (by === "guest") {
      const o = this.open[k].find((r) => r.id === id);
      if (!o || !sameWhat(o.what, what)) return false;
      upTo = id;
    } else {
      const g = this.agreed[k].find((r) => r.id === id);
      if (!g || !sameWhat(g.what, what)) return false;
      upTo = g.ownUpTo;
    }
    // Settled: in the host's order everything waiting of this kind then is gone.
    this.open[k] = this.open[k].filter((o) => o.id > upTo);
    this.agreed[k] = [];
    this.theirs[k] = null;
    const m = this.mine[k];
    if (m && m.id <= upTo) this.mine[k] = null;
    return true;
  }

  /** The channel dropped, my partner left, or the page changed: every request goes (each browser its own copy). */
  drop() {
    // (A new connection may be a reloaded partner, its ids starting anywhere: they only grow within one. Review H1.)
    this.lastTheirs = 0;
    for (const k of KINDS) {
      this.mine[k] = null;
      this.theirs[k] = null;
      this.open[k] = [];
      this.agreed[k] = [];
    }
  }

  shown(): RequestsShown {
    const paper = (r: Req | null) => (r?.what.k === "paper" ? r.what.paper : null);
    return {
      clear: { mine: this.mine.clear !== null, theirs: this.theirs.clear !== null },
      paper: { mine: paper(this.mine.paper), theirs: paper(this.theirs.paper) },
    };
  }

  /** How much is kept (for tests: bounded however many requests). */
  memory() {
    return {
      open: this.open.clear.length + this.open.paper.length,
      agreed: this.agreed.clear.length + this.agreed.paper.length,
    };
  }

  private takeId(): number {
    const id = this.nextId;
    this.nextId = this.nextId >= MAX_ID ? 1 : this.nextId + 1;
    return id;
  }

  /** My newest own ask of this kind (0: none). */
  private ownNewest(k: RequestKind): number {
    return this.open[k][this.open[k].length - 1]?.id ?? 0;
  }

  private keep<T>(list: T[], item: T) {
    list.push(item);
    while (list.length > KEPT) list.shift();
  }
}

function settling(r: Req, by: Role): Settling {
  const req = { by, id: r.id };
  return r.what.k === "clear" ? { k: "clear", req } : { k: "paper", paper: r.what.paper, req };
}
