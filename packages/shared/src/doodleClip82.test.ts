import { describe, expect, it } from "vitest";
import { areaBytes } from "./test/doodleBytes";
import { Pair } from "./test/doodlePair";
import {
  DoodleActionSchema,
  DoodleLedger,
  LIMITS,
  actionBytes,
  checkHeavy,
  encodePoints,
  heavyLength,
  parseDoodleMessage,
  type DoodleAction,
} from "./index";

/**
 * #82 "Your selection", "How a clipped stroke travels" (docs/specs/82-doodle-pixels.md): a stroke carries at most one
 * of `clip` (a box of whole page pixels, inside the page, at least 1 × 1: a few bytes, not a pixel action) and `area`
 * (a wand's pixels as an area, its bytes following like a fill's: checked like a fill's, in the heavy allowance and
 * the 8 MiB that may wait). The live message may carry `clip` (the box, or the box round a wand's area).
 * (Tests written before the code.)
 */

const PAGE = 9;
const MiB = 1024 * 1024;
const pts = encodePoints([
  [0.1, 0.1],
  [0.2, 0.2],
]);
const base = { k: "stroke", tool: "brush", colour: "#2f62d6", size: 18, pts } as const;
const box = { x: 10, y: 20, w: 300, h: 200 };
const area = areaBytes();
const boxStroke = (b = box): DoodleAction => ({ ...base, clip: b });
const areaStroke = (bin: Uint8Array = area, tool: "brush" | "eraser" = "brush"): DoodleAction => ({
  ...base,
  tool,
  area: bin.byteLength,
  bin,
});
const parse = (a: unknown) => DoodleActionSchema.safeParse(a);
const actMsg = (a: unknown) => JSON.stringify({ t: "act", p: PAGE, id: 5, by: "guest", a });

describe("#82 a clipped stroke on the wire: at most one of clip and area", () => {
  it("a box clip inside the page is taken, and kept", () => {
    const r = parse(boxStroke());
    expect(r.success).toBe(true);
    expect(r.success && r.data.k === "stroke" && r.data.clip).toEqual(box);
    // (As JSON too: the act message keeps it.)
    const m = parseDoodleMessage(actMsg(boxStroke()));
    expect(m?.t === "act" && m.a.k === "stroke" && m.a.clip).toEqual(box);
  });

  it("boundary: the whole page as a box, and a 1 × 1 box in the last corner, are taken", () => {
    expect(parse(boxStroke({ x: 0, y: 0, w: 1600, h: 1200 })).success).toBe(true);
    expect(parse(boxStroke({ x: 1599, y: 1199, w: 1, h: 1 })).success).toBe(true);
  });

  it.each([
    ["off the right edge", { x: 1500, y: 0, w: 101, h: 10 }],
    ["off the bottom edge", { x: 0, y: 1100, w: 10, h: 101 }],
    ["0 wide", { x: 10, y: 10, w: 0, h: 10 }],
    ["0 tall", { x: 10, y: 10, w: 10, h: 0 }],
    ["left of the page", { x: -1, y: 10, w: 10, h: 10 }],
    ["above the page", { x: 10, y: -1, w: 10, h: 10 }],
    ["not whole pixels", { x: 10.5, y: 10, w: 10, h: 10 }],
    ["missing its height", { x: 10, y: 10, w: 10 }],
  ])("a box %s is refused", (_, b) => {
    expect(parse({ ...base, clip: b }).success).toBe(false);
  });

  it("an area clip is taken, and kept (its length; its bytes are in memory only)", () => {
    const r = parse(areaStroke());
    expect(r.success).toBe(true);
    expect(r.success && r.data.k === "stroke" && r.data.area).toBe(area.byteLength);
    const m = parseDoodleMessage(actMsg({ ...base, area: 20 }));
    expect(m?.t === "act" && m.a.k === "stroke" && m.a.area).toBe(20);
  });

  it("attack: both clip and area are refused", () => {
    expect(parse({ ...base, clip: box, area: area.byteLength, bin: area }).success).toBe(false);
    expect(parseDoodleMessage(actMsg({ ...base, clip: box, area: 20 }))).toBeNull();
  });

  it("boundary: an area of 240 KiB is taken, one byte more is refused; under 2 bytes too", () => {
    expect(parse({ ...base, area: LIMITS.doodleAreaBytes }).success).toBe(true);
    expect(parse({ ...base, area: LIMITS.doodleAreaBytes + 1 }).success).toBe(false);
    expect(parse({ ...base, area: 1 }).success).toBe(false);
    expect(parse({ ...base, area: 2.5 }).success).toBe(false);
  });

  it("attack: a `bin` in JSON is refused (bytes only ever follow as binary)", () => {
    expect(parseDoodleMessage(actMsg({ ...base, area: 4, bin: "AAAA" }))).toBeNull();
    expect(
      parseDoodleMessage(actMsg({ ...base, area: 4, bin: { 0: 1, 1: 2, 2: 3, 3: 4 } })),
    ).toBeNull();
  });

  it("a plain stroke is as before (neither)", () => {
    const r = parse(base);
    expect(r.success).toBe(true);
    expect(r.success && "clip" in r.data).toBe(false);
  });
});

describe("#82 heavyLength: a stroke's area follows it; a box doesn't", () => {
  it("an area stroke: its area's bytes; a box or plain one: 0", () => {
    expect(heavyLength(areaStroke())).toBe(area.byteLength);
    expect(heavyLength({ ...base, area: 777 })).toBe(777);
    expect(heavyLength(boxStroke())).toBe(0);
    expect(heavyLength(base)).toBe(0);
  });

  it("actionBytes counts an area stroke's bytes", () => {
    const plain = actionBytes({ ...base, area: area.byteLength });
    expect(actionBytes(areaStroke())).toBe(plain + area.byteLength);
  });
});

describe("#82 checkHeavy: a stroke's area is checked exactly like a fill's", () => {
  it("a good one passes; a box one needs no bytes", () => {
    expect(checkHeavy(areaStroke())).toBeNull();
    expect(checkHeavy(boxStroke())).toBeNull();
  });

  it("attack: an area that doesn't read is refused", () => {
    const bad = Uint8Array.from(area);
    bad[0] = 0x07;
    expect(checkHeavy(areaStroke(bad))).toBe("an area that doesn't read");
  });

  it("attack: bytes not as many as it said, or none, are refused", () => {
    expect(checkHeavy({ ...base, area: area.byteLength + 1, bin: area })).toBe(
      "not the pixels it said",
    );
    expect(checkHeavy({ ...base, area: area.byteLength, bin: new Uint8Array(0) })).toBe(
      "not the pixels it said",
    );
    expect(checkHeavy({ ...base, area: area.byteLength })).toBe("its pixels are missing");
  });
});

describe("#82 the live message's clip: the partner's preview box", () => {
  const live = (extra: object) =>
    JSON.stringify({
      t: "live",
      p: PAGE,
      id: 3,
      tool: "brush",
      colour: "#2f62d6",
      size: 18,
      pts,
      from: 0,
      ...extra,
    });

  it("a box is kept; none is as before", () => {
    const m = parseDoodleMessage(live({ clip: box }));
    expect(m?.t === "live" && m.clip).toEqual(box);
    const n = parseDoodleMessage(live({}));
    expect(n?.t === "live" && n.clip).toBeUndefined();
  });

  it.each([
    ["off the page", { x: 1590, y: 0, w: 11, h: 1 }],
    ["0 wide", { x: 0, y: 0, w: 0, h: 1 }],
  ])("attack: a box %s is refused", (_, b) => {
    expect(parseDoodleMessage(live({ clip: b }))).toBeNull();
  });
});

describe("#82 the ledger takes a clipped stroke like any other action", () => {
  const host = () => new DoodleLedger({ role: "host", page: PAGE, firstId: 1000 });
  const guest = () => new DoodleLedger({ role: "guest", page: PAGE, firstId: 5000 });
  function pair() {
    const p = new Pair(host(), guest());
    p.connect();
    p.pump();
    return p;
  }

  it.each([
    ["a box-clipped stroke", boxStroke()],
    ["an area-clipped stroke", areaStroke()],
    ["an area-clipped eraser stroke", areaStroke(area, "eraser")],
  ])(
    "%s from the guest: numbered, on both screens with its clip; its undo takes it off both",
    (_, a) => {
      const p = pair();
      p.send("guest", p.guest.local(a)!.send);
      p.pump();
      for (const l of [p.host, p.guest]) {
        const got = l.visible().map((e) => e.action);
        expect(got).toHaveLength(1);
        expect(got[0]).toMatchObject(a.k === "stroke" && a.clip ? { clip: a.clip } : {});
        if (a.k === "stroke" && a.area !== undefined)
          expect(got[0]).toMatchObject({ area: a.area });
      }
      p.same();
      p.send("guest", p.guest.undo());
      p.pump();
      expect(p.host.visible()).toEqual([]);
      expect(p.guest.visible()).toEqual([]);
      p.send("guest", p.guest.redo());
      p.pump();
      expect(p.host.visible()).toHaveLength(1);
      p.same();
    },
  );

  it("attack: the host refuses the guest's stroke whose area doesn't read (not numbered), as a fill's", () => {
    const p = pair();
    const bad = Uint8Array.from(area);
    bad[0] = 0x07;
    p.toHost.push({ t: "act", p: PAGE, id: 71, by: "guest", a: areaStroke(bad) });
    p.pump();
    expect(p.rejected).toEqual(["an area that doesn't read"]);
    expect(p.host.lastSeq()).toBe(0);
  });

  it("its area counts in the 8 MiB that may wait; a box one's doesn't", () => {
    const g = guest(); // (never connected: everything waits)
    g.local(areaStroke());
    expect(g.waitingHeavyBytes()).toBe(area.byteLength);
    g.local(boxStroke());
    expect(g.waitingHeavyBytes()).toBe(area.byteLength);
    // Up to 8 MiB: then an area stroke doesn't fit, but a box one does.
    const h = guest();
    const big = { k: "pic", img: 2 * MiB, x: 0, y: 0, w: 32, h: 32, rot: 0 } as const;
    const png = new Uint8Array(2 * MiB);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(png.buffer).setUint32(16, 10);
    new DataView(png.buffer).setUint32(20, 10);
    for (let i = 0; i < 4; i++) expect(h.local({ ...big, bin: png })).not.toBeNull();
    expect(h.local(areaStroke())).toBeNull();
    expect(h.local(boxStroke())).not.toBeNull();
  });

  it("a device copy's waiting area stroke comes back only if it checks out", () => {
    const g = guest();
    g.restore({
      waiting: [
        { id: 6001, action: areaStroke() },
        {
          id: 6002,
          action: { ...base, area: area.byteLength, bin: new Uint8Array(area.byteLength) },
        },
      ],
    });
    expect(g.waitingActions().map((w) => w.id)).toEqual([6001]);
    const got = g.waitingActions()[0]!.action;
    expect(got.k === "stroke" && got.bin?.byteLength).toBe(area.byteLength);
  });
});
