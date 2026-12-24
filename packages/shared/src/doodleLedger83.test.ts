import { describe, expect, it } from "vitest";
import { pngHeader } from "./test/doodleBytes";
import {
  DoodleLedger,
  encodePoints,
  type DoodleAction,
  type DoodleHello,
  type DoodleMessage,
  type Paper,
} from "./index";

/**
 * #83 P21–P23 and P28 in the numbered list (docs/specs/83-doodle-live.md): a partner's numbered clear or paper counts
 * only when the requests say it settles one this browser agreed to; a catch-up that would carry a clear or a paper
 * change goes as one whole page instead (the page is trusted on arrival, P10, and a missed request can't be checked);
 * the counts for `doodle_done`. (Tests written before the code.)
 */

const PAGE = 7;
const NIGHT: Paper = { tone: "night", pattern: "grid" };
const st = (i: number): DoodleAction => ({
  k: "stroke",
  tool: "brush",
  colour: "#2f62d6",
  size: 18,
  pts: encodePoints([[(i % 10000) / 10000, 0.5]]),
});
const pic = (): DoodleAction => {
  const bin = pngHeader(400, 300, 64);
  return { k: "pic", img: bin.byteLength, x: 25_600, y: 19_200, w: 22_528, h: 16_896, rot: 0, bin };
};
const hello = (have: number, caught = true): DoodleHello => ({ t: "hello", p: PAGE, have, caught });

function joined(settles?: (a: DoodleAction) => boolean) {
  const h = new DoodleLedger({ role: "host", page: PAGE, firstId: 1000 });
  const g = new DoodleLedger({
    role: "guest",
    page: PAGE,
    firstId: 5000,
    ...(settles ? { settles } : {}),
  });
  h.connected(true);
  g.connected(true);
  h.onHello(hello(0));
  g.onHello(hello(0));
  return { h, g };
}
/** Hands everything over until nothing's left (host first). */
function pass(h: DoodleLedger, g: DoodleLedger, toG: DoodleMessage[], toH: DoodleMessage[] = []) {
  while (toG.length || toH.length) {
    const m = toG.shift();
    if (m) toH.push(...g.receive(m).send);
    const n = toH.shift();
    if (n) toG.push(...h.receive(n).send);
  }
}

describe("#83 P21: the guest asks the requests whether a numbered clear or paper settles one it agreed to", () => {
  it("P21: the guest takes the host's clear only when the check says yes, with the action as numbered", () => {
    const seen: DoodleAction[] = [];
    let yes = false;
    const { h, g } = joined((a) => (seen.push(a), yes));
    pass(h, g, [...h.local(st(1))!.send]);
    const clear: DoodleAction = { k: "clear", req: { by: "guest", id: 5 } };
    const refused = g.receive({ t: "act", p: PAGE, id: 2, by: "host", seq: 2, a: clear });
    expect(refused.rejected).toBeTruthy();
    expect(g.visible()).toHaveLength(1);
    yes = true;
    pass(h, g, [{ t: "act", p: PAGE, id: 3, by: "host", seq: 3, a: clear }]);
    expect(seen).toEqual([clear, clear]);
    expect(g.visible()).toEqual([]);
    expect(g.stats().clears).toBe(1);
  });

  it("attack: without the check (part 1's ledger), a partner's clear is still refused", () => {
    const { g } = joined();
    const r = g.receive({
      t: "act",
      p: PAGE,
      id: 2,
      by: "host",
      seq: 1,
      a: { k: "clear", req: { by: "guest", id: 5 } },
    });
    expect(r.rejected).toBeTruthy();
  });

  it("attack: the host never asks: a guest's clear or paper is refused there whatever it names", () => {
    const h = new DoodleLedger({ role: "host", page: PAGE, firstId: 1000, settles: () => true });
    h.connected(true);
    h.onHello(hello(0));
    for (const a of [
      { k: "clear", req: { by: "host", id: 1 } },
      { k: "paper", paper: NIGHT, req: { by: "guest", id: 9 } },
    ] as DoodleAction[])
      expect(h.receive({ t: "act", p: PAGE, id: 70, by: "guest", a }).rejected).toBeTruthy();
    expect(h.lastSeq()).toBe(0);
  });

  it("P23: a paper change the check takes changes the paper; nothing drawn is lost", () => {
    const { h, g } = joined(() => true);
    pass(h, g, [...h.local(st(1))!.send]);
    pass(h, g, [
      {
        t: "act",
        p: PAGE,
        id: 9,
        by: "host",
        seq: 2,
        a: { k: "paper", paper: NIGHT, req: { by: "host", id: 4 } },
      },
    ]);
    expect(g.paper()).toEqual(NIGHT);
    expect(g.visible()).toHaveLength(1);
  });
});

describe("#83 P10, P21: a catch-up that would carry a clear or paper goes as a whole page", () => {
  it("P10: the host's missed tail has a clear: one whole page instead (the guest can't check a request it missed)", () => {
    const h = new DoodleLedger({ role: "host", page: PAGE, firstId: 1000 });
    h.connected(true);
    h.onHello(hello(0));
    h.local(st(1));
    h.local({ k: "clear", req: { by: "guest", id: 5 } });
    h.local(st(2));
    h.connected(false);
    h.connected(true);
    const r = h.onHello(hello(1));
    expect(r.sendPage).toBe(true);
    expect(r.send.filter((m) => m.t === "act")).toEqual([]);
  });

  it("P10: the same for a paper change; and a tail with none still goes as the actions", () => {
    const h = new DoodleLedger({ role: "host", page: PAGE, firstId: 1000 });
    h.connected(true);
    h.onHello(hello(0));
    h.local(st(1));
    h.local({ k: "paper", paper: NIGHT, req: { by: "host", id: 5 } });
    h.local(st(2));
    h.local(st(3));
    h.connected(false);
    h.connected(true);
    expect(h.onHello(hello(1)).sendPage).toBe(true);
    // From after the paper change: just the missing strokes.
    h.connected(false);
    h.connected(true);
    const r = h.onHello(hello(3));
    expect(r.sendPage).toBe(false);
    expect(r.send.filter((m) => m.t === "act")).toHaveLength(1);
  });
});

describe("#83 P28: the counts for doodle_done", () => {
  it("P28: finished drawing actions and pictures by who made them, clears; not undos, clears or paper", () => {
    const { h, g } = joined(() => true);
    pass(h, g, [...h.local(st(1))!.send, ...h.local(pic())!.send]);
    pass(h, g, [], [...g.local(st(2))!.send, ...g.local(st(3))!.send, ...g.local(pic())!.send]);
    pass(h, g, [...h.undo()]); // an undo isn't an action; the undone one stays counted
    pass(h, g, [...h.local({ k: "paper", paper: NIGHT, req: { by: "host", id: 1 } })!.send]);
    pass(h, g, [...h.local({ k: "clear", req: { by: "host", id: 2 } })!.send]);
    pass(h, g, [...h.local(st(4))!.send]);
    const want = { actions: { host: 3, guest: 3 }, pictures: { host: 1, guest: 1 }, clears: 1 };
    expect(h.stats()).toEqual(want);
    expect(g.stats()).toEqual(want);
  });

  it("P28: a resent copy (after a reconnect) is counted once; a refused action isn't counted", () => {
    const { h, g } = joined();
    const mine = g.local(st(1))!;
    h.receive(mine.send[0]!); // numbered on the host; its number never reaches the guest
    h.connected(false);
    g.connected(false);
    h.connected(true);
    g.connected(true);
    const toG = [...h.onHello(hello(0)).send];
    const toH = [...g.onHello(hello(1)).send];
    pass(h, g, toG, toH);
    expect(h.stats().actions).toEqual({ host: 0, guest: 1 });
    expect(g.stats().actions).toEqual({ host: 0, guest: 1 });
    // A malformed fill (its bytes don't check out) is refused: not counted.
    h.receive({
      t: "act",
      p: PAGE,
      id: 9999,
      by: "guest",
      a: { k: "fill", colour: "#000000", under: false, area: 2, bin: new Uint8Array([1]) },
    });
    expect(h.stats().actions.guest).toBe(1);
  });
});
