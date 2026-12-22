import { describe, expect, it } from "vitest";
import {
  DoodleLedger,
  encodePoints,
  type DoodleAction,
  type DoodleHello,
  type DoodleMessage,
  type Paper,
  type Pt,
} from "./index";

/**
 * #80 P7, P8, P10: the numbered list both browsers keep (tests written from docs/specs/80-doodle.md before the
 * code). The host's browser numbers every finished action; both apply them in number order; your own shows at once,
 * on top, until its number comes back. Undo and Redo are your own only, your last 100. Coming back, the missed
 * actions (the last 200 kept) or one page; the host numbers only once it's caught up; the higher number wins; up to
 * 300 actions wait while your partner is away.
 */

const PAGE = 7;
const NIGHT: Paper = { tone: "night", pattern: "lined" };
const WHITE_BLANK: Paper = { tone: "white", pattern: "blank" };

/** A stroke that's easy to tell apart: one point at (i / 10000, 0.5). */
function st(i: number, points = 1): DoodleAction {
  const pts = Array.from({ length: points }, (_, j) => [(i % 10000) / 10000, j / points] as Pt);
  return { k: "stroke", tool: "brush", colour: "#2f62d6", size: 18, pts: encodePoints(pts) };
}
const host = (firstId = 1000) => new DoodleLedger({ role: "host", page: PAGE, firstId });
const guest = (firstId = 5000) => new DoodleLedger({ role: "guest", page: PAGE, firstId });
const hello = (have: number, caught = true): DoodleHello => ({ t: "hello", p: PAGE, have, caught });
const strokes = (l: DoodleLedger) => l.visible().map((e) => e.action);
const seqs = (l: DoodleLedger) => l.visible().map((e) => e.seq);
const acts = (ms: DoodleMessage[]) => ms.filter((m) => m.t === "act");

/** A host and guest joined by an in-memory channel (each way in order; a drop loses what's in flight). */
class Pair {
  toHost: DoodleMessage[] = [];
  toGuest: DoodleMessage[] = [];
  up = false;
  rejected: string[] = [];
  constructor(
    public host: DoodleLedger,
    public guest: DoodleLedger,
  ) {}
  ledger(side: "host" | "guest") {
    return side === "host" ? this.host : this.guest;
  }
  queue(side: "host" | "guest") {
    return side === "host" ? this.toHost : this.toGuest;
  }
  /** Messages `from` produced, put on the wire to the other side (lost if the channel is down). */
  send(from: "host" | "guest", ms: DoodleMessage[]) {
    if (this.up) this.queue(from === "host" ? "guest" : "host").push(...ms);
  }
  connect() {
    this.up = true;
    this.send("host", this.host.connected(true));
    this.send("guest", this.guest.connected(true));
  }
  drop() {
    this.up = false;
    this.toHost.length = 0;
    this.toGuest.length = 0;
    this.host.connected(false);
    this.guest.connected(false);
  }
  /** Delivers the next message waiting for `to`. */
  deliver(to: "host" | "guest") {
    const m = this.queue(to).shift();
    if (!m) return;
    const me = this.ledger(to);
    if (m.t === "hello") {
      const r = me.onHello(m);
      if (r.sendPage)
        this.send(to, [{ t: "page", p: PAGE, seq: me.lastSeq(), size: 1, paper: me.paper() }]);
      this.send(to, r.send);
    } else if (m.t === "page") {
      this.send(to, me.loadPage(m.seq, m.paper));
    } else {
      const r = me.receive(m);
      if (r.rejected) this.rejected.push(r.rejected);
      this.send(to, r.send);
    }
  }
  /** Everything in flight, delivered (host's way first, or in a random interleaving). */
  pump(rnd?: () => number) {
    for (let guard = 0; this.toHost.length || this.toGuest.length; guard++) {
      if (guard > 100_000) throw new Error("the messages never settled");
      const side = !this.toHost.length
        ? "guest"
        : !this.toGuest.length
          ? "host"
          : rnd && rnd() < 0.5
            ? "guest"
            : "host";
      this.deliver(side);
    }
  }
  /** What both screens show, side by side. */
  same() {
    expect(this.host.visible()).toEqual(this.guest.visible());
  }
}

/** A connected, caught-up pair. */
function pair() {
  const p = new Pair(host(), guest());
  p.connect();
  p.pump();
  return p;
}

function lcg(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe("#80 P7: one order, the same page", () => {
  it("the host's own action is numbered at once: one act, with its number", () => {
    const p = pair();
    const r = p.host.local(st(1))!;
    expect(r.send).toEqual([{ t: "act", p: PAGE, id: r.id, by: "host", seq: 1, a: st(1) }]);
    expect(p.host.visible()).toEqual([{ seq: 1, by: "host", id: r.id, action: st(1) }]);
  });

  it("the guest's own action shows at once, on top, then takes its number when it comes back", () => {
    const p = pair();
    p.send("host", p.host.local(st(1))!.send);
    p.pump();
    const r = p.guest.local(st(2))!;
    expect(r.send).toEqual([{ t: "act", p: PAGE, id: r.id, by: "guest", a: st(2) }]);
    // Shown straight away, on top, without a number yet.
    expect(p.guest.visible()).toEqual([
      { seq: 1, by: "host", id: expect.any(Number), action: st(1) },
      { seq: null, by: "guest", id: r.id, action: st(2) },
    ]);
    p.send("guest", r.send);
    p.deliver("host");
    expect(p.toGuest).toEqual([{ t: "num", p: PAGE, id: r.id, seq: 2 }]);
    p.deliver("guest");
    expect(seqs(p.guest)).toEqual([1, 2]);
    expect(strokes(p.guest)).toEqual([st(1), st(2)]);
    p.same();
  });

  it("crossing actions: the guest's waits on top while the host's arrives under it, then both agree", () => {
    const p = pair();
    const g = p.guest.local(st(2))!;
    p.send("guest", g.send);
    const h = p.host.local(st(1))!;
    p.send("host", h.send);
    // The host's arrives first at the guest: it goes under the guest's waiting one.
    p.deliver("guest");
    expect(strokes(p.guest)).toEqual([st(1), st(2)]);
    expect(seqs(p.guest)).toEqual([1, null]);
    p.pump();
    expect(seqs(p.guest)).toEqual([1, 2]);
    p.same();
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "simulation %i: both draw, undo, redo, drop and come back in random interleavings; both pages end the same",
    (seed) => {
      const rnd = lcg(seed * 7919);
      const p = pair();
      let n = 0;
      let drops = 0;
      for (let step = 0; step < 600; step++) {
        const r = rnd();
        const side = rnd() < 0.5 ? "host" : "guest";
        const me = p.ledger(side);
        if (r < 0.4) {
          const out = me.local(st(++n));
          if (out) p.send(side, out.send);
        } else if (r < 0.5) p.send(side, me.undo());
        else if (r < 0.55) p.send(side, me.redo());
        else if (r < 0.57) {
          if (p.up) {
            p.drop();
            drops++;
          } else p.connect();
        } else if (p.toHost.length || p.toGuest.length) {
          p.deliver(rnd() < 0.5 ? "host" : "guest");
        }
      }
      if (!p.up) p.connect();
      p.pump(rnd);
      // (Enough happened: hundreds of numbers and several drops.)
      expect(p.host.lastSeq()).toBeGreaterThan(200);
      expect(drops).toBeGreaterThan(2);
      expect(p.rejected).toEqual([]);
      expect(p.host.lastSeq()).toBe(p.guest.lastSeq());
      expect(p.host.waiting()).toBe(0);
      expect(p.guest.waiting()).toBe(0);
      p.same();
      expect(p.host.visible().every((e) => e.seq !== null)).toBe(true);
      // Every action numbered once: no number twice, in order.
      const s = seqs(p.host) as number[];
      expect([...s].sort((a, b) => a - b)).toEqual(s);
      expect(new Set(s).size).toBe(s.length);
    },
  );

  it("attack: a number sent by the guest's browser is ignored (the host's number is used)", () => {
    const p = pair();
    p.send("host", p.host.local(st(1))!.send);
    p.pump();
    const r = p.host.receive({ t: "act", p: PAGE, id: 77, by: "guest", seq: 99, a: st(2) });
    expect(r.rejected).toBeUndefined();
    expect(r.send).toEqual([{ t: "num", p: PAGE, id: 77, seq: 2 }]);
    expect(seqs(p.host)).toEqual([1, 2]);
    expect(p.host.lastSeq()).toBe(2);
  });

  it("a guest's action sent twice (resent after a reconnect) is numbered once", () => {
    const p = pair();
    const m: DoodleMessage = { t: "act", p: PAGE, id: 77, by: "guest", a: st(2) };
    expect(p.host.receive(m).send).toEqual([{ t: "num", p: PAGE, id: 77, seq: 1 }]);
    const again = p.host.receive(m);
    expect(again.send).toEqual([{ t: "num", p: PAGE, id: 77, seq: 1 }]);
    expect(again.changed).toBe(false);
    expect(p.host.lastSeq()).toBe(1);
    expect(p.host.visible()).toHaveLength(1);
  });

  it("a guest's action numbered, its number lost in a drop, comes back once after reconnecting", () => {
    const p = pair();
    p.send("guest", p.guest.local(st(1))!.send);
    p.deliver("host"); // numbered; the num is on its way back…
    p.drop(); // …and lost.
    expect(seqs(p.guest)).toEqual([null]);
    p.connect();
    p.pump();
    expect(p.host.lastSeq()).toBe(1);
    expect(seqs(p.guest)).toEqual([1]);
    p.same();
  });

  it("attack: a message for another page number is refused, and changes nothing", () => {
    const p = pair();
    const other = { t: "act", p: 8, id: 77, by: "guest", a: st(2) } as const;
    const r = p.host.receive(other);
    expect(r.rejected).toBeTruthy();
    expect(r.send).toEqual([]);
    expect(p.host.visible()).toEqual([]);
    expect(
      p.guest.receive({ t: "act", p: 8, id: 1, by: "host", seq: 1, a: st(1) }).rejected,
    ).toBeTruthy();
    expect(p.guest.visible()).toEqual([]);
    const g = p.guest.local(st(3))!;
    expect(p.guest.receive({ t: "num", p: 8, id: g.id, seq: 1 }).rejected).toBeTruthy();
    expect(seqs(p.guest)).toEqual([null]);
    expect(p.host.onHello({ t: "hello", p: 8, have: 50, caught: true })).toEqual({
      send: [],
      sendPage: false,
    });
  });

  it("attack: the guest can't send the host's actions, and only the host numbers", () => {
    const p = pair();
    expect(
      p.host.receive({ t: "act", p: PAGE, id: 1, by: "host", a: st(1) }).rejected,
    ).toBeTruthy();
    expect(p.host.receive({ t: "num", p: PAGE, id: 1, seq: 1 }).rejected).toBeTruthy();
    expect(p.host.visible()).toEqual([]);
    // The host's actions always carry their number.
    expect(
      p.guest.receive({ t: "act", p: PAGE, id: 1, by: "host", a: st(1) }).rejected,
    ).toBeTruthy();
    // A message that isn't the ledger's (live, drop, pointer) isn't taken as an action.
    expect(p.guest.receive({ t: "drop", p: PAGE, id: 1 }).changed).toBe(false);
  });

  it("attack: a number for an action the guest never sent is refused", () => {
    const p = pair();
    expect(p.guest.receive({ t: "num", p: PAGE, id: 424242, seq: 1 }).rejected).toBeTruthy();
    expect(p.guest.lastSeq()).toBe(0);
  });

  it("part 1: a partner's clear or paper change is refused (it needs agreeing, part 3)", () => {
    const p = pair();
    p.send("guest", p.guest.local(st(1))!.send);
    p.pump();
    for (const a of [{ k: "clear" }, { k: "paper", paper: NIGHT }] as DoodleAction[]) {
      const r = p.host.receive({ t: "act", p: PAGE, id: 900, by: "guest", a });
      expect(r.rejected).toBeTruthy();
      expect(r.send).toEqual([]);
    }
    expect(p.host.lastSeq()).toBe(1);
    expect(strokes(p.host)).toEqual([st(1)]);
    expect(p.host.paper()).toEqual(WHITE_BLANK);
    // On the guest: the host's clear is refused but keeps its number, so what comes after still lands.
    expect(
      p.guest.receive({ t: "act", p: PAGE, id: 1, by: "host", seq: 2, a: { k: "clear" } }).rejected,
    ).toBeTruthy();
    expect(
      p.guest.receive({
        t: "act",
        p: PAGE,
        id: 2,
        by: "host",
        seq: 3,
        a: { k: "paper", paper: NIGHT },
      }).rejected,
    ).toBeTruthy();
    expect(
      p.guest.receive({ t: "act", p: PAGE, id: 3, by: "host", seq: 4, a: st(4) }).rejected,
    ).toBeUndefined();
    expect(strokes(p.guest)).toEqual([st(1), st(4)]);
    expect(p.guest.paper()).toEqual(WHITE_BLANK);
  });

  it("an action that arrives ahead of its turn waits for the ones before it", () => {
    const p = pair();
    expect(
      p.guest.receive({ t: "act", p: PAGE, id: 2, by: "host", seq: 2, a: st(2) }).changed,
    ).toBe(false);
    expect(p.guest.visible()).toEqual([]);
    expect(
      p.guest.receive({ t: "act", p: PAGE, id: 1, by: "host", seq: 1, a: st(1) }).changed,
    ).toBe(true);
    expect(strokes(p.guest)).toEqual([st(1), st(2)]);
    // An old one again changes nothing.
    expect(
      p.guest.receive({ t: "act", p: PAGE, id: 1, by: "host", seq: 1, a: st(1) }).changed,
    ).toBe(false);
  });
});

describe("#80 P8: Undo and Redo, your own only", () => {
  it("disabled with nothing to undo or redo", () => {
    const p = pair();
    expect(p.host.canUndo()).toBe(false);
    expect(p.host.canRedo()).toBe(false);
    expect(p.host.undo()).toEqual([]);
    expect(p.host.redo()).toEqual([]);
    expect(p.guest.canUndo()).toBe(false);
  });

  it("takes back your own last action, never your partner's", () => {
    const p = pair();
    const h = p.host.local(st(1))!;
    p.send("host", h.send);
    p.send("guest", p.guest.local(st(2))!.send);
    p.pump();
    expect(p.host.canUndo()).toBe(true);
    // The guest's stroke is on top, but Undo takes back the host's own.
    expect(p.host.undo()).toEqual([
      {
        t: "act",
        p: PAGE,
        id: expect.any(Number),
        by: "host",
        seq: 3,
        a: { k: "undo", targets: [1] },
      },
    ]);
    expect(strokes(p.host)).toEqual([st(2)]);
    expect(p.host.canUndo()).toBe(false);
    expect(p.host.undo()).toEqual([]);
  });

  it("undo shows on both screens after the messages flow", () => {
    const p = pair();
    p.send("host", p.host.local(st(1))!.send);
    p.send("guest", p.guest.local(st(2))!.send);
    p.pump();
    p.send("guest", p.guest.undo());
    expect(strokes(p.guest)).toEqual([st(1)]); // at once on your own screen
    p.pump();
    expect(strokes(p.host)).toEqual([st(1)]);
    p.same();
  });

  it("undo of your action before its number came back: gone at once, and on both once it lands", () => {
    const p = pair();
    const g = p.guest.local(st(1))!;
    p.send("guest", g.send);
    p.send("guest", p.guest.undo());
    expect(p.guest.visible()).toEqual([]);
    p.pump(lcg(3));
    expect(p.host.visible()).toEqual([]);
    p.same();
    expect(p.guest.canRedo()).toBe(true);
  });

  it("undo while your partner is away: sent when you're connected again", () => {
    const p = pair();
    p.drop();
    p.guest.local(st(1));
    p.guest.local(st(2));
    p.guest.undo();
    expect(strokes(p.guest)).toEqual([st(1)]);
    p.connect();
    p.pump();
    expect(strokes(p.host)).toEqual([st(1)]);
    p.same();
  });

  it("boundary: the 100th action back can be undone; the 101st can't", () => {
    const p = pair();
    for (let i = 1; i <= 101; i++) p.send("host", p.host.local(st(i))!.send);
    for (let i = 0; i < 100; i++) {
      expect(p.host.canUndo()).toBe(true);
      const u = p.host.undo();
      expect(acts(u)).toHaveLength(1);
      p.send("host", u);
    }
    expect(p.host.canUndo()).toBe(false);
    expect(p.host.undo()).toEqual([]);
    expect(strokes(p.host)).toEqual([st(1)]);
    p.pump();
    expect(p.rejected).toEqual([]);
    p.same();
  });

  it("boundary: the guest's 100 back, the same while its actions are still waiting", () => {
    const g = guest();
    for (let i = 1; i <= 101; i++) g.local(st(i));
    for (let i = 0; i < 100; i++) g.undo();
    expect(g.canUndo()).toBe(false);
    expect(strokes(g)).toEqual([st(1)]);
  });

  it("Redo puts it back on top, as a new action", () => {
    const p = pair();
    const a = p.host.local(st(1))!;
    p.send("host", a.send);
    const b = p.host.local(st(2))!;
    p.send("host", b.send);
    p.send("guest", p.guest.local(st(3))!.send);
    p.pump();
    p.send("host", p.host.undo()); // takes back b
    expect(strokes(p.host)).toEqual([st(1), st(3)]);
    expect(p.host.canRedo()).toBe(true);
    const redo = p.host.redo();
    expect(acts(redo)).toHaveLength(1);
    const again = redo[0] as Extract<DoodleMessage, { t: "act" }>;
    expect(again.a).toEqual(st(2));
    expect(again.id).not.toBe(b.id);
    p.send("host", redo);
    expect(strokes(p.host)).toEqual([st(1), st(3), st(2)]); // on top, not back in its old place
    expect(p.host.canRedo()).toBe(false);
    // And it can be undone again.
    expect(p.host.canUndo()).toBe(true);
    p.pump();
    p.same();
  });

  it("Redo goes back through what you undid, newest first", () => {
    const h = pair().host;
    h.local(st(1));
    h.local(st(2));
    h.undo();
    h.undo();
    h.redo();
    expect(strokes(h)).toEqual([st(1)]);
    h.redo();
    expect(strokes(h)).toEqual([st(1), st(2)]);
  });

  it("a new action empties Redo", () => {
    const p = pair();
    p.host.local(st(1));
    p.host.undo();
    expect(p.host.canRedo()).toBe(true);
    p.host.local(st(2));
    expect(p.host.canRedo()).toBe(false);
    expect(p.host.redo()).toEqual([]);
  });

  it("attack: an undo of your partner's action is refused, both ways", () => {
    const p = pair();
    p.send("host", p.host.local(st(1))!.send); // seq 1, the host's
    p.send("guest", p.guest.local(st(2))!.send); // seq 2, the guest's
    p.pump();
    const r = p.host.receive({
      t: "act",
      p: PAGE,
      id: 800,
      by: "guest",
      a: { k: "undo", targets: [1] },
    });
    expect(r.rejected).toBeTruthy();
    expect(r.send).toEqual([]);
    expect(strokes(p.host)).toEqual([st(1), st(2)]);
    // The guest refuses a host undo of the guest's stroke (and keeps going).
    const g = p.guest.receive({
      t: "act",
      p: PAGE,
      id: 801,
      by: "host",
      seq: 3,
      a: { k: "undo", targets: [2] },
    });
    expect(g.rejected).toBeTruthy();
    expect(strokes(p.guest)).toEqual([st(1), st(2)]);
  });

  it.each([
    ["an action that isn't there", [99]],
    ["an undo itself", [2]],
    ["the same one twice", [3, 3]],
  ])("attack: an undo of %s is refused", (_label, targets) => {
    const p = pair();
    p.send("guest", p.guest.local(st(1))!.send); // seq 1
    p.pump();
    p.send("guest", p.guest.undo()); // seq 2: the undo
    p.pump();
    p.send("guest", p.guest.redo()); // seq 3: st(1) again
    p.pump();
    const r = p.host.receive({
      t: "act",
      p: PAGE,
      id: 900,
      by: "guest",
      a: { k: "undo", targets },
    });
    expect(r.rejected).toBeTruthy();
    expect(strokes(p.host)).toEqual([st(1)]);
  });

  it("attack: an undo of something already undone is refused", () => {
    const p = pair();
    p.send("guest", p.guest.local(st(1))!.send);
    p.pump();
    p.send("guest", p.guest.undo());
    p.pump();
    expect(
      p.host.receive({ t: "act", p: PAGE, id: 900, by: "guest", a: { k: "undo", targets: [1] } })
        .rejected,
    ).toBeTruthy();
  });

  it("attack: an undo past the sender's last 100 is refused; the 100th back is accepted", () => {
    const h = pair().host;
    for (let i = 1; i <= 101; i++) h.receive({ t: "act", p: PAGE, id: i, by: "guest", a: st(i) });
    // Seq 1 is 101 back; seq 2 is the 100th.
    expect(
      h.receive({ t: "act", p: PAGE, id: 500, by: "guest", a: { k: "undo", targets: [1] } })
        .rejected,
    ).toBeTruthy();
    expect(
      h.receive({ t: "act", p: PAGE, id: 501, by: "guest", a: { k: "undo", targets: [2] } })
        .rejected,
    ).toBeUndefined();
    expect(strokes(h)).toHaveLength(100);
  });

  it("a clear in the list starts both undo lists again", () => {
    const p = pair();
    p.send("host", p.host.local(st(1))!.send);
    p.send("guest", p.guest.local(st(2))!.send); // seq 2, the guest's
    p.pump();
    p.host.local(st(3));
    p.host.undo();
    expect(p.host.canRedo()).toBe(true);
    expect(p.host.local({ k: "clear" })).not.toBeNull();
    expect(p.host.visible()).toEqual([]);
    expect(p.host.canUndo()).toBe(false);
    expect(p.host.canRedo()).toBe(false);
    // The guest's stroke from before the clear can't be undone any more.
    expect(
      p.host.receive({ t: "act", p: PAGE, id: 900, by: "guest", a: { k: "undo", targets: [2] } })
        .rejected,
    ).toBeTruthy();
    // Drawing after the clear can.
    p.host.local(st(4));
    expect(p.host.canUndo()).toBe(true);
  });

  it("part 1: the guest can't clear or change the paper on its own (it would need agreeing)", () => {
    const g = pair().guest;
    expect(g.local({ k: "clear" })).toBeNull();
    expect(g.local({ k: "paper", paper: NIGHT })).toBeNull();
    // Nor is an undo a local action: Undo is undo().
    expect(g.local({ k: "undo", targets: [1] })).toBeNull();
  });
});

describe("#80 P10: reload, reconnect, coming back", () => {
  /** A caught-up host with `n` of its own strokes, then a fresh connection (ready for a partner's hello). */
  function hostWith(n: number, points = 1) {
    const h = host();
    h.connected(true);
    h.onHello(hello(0));
    for (let i = 1; i <= n; i++) h.local(st(i, points));
    h.connected(false);
    h.connected(true);
    return h;
  }

  it("boundary: a partner exactly 200 behind gets the 200 missed actions, in order", () => {
    const h = hostWith(250);
    const r = h.onHello(hello(50));
    expect(r.sendPage).toBe(false);
    expect(r.send.map((m) => (m.t === "act" ? m.seq : -1))).toEqual(
      Array.from({ length: 200 }, (_, i) => 51 + i),
    );
    expect(r.send[0]).toEqual({
      t: "act",
      p: PAGE,
      id: expect.any(Number),
      by: "host",
      seq: 51,
      a: st(51),
    });
  });

  it("boundary: 201 behind gets the whole page instead", () => {
    const h = hostWith(250);
    expect(h.onHello(hello(49))).toEqual({ send: [], sendPage: true });
  });

  it("200 of the biggest strokes (5,000 points each, ~5 MB) still go as missed actions (under 16 MiB)", () => {
    const h = hostWith(200, 5000);
    const r = h.onHello(hello(0));
    expect(r.sendPage).toBe(false);
    expect(acts(r.send)).toHaveLength(200);
  });

  it("equal numbers: nothing to send either way", () => {
    const p = pair();
    p.send("host", p.host.local(st(1))!.send);
    p.pump();
    p.drop();
    p.connect();
    expect(p.toHost).toEqual([{ t: "hello", p: PAGE, have: 1, caught: true }]);
    expect(p.guest.onHello(p.toGuest[0] as Extract<DoodleMessage, { t: "hello" }>)).toEqual({
      send: [],
      sendPage: false,
    });
    expect(p.host.onHello(p.toHost[0] as Extract<DoodleMessage, { t: "hello" }>)).toEqual({
      send: [],
      sendPage: false,
    });
  });

  it("a whole-page catch-up: the new starting point and paper, both undo lists start again, my waiting ones resent", () => {
    const g = guest();
    g.connected(true);
    g.onHello(hello(300));
    const a = g.local(st(2))!;
    const b = g.local(st(3))!;
    expect(a.send).toEqual([]); // still catching up: they wait
    g.undo(); // takes back st(3)
    expect(g.canRedo()).toBe(true);
    const sent = g.loadPage(300, NIGHT);
    expect(g.baseline()).toEqual({ seq: 300, paper: NIGHT });
    expect(g.paper()).toEqual(NIGHT);
    expect(g.lastSeq()).toBe(300);
    expect(g.canRedo()).toBe(false);
    // Waiting ones go out now: the strokes and the undo (that waits for st(3)'s number).
    expect(acts(sent).map((m) => (m.t === "act" ? m.id : 0))).toEqual([a.id, b.id]);
    expect(sent.every((m) => m.t === "act" && m.seq === undefined)).toBe(true);
    expect(strokes(g)).toEqual([st(2)]);
  });

  it("after a whole-page catch-up, the partner's actions from before it can't be undone", () => {
    const h = host();
    h.connected(true);
    h.onHello(hello(300)); // the guest has more
    h.loadPage(300, WHITE_BLANK);
    expect(h.isCaught()).toBe(true);
    expect(
      h.receive({ t: "act", p: PAGE, id: 9, by: "guest", a: { k: "undo", targets: [299] } })
        .rejected,
    ).toBeTruthy();
  });

  it("the guest's actions resent after a whole page are numbered once (already in the picture)", () => {
    const p = pair();
    const g = p.guest.local(st(1))!;
    p.send("guest", g.send);
    p.deliver("host"); // numbered 1; the num is lost
    p.drop();
    for (let i = 2; i <= 205; i++) p.host.local(st(i)); // far ahead while the guest is away
    p.connect();
    p.pump();
    expect(p.rejected).toEqual([]);
    expect(p.host.lastSeq()).toBe(205);
    expect(p.guest.baseline().seq).toBe(205);
    expect(p.guest.waiting()).toBe(0);
    // Its stroke is in the page it got (number 1), not drawn again on top.
    expect(p.guest.visible()).toEqual([]);
  });

  it("an undo waiting for a stroke that turned out to be in the page already is dropped", () => {
    const p = pair();
    p.send("guest", p.guest.local(st(1))!.send);
    p.deliver("host"); // numbered 1; the num is lost
    p.drop();
    p.guest.undo(); // waits for st(1)'s number
    for (let i = 2; i <= 205; i++) p.host.local(st(i));
    p.connect();
    p.pump();
    expect(p.rejected).toEqual([]);
    expect(p.guest.waiting()).toBe(0);
    expect(p.host.lastSeq()).toBe(205); // no undo was sent
    expect(p.guest.canUndo()).toBe(false);
  });

  it("a reloaded host (have 0) waits for the guest's hello; the guest has more, so the guest sends; then the host numbers", () => {
    const p = pair();
    for (let i = 1; i <= 5; i++) p.send("host", p.host.local(st(i))!.send);
    p.pump();
    p.drop();
    // The host's browser reloads: a new ledger, nothing kept.
    const h2 = host(2000);
    const q = new Pair(h2, p.guest);
    const x = h2.local(st(6))!;
    expect(x.send).toEqual([]);
    expect(h2.visible()).toEqual([{ seq: null, by: "host", id: x.id, action: st(6) }]);
    expect(h2.isCaught()).toBe(false);
    q.connect();
    expect(q.toGuest).toEqual([{ t: "hello", p: PAGE, have: 0, caught: false }]);
    q.deliver("host"); // the guest's hello: have 5, more than the host's 0
    expect(q.toGuest).toHaveLength(1);
    expect(h2.isCaught()).toBe(false);
    expect(h2.local(st(7))!.send).toEqual([]); // still waiting
    q.deliver("guest"); // the host's hello reaches the guest: the guest sends what the host missed
    expect(acts(q.toHost).map((m) => (m.t === "act" ? m.seq : 0))).toEqual([1, 2, 3, 4, 5]);
    q.pump();
    expect(h2.isCaught()).toBe(true);
    expect(q.rejected).toEqual([]);
    // The host's own waiting actions are numbered after the guest's catch-up: 6 and 7.
    expect(seqs(h2)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(strokes(h2)).toEqual([1, 2, 3, 4, 5, 6, 7].map((i) => st(i)));
    q.same();
  });

  it("a reloaded host far behind the guest gets the whole page from the guest", () => {
    const p = pair();
    for (let i = 1; i <= 230; i++) p.host.local(st(i));
    p.drop();
    p.connect();
    p.pump();
    p.drop();
    const h2 = host(3000);
    const q = new Pair(h2, p.guest);
    q.connect();
    q.pump();
    expect(h2.baseline().seq).toBe(230);
    expect(h2.isCaught()).toBe(true);
    const r = h2.local(st(231))!;
    expect(acts(r.send)).toHaveLength(1);
  });

  it("the higher number wins: a host's device copy ahead of the guest sends the guest the page", () => {
    const p = pair();
    for (let i = 1; i <= 3; i++) p.send("host", p.host.local(st(i))!.send);
    p.pump();
    p.drop();
    for (let i = 4; i <= 9; i++) p.host.local(st(i));
    // The host's browser reloads with its device copy (number 9); the guest reloads too, blank at 0.
    const h2 = host(4000);
    h2.loadPage(9, NIGHT);
    const g2 = guest(6000);
    g2.local(st(10)); // drawn before the connection opened
    const q = new Pair(h2, g2);
    q.connect();
    q.pump();
    expect(q.rejected).toEqual([]);
    expect(g2.baseline()).toEqual({ seq: 9, paper: NIGHT });
    expect(h2.isCaught()).toBe(true);
    expect(seqs(g2)).toEqual([10]);
    q.same();
  });

  it("a host's restored device copy still waits for the guest's hello before numbering", () => {
    const h2 = host();
    expect(h2.loadPage(5, WHITE_BLANK)).toEqual([]);
    expect(h2.isCaught()).toBe(false);
    const x = h2.local(st(6))!;
    expect(x.send).toEqual([]);
    expect(h2.connected(true)).toEqual([{ t: "hello", p: PAGE, have: 5, caught: false }]);
    expect(h2.local(st(7))!.send).toEqual([]);
    // The guest has the same number: nothing to send, and now the host numbers its waiting ones.
    const r = h2.onHello(hello(5));
    expect(r.sendPage).toBe(false);
    expect(acts(r.send).map((m) => (m.t === "act" ? m.seq : 0))).toEqual([6, 7]);
    expect(h2.isCaught()).toBe(true);
  });

  it("a host's waiting undo of its own waiting stroke survives being numbered", () => {
    const h = host();
    const s = h.local(st(1))!;
    h.undo();
    expect(h.visible()).toEqual([]);
    h.connected(true);
    const r = h.onHello(hello(0));
    expect(r.send).toEqual([
      { t: "act", p: PAGE, id: s.id, by: "host", seq: 1, a: st(1) },
      {
        t: "act",
        p: PAGE,
        id: expect.any(Number),
        by: "host",
        seq: 2,
        a: { k: "undo", targets: [1] },
      },
    ]);
    expect(h.visible()).toEqual([]);
    expect(h.canRedo()).toBe(true);
  });

  it("a host still catching up holds the guest's actions, then numbers its own first and the guest's after", () => {
    const h = host();
    h.connected(true);
    h.onHello(hello(5)); // the guest is ahead: its page is on its way
    // The guest's waiting action arrives while the page is still being read.
    expect(h.receive({ t: "act", p: PAGE, id: 70, by: "guest", a: st(2) })).toEqual({
      send: [],
      changed: false,
    });
    expect(h.lastSeq()).toBe(0);
    const mine = h.local(st(1))!;
    expect(mine.send).toEqual([]);
    const sent = h.loadPage(5, WHITE_BLANK);
    expect(sent).toEqual([
      { t: "act", p: PAGE, id: mine.id, by: "host", seq: 6, a: st(1) },
      { t: "num", p: PAGE, id: 70, seq: 7 },
    ]);
    expect(strokes(h)).toEqual([st(1), st(2)]);
  });

  it("a host's device copy behind the guest catches up from the guest's missed actions", () => {
    const p = pair();
    for (let i = 1; i <= 7; i++) p.send("host", p.host.local(st(i))!.send);
    p.pump();
    p.drop();
    const h2 = host(4000);
    h2.loadPage(5, WHITE_BLANK);
    const q = new Pair(h2, p.guest);
    q.connect();
    q.pump();
    expect(q.rejected).toEqual([]);
    expect(h2.lastSeq()).toBe(7);
    expect(h2.isCaught()).toBe(true);
    expect(strokes(h2)).toEqual([st(6), st(7)]);
  });

  it("attack: a guest claiming more than a host that never reloaded doesn't stop it numbering", () => {
    const p = pair();
    p.host.local(st(1));
    p.host.connected(false);
    p.host.connected(true);
    expect(p.host.onHello(hello(999))).toEqual({ send: [], sendPage: false });
    expect(p.host.isCaught()).toBe(true);
    expect(acts(p.host.local(st(2))!.send)).toHaveLength(1);
    expect(p.host.wantsPage(999)).toBe(false);
  });

  it("a page is wanted only while catching up, and only a newer one", () => {
    const g = guest();
    g.connected(true);
    expect(g.wantsPage(5)).toBe(false);
    g.onHello(hello(5));
    expect(g.wantsPage(5)).toBe(true);
    expect(g.wantsPage(0)).toBe(false);
  });

  it("boundary: 300 waiting actions are kept; the 301st is refused (the tools wait)", () => {
    const g = guest();
    for (let i = 1; i <= 300; i++) expect(g.local(st(i))).not.toBeNull();
    expect(g.waiting()).toBe(300);
    expect(g.local(st(301))).toBeNull();
    expect(g.waiting()).toBe(300);
    expect(strokes(g)).toHaveLength(300);
    // A full list can't take an undo either (it would be a 301st).
    expect(g.canUndo()).toBe(false);
    expect(g.undo()).toEqual([]);
  });

  it("the waiting ones join the page once connected: the host's first, the guest's on top", () => {
    const h = host();
    const g = guest();
    h.local(st(1));
    h.local(st(2));
    g.local(st(3));
    const p = new Pair(h, g);
    p.connect();
    p.pump(lcg(11));
    expect(strokes(h)).toEqual([st(1), st(2), st(3)]);
    p.same();
  });

  it("flattenUpTo: only what no undo can reach any more", () => {
    const p = pair();
    expect(p.host.flattenUpTo()).toBe(0);
    p.send("host", p.host.local(st(1))!.send);
    p.pump();
    // Seq 1 can still be undone by the host.
    expect(p.host.flattenUpTo()).toBe(0);
    for (let i = 2; i <= 101; i++) p.send("host", p.host.local(st(i))!.send);
    p.pump();
    // 101 of the host's: seq 1 is out of reach now.
    expect(p.host.flattenUpTo()).toBe(1);
    expect(p.guest.flattenUpTo()).toBe(1);
    p.send("guest", p.guest.local(st(200))!.send);
    p.pump();
    expect(p.host.flattenUpTo()).toBe(1);
    // The guest undoes its own: nothing of the guest's left to reach.
    p.send("guest", p.guest.undo());
    p.pump();
    expect(p.host.flattenUpTo()).toBe(1);
  });

  it("flattened: what the engine merged isn't drawn again; the last 200 are still kept for a catch-up", () => {
    const h = hostWith(250);
    expect(h.flattenUpTo()).toBe(150); // the host's last 100 are 151 to 250
    h.flattened(9999); // never past what can still change
    expect(seqs(h)).toEqual(Array.from({ length: 100 }, (_, i) => 151 + i));
    expect(h.committed()).toHaveLength(100);
    expect(h.onHello(hello(50)).send).toHaveLength(200);
    h.connected(false);
    h.connected(true);
    expect(h.onHello(hello(49))).toEqual({ send: [], sendPage: true });
    // Undo still reaches the host's last 100.
    for (let i = 0; i < 100; i++) h.undo();
    expect(h.visible()).toEqual([]);
    expect(h.canUndo()).toBe(false);
  });

  it("flattenUpTo never goes below the starting point", () => {
    const g = guest();
    g.loadPage(40, WHITE_BLANK);
    expect(g.flattenUpTo()).toBe(40);
  });
});

describe("#80 review: an action is mine only if it's in my own records (P7, P8)", () => {
  it("attack: a host's forged 'guest' clear is refused on the guest (a partner's clear is never taken in part 1)", () => {
    const p = pair();
    p.send("guest", p.guest.local(st(1))!.send);
    p.pump();
    const r = p.guest.receive({
      t: "act",
      p: PAGE,
      id: 999_999,
      by: "guest",
      seq: 2,
      a: { k: "clear" },
    });
    expect(r.rejected).toBeTruthy();
    expect(strokes(p.guest)).toEqual([st(1)]);
    // It keeps its number (so what comes after still lands), but does nothing.
    expect(p.guest.lastSeq()).toBe(2);
    expect(
      p.guest.receive({
        t: "act",
        p: PAGE,
        id: 999_998,
        by: "guest",
        seq: 3,
        a: { k: "paper", paper: NIGHT },
      }).rejected,
    ).toBeTruthy();
    expect(p.guest.paper()).toEqual(WHITE_BLANK);
  });

  it("attack: a host's forged 'guest' undo of the guest's own stroke is refused", () => {
    const p = pair();
    p.send("guest", p.guest.local(st(1))!.send);
    p.pump();
    const r = p.guest.receive({
      t: "act",
      p: PAGE,
      id: 999_999,
      by: "guest",
      seq: 2,
      a: { k: "undo", targets: [1] },
    });
    expect(r.rejected).toBeTruthy();
    expect(strokes(p.guest)).toEqual([st(1)]);
    // The guest can still undo it itself.
    expect(p.guest.canUndo()).toBe(true);
  });

  it("attack: a host's 'guest' act with the id of my waiting stroke but other content is refused, and mine still goes", () => {
    const p = pair();
    p.drop();
    const mine = p.guest.local(st(1))!;
    p.guest.connected(true);
    p.guest.onHello(hello(0));
    const r = p.guest.receive({
      t: "act",
      p: PAGE,
      id: mine.id,
      by: "guest",
      seq: 1,
      a: { k: "clear" },
    });
    expect(r.rejected).toBeTruthy();
    expect(p.guest.waiting()).toBe(1);
    expect(strokes(p.guest)).toEqual([st(1)]);
  });

  it("attack: a guest's forged 'host' clear to a host that's catching up is refused", () => {
    const p = pair();
    for (let i = 1; i <= 3; i++) p.send("host", p.host.local(st(i))!.send);
    p.pump();
    p.drop();
    const h2 = host(2000); // the host reloaded, nothing kept
    h2.connected(true);
    h2.onHello(hello(5));
    for (let seq = 1; seq <= 3; seq++)
      h2.receive({ t: "act", p: PAGE, id: 10 + seq, by: "host", seq, a: st(seq) });
    const r = h2.receive({ t: "act", p: PAGE, id: 50, by: "host", seq: 4, a: { k: "clear" } });
    expect(r.rejected).toBeTruthy();
    h2.receive({ t: "act", p: PAGE, id: 51, by: "host", seq: 5, a: { k: "paper", paper: NIGHT } });
    expect(strokes(h2)).toEqual([st(1), st(2), st(3)]);
    expect(h2.paper()).toEqual(WHITE_BLANK);
    expect(h2.isCaught()).toBe(true);
  });

  it("my own real actions still work after a catch-up: a numbered one whose number was lost, and its undo", () => {
    const p = pair();
    const a = p.guest.local(st(1))!;
    p.send("guest", a.send);
    p.deliver("host"); // numbered 1; the num is lost
    p.drop();
    p.connect();
    p.pump();
    expect(p.rejected).toEqual([]);
    expect(seqs(p.guest)).toEqual([1]);
    p.send("guest", p.guest.undo());
    p.pump();
    expect(p.rejected).toEqual([]);
    expect(p.host.visible()).toEqual([]);
    p.same();
  });

  it("after a reload: my own old actions from before it (not in my records) still land, and so does their undo", () => {
    const p = pair();
    p.send("guest", p.guest.local(st(1))!.send);
    p.pump();
    p.send("guest", p.guest.undo());
    p.send("guest", p.guest.local(st(2))!.send);
    p.pump();
    p.drop();
    // The guest's browser reloads: a new ledger, nothing kept (no device copy).
    const q = new Pair(p.host, guest(70_000));
    q.connect();
    q.pump();
    expect(q.rejected).toEqual([]);
    expect(strokes(q.guest)).toEqual([st(2)]);
    q.same();
    // And its new ones are its own.
    q.send("guest", q.guest.local(st(3))!.send);
    q.pump();
    q.send("guest", q.guest.undo());
    q.pump();
    expect(q.rejected).toEqual([]);
    expect(strokes(q.host)).toEqual([st(2)]);
    q.same();
  });
});

describe("#80 review: a resent action is never numbered twice after a host reload (P10)", () => {
  it("the host's device copy keeps the guest ids it numbered; a resent one gets its number back", () => {
    const p = pair();
    const a = p.guest.local(st(1))!;
    p.send("guest", a.send);
    p.deliver("host"); // numbered 1; the num is lost
    p.drop();
    // The host's copy has number 1 (and the guest ids it numbered); then it reloads.
    const saved = { seq: p.host.lastSeq(), numbered: p.host.numberedGuestIds() };
    expect(saved.numbered).toEqual([[a.id, 1]]);
    const h2 = host(2000);
    h2.loadPage(saved.seq, WHITE_BLANK);
    h2.restore({ numbered: saved.numbered });
    const q = new Pair(h2, p.guest);
    q.connect();
    q.pump();
    expect(q.rejected).toEqual([]);
    expect(h2.lastSeq()).toBe(1);
    expect(q.guest.waiting()).toBe(0);
    expect(q.guest.lastSeq()).toBe(1);
  });

  it("boundary: the host keeps the last 500 guest ids it numbered, oldest dropped first", () => {
    const p = pair();
    for (let i = 1; i <= 501; i++)
      p.host.receive({ t: "act", p: PAGE, id: 100 + i, by: "guest", a: st(i) });
    const kept = p.host.numberedGuestIds();
    expect(kept).toHaveLength(500);
    expect(kept[0]).toEqual([102, 2]);
    expect(kept.at(-1)).toEqual([601, 501]);
    // Restoring keeps at most 500 too.
    const h2 = host();
    h2.restore({
      numbered: Array.from({ length: 600 }, (_, i) => [i + 1, i + 1] as [number, number]),
    });
    expect(h2.numberedGuestIds()).toHaveLength(500);
    expect(h2.numberedGuestIds()[0]).toEqual([101, 101]);
  });
});

describe("#80 review: waiting actions survive a reload (P10)", () => {
  it("restored with their ids, sent again once caught up; a copy the host already numbered isn't numbered twice", () => {
    const p = pair();
    const a = p.guest.local(st(1))!;
    p.send("guest", a.send);
    p.deliver("host"); // numbered 1; the num is lost
    p.drop();
    const b = p.guest.local(st(2))!; // drawn while away
    const waiting = p.guest.waitingActions();
    expect(waiting.map((w) => w.id)).toEqual([a.id, b.id]);
    // The guest reloads with its copy (number 0, the two waiting).
    const g2 = guest(80_000);
    g2.loadPage(0, WHITE_BLANK);
    g2.restore({ waiting });
    expect(g2.waiting()).toBe(2);
    expect(strokes(g2)).toEqual([st(1), st(2)]);
    const q = new Pair(p.host, g2);
    q.connect();
    q.pump();
    expect(q.rejected).toEqual([]);
    expect(p.host.lastSeq()).toBe(2);
    expect(g2.waiting()).toBe(0);
    expect(strokes(p.host)).toEqual([st(1), st(2)]);
    q.same();
  });

  it("a restored waiting undo still goes once its stroke has a number", () => {
    const p = pair();
    p.drop();
    p.guest.local(st(1));
    p.guest.undo();
    const g2 = guest(80_000);
    g2.restore({ waiting: p.guest.waitingActions() });
    expect(strokes(g2)).toEqual([]);
    const q = new Pair(p.host, g2);
    q.connect();
    q.pump();
    expect(q.rejected).toEqual([]);
    expect(p.host.lastSeq()).toBe(2);
    expect(p.host.visible()).toEqual([]);
    q.same();
  });

  it("attack: what's restored is checked: malformed actions are dropped, and at most 300 are kept", () => {
    const g = guest();
    g.restore({
      waiting: [
        { id: 1, action: { k: "stroke", tool: "brush", colour: "red", size: 6, pts: "x" } },
        { id: 2, action: st(2) },
        { id: 2, action: st(3) }, // the same id twice
        { id: -4, action: st(4) },
      ] as never,
    });
    expect(strokes(g)).toEqual([st(2)]);
    const g2 = guest();
    g2.restore({
      waiting: Array.from({ length: 400 }, (_, i) => ({ id: i + 1, action: st(i) })),
    });
    expect(g2.waiting()).toBe(300);
  });
});

describe("#80 review: memory stays bounded over a long page", () => {
  it("my own ids, the undone and the guest ids are pruned with the kept list", () => {
    const p = pair();
    for (let i = 1; i <= 1200; i++) {
      p.send("host", p.host.local(st(i))!.send);
      p.send("guest", p.guest.local(st(i))!.send);
      if (i % 3 === 0) {
        p.send("host", p.host.undo());
        p.send("guest", p.guest.undo());
      }
      p.pump();
      for (const l of [p.host, p.guest]) l.flattened(l.flattenUpTo());
    }
    for (const l of [p.host, p.guest]) {
      const m = l.memory();
      expect(m.list).toBeLessThanOrEqual(400);
      expect(m.mine).toBeLessThanOrEqual(m.list);
      expect(m.undone).toBeLessThanOrEqual(m.list);
      expect(m.guestIds).toBeLessThanOrEqual(500);
    }
    // Still the same page, and undo still works.
    p.same();
    p.send("guest", p.guest.undo());
    p.pump();
    expect(p.rejected).toEqual([]);
    p.same();
  });
});
