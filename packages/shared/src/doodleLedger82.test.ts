import { describe, expect, it } from "vitest";
import { areaBytes, pngHeader } from "./test/doodleBytes";
import { DoodleLedger, encodePoints, type DoodleAction } from "./index";
import { Pair } from "./test/doodlePair";

/**
 * #82: the pixel actions in the numbered list (docs/specs/82-doodle-pixels.md "How the pixels travel", #80 P8, P10,
 * P12): fill, cut, pic and move are each one action and one undo, your own only; a partner's bytes are checked
 * (a malformed one keeps its number and does nothing, on both screens); your own waiting pixels at most 8 MiB (then
 * the pixel tools wait); the kept tail's 16 MiB counts their bytes.
 */

const PAGE = 9;
const MiB = 1024 * 1024;
const place = { x: 25_600, y: 19_200, w: 22_528, h: 16_896, rot: 0 };
const host = () => new DoodleLedger({ role: "host", page: PAGE, firstId: 1000 });
const guest = () => new DoodleLedger({ role: "guest", page: PAGE, firstId: 5000 });
function pair() {
  const p = new Pair(host(), guest());
  p.connect();
  p.pump();
  return p;
}
const area = areaBytes();
const fill = (colour = "#ffd43b", bin: Uint8Array = area): DoodleAction => ({
  k: "fill",
  colour,
  under: true,
  area: bin.byteLength,
  bin,
});
/** A picture of `size` bytes (a PNG's header, padded). */
const pic = (size = 64, w = 400, h = 300): DoodleAction => {
  const bin = pngHeader(w, h, size);
  return { k: "pic", img: size, ...place, bin };
};
const cutBox: DoodleAction = { k: "cut", box: { x: 10, y: 10, w: 100, h: 50 } };
const move = (): DoodleAction => {
  const img = pngHeader(100, 50);
  return {
    k: "move",
    box: { x: 10, y: 10, w: 100, h: 50 },
    img: img.byteLength,
    ...place,
    bin: img,
  };
};
const st = (i: number): DoodleAction => ({
  k: "stroke",
  tool: "brush",
  colour: "#2f62d6",
  size: 18,
  pts: encodePoints([[i / 100, 0.5]]),
});
const kinds = (l: DoodleLedger) => l.visible().map((e) => e.action.k);

describe("#82 the pixel actions: drawn on both, in order", () => {
  it.each([
    ["a fill", fill()],
    ["a cut", cutBox],
    ["a picture", pic()],
    ["a move", move()],
  ])("%s from the guest is numbered and shows on both screens", (_, a) => {
    const p = pair();
    p.send("guest", p.guest.local(a)!.send);
    p.pump();
    expect(kinds(p.host)).toEqual([a.k]);
    p.same();
  });

  it.each([
    ["a fill", fill()],
    ["a cut", cutBox],
    ["a picture", pic()],
    ["a move", move()],
  ])("P8: %s is one undo, on both screens, and Redo puts it back on top", (_, a) => {
    const p = pair();
    p.send("host", p.host.local(st(1))!.send);
    p.pump();
    p.send("guest", p.guest.local(a)!.send);
    p.pump();
    p.send("host", p.host.local(st(2))!.send);
    p.pump();
    expect(kinds(p.guest)).toEqual(["stroke", a.k, "stroke"]);
    p.send("guest", p.guest.undo());
    p.pump();
    expect(kinds(p.host)).toEqual(["stroke", "stroke"]);
    p.same();
    p.send("guest", p.guest.redo());
    p.pump();
    expect(kinds(p.host)).toEqual(["stroke", "stroke", a.k]);
    p.same();
  });

  it("P8: your partner can't undo your fill", () => {
    const p = pair();
    p.send("host", p.host.local(fill())!.send);
    p.pump();
    const seq = p.host.lastSeq();
    p.toHost.push({ t: "act", p: PAGE, id: 77, by: "guest", a: { k: "undo", targets: [seq] } });
    p.pump();
    expect(p.rejected).toContain("not their own action");
    expect(kinds(p.host)).toEqual(["fill"]);
  });
});

describe("#82 attack: a partner's pixels that don't check out do nothing, on both screens", () => {
  it("the host refuses the guest's fill whose area doesn't read (not numbered)", () => {
    const p = pair();
    const bad = Uint8Array.from(area);
    bad[0] = 0x07;
    p.toHost.push({ t: "act", p: PAGE, id: 71, by: "guest", a: fill("#ffd43b", bad) });
    p.pump();
    expect(p.rejected).toEqual(["an area that doesn't read"]);
    expect(p.host.lastSeq()).toBe(0);
  });

  it("the guest keeps the order but draws nothing for the host's picture that isn't one we take", () => {
    const p = pair();
    const big = pic(64, 1601, 1200);
    p.toGuest.push({ t: "act", p: PAGE, id: 1, by: "host", seq: 1, a: big });
    p.toGuest.push({ t: "act", p: PAGE, id: 2, by: "host", seq: 2, a: st(2) });
    p.pump();
    expect(p.rejected).toEqual(["not a picture we take"]);
    expect(p.guest.lastSeq()).toBe(2);
    expect(kinds(p.guest)).toEqual(["stroke"]);
  });

  it("missing bytes are refused", () => {
    const p = pair();
    p.toHost.push({
      t: "act",
      p: PAGE,
      id: 71,
      by: "guest",
      a: { k: "fill", colour: "#ffd43b", under: true, area: 20 },
    });
    p.pump();
    expect(p.rejected).toEqual(["its pixels are missing"]);
  });

  it("an echo of my own waiting fill with different pixels isn't taken as mine", () => {
    const g = guest();
    g.connected(true);
    g.onHello({ t: "hello", p: PAGE, have: 0, caught: true });
    const mine = g.local(fill())!;
    const other = Uint8Array.from(area);
    other[other.length - 3] = (other[other.length - 3]! + 1) & 0x7f;
    const r = g.receive({
      t: "act",
      p: PAGE,
      id: mine.id,
      by: "guest",
      seq: 1,
      a: fill("#ffd43b", other),
    });
    expect(r.rejected).toBe("not what I sent");
  });
});

describe("#82 waiting pixels: at most 8 MiB (then the pixel tools wait)", () => {
  it("8 MiB of pictures may wait; one byte more doesn't, but a stroke still can", () => {
    const g = guest(); // (never connected: everything waits)
    for (let i = 0; i < 4; i++) expect(g.local(pic(2 * MiB))).not.toBeNull();
    expect(g.waitingHeavyBytes()).toBe(8 * MiB);
    expect(g.local(fill())).toBeNull();
    expect(g.local(st(1))).not.toBeNull();
  });

  it("#82 review: a redo can't push them past 8 MiB either (it stays on Redo); a stroke's redo still can", () => {
    const g = guest();
    for (let i = 0; i < 4; i++) expect(g.local(pic(2 * MiB))).not.toBeNull();
    g.undo();
    expect(g.waiting()).toBe(5);
    expect(g.nextRedo()?.k).toBe("pic");
    expect(g.redo()).toEqual([]);
    expect(g.waiting()).toBe(5);
    expect(g.waitingHeavyBytes()).toBe(8 * MiB);
    expect(g.canRedo()).toBe(true);
    // A stroke undone and redone: nothing to weigh.
    const s = guest();
    s.local(st(1));
    s.undo();
    expect(s.nextRedo()?.k).toBe("stroke");
    s.redo();
    expect(s.waiting()).toBe(3);
    expect(s.nextRedo()).toBeNull();
  });

  it("once they're numbered there's room again", () => {
    const p = new Pair(host(), guest());
    for (let i = 0; i < 4; i++) p.guest.local(pic(2 * MiB));
    expect(p.guest.local(pic(64))).toBeNull();
    p.connect();
    p.pump();
    expect(p.guest.waitingHeavyBytes()).toBe(0);
    expect(p.guest.local(pic(64))).not.toBeNull();
  });
});

describe("#82 P10: the kept tail counts the pixels' bytes (16 MiB)", () => {
  it("14 MiB of pictures missed go as the actions; 18 MiB as one whole page", () => {
    for (const [n, page] of [
      [7, false],
      [9, true],
    ] as const) {
      const h = host();
      h.connected(true);
      h.onHello({ t: "hello", p: PAGE, have: 0, caught: true });
      for (let i = 0; i < n; i++) h.local(pic(2 * MiB));
      h.connected(false);
      h.connected(true);
      const r = h.onHello({ t: "hello", p: PAGE, have: 0, caught: true });
      expect(r.sendPage).toBe(page);
    }
  });
});

describe("#82 P10: a device copy's waiting pixels come back only if they check out", () => {
  it("a waiting picture is restored with its bytes; a broken one is dropped", () => {
    const g = guest();
    g.restore({
      waiting: [
        { id: 6001, action: pic(64) },
        {
          id: 6002,
          action: { ...(pic(64) as Extract<DoodleAction, { k: "pic" }>), bin: new Uint8Array(64) },
        },
      ],
    });
    expect(g.waitingActions().map((w) => w.id)).toEqual([6001]);
    const got = g.waitingActions()[0]!.action;
    expect(got.k === "pic" && got.bin?.byteLength).toBe(64);
  });
});
