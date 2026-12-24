import { describe, expect, it } from "vitest";
import {
  DoodleLedger,
  DoodleMeter,
  DoodleRequests,
  encodePoints,
  parseDoodleMessage,
  encodeDoodleMessage,
  type DoodleAction,
  type DoodleMessage,
  type Paper,
  type RequestMessage,
  type RequestResult,
  type Role,
} from "./index";

/**
 * #83 P21–P23 (docs/specs/83-doodle-live.md, "Clear and Paper: requests over the direct channel"): Clear and Paper
 * need both of you. The messages `ask`, `agree`, `no` and `cancel`; one request of each kind at a time each way, a
 * newer ask replacing the waiting one (yours or theirs); both asking the same is agreed; the host's browser referees
 * and numbers a clear or paper naming the request it settles; the guest's browser checks it agreed; settled once; the
 * host's order decides every race; everything dropped when the channel drops. (Tests written before the code.)
 */

const PAGE = 7;
const NIGHT: Paper = { tone: "night", pattern: "blank" };
const NIGHT_GRID: Paper = { tone: "night", pattern: "grid" };
const WHITE_LINED: Paper = { tone: "white", pattern: "lined" };
const WHITE: Paper = { tone: "white", pattern: "blank" };

const st = (i: number): DoodleAction => ({
  k: "stroke",
  tool: "brush",
  colour: "#2f62d6",
  size: 18,
  pts: encodePoints([[(i % 10000) / 10000, 0.5]]),
});

/** One browser: its numbered list and its requests, joined as the sync joins them. */
class Side {
  readonly req: DoodleRequests;
  readonly ledger: DoodleLedger;
  /** Every request message this side's requests refused (counted toward the cut-off). */
  rejected: string[] = [];
  constructor(
    readonly role: Role,
    firstId: number,
  ) {
    this.req = new DoodleRequests({ role, page: PAGE, firstId });
    this.ledger = new DoodleLedger({
      role,
      page: PAGE,
      firstId: firstId + 100_000,
      settles: (a) => this.req.settles(a),
    });
  }
}

/** A host and a guest over an ordered channel each way (a drop loses what's in flight, and every request). */
class Couple {
  host = new Side("host", 1000);
  guest = new Side("guest", 5000);
  toHost: DoodleMessage[] = [];
  toGuest: DoodleMessage[] = [];
  up = false;
  /**
   * What each person really did, as "asker:id": their own asks, and the partner's requests they agreed to (an
   * Agree, or asking the same). Kept by the harness from what was sent, not from the requests' own state.
   */
  consent = { host: new Set<string>(), guest: new Set<string>() };
  side(r: Role) {
    return r === "host" ? this.host : this.guest;
  }
  /** What `from` produced, on the wire (through the text encoding, as the real channel). */
  send(from: Role, ms: DoodleMessage[]) {
    const other: Role = from === "host" ? "guest" : "host";
    for (const m of ms) {
      if (m.t === "ask") this.consent[from].add(`${from}:${m.id}`);
      if (m.t === "agree") this.consent[from].add(`${other}:${m.id}`);
    }
    if (!this.up) return;
    const q = from === "host" ? this.toGuest : this.toHost;
    for (const m of ms) {
      const back = parseDoodleMessage(encodeDoodleMessage(m));
      expect(back, `a message that doesn't parse: ${JSON.stringify(m)}`).not.toBeNull();
      q.push(back!);
    }
  }
  /**
   * What a request call produced: its messages, and on the host the clear or paper it now numbers. `local`: the host
   * pressed something (Agree, or asked the same), so it consents to what it settles.
   */
  did(by: Role, r: RequestResult, local = true) {
    this.send(by, r.send);
    if (r.settle) {
      expect(by).toBe("host");
      if (local && r.settle.req) this.consent.host.add(`${r.settle.req.by}:${r.settle.req.id}`);
      const n = this.host.ledger.local(r.settle);
      expect(n, "the host numbers what it settled").not.toBeNull();
      this.send("host", n!.send);
    }
    return r;
  }
  connect() {
    this.up = true;
    this.send("host", this.host.ledger.connected(true));
    this.send("guest", this.guest.ledger.connected(true));
    this.pump();
  }
  drop() {
    this.up = false;
    this.toHost.length = 0;
    this.toGuest.length = 0;
    for (const s of [this.host, this.guest]) {
      s.ledger.connected(false);
      s.req.drop();
    }
  }
  deliver(to: Role) {
    const q = to === "host" ? this.toHost : this.toGuest;
    const m = q.shift();
    if (!m) return;
    const me = this.side(to);
    if (m.t === "ask" || m.t === "agree" || m.t === "no" || m.t === "cancel") {
      // (The host asked the very same thing already: both asking the same is its consent.)
      const mine = m.t === "ask" ? me.req.shown()[m.what.k].mine : null;
      const same =
        m.t === "ask" &&
        (m.what.k === "clear"
          ? mine === true
          : JSON.stringify(mine) === JSON.stringify(m.what.paper));
      const r = me.req.receive(m);
      if (same && r.settle?.req) this.consent[to].add(`${r.settle.req.by}:${r.settle.req.id}`);
      this.did(to, r, false);
      if (r.rejected) me.rejected.push(r.rejected);
    } else if (m.t === "hello") {
      const r = me.ledger.onHello(m);
      if (r.sendPage) {
        // (As the sync does: the whole page, then both start again from it.)
        const page = { seq: me.ledger.lastSeq(), paper: me.ledger.paper() };
        me.ledger.loadPage(page.seq, page.paper);
        this.send(to, [{ t: "page", p: PAGE, seq: page.seq, size: 1, paper: page.paper }]);
      }
      this.send(to, r.send);
    } else if (m.t === "page") {
      if (me.ledger.wantsPage(m.seq)) this.send(to, me.ledger.loadPage(m.seq, m.paper));
    } else {
      this.send(to, me.ledger.receive(m).send);
    }
  }
  pump(order: "host" | "guest" | (() => number) = "host") {
    for (let guard = 0; this.toHost.length || this.toGuest.length; guard++) {
      if (guard > 10_000) throw new Error("never settled");
      const first = typeof order === "function" ? (order() < 0.5 ? "host" : "guest") : order;
      const to = !this.toHost.length ? "guest" : !this.toGuest.length ? "host" : first;
      this.deliver(to);
    }
  }
  /** Both screens: the same numbered list, the same paper. */
  same() {
    expect(this.guest.ledger.committed()).toEqual(this.host.ledger.committed());
    expect(this.guest.ledger.paper()).toEqual(this.host.ledger.paper());
    expect(this.guest.ledger.lastSeq()).toBe(this.host.ledger.lastSeq());
  }
  /** Every clear and paper change either list took: both people consented to the request it settles. */
  audit(why: string) {
    let n = 0;
    for (const s of [this.host, this.guest])
      for (const e of s.ledger.history()) {
        if (!e.ok || (e.action.k !== "clear" && e.action.k !== "paper")) continue;
        const req = e.action.req;
        expect(req, `${why}: a clear or paper without its request`).toBeDefined();
        const tag = `${req!.by}:${req!.id}`;
        expect(this.consent.host.has(tag) && this.consent.guest.has(tag), `${why}: ${tag}`).toBe(
          true,
        );
        n++;
      }
    return n;
  }
}

function couple() {
  const c = new Couple();
  c.connect();
  return c;
}

/** Draws a stroke on each side (so a clear has something to empty). */
function drawBoth(c: Couple) {
  c.send("host", c.host.ledger.local(st(1))!.send);
  c.send("guest", c.guest.ledger.local(st(2))!.send);
  c.pump();
  expect(c.host.ledger.visible()).toHaveLength(2);
}

describe("#83 P21: the request messages", () => {
  it("P21: ask, agree, no and cancel each name the page and parse; anything else doesn't", () => {
    const good: DoodleMessage[] = [
      { t: "ask", p: PAGE, id: 3, what: { k: "clear" } },
      { t: "ask", p: PAGE, id: 4, what: { k: "paper", paper: NIGHT_GRID } },
      { t: "agree", p: PAGE, id: 3 },
      { t: "no", p: PAGE, id: 3 },
      { t: "cancel", p: PAGE, id: 3 },
    ];
    for (const m of good) expect(parseDoodleMessage(JSON.stringify(m))).toEqual(m);
    const bad = [
      { t: "ask", id: 3, what: { k: "clear" } }, // no page
      { t: "ask", p: PAGE, id: 0, what: { k: "clear" } }, // id from 1
      { t: "ask", p: PAGE, id: 3, what: { k: "finish" } }, // Finish goes through the room
      { t: "ask", p: PAGE, id: 3, what: { k: "paper" } }, // which paper?
      { t: "ask", p: PAGE, id: 3, what: { k: "paper", paper: { tone: "red", pattern: "blank" } } },
      { t: "agree", p: PAGE },
      { t: "no", p: PAGE, id: 1.5 },
      { t: "cancel", p: PAGE, id: -1 },
    ];
    for (const m of bad)
      expect(parseDoodleMessage(JSON.stringify(m)), JSON.stringify(m)).toBeNull();
  });

  it("P21: a clear or paper action names the request it settles (who asked, and its id)", () => {
    const m = {
      t: "act",
      p: PAGE,
      id: 9,
      by: "host",
      seq: 3,
      a: { k: "paper", paper: NIGHT, req: { by: "guest", id: 5001 } },
    };
    expect(parseDoodleMessage(JSON.stringify(m))).toEqual(m);
    const wrong = { ...m, a: { k: "clear", req: { by: "someone", id: 5001 } } };
    expect(parseDoodleMessage(JSON.stringify(wrong))).toBeNull();
  });

  it("P21: request ids grow from where they start, one counter for both kinds", () => {
    const r = new DoodleRequests({ role: "guest", page: PAGE, firstId: 40 });
    const a = r.ask({ k: "clear" }).send[0] as Extract<DoodleMessage, { t: "ask" }>;
    const b = r.ask({ k: "paper", paper: NIGHT }).send[0] as Extract<DoodleMessage, { t: "ask" }>;
    expect([a.id, b.id]).toEqual([40, 41]);
    // Random by default (as the actions' ids).
    const ids = new Set(
      Array.from({ length: 5 }, () => {
        const x = new DoodleRequests({ role: "host", page: PAGE });
        return (x.ask({ k: "clear" }).send[0] as { id: number }).id;
      }),
    );
    expect(ids.size).toBeGreaterThan(1);
  });
});

describe("#83 P21, P22: Clear, asked and agreed", () => {
  it("P21: the guest asks: the guest sees its own waiting, the host sees the guest's request", () => {
    const c = couple();
    c.did("guest", c.guest.req.ask({ k: "clear" }));
    c.pump();
    expect(c.guest.req.shown().clear).toEqual({ mine: true, theirs: false });
    expect(c.host.req.shown().clear).toEqual({ mine: false, theirs: true });
  });

  it("P22: the host agrees to the guest's Clear: one numbered clear, the page empty on both", () => {
    const c = couple();
    drawBoth(c);
    c.did("guest", c.guest.req.ask({ k: "clear" }));
    c.pump();
    const r = c.did("host", c.host.req.agree("clear"));
    expect(r.settle?.k).toBe("clear");
    c.pump();
    expect(c.host.ledger.visible()).toEqual([]);
    expect(c.guest.ledger.visible()).toEqual([]);
    expect(c.guest.ledger.stats().clears).toBe(1);
    c.same();
    expect(c.guest.req.shown().clear).toEqual({ mine: false, theirs: false });
    expect(c.host.req.shown().clear).toEqual({ mine: false, theirs: false });
    expect(c.guest.rejected).toEqual([]);
  });

  it("P22: the guest agrees to the host's Clear: the host numbers it, the guest takes it", () => {
    const c = couple();
    drawBoth(c);
    c.did("host", c.host.req.ask({ k: "clear" }));
    c.pump();
    expect(c.guest.req.shown().clear).toEqual({ mine: false, theirs: true });
    expect(c.host.ledger.visible()).toHaveLength(2); // nothing yet: it waits for the guest
    c.did("guest", c.guest.req.agree("clear"));
    c.pump();
    expect(c.host.ledger.visible()).toEqual([]);
    c.same();
  });

  it("P21: pressing Clear while your partner's Clear waits is your Agree (both ask the same)", () => {
    const c = couple();
    drawBoth(c);
    c.did("host", c.host.req.ask({ k: "clear" }));
    c.pump();
    const r = c.did("guest", c.guest.req.ask({ k: "clear" }));
    expect(r.send).toEqual([{ t: "agree", p: PAGE, id: expect.any(Number) }]);
    c.pump();
    expect(c.guest.ledger.visible()).toEqual([]);
    c.same();
  });

  it("P21: both press Clear at the same instant (crossing): agreed, numbered once, in both orders", () => {
    for (const order of ["host", "guest"] as const) {
      const c = couple();
      drawBoth(c);
      c.did("host", c.host.req.ask({ k: "clear" }));
      c.did("guest", c.guest.req.ask({ k: "clear" }));
      c.pump(order);
      expect(c.host.ledger.stats().clears, order).toBe(1);
      expect(c.host.ledger.visible()).toEqual([]);
      c.same();
      expect(c.host.req.shown().clear).toEqual({ mine: false, theirs: false });
      expect(c.guest.req.shown().clear).toEqual({ mine: false, theirs: false });
    }
  });

  it("P21: Not now drops it on both screens; nothing is cleared", () => {
    const c = couple();
    drawBoth(c);
    c.did("guest", c.guest.req.ask({ k: "clear" }));
    c.pump();
    c.did("host", c.host.req.notNow("clear"));
    c.pump();
    expect(c.guest.req.shown().clear).toEqual({ mine: false, theirs: false });
    expect(c.host.req.shown().clear).toEqual({ mine: false, theirs: false });
    expect(c.host.ledger.visible()).toHaveLength(2);
    c.same();
    // And the other way.
    c.did("host", c.host.req.ask({ k: "clear" }));
    c.pump();
    c.did("guest", c.guest.req.notNow("clear"));
    c.pump();
    expect(c.host.req.shown().clear.mine).toBe(false);
    expect(c.host.ledger.visible()).toHaveLength(2);
  });

  it("P21: Cancel takes your own back on both screens", () => {
    const c = couple();
    c.did("guest", c.guest.req.ask({ k: "clear" }));
    c.pump();
    c.did("guest", c.guest.req.cancel("clear"));
    c.pump();
    expect(c.host.req.shown().clear.theirs).toBe(false);
    expect(c.guest.req.shown().clear.mine).toBe(false);
    // An Agree with nothing waiting does nothing.
    expect(c.did("host", c.host.req.agree("clear")).settle).toBeUndefined();
  });
});

describe("#83 P21, P23: Paper", () => {
  it("P23: one request for the colour and the pattern; agreed, the paper changes on both", () => {
    const c = couple();
    c.did("host", c.host.req.ask({ k: "paper", paper: NIGHT_GRID }));
    c.pump();
    expect(c.guest.req.shown().paper).toEqual({ mine: null, theirs: NIGHT_GRID });
    expect(c.host.req.shown().paper).toEqual({ mine: NIGHT_GRID, theirs: null });
    c.did("guest", c.guest.req.agree("paper"));
    c.pump();
    expect(c.host.ledger.paper()).toEqual(NIGHT_GRID);
    expect(c.guest.ledger.paper()).toEqual(NIGHT_GRID);
    c.same();
  });

  it("P21: a newer paper request replaces the waiting one (theirs): the pop-up just has the new words", () => {
    const c = couple();
    c.did("guest", c.guest.req.ask({ k: "paper", paper: NIGHT }));
    c.pump();
    c.did("guest", c.guest.req.ask({ k: "paper", paper: NIGHT_GRID }));
    c.pump();
    expect(c.host.req.shown().paper.theirs).toEqual(NIGHT_GRID);
    expect(c.guest.req.shown().paper.mine).toEqual(NIGHT_GRID);
    c.did("host", c.host.req.agree("paper"));
    c.pump();
    expect(c.guest.ledger.paper()).toEqual(NIGHT_GRID);
    c.same();
  });

  it("P21: your newer paper request replaces your partner's waiting one (yours or theirs)", () => {
    const c = couple();
    c.did("host", c.host.req.ask({ k: "paper", paper: NIGHT }));
    c.pump();
    c.did("guest", c.guest.req.ask({ k: "paper", paper: WHITE_LINED }));
    c.pump();
    expect(c.guest.req.shown().paper).toEqual({ mine: WHITE_LINED, theirs: null });
    expect(c.host.req.shown().paper).toEqual({ mine: null, theirs: WHITE_LINED });
  });

  it("P21: asking for the same paper your partner asked for is agreeing", () => {
    const c = couple();
    c.did("guest", c.guest.req.ask({ k: "paper", paper: NIGHT }));
    c.pump();
    const r = c.did("host", c.host.req.ask({ k: "paper", paper: NIGHT }));
    expect(r.settle).toMatchObject({ k: "paper", paper: NIGHT });
    c.pump();
    expect(c.guest.ledger.paper()).toEqual(NIGHT);
    c.same();
  });

  it("P21: Clear and Paper are independent: both can wait at once", () => {
    const c = couple();
    c.did("guest", c.guest.req.ask({ k: "clear" }));
    c.did("guest", c.guest.req.ask({ k: "paper", paper: NIGHT }));
    c.pump();
    expect(c.host.req.shown()).toEqual({
      clear: { mine: false, theirs: true },
      paper: { mine: null, theirs: NIGHT },
    });
    c.did("host", c.host.req.agree("paper"));
    c.pump();
    expect(c.host.req.shown().clear.theirs).toBe(true);
    expect(c.guest.req.shown().clear.mine).toBe(true);
    c.same();
  });
});

describe("#83 P21: settled once, and the races (the host's order decides)", () => {
  it("race: the guest's Cancel and the host's Agree at once: whichever the host saw first wins, on both", () => {
    // The Agree first (a Cancel after it was numbered is too late: the page clears on both).
    const c = couple();
    drawBoth(c);
    c.did("guest", c.guest.req.ask({ k: "clear" }));
    c.pump();
    c.did("host", c.host.req.agree("clear"));
    c.did("guest", c.guest.req.cancel("clear"));
    c.pump("guest");
    expect(c.guest.ledger.visible()).toEqual([]);
    c.same();
    // The Cancel first: the host's Agree came after it, so it counts for nothing.
    const d = couple();
    drawBoth(d);
    d.did("guest", d.guest.req.ask({ k: "clear" }));
    d.pump();
    d.did("guest", d.guest.req.cancel("clear"));
    d.pump();
    expect(d.did("host", d.host.req.agree("clear")).settle).toBeUndefined();
    d.pump();
    expect(d.host.ledger.visible()).toHaveLength(2);
    d.same();
  });

  it("race: the host's Cancel and the guest's Agree at once, in both orders: identical pages", () => {
    for (const order of ["host", "guest"] as const) {
      const c = couple();
      drawBoth(c);
      c.did("host", c.host.req.ask({ k: "clear" }));
      c.pump();
      c.did("guest", c.guest.req.agree("clear"));
      c.did("host", c.host.req.cancel("clear"));
      c.pump(order);
      // The host saw its own Cancel first: the Agree is for nothing.
      expect(c.host.ledger.visible(), order).toHaveLength(2);
      c.same();
      expect(c.guest.req.shown().clear).toEqual({ mine: false, theirs: false });
    }
  });

  it("race: a newer paper request crossing an Agree for the older one: the host's order, both pages the same", () => {
    for (const order of ["host", "guest"] as const) {
      // The guest asks Night; the host agrees while the guest changes it to Night, grid.
      const c = couple();
      c.did("guest", c.guest.req.ask({ k: "paper", paper: NIGHT }));
      c.pump();
      c.did("host", c.host.req.agree("paper"));
      c.did("guest", c.guest.req.ask({ k: "paper", paper: NIGHT_GRID }));
      c.pump(order);
      expect(c.host.ledger.paper()).toEqual(NIGHT);
      c.same();
      // The newer one still waits, on both.
      expect(c.host.req.shown().paper.theirs).toEqual(NIGHT_GRID);
      expect(c.guest.req.shown().paper.mine).toEqual(NIGHT_GRID);
      // The host's own: it asks Night; the guest agrees while the host changes it to White, lined.
      const d = couple();
      d.did("host", d.host.req.ask({ k: "paper", paper: NIGHT }));
      d.pump();
      d.did("guest", d.guest.req.agree("paper"));
      d.did("host", d.host.req.ask({ k: "paper", paper: WHITE_LINED }));
      d.pump(order);
      expect(d.host.ledger.paper(), order).toEqual(WHITE);
      d.same();
      expect(d.guest.req.shown().paper.theirs).toEqual(WHITE_LINED);
    }
  });

  it("race: both ask for different papers at once: nothing changes; both pages the same", () => {
    for (const order of ["host", "guest"] as const) {
      const c = couple();
      c.did("host", c.host.req.ask({ k: "paper", paper: NIGHT }));
      c.did("guest", c.guest.req.ask({ k: "paper", paper: WHITE_LINED }));
      c.pump(order);
      expect(c.host.ledger.paper()).toEqual(WHITE);
      c.same();
      // The host saw the guest's ask after its own: the guest's is the waiting one there, and its Agree settles it.
      c.did("host", c.host.req.agree("paper"));
      c.pump(order);
      expect(c.guest.ledger.paper()).toEqual(WHITE_LINED);
      c.same();
    }
  });

  it("attack: an Agree replayed for an old, replaced or taken-back request counts for nothing", () => {
    const c = couple();
    c.did("host", c.host.req.ask({ k: "paper", paper: NIGHT }));
    c.pump();
    expect(c.guest.req.shown().paper.theirs).toEqual(NIGHT);
    // The host's Night was asked with some id: find it from the message the guest's Agree would send.
    const agreeOld = c.guest.req.agree("paper").send[0] as Extract<DoodleMessage, { t: "agree" }>;
    // (Not sent yet.) The host replaces it, then the old Agree arrives.
    c.did("host", c.host.req.ask({ k: "paper", paper: NIGHT_GRID }));
    const r = c.host.req.receive(agreeOld);
    expect(r.settle).toBeUndefined();
    expect(r.rejected).toBeTruthy();
    // Settled once: after it's numbered, the same Agree again does nothing.
    c.pump();
    c.did("guest", c.guest.req.agree("paper"));
    c.pump();
    expect(c.host.ledger.paper()).toEqual(NIGHT_GRID);
    const agreeAgain: RequestMessage = { t: "agree", p: PAGE, id: agreeOld.id + 1 };
    expect(c.host.req.receive(agreeAgain).settle).toBeUndefined();
    expect(c.host.ledger.stats().clears).toBe(0);
  });

  it("P7: an agree, no or cancel for no request that's waiting is ignored and counted", () => {
    for (const role of ["host", "guest"] as const) {
      const r = new DoodleRequests({ role, page: PAGE, firstId: 1 });
      for (const t of ["agree", "no", "cancel"] as const) {
        const out = r.receive({ t, p: PAGE, id: 777 });
        expect(out.rejected, `${role} ${t}`).toBeTruthy();
        expect(out.send).toEqual([]);
        expect(out.settle).toBeUndefined();
        expect(out.changed).toBe(false);
      }
    }
  });

  it("P1: a request for another page is ignored and counted", () => {
    const r = new DoodleRequests({ role: "host", page: PAGE, firstId: 1 });
    const out = r.receive({ t: "ask", p: PAGE + 1, id: 9, what: { k: "clear" } });
    expect(out.rejected).toBeTruthy();
    expect(r.shown().clear.theirs).toBe(false);
  });

  it("P21: a partner's ask id only grows: one that goes back is ignored and counted", () => {
    const r = new DoodleRequests({ role: "host", page: PAGE, firstId: 1 });
    expect(r.receive({ t: "ask", p: PAGE, id: 50, what: { k: "clear" } }).rejected).toBeUndefined();
    r.receive({ t: "cancel", p: PAGE, id: 50 });
    const again = r.receive({ t: "ask", p: PAGE, id: 50, what: { k: "clear" } });
    expect(again.rejected).toBeTruthy();
    expect(r.shown().clear.theirs).toBe(false);
  });

  it("P21: the guest never sends an agree the host could mistake: the host's numbering is its agree (host agree to the guest is ignored)", () => {
    const g = new DoodleRequests({ role: "guest", page: PAGE, firstId: 1 });
    const ask = g.ask({ k: "clear" }).send[0] as Extract<DoodleMessage, { t: "ask" }>;
    const out = g.receive({ t: "agree", p: PAGE, id: ask.id });
    expect(out.rejected).toBeTruthy();
    expect(g.shown().clear.mine).toBe(true);
  });
});

describe("#83 P21: the guest's browser checks it agreed (a modified host)", () => {
  /** A guest whose host is a script: what it numbers goes straight to the guest's ledger. */
  function scripted() {
    const g = new Side("guest", 5000);
    g.ledger.connected(true);
    g.ledger.onHello({ t: "hello", p: PAGE, have: 0, caught: true });
    let seq = 0;
    const number = (a: DoodleAction) =>
      g.ledger.receive({ t: "act", p: PAGE, id: 900 + seq, by: "host", seq: ++seq, a });
    g.ledger.receive({ t: "act", p: PAGE, id: 1, by: "host", seq: ++seq, a: st(1) });
    return { g, number };
  }

  it("attack: a clear or paper nobody asked for is refused and counted; it keeps its number, nothing changes", () => {
    const { g, number } = scripted();
    expect(number({ k: "clear" }).rejected).toBeTruthy();
    expect(number({ k: "clear", req: { by: "host", id: 4 } }).rejected).toBeTruthy();
    expect(number({ k: "clear", req: { by: "guest", id: 5000 } }).rejected).toBeTruthy();
    expect(number({ k: "paper", paper: NIGHT, req: { by: "host", id: 4 } }).rejected).toBeTruthy();
    expect(g.ledger.visible()).toHaveLength(1);
    expect(g.ledger.paper()).toEqual(WHITE);
    // What comes after still lands.
    expect(number(st(9)).rejected).toBeUndefined();
    expect(g.ledger.visible()).toHaveLength(2);
  });

  it("attack: the host's request the guest saw but didn't agree to (or said Not now) is refused", () => {
    const { g, number } = scripted();
    g.req.receive({ t: "ask", p: PAGE, id: 10, what: { k: "clear" } });
    expect(number({ k: "clear", req: { by: "host", id: 10 } }).rejected).toBeTruthy();
    g.req.notNow("clear");
    expect(number({ k: "clear", req: { by: "host", id: 10 } }).rejected).toBeTruthy();
    expect(g.ledger.visible()).toHaveLength(1);
  });

  it("the host's request the guest agreed to is taken, once; a second settling it is refused", () => {
    const { g, number } = scripted();
    g.req.receive({ t: "ask", p: PAGE, id: 10, what: { k: "clear" } });
    g.req.agree("clear");
    expect(number({ k: "clear", req: { by: "host", id: 10 } }).rejected).toBeUndefined();
    expect(g.ledger.visible()).toEqual([]);
    number(st(3));
    expect(number({ k: "clear", req: { by: "host", id: 10 } }).rejected).toBeTruthy();
    expect(g.ledger.visible()).toHaveLength(1);
  });

  it("attack: a different paper from the one agreed to is refused (exactly those words)", () => {
    const { g, number } = scripted();
    g.req.receive({ t: "ask", p: PAGE, id: 10, what: { k: "paper", paper: NIGHT } });
    g.req.agree("paper");
    expect(
      number({ k: "paper", paper: NIGHT_GRID, req: { by: "host", id: 10 } }).rejected,
    ).toBeTruthy();
    // Nor a clear for a paper request.
    expect(number({ k: "clear", req: { by: "host", id: 10 } }).rejected).toBeTruthy();
    expect(g.ledger.paper()).toEqual(WHITE);
    expect(
      number({ k: "paper", paper: NIGHT, req: { by: "host", id: 10 } }).rejected,
    ).toBeUndefined();
    expect(g.ledger.paper()).toEqual(NIGHT);
  });

  it("the guest's own request with exactly those words is taken (the host's numbering is its Agree), once", () => {
    const { g, number } = scripted();
    const ask = g.req.ask({ k: "paper", paper: NIGHT }).send[0] as Extract<
      DoodleMessage,
      { t: "ask" }
    >;
    expect(
      number({ k: "paper", paper: NIGHT_GRID, req: { by: "guest", id: ask.id } }).rejected,
    ).toBeTruthy();
    expect(
      number({ k: "paper", paper: NIGHT, req: { by: "guest", id: ask.id } }).rejected,
    ).toBeUndefined();
    expect(g.ledger.paper()).toEqual(NIGHT);
    expect(g.req.shown().paper.mine).toBeNull();
    expect(
      number({ k: "paper", paper: NIGHT, req: { by: "guest", id: ask.id } }).rejected,
    ).toBeTruthy();
  });

  it("attack: a request the host says Not now to, then settles anyway, is refused", () => {
    const { g, number } = scripted();
    const ask = g.req.ask({ k: "clear" }).send[0] as Extract<DoodleMessage, { t: "ask" }>;
    g.req.receive({ t: "no", p: PAGE, id: ask.id });
    expect(number({ k: "clear", req: { by: "guest", id: ask.id } }).rejected).toBeTruthy();
    expect(g.ledger.visible()).toHaveLength(1);
  });

  it("attack: the host's request it replaced or cancelled can't be settled, even agreed", () => {
    const { g, number } = scripted();
    g.req.receive({ t: "ask", p: PAGE, id: 10, what: { k: "clear" } });
    g.req.agree("clear");
    g.req.receive({ t: "cancel", p: PAGE, id: 10 });
    expect(number({ k: "clear", req: { by: "host", id: 10 } }).rejected).toBeTruthy();
    g.req.receive({ t: "ask", p: PAGE, id: 11, what: { k: "paper", paper: NIGHT } });
    g.req.agree("paper");
    g.req.receive({ t: "ask", p: PAGE, id: 12, what: { k: "paper", paper: NIGHT_GRID } });
    expect(number({ k: "paper", paper: NIGHT, req: { by: "host", id: 11 } }).rejected).toBeTruthy();
    expect(g.ledger.paper()).toEqual(WHITE);
  });

  it("attack: a host can't settle a request the guest asked before the last one it settled", () => {
    const { g, number } = scripted();
    const a = g.req.ask({ k: "paper", paper: NIGHT }).send[0] as { id: number };
    const b = g.req.ask({ k: "paper", paper: NIGHT_GRID }).send[0] as { id: number };
    expect(
      number({ k: "paper", paper: NIGHT_GRID, req: { by: "guest", id: b.id } }).rejected,
    ).toBeUndefined();
    // The older one was passed in the host's order: settling it now would change the paper back.
    expect(
      number({ k: "paper", paper: NIGHT, req: { by: "guest", id: a.id } }).rejected,
    ).toBeTruthy();
    expect(g.ledger.paper()).toEqual(NIGHT_GRID);
  });

  it("attack: the host never takes a partner's numbered clear or paper (only the host numbers)", () => {
    const c = couple();
    drawBoth(c);
    c.did("host", c.host.req.ask({ k: "clear" }));
    c.pump();
    const r = c.host.ledger.receive({
      t: "act",
      p: PAGE,
      id: 5999,
      by: "guest",
      a: { k: "clear", req: { by: "host", id: 1000 } },
    });
    expect(r.rejected).toBeTruthy();
    expect(c.host.ledger.visible()).toHaveLength(2);
  });
});

describe("#83 P21: everything dropped when it waits for nothing", () => {
  it("P21: the channel drops: every Clear and Paper request goes on both screens, with no message", () => {
    const c = couple();
    c.did("host", c.host.req.ask({ k: "clear" }));
    const mine = c.did("guest", c.guest.req.ask({ k: "paper", paper: NIGHT })).send[0] as {
      id: number;
    };
    c.pump();
    c.drop();
    const none = { clear: { mine: false, theirs: false }, paper: { mine: null, theirs: null } };
    expect(c.host.req.shown()).toEqual(none);
    expect(c.guest.req.shown()).toEqual(none);
    // And none of them can be settled any more, on either side.
    expect(c.host.req.agree("paper").settle).toBeUndefined();
    expect(
      c.guest.req.settles({ k: "paper", paper: NIGHT, req: { by: "guest", id: mine.id } }),
    ).toBe(false);
    // Nor a host request the guest had agreed to before the drop.
    const d = couple();
    d.did("host", d.host.req.ask({ k: "clear" }));
    d.pump();
    const agreed = d.guest.req.agree("clear").send[0] as { id: number };
    d.drop();
    expect(d.guest.req.settles({ k: "clear", req: { by: "host", id: agreed.id } })).toBe(false);
  });
});

describe("#83 P21: after a reload (review H1)", () => {
  it("the partner reloads and its ids start lower: its asks still show (ids only grow within one connection)", () => {
    const host = new DoodleRequests({ role: "host", page: PAGE, firstId: 1 });
    // Before: the guest's ids were high.
    host.receive({ t: "ask", p: PAGE, id: 900_000, what: { k: "clear" } });
    host.receive({ t: "cancel", p: PAGE, id: 900_000 });
    // The guest's tab reloads (a new channel, so the old one drops), and its new start is lower.
    host.drop();
    const r = host.receive({ t: "ask", p: PAGE, id: 12, what: { k: "clear" } });
    expect(r.rejected).toBeUndefined();
    expect(host.shown().clear.theirs).toBe(true);
    // Within the new connection, an id that goes back is still ignored.
    host.receive({ t: "ask", p: PAGE, id: 13, what: { k: "paper", paper: NIGHT } });
    expect(host.receive({ t: "ask", p: PAGE, id: 12, what: { k: "clear" } }).rejected).toBeTruthy();
  });
});

describe("#83 P12: 1 ask a second, 3 cut off (the meter's request allowance)", () => {
  it("P12: 1 ask a second is fine; a second within the second is over; past twice it (3) cuts off; after the second, fine", () => {
    let t = 0;
    const m = new DoodleMeter({ now: () => t });
    expect(m.canSend("request")).toBe(true);
    expect(m.canSend("request")).toBe(false);
    t = 999;
    expect(m.canSend("request")).toBe(false);
    t = 1000;
    expect(m.canSend("request")).toBe(true);
    const them = new DoodleMeter({ now: () => t });
    expect(them.arrived("request")).toBe("ok");
    expect(them.arrived("request")).toBe("over");
    expect(them.arrived("request")).toBe("cut");
  });
});

describe("#83 P21: the bounds (memory stays small)", () => {
  it("cost: a guest asking 10,000 times keeps at most a few of its own requests", () => {
    const g = new DoodleRequests({ role: "guest", page: PAGE, firstId: 1 });
    for (let i = 0; i < 10_000; i++) {
      g.ask({ k: "paper", paper: i % 2 ? NIGHT : NIGHT_GRID });
      g.cancel("paper");
      g.ask({ k: "clear" });
      g.receive({ t: "ask", p: PAGE, id: 100_000 + 2 * i, what: { k: "clear" } });
      g.agree("clear");
    }
    const mem = g.memory();
    expect(mem.open).toBeLessThanOrEqual(16);
    expect(mem.agreed).toBeLessThanOrEqual(16);
  });
});

/** A small seeded random (the same every run). */
function lcg(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe("#83 P21–P23: fuzzed (budget: 400 random sequences of up to 30 events, each in both delivery orders)", () => {
  const PAPERS: Paper[] = [WHITE, NIGHT, NIGHT_GRID, WHITE_LINED];

  it("both pages end identical, and nothing is cleared or changed without both agreeing", () => {
    let settled = 0;
    for (let seed = 1; seed <= 400; seed++) {
      for (const order of ["host", "guest"] as const) {
        const rnd = lcg(seed);
        const c = couple();
        const why = `seed ${seed}, ${order} first`;
        const n = 1 + Math.floor(rnd() * 30);
        for (let i = 0; i < n; i++) {
          const who: Role = rnd() < 0.5 ? "host" : "guest";
          const s = c.side(who);
          const k = rnd() < 0.5 ? "clear" : "paper";
          const roll = rnd();
          if (roll < 0.35)
            c.did(
              who,
              s.req.ask(k === "clear" ? { k } : { k, paper: PAPERS[Math.floor(rnd() * 4)]! }),
            );
          else if (roll < 0.55) c.did(who, s.req.agree(k));
          else if (roll < 0.65) c.did(who, s.req.notNow(k));
          else if (roll < 0.75) c.did(who, s.req.cancel(k));
          else if (roll < 0.9) {
            const l = s.ledger.local(st(i));
            if (l) c.send(who, l.send);
          } else {
            // Some of what's in flight arrives now, either way.
            for (let j = Math.floor(rnd() * 4); j > 0; j--)
              c.deliver(rnd() < 0.5 ? "host" : "guest");
          }
          if (rnd() < 0.05) {
            // The channel drops (what's in flight is lost) and comes back.
            settled += c.audit(why);
            c.drop();
            c.connect();
          }
        }
        c.pump(order);
        c.same();
        settled += c.audit(why);
        // Honest browsers never get each other cut off: at most a stray answer or two in a race.
        expect(c.host.rejected.length + c.guest.rejected.length, why).toBeLessThanOrEqual(n);
      }
    }
    // (The fuzz really reaches agreements.)
    expect(settled).toBeGreaterThan(200);
  });
});
