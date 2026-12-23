import {
  LIMITS,
  encodeAreaRaw,
  encodeDoodleMessage,
  encodePoints,
  type DoodleAction,
  type HeavyAction,
  type PixelBox,
  type Pt,
} from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLUE, pump, world, type Side } from "@/test/doodleSyncWorld";
import type { FakeChannel } from "@/test/fakeDoodle";
import type { StrokeClip } from "./types";

/**
 * #82 "Your selection", "How a clipped stroke travels" (docs/specs/82-doodle-pixels.md): while you have a selection,
 * each stroke is clipped to it, on both screens. A box: the stroke action carries `clip` (a few bytes; not a pixel
 * action: no bytes follow, not in the heavy allowance, not in the 5 a second). A wand's: it carries `area`, its bytes
 * straight after the message, a pixel action (the heavy allowance at the start, "busy" or "full" and no stroke; the
 * 8 MiB waiting; arriving, one of the 5 a second). The live messages carry the box (a wand's: the box round it). A
 * stroke over 5,000 points carries on as a new one with the same clip. (Tests written before the code.)
 */

const KIB = 1024;
const MIB = 1024 * KIB;
const T0 = new Date("2026-12-23T12:00:00Z").getTime();
const PAGE = 7;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
});

/** A box of pixels as an area (its counts), and that box (made once each: making one reads the whole page). */
const areas = new Map<string, Uint8Array>();
function areaOf(b: PixelBox): Uint8Array {
  const k = `${b.x},${b.y},${b.w},${b.h}`;
  let bin = areas.get(k);
  if (!bin) {
    const m = new Uint8Array(1600 * 1200);
    for (let y = b.y; y < b.y + b.h; y++) m.fill(1, y * 1600 + b.x, y * 1600 + b.x + b.w);
    bin = encodeAreaRaw(m).runs;
    areas.set(k, bin);
  }
  return bin;
}
const BOX: PixelBox = { x: 100, y: 200, w: 300, h: 150 };
const boxClip = (box: PixelBox = BOX): StrokeClip => ({ box });
const areaClip = (box: PixelBox = BOX): StrokeClip => ({ box, area: areaOf(box) });
/** A PNG's first bytes, this size on the page, padded to `size` bytes (each picture different by `tag`). */
function png(size = 64, tag = 0): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, 400);
  new DataView(b.buffer).setUint32(20, 300);
  for (let i = 32; i < size; i += 997) b[i] = (i + tag) & 0xff;
  return b;
}
const pic = (size: number, tag = 0): HeavyAction => {
  const bin = png(size, tag);
  return { k: "pic", img: size, x: 25_600, y: 19_200, w: 22_528, h: 16_896, rot: 0, bin };
};
const binOf = (a: DoodleAction) => ("bin" in a ? a.bin : undefined);
const same = (a?: Uint8Array, b?: Uint8Array) =>
  !!a && !!b && a.byteLength === b.byteLength && a.every((v, i) => v === b[i]);
const entries = (s: Side) => s.sync.getView().entries;
/** What a side sent, in order: "text:<t>" or "bytes:<n>". */
const wire = (ch: FakeChannel) =>
  ch.sent.map((d) =>
    typeof d === "string"
      ? `text:${(JSON.parse(d) as { t: string }).t}`
      : `bytes:${(d as ArrayBuffer).byteLength}`,
  );
/** A short line, start to end, clipped. */
function line(s: Side, clip: StrokeClip | undefined, x = 0.2, tool: "brush" | "eraser" = "brush") {
  const r = s.sync.startStroke(tool, BLUE, 18, [x, 0.2], clip);
  if (r === "ok") {
    s.sync.addPoint([x + 0.05, 0.25]);
    s.sync.endStroke();
  }
  return r;
}

async function connected() {
  const w = world();
  const chs = w.open();
  await pump();
  return { w, h: chs[0], g: chs[1] };
}

/** The host, with its guest played by hand. `counted`: send the pointer first, so the catch-up's free burst is over. */
async function hostFacing(counted = true) {
  const { w, h } = await connected();
  const send = (d: string | Uint8Array) =>
    h.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
  const act = (id: number, a: unknown, bin?: Uint8Array) => {
    send(JSON.stringify({ t: "act", p: PAGE, id, by: "guest", a }));
    if (bin)
      for (let at = 0; at < bin.byteLength; at += 16 * KIB) send(bin.subarray(at, at + 16 * KIB));
  };
  if (counted) send(encodeDoodleMessage({ t: "pt", p: PAGE, away: true }));
  const ids = () =>
    h.texts.flatMap((m) => (m.t === "num" && (m.id as number) > 9000 ? [m.id as number] : []));
  return { w, h, send, act, ids };
}
const strokeJson = (extra: object, x = 0.5) => ({
  k: "stroke",
  tool: "brush",
  colour: BLUE,
  size: 18,
  pts: encodePoints([[x, 0.5]]),
  ...extra,
});

describe("#82 a box-clipped stroke: the box goes in its action, nothing else", () => {
  it("arrives with its clip, and no bytes follow it", async () => {
    const { w, g } = await connected();
    expect(line(w.guest, boxClip())).toBe("ok");
    await pump();
    for (const s of [w.host, w.guest]) {
      const a = entries(s)[0]!.action;
      expect(a).toMatchObject({ k: "stroke", clip: BOX });
      expect("area" in a && a.area).toBeFalsy();
      expect(binOf(a)).toBeUndefined();
    }
    expect(g.binaries).toHaveLength(0);
  });

  it("isn't in the heavy allowance: with it used up, box strokes still start", async () => {
    const { w } = await connected();
    expect(w.guest.sync.pixels(pic(2 * MIB, 1))).toBe("ok");
    expect(w.guest.sync.pixels(pic(2 * MIB, 2))).toBe("ok");
    expect(w.guest.sync.pixels(pic(64, 3))).toBe("busy");
    expect(line(w.guest, boxClip())).toBe("ok");
    expect(line(w.guest, undefined)).toBe("ok");
  });

  it("a plain stroke is as before: no clip, no area", async () => {
    const { w } = await connected();
    expect(line(w.guest, undefined)).toBe("ok");
    await pump();
    const a = entries(w.host)[0]!.action;
    expect("clip" in a).toBe(false);
    expect("area" in a).toBe(false);
  });
});

describe("#82 an area-clipped stroke: a pixel action", () => {
  it("arrives with exactly its area's bytes straight after its message; both screens have the same bytes", async () => {
    const { w, g } = await connected();
    const clip = areaClip();
    expect(line(w.guest, clip)).toBe("ok");
    await pump();
    const n = clip.area!.byteLength;
    for (const s of [w.host, w.guest]) {
      const a = entries(s)[0]!.action;
      expect(a).toMatchObject({ k: "stroke", area: n });
      expect("clip" in a).toBe(false);
      expect(same(binOf(a), clip.area)).toBe(true);
    }
    const sent = wire(g);
    const at = sent.lastIndexOf("text:act");
    expect(sent.slice(at + 1)).toEqual([`bytes:${n}`]);
  });

  it("an eraser stroke carries it the same", async () => {
    const { w } = await connected();
    expect(line(w.guest, areaClip(), 0.3, "eraser")).toBe("ok");
    await pump();
    expect(entries(w.host)[0]!.action).toMatchObject({
      tool: "eraser",
      area: areaClip().area!.byteLength,
    });
  });

  it("P12: its bytes are taken from the heavy allowance when it starts: up to exactly 4 MiB, then 'busy' and no stroke", async () => {
    const { w, g } = await connected();
    const n = areaClip().area!.byteLength;
    expect(w.guest.sync.pixels(pic(2 * MIB, 1))).toBe("ok");
    expect(w.guest.sync.pixels(pic(2 * MIB - n, 2))).toBe("ok");
    // (Exactly the 4 MiB.)
    expect(line(w.guest, areaClip())).toBe("ok");
    expect(w.guest.sync.startStroke("brush", BLUE, 18, [0.5, 0.5], areaClip())).toBe("busy");
    // No stroke started: nothing live, nothing to finish, nothing sent.
    expect(w.guest.sync.getView().live).toEqual([]);
    w.guest.sync.addPoint([0.6, 0.6]);
    w.guest.sync.endStroke();
    await pump(500);
    expect(entries(w.host)).toHaveLength(3);
    // (Only the one that fitted went, with its bytes: 4 MiB in all.)
    const strokeActs = g.texts.filter(
      (m) => m.t === "act" && (m.a as { k: string }).k === "stroke",
    );
    expect(strokeActs).toHaveLength(1);
    expect(g.binaries.reduce((t, b) => t + b.byteLength, 0)).toBe(4 * MIB);
    // A minute later there's room again.
    await pump(60_000);
    expect(line(w.guest, areaClip())).toBe("ok");
  });

  it("'busy' at the start when one is over the 4 MiB at once", async () => {
    const { w } = await connected();
    expect(w.guest.sync.pixels(pic(2 * MIB, 1))).toBe("ok");
    expect(w.guest.sync.pixels(pic(2 * MIB, 2))).toBe("ok");
    expect(w.guest.sync.startStroke("brush", BLUE, 18, [0.5, 0.5], areaClip())).toBe("busy");
    expect(w.guest.sync.getView().live).toEqual([]);
  });

  it("'full' with 8 MiB of my pixels waiting: no stroke, and the pixel tools wait; a box stroke still starts", async () => {
    const w = world();
    for (let i = 0; i < 4; i++) {
      expect(w.guest.sync.pixels(pic(2 * MIB, i))).toBe("ok");
      await pump(120_000); // (the allowance comes back)
    }
    expect(w.guest.sync.startStroke("brush", BLUE, 18, [0.5, 0.5], areaClip())).toBe("full");
    expect(w.guest.sync.getView().live).toEqual([]);
    expect(w.guest.sync.getView().pixelsFull).toBe(true);
    expect(line(w.guest, boxClip())).toBe("ok");
  });

  it("'full' with 300 actions waiting, for any stroke", async () => {
    const w = world();
    for (let i = 0; i < LIMITS.doodleWaitingActions; i++) line(w.guest, undefined, (i % 50) / 60);
    expect(w.guest.sync.startStroke("brush", BLUE, 18, [0.5, 0.5])).toBe("full");
    expect(w.guest.sync.startStroke("brush", BLUE, 18, [0.5, 0.5], boxClip())).toBe("full");
    expect(w.guest.sync.startStroke("brush", BLUE, 18, [0.5, 0.5], areaClip())).toBe("full");
    expect(w.guest.sync.getView().live).toEqual([]);
  });

  it("an undo and redo of it: the redo is weighed like a new one", async () => {
    const { w } = await connected();
    expect(line(w.guest, areaClip())).toBe("ok");
    await pump();
    w.guest.sync.undo();
    await pump();
    expect(entries(w.host)).toEqual([]);
    expect(w.guest.sync.redo()).toBe("ok");
    await pump();
    expect(entries(w.host)).toHaveLength(1);
  });
});

describe("#82 a bug guard: a clip my partner's browser would refuse never starts a stroke", () => {
  it.each([
    ["a box off the page", { box: { x: 1500, y: 0, w: 101, h: 10 } }],
    ["a 0-wide box", { box: { x: 0, y: 0, w: 0, h: 10 } }],
    ["an area over 240 KiB", { box: BOX, area: new Uint8Array(LIMITS.doodleAreaBytes + 1) }],
    ["an area of 1 byte", { box: BOX, area: new Uint8Array(1) }],
    ["an area that isn't bytes", { box: BOX, area: [1, 2, 3] }],
    [
      "an area whose box is off the page",
      { box: { x: 1500, y: 0, w: 101, h: 10 }, area: areaOf(BOX) },
    ],
  ])("%s: 'full', nothing sent, nothing taken from the allowance", async (_, clip) => {
    const { w, g } = await connected();
    const before = g.sent.length;
    expect(
      w.guest.sync.startStroke("brush", BLUE, 18, [0.5, 0.5], clip as unknown as StrokeClip),
    ).toBe("full");
    expect(w.guest.sync.getView().live).toEqual([]);
    await pump();
    expect(g.sent.length).toBe(before);
    expect(w.guest.sync.pixels(pic(2 * MIB, 1))).toBe("ok");
    expect(w.guest.sync.pixels(pic(2 * MIB, 2))).toBe("ok");
  });
});

describe("#82 while you draw: the live messages carry the box", () => {
  it.each([
    ["a box clip", boxClip()],
    ["a wand's (the box round it)", areaClip()],
  ])(
    "%s: every live batch has `clip` = the box; my partner's live stroke keeps it",
    async (_, clip) => {
      const { w, g } = await connected();
      w.guest.sync.startStroke("brush", BLUE, 18, [0.2, 0.2], clip);
      await pump(60);
      for (let i = 1; i < 40; i++) {
        w.guest.sync.addPoint([0.2 + i / 200, 0.2]);
        await pump(30);
      }
      const lives = g.texts.filter((m) => m.t === "live");
      expect(lives.length).toBeGreaterThan(1);
      for (const m of lives) expect(m.clip).toEqual(BOX);
      const theirs = w.host.sync.getView().live;
      expect(theirs).toHaveLength(1);
      expect(theirs[0]!.clip).toEqual({ box: BOX });
      // My own live stroke keeps my whole clip (a wand's area too), so my screen draws it exactly.
      const mine = w.guest.sync.getView().live;
      expect(mine[0]!.clip?.box).toEqual(BOX);
      if (clip.area) expect(same(mine[0]!.clip!.area, clip.area)).toBe(true);
      else expect(mine[0]!.clip!.area).toBeUndefined();
    },
  );

  it("an unclipped stroke's live messages have no clip", async () => {
    const { w, g } = await connected();
    w.guest.sync.startStroke("brush", BLUE, 18, [0.2, 0.2]);
    w.guest.sync.addPoint([0.3, 0.3]);
    await pump(200);
    const lives = g.texts.filter((m) => m.t === "live");
    expect(lives.length).toBeGreaterThan(0);
    for (const m of lives) expect("clip" in m).toBe(false);
    expect(w.host.sync.getView().live[0]!.clip).toBeUndefined();
    expect(w.guest.sync.getView().live[0]!.clip).toBeUndefined();
  });
});

describe("#82 attack: a partner's crafted clip is refused as a fill's would be", () => {
  it("a box off the page, or 0 wide: refused (nothing on my page)", async () => {
    const { w, act } = await hostFacing();
    act(9001, strokeJson({ clip: { x: 1590, y: 0, w: 11, h: 1 } }));
    act(9002, strokeJson({ clip: { x: 0, y: 0, w: 0, h: 1 } }));
    act(9003, strokeJson({ clip: BOX, area: 20 }));
    await pump();
    expect(entries(w.host)).toEqual([]);
  });

  it("an area that doesn't read: nothing on my page", async () => {
    const { w, act } = await hostFacing();
    const bad = Uint8Array.from(areaOf(BOX));
    bad[0] = 0x07;
    act(9001, strokeJson({ area: bad.byteLength }), bad);
    await pump();
    expect(entries(w.host)).toEqual([]);
    // (A good one after it goes in.)
    const good = areaOf(BOX);
    act(9002, strokeJson({ area: good.byteLength }, 0.6), good);
    await pump();
    expect(entries(w.host)).toHaveLength(1);
  });

  it("bytes not as many as it said (more, or something else in between): dropped", async () => {
    const { w, act, send } = await hostFacing();
    const a = areaOf(BOX);
    act(9001, strokeJson({ area: a.byteLength }), Uint8Array.from([...a, 0, 0]));
    act(9002, strokeJson({ area: a.byteLength }, 0.6));
    send(a.subarray(0, 4));
    send(encodeDoodleMessage({ t: "pt", p: PAGE, away: true }));
    await pump();
    expect(entries(w.host)).toEqual([]);
  });

  it("a live message with an off-page clip is refused (no live stroke shown)", async () => {
    const { w, send } = await hostFacing();
    send(
      JSON.stringify({
        t: "live",
        p: PAGE,
        id: 9001,
        tool: "brush",
        colour: BLUE,
        size: 18,
        pts: encodePoints([[0.5, 0.5]]),
        from: 0,
        clip: { x: 1599, y: 0, w: 2, h: 1 },
      }),
    );
    await pump();
    expect(w.host.sync.getView().live).toEqual([]);
  });

  it("P12: an area stroke's bytes count on arrival: past 8 MiB at once, cut off", async () => {
    const { w, act } = await hostFacing();
    // (All at once: no time passes, so nothing comes back to the allowance.)
    for (let i = 0; i < 4; i++) {
      const p = pic(2 * MIB, i);
      act(9001 + i, { ...p, bin: undefined }, p.bin);
    }
    expect(w.host.sync.getView().cutOff).toBe(false);
    const a = areaOf(BOX);
    act(9011, strokeJson({ area: a.byteLength }, 0.6), a);
    expect(w.host.sync.getView().cutOff).toBe(true);
  });

  it("P12: a box stroke's don't: after the same 8 MiB, it goes in", async () => {
    const { w, act } = await hostFacing();
    for (let i = 0; i < 4; i++) {
      const p = pic(2 * MIB, i);
      act(9001 + i, { ...p, bin: undefined }, p.bin);
    }
    act(9010, strokeJson({ clip: BOX }));
    expect(w.host.sync.getView().cutOff).toBe(false);
    await pump();
    expect(entries(w.host)).toHaveLength(5);
  });
});

describe("#82 the owner's 5 a second: an area-clipped stroke reads an area, so it counts", () => {
  it("6 area strokes at once: 5 land, 1 waits (then lands, in order)", async () => {
    const { act, ids } = await hostFacing(false);
    const a = areaOf(BOX);
    for (let i = 0; i < 6; i++) act(9001 + i, strokeJson({ area: a.byteLength }, i / 10), a);
    await pump(0);
    expect(ids()).toEqual([9001, 9002, 9003, 9004, 9005]);
    await pump(200);
    expect(ids()).toEqual([9001, 9002, 9003, 9004, 9005, 9006]);
  });

  it("in the catch-up (the threat review): 10 area strokes land 5, then the rest at 5 a second, none dropped, no cut-off", async () => {
    const { w, act, ids } = await hostFacing(false);
    const a = areaOf(BOX);
    for (let i = 0; i < 10; i++) act(9001 + i, strokeJson({ area: a.byteLength }, i / 20), a);
    await pump(0);
    expect(ids()).toHaveLength(5);
    await pump(1000);
    expect(ids()).toEqual(Array.from({ length: 10 }, (_, i) => 9001 + i));
    expect(w.host.sync.getView().cutOff).toBe(false);
  });

  it("attack (the threat review): the same area stroke sent twice goes on my page once", async () => {
    const { w, act, ids } = await hostFacing();
    const a = areaOf(BOX);
    act(9001, strokeJson({ area: a.byteLength }), a);
    act(9001, strokeJson({ area: a.byteLength }), a);
    await pump(1000);
    // (Numbered once: the second "num" is the same number said again, as for any action, #80.)
    expect(new Set(ids())).toEqual(new Set([9001]));
    expect(entries(w.host)).toHaveLength(1);
  });

  it("box-clipped ones don't: 6 at once all land", async () => {
    const { act, ids } = await hostFacing(false);
    for (let i = 0; i < 6; i++) act(9001 + i, strokeJson({ clip: BOX }, i / 10));
    await pump(0);
    expect(ids()).toHaveLength(6);
  });
});

describe("#82 P10: the device copy keeps a waiting area stroke", () => {
  it("drawn while away, it survives a reload and arrives with exactly its bytes", async () => {
    const w = world();
    const clip = areaClip();
    expect(line(w.guest, clip)).toBe("ok");
    expect(line(w.guest, boxClip(), 0.5)).toBe("ok");
    await pump(1500); // (the copy is written at most once a second)
    w.reload("guest");
    await pump();
    w.open();
    await pump(1000);
    const got = entries(w.host).map((e) => e.action);
    expect(got).toHaveLength(2);
    expect(got[0]).toMatchObject({ area: clip.area!.byteLength });
    expect(same(binOf(got[0]!), clip.area)).toBe(true);
    expect(got[1]).toMatchObject({ clip: BOX });
  });
});

describe("#82 a stroke over 5,000 points carries on as a new one with the same clip", () => {
  const draw = (s: Side, clip: StrokeClip) => {
    expect(s.sync.startStroke("brush", BLUE, 18, [0, 0.5], clip)).toBe("ok");
    for (let i = 1; i <= LIMITS.doodleMaxStrokePoints; i++)
      s.sync.addPoint([i / 6000, (i % 7) / 7] as Pt);
  };

  it("a box: both parts carry it", async () => {
    const { w } = await connected();
    draw(w.guest, boxClip());
    // (The continuation is live, clipped the same.)
    expect(w.guest.sync.getView().live[0]!.clip).toEqual({ box: BOX });
    w.guest.sync.endStroke();
    await pump(2000);
    const got = entries(w.host).map((e) => e.action);
    expect(got).toHaveLength(2);
    for (const a of got) expect(a).toMatchObject({ clip: BOX });
  });

  it("an area: both parts carry it and its bytes (each counted)", async () => {
    const { w, g } = await connected();
    const clip = areaClip();
    draw(w.guest, clip);
    w.guest.sync.endStroke();
    await pump(2000);
    const got = entries(w.host).map((e) => e.action);
    expect(got).toHaveLength(2);
    for (const a of got) expect(same(binOf(a), clip.area)).toBe(true);
    expect(g.binaries.reduce((t, b) => t + b.byteLength, 0)).toBe(2 * clip.area!.byteLength);
  });

  it("an area continuation over the allowance doesn't start: the first part goes, the line stops", async () => {
    const { w } = await connected();
    const clip = areaClip();
    const n = clip.area!.byteLength;
    expect(w.guest.sync.pixels(pic(2 * MIB, 1))).toBe("ok");
    expect(w.guest.sync.pixels(pic(2 * MIB - n, 2))).toBe("ok");
    draw(w.guest, clip);
    // (The first part took the last of the 4 MiB: no continuation.)
    expect(w.guest.sync.getView().live).toEqual([]);
    w.guest.sync.endStroke();
    await pump(2000);
    const strokes = entries(w.host).filter((e) => e.action.k === "stroke");
    expect(strokes).toHaveLength(1);
  });
});

describe("#82 the review: Undo says which of my actions it took back (the selection follows its own move)", () => {
  it("the id Undo would take is the one it takes; then the one before; nothing: null", async () => {
    const { w } = await connected();
    const s = w.host.sync;
    expect(s.undoNext()).toBeNull();
    expect(s.undo()).toBeNull();
    expect(s.pixels(pic(64, 1))).toBe("ok");
    const first = s.undoNext();
    expect(line(w.host, undefined)).toBe("ok");
    const second = s.undoNext();
    expect(first).not.toBeNull();
    expect(second).not.toBe(first);
    expect(s.undo()).toBe(second);
    expect(s.undoNext()).toBe(first);
    expect(s.undo()).toBe(first);
    expect(s.undoNext()).toBeNull();
    expect(s.undo()).toBeNull();
  });

  it("halfway through a line: nothing to undo (null), and nothing undone", async () => {
    const { w } = await connected();
    const s = w.host.sync;
    expect(s.pixels(pic(64, 2))).toBe("ok");
    expect(s.startStroke("brush", BLUE, 18, [0.5, 0.5])).toBe("ok");
    expect(s.undoNext()).toBeNull();
    expect(s.undo()).toBeNull();
    s.endStroke();
    expect(s.undoNext()).not.toBeNull();
  });
});
