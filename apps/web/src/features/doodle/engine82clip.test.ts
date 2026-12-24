import * as shared from "@magnolia/shared";
import {
  encodeAreaRaw,
  encodePoints,
  type DoodleAction,
  type Entry,
  type PixelBox,
} from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCanvas, type CanvasCall, type FakeCanvas } from "@/test/fakeCanvas";
import { PageEngine } from "./engine";
import type { DoodleView, LiveStroke } from "./types";

/**
 * #82 "Your selection", "How a clipped stroke travels" (docs/specs/82-doodle-pixels.md): a stroke with a selection is
 * drawn only inside it, on both screens. A box: drawn through a clip rectangle. A wand's area: drawn on a page-sized
 * scratch canvas, kept only on the area's pixels (destination-in with the area, opaque), then put on the page over
 * (the brush) or rubbing out (the eraser: only inside the area). An area that doesn't read draws nothing and is
 * reported, as a fill's. Live strokes too: my partner's by its box, mine by my box or my wand's area.
 * jsdom has no canvas: every call is recorded (src/test/fakeCanvas.ts). (Tests written before the code.)
 */

vi.mock("@magnolia/shared", async (orig) => {
  const real = await orig<typeof import("@magnolia/shared")>();
  return { ...real, decodeAreaBox: vi.fn(real.decodeAreaBox) };
});

const W = 1600;
const H = 1200;

function rig() {
  const calls: CanvasCall[] = [];
  const canvases: Record<string, FakeCanvas> = {};
  const made: FakeCanvas[] = [];
  const bad = vi.fn();
  const engine = new PageEngine({
    makeCanvas: (w, h, purpose) => {
      const c = fakeCanvas(purpose, w, h, calls);
      canvases[purpose] = c;
      made.push(c);
      return c as unknown as HTMLCanvasElement;
    },
    decode: async () => ({}) as CanvasImageSource,
    decodeImage: async () => ({ close() {} }) as unknown as CanvasImageSource & { close(): void },
    toPng: async () => new Blob(["png"], { type: "image/png" }),
    onBadPixels: bad,
  });
  return { engine, calls, canvases, made, bad, reset: () => (calls.length = 0) };
}
type Rig = ReturnType<typeof rig>;
async function ready() {
  const r = rig();
  await r.engine.update(view());
  r.reset();
  return r;
}
function view(over: Partial<DoodleView> = {}): DoodleView {
  return {
    page: 7,
    paper: { tone: "white", pattern: "blank" },
    base: null,
    baseKey: 0,
    entries: [],
    flattenUpTo: 0,
    live: [],
    pointer: null,
    status: "connected",
    cutOff: false,
    waitingFull: false,
    pixelsFull: false,
    canUndo: false,
    canRedo: false,
    requests: {
      clear: { mine: false, theirs: false },
      paper: { mine: null, theirs: null },
      ready: true,
    },
    agreed: null,
    ...over,
  };
}

const pts: [number, number][] = [
  [0.1, 0.1],
  [0.2, 0.15],
];
const plain = { k: "stroke", colour: "#ef4444", size: 18, pts: encodePoints(pts) } as const;
const entry = (seq: number, id: number, action: DoodleAction): Entry => ({
  seq,
  by: "host",
  id,
  action,
});
/** Area bytes for a box of pixels (made once each: one makes a whole page's mask). */
const made = new Map<string, Uint8Array>();
function areaOf(b: PixelBox): Uint8Array {
  const k = `${b.x},${b.y},${b.w},${b.h}`;
  let bin = made.get(k);
  if (!bin) {
    const m = new Uint8Array(W * H);
    for (let y = b.y; y < b.y + b.h; y++) m.fill(1, y * W + b.x, y * W + b.x + b.w);
    bin = encodeAreaRaw(m).runs;
    made.set(k, bin);
  }
  return bin;
}
const BOX: PixelBox = { x: 150, y: 100, w: 200, h: 80 };
const boxStroke = (seq: number, tool: "brush" | "eraser" = "brush", b = BOX) =>
  entry(seq, seq, { ...plain, tool, clip: b });
const areaStroke = (seq: number, tool: "brush" | "eraser" = "brush", bin = areaOf(BOX)) =>
  entry(seq, seq, { ...plain, tool, area: bin.byteLength, bin });
const plainStroke = (seq: number) => entry(seq, seq, { ...plain, tool: "brush" });

const on = (r: Rig, name: string, op?: string) =>
  r.calls.filter((c) => c.on === name && (!op || c.op === op));
const ops = (r: Rig, name: string) => on(r, name).map((c) => c.op);
const decodes = () => vi.mocked(shared.decodeAreaBox).mock.calls.length;
const target = (r: Rig) => fakeCanvas("target", 800, 600, r.calls) as unknown as HTMLCanvasElement;

beforeEach(() => {
  vi.mocked(shared.decodeAreaBox).mockClear();
});

describe("#82 a box-clipped stroke is drawn through a clip rectangle", () => {
  it("save, a path of exactly the box, clip, the stroke, restore (on the drawing)", async () => {
    const r = await ready();
    await r.engine.update(view({ entries: [boxStroke(1)] }));
    const o = ops(r, "drawing");
    const rect = on(r, "drawing", "rect");
    expect(rect.map((c) => c.args)).toEqual([[BOX.x, BOX.y, BOX.w, BOX.h]]);
    const iRect = o.indexOf("rect");
    const iClip = o.indexOf("clip");
    const iStroke = o.indexOf("stroke");
    expect(o[0]).toBe("save");
    expect(o[iRect - 1]).toBe("beginPath");
    expect(iRect).toBeLessThan(iClip);
    expect(iClip).toBeLessThan(iStroke);
    // (Restored after: the next thing drawn isn't clipped.)
    expect(o.lastIndexOf("restore")).toBeGreaterThan(iStroke);
    expect(o.filter((x) => x === "save").length).toBe(o.filter((x) => x === "restore").length);
    // The stroke itself as ever: its colour, source-over.
    expect(on(r, "drawing", "stroke")[0]).toMatchObject({
      strokeStyle: "#ef4444",
      gco: "source-over",
    });
  });

  it("an eraser: rubs out through the same clip (destination-out)", async () => {
    const r = await ready();
    await r.engine.update(view({ entries: [boxStroke(1, "eraser")] }));
    expect(on(r, "drawing", "clip")).toHaveLength(1);
    expect(on(r, "drawing", "stroke")[0]).toMatchObject({ gco: "destination-out" });
  });

  it("a plain stroke has no clip", async () => {
    const r = await ready();
    await r.engine.update(view({ entries: [plainStroke(1)] }));
    expect(on(r, "drawing", "clip")).toHaveLength(0);
    expect(on(r, "drawing", "rect")).toHaveLength(0);
  });
});

describe("#82 an area-clipped stroke is drawn only on the area's pixels", () => {
  it("the brush: drawn on the scratch canvas, kept on the area (destination-in), then put on the page over", async () => {
    const r = await ready();
    await r.engine.update(view({ entries: [areaStroke(1)] }));
    const clip = r.canvases.clip!;
    expect(clip).toBeDefined();
    expect([clip.width, clip.height]).toEqual([W, H]);
    // The area, opaque, on the patch.
    const put = on(r, "patch", "putImageData");
    expect(put).toHaveLength(1);
    expect(put[0]!.args.slice(1)).toEqual([BOX.x, BOX.y]);
    // On the scratch: its box emptied, the stroke in its colour, then kept only on the area.
    const sc = on(r, "clip");
    const iClear = sc.findIndex((c) => c.op === "clearRect");
    const iStroke = sc.findIndex((c) => c.op === "stroke");
    const iIn = sc.findIndex((c) => c.op === "drawImage");
    expect(sc[iClear]!.args).toEqual([BOX.x, BOX.y, BOX.w, BOX.h]);
    expect(sc[iStroke]).toMatchObject({ strokeStyle: "#ef4444", gco: "source-over" });
    expect(sc[iIn]).toMatchObject({ gco: "destination-in" });
    expect(sc[iIn]!.args).toEqual([
      r.canvases.patch,
      BOX.x,
      BOX.y,
      BOX.w,
      BOX.h,
      BOX.x,
      BOX.y,
      BOX.w,
      BOX.h,
    ]);
    expect(iClear).toBeLessThan(iStroke);
    expect(iStroke).toBeLessThan(iIn);
    // On the page: the box of the scratch, over.
    const d = on(r, "drawing", "drawImage");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ gco: "source-over" });
    expect(d[0]!.args).toEqual([clip, BOX.x, BOX.y, BOX.w, BOX.h, BOX.x, BOX.y, BOX.w, BOX.h]);
    // Nothing drawn straight on the page, and its compositing put back.
    expect(on(r, "drawing", "stroke")).toHaveLength(0);
    expect(r.canvases.drawing!.getContext("2d").globalCompositeOperation).toBe("source-over");
    expect(clip.getContext("2d").globalCompositeOperation).toBe("source-over");
    expect(r.bad).not.toHaveBeenCalled();
  });

  it("the eraser: the line opaque on the scratch (never rubbing out there), then rubbing out the page only there", async () => {
    const r = await ready();
    await r.engine.update(view({ entries: [plainStroke(1), areaStroke(2, "eraser")] }));
    const sc = on(r, "clip", "stroke");
    expect(sc).toHaveLength(1);
    expect(sc[0]!.gco).toBe("source-over");
    expect(on(r, "clip", "drawImage")[0]).toMatchObject({ gco: "destination-in" });
    const d = on(r, "drawing", "drawImage");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ gco: "destination-out" });
    expect(d[0]!.args[0]).toBe(r.canvases.clip);
  });

  it("one scratch canvas, however many clipped strokes", async () => {
    const r = await ready();
    await r.engine.update(
      view({ entries: [areaStroke(1), areaStroke(2, "eraser"), areaStroke(3)] }),
    );
    expect(r.made.filter((c) => c.name === "clip")).toHaveLength(1);
    expect(on(r, "drawing", "drawImage")).toHaveLength(3);
  });

  it("attack: an area that doesn't read draws nothing and is reported once", async () => {
    const r = await ready();
    const badBin = Uint8Array.from(areaOf(BOX));
    badBin[0] = 0x07;
    const e = areaStroke(1, "brush", badBin);
    await r.engine.update(view({ entries: [e] }));
    expect(on(r, "drawing", "drawImage")).toHaveLength(0);
    expect(on(r, "drawing", "stroke")).toHaveLength(0);
    expect(on(r, "clip")).toHaveLength(0);
    expect(r.bad).toHaveBeenCalledTimes(1);
    // (Drawn again: not reported again.)
    await r.engine.update(view({ entries: [plainStroke(2), e] }));
    expect(r.bad).toHaveBeenCalledTimes(1);
  });

  it("attack: bytes not as many as it said: nothing drawn, reported", async () => {
    const r = await ready();
    const bin = areaOf(BOX);
    const e = entry(1, 1, { ...plain, tool: "brush", area: bin.byteLength + 1, bin });
    await r.engine.update(view({ entries: [e] }));
    expect(on(r, "drawing", "drawImage")).toHaveLength(0);
    expect(r.bad).toHaveBeenCalledTimes(1);
  });

  it("an undo's redraw doesn't read a kept area again", async () => {
    const r = await ready();
    const a = areaStroke(2);
    await r.engine.update(view({ entries: [plainStroke(1), a] }));
    expect(decodes()).toBe(1);
    // (The stroke under it undone: drawn again from the base.)
    r.reset();
    await r.engine.update(view({ entries: [a] }));
    expect(on(r, "drawing", "drawImage").filter((c) => c.args[0] === r.canvases.clip)).toHaveLength(
      1,
    );
    expect(decodes()).toBe(1);
  });
});

describe("#82 live strokes are drawn clipped too", () => {
  const live = (over: Partial<LiveStroke>): LiveStroke => ({
    id: 1,
    by: "guest",
    tool: "brush",
    colour: "#ffd43b",
    size: 6,
    pts,
    ...over,
  });

  it("my partner's: by its box", async () => {
    const r = await ready();
    await r.engine.update(view({ live: [live({ clip: { box: BOX } })] }));
    r.engine.drawTo(target(r));
    const o = ops(r, "live");
    expect(on(r, "live", "rect").map((c) => c.args)).toEqual([[BOX.x, BOX.y, BOX.w, BOX.h]]);
    expect(o.indexOf("clip")).toBeLessThan(o.indexOf("stroke"));
    expect(o.indexOf("clip")).toBeGreaterThan(-1);
  });

  it("mine, by my wand's area: the scratch kept on it, then on the live layer (the eraser rubbing out only there)", async () => {
    const r = await ready();
    const bin = areaOf(BOX);
    await r.engine.update(
      view({ live: [live({ by: "host", tool: "eraser", clip: { box: BOX, area: bin } })] }),
    );
    r.engine.drawTo(target(r));
    expect(on(r, "clip", "drawImage")[0]).toMatchObject({ gco: "destination-in" });
    const l = on(r, "live", "drawImage").filter((c) => c.args[0] === r.canvases.clip);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ gco: "destination-out" });
    expect(on(r, "live", "stroke")).toHaveLength(0);
    // Frame after frame, the same area isn't read again.
    expect(decodes()).toBe(1);
    await r.engine.update(
      view({
        live: [
          live({
            by: "host",
            tool: "eraser",
            clip: { box: BOX, area: bin },
            pts: [...pts, [0.3, 0.3]],
          }),
        ],
      }),
    );
    r.engine.drawTo(target(r));
    expect(decodes()).toBe(1);
  });

  it("mine, with an area that doesn't read: nothing drawn live", async () => {
    const r = await ready();
    const badBin = Uint8Array.from(areaOf(BOX));
    badBin[0] = 0x07;
    await r.engine.update(view({ live: [live({ by: "host", clip: { box: BOX, area: badBin } })] }));
    r.engine.drawTo(target(r));
    expect(on(r, "live", "stroke")).toHaveLength(0);
    expect(on(r, "live", "drawImage").filter((c) => c.args[0] === r.canvases.clip)).toHaveLength(0);
  });

  it("an unclipped live stroke has no clip", async () => {
    const r = await ready();
    await r.engine.update(view({ live: [live({})] }));
    r.engine.drawTo(target(r));
    expect(on(r, "live", "clip")).toHaveLength(0);
    expect(on(r, "live", "stroke")).toHaveLength(1);
  });
});
