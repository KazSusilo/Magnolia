import { encodePoints, type DoodleAction, type Entry, type Pt } from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCanvas, fakeContext, type CanvasCall, type FakeCanvas } from "@/test/fakeCanvas";
import { drawPaper, drawStroke, PageEngine } from "./engine";
import type { DoodleView, LiveStroke } from "./types";

/**
 * #80 P3, P5, P7, P8, P10, P13: the page engine, from docs/specs/80-doodle.md and the mockup's paint.ts (tests written
 * before the code). jsdom has no canvas, so every canvas records its calls (src/test/fakeCanvas.ts). Numbers are the
 * spec's and the mockup's, written out.
 */

const TAU = Math.PI * 2;

const recorder = () => {
  const calls: CanvasCall[] = [];
  return { calls, ctx: fakeContext("t", calls) };
};
const ops = (calls: CanvasCall[], op?: string) => calls.filter((c) => !op || c.op === op);

// --- drawStroke (carried over from the mockup) ---

describe("#80 P3: a stroke, drawn as the mockup's drawStroke", () => {
  const brush = (pts: Pt[], size = 18) => ({
    tool: "brush" as const,
    colour: "#ef4444",
    size,
    pts,
  });

  it("one point is a dot: a filled circle of the brush's width, no line", () => {
    const { calls, ctx } = recorder();
    drawStroke(ctx, brush([[0.25, 0.5]], 18), 1600, 1200);
    const arc = ops(calls, "arc");
    expect(arc).toHaveLength(1);
    expect(arc[0]!.args).toEqual([400, 600, 9, 0, TAU]);
    const fill = ops(calls, "fill");
    expect(fill).toHaveLength(1);
    expect(fill[0]!.fillStyle).toBe("#ef4444");
    expect(fill[0]!.gco).toBe("source-over");
    expect(ops(calls, "stroke")).toHaveLength(0);
  });

  it("two points: a straight line from the first to the second, round caps and joins, in its colour", () => {
    const { calls, ctx } = recorder();
    drawStroke(
      ctx,
      brush([
        [0.1, 0.2],
        [0.5, 0.6],
      ]),
      1600,
      1200,
    );
    expect(ops(calls).map((c) => c.op)).toEqual([
      "save",
      "beginPath",
      "moveTo",
      "lineTo",
      "stroke",
      "restore",
    ]);
    expect(ops(calls, "moveTo")[0]!.args).toEqual([160, 240]);
    expect(ops(calls, "lineTo")[0]!.args).toEqual([800, 720]);
    const s = ops(calls, "stroke")[0]!;
    expect(s).toMatchObject({
      strokeStyle: "#ef4444",
      lineWidth: 18,
      lineCap: "round",
      lineJoin: "round",
      gco: "source-over",
    });
  });

  it("many points: curves through each point to the midpoint of the next, then a line to the last", () => {
    const { calls, ctx } = recorder();
    drawStroke(
      ctx,
      brush([
        [0, 0],
        [0.5, 0],
        [0.5, 0.5],
        [1, 1],
      ]),
      1600,
      1200,
    );
    expect(ops(calls, "moveTo").map((c) => c.args)).toEqual([[0, 0]]);
    expect(ops(calls, "quadraticCurveTo").map((c) => c.args)).toEqual([
      [800, 0, 800, 300],
      [800, 600, 1200, 900],
    ]);
    expect(ops(calls, "lineTo").map((c) => c.args)).toEqual([[1600, 1200]]);
    expect(ops(calls, "stroke")).toHaveLength(1);
  });

  it("the width is in page pixels: 48 on the page is 24 on a half-size canvas", () => {
    const { calls, ctx } = recorder();
    drawStroke(
      ctx,
      brush(
        [
          [0, 0],
          [1, 1],
        ],
        48,
      ),
      800,
      600,
    );
    expect(ops(calls, "stroke")[0]!.lineWidth).toBe(24);
  });

  it("P5: the eraser rubs out (destination-out), and the context is put back after", () => {
    const { calls, ctx } = recorder();
    drawStroke(
      ctx,
      {
        tool: "eraser",
        colour: "#ef4444",
        size: 18,
        pts: [
          [0, 0],
          [1, 1],
        ],
      },
      1600,
      1200,
    );
    expect(ops(calls, "stroke")[0]).toMatchObject({ gco: "destination-out", strokeStyle: "#000" });
    expect(ctx.globalCompositeOperation).toBe("source-over");
  });

  it("the eraser's single point is a dot that rubs out too", () => {
    const { calls, ctx } = recorder();
    drawStroke(ctx, { tool: "eraser", colour: "#2a2340", size: 6, pts: [[0.5, 0.5]] }, 1600, 1200);
    expect(ops(calls, "fill")[0]).toMatchObject({ gco: "destination-out", fillStyle: "#000" });
  });

  it("no points: nothing drawn", () => {
    const { calls, ctx } = recorder();
    drawStroke(ctx, brush([]), 1600, 1200);
    expect(ops(calls).filter((c) => c.op !== "save" && c.op !== "restore")).toHaveLength(0);
  });
});

// --- drawPaper (carried over from the mockup) ---

describe("#80 P23 (part 1 draws it): the paper, as the mockup's drawPaper", () => {
  const vertical = (calls: CanvasCall[]) =>
    ops(calls, "moveTo").filter((c) => (c.args[1] as number) === 0);
  const horizontal = (calls: CanvasCall[]) =>
    ops(calls, "moveTo").filter((c) => (c.args[0] as number) === 0);

  it("White, blank: the whole page #ffffff and no lines", () => {
    const { calls, ctx } = recorder();
    drawPaper(ctx, { tone: "white", pattern: "blank" }, 1600, 1200);
    expect(ops(calls, "fillRect")).toEqual([
      expect.objectContaining({ args: [0, 0, 1600, 1200], fillStyle: "#ffffff" }),
    ]);
    expect(ops(calls, "stroke")).toHaveLength(0);
  });

  it("Night, blank: #211c38", () => {
    const { calls, ctx } = recorder();
    drawPaper(ctx, { tone: "night", pattern: "blank" }, 1600, 1200);
    expect(ops(calls, "fillRect")[0]).toMatchObject({ fillStyle: "#211c38" });
    expect(ops(calls, "stroke")).toHaveLength(0);
  });

  it("White, grid: lines every 1/30 of the width both ways, in the lilac line colour", () => {
    const { calls, ctx } = recorder();
    drawPaper(ctx, { tone: "white", pattern: "grid" }, 1600, 1200);
    const step = 1600 / 30;
    const v = vertical(calls).map((c) => c.args[0] as number);
    expect(v[0]).toBeCloseTo(step, 6);
    expect(v[1]! - v[0]!).toBeCloseTo(step, 6);
    expect(v.length).toBeGreaterThanOrEqual(29);
    for (const x of v) expect(x).toBeLessThan(1600);
    const h = horizontal(calls).map((c) => c.args[1] as number);
    expect(h).toHaveLength(22);
    expect(h[0]).toBeCloseTo(step, 6);
    expect(h[21]).toBeCloseTo(step * 22, 6);
    const s = ops(calls, "stroke");
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ strokeStyle: "rgb(124 92 255 / 0.18)" });
    expect(s[0]!.lineWidth).toBeCloseTo(1600 / 900, 9);
  });

  it("White, lined: rows from 1.6 steps every 1.1 steps, no columns, a pink margin at 2.4 steps", () => {
    const { calls, ctx } = recorder();
    drawPaper(ctx, { tone: "white", pattern: "lined" }, 1600, 1200);
    const step = 1600 / 30;
    const h = horizontal(calls).map((c) => c.args[1] as number);
    expect(h).toHaveLength(19);
    expect(h[0]).toBeCloseTo(step * 1.6, 6);
    expect(h[1]! - h[0]!).toBeCloseTo(step * 1.1, 6);
    const margin = vertical(calls);
    expect(margin).toHaveLength(1);
    expect(margin[0]!.args[0]).toBeCloseTo(128, 9);
    const s = ops(calls, "stroke");
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ strokeStyle: "rgb(124 92 255 / 0.18)" });
    expect(s[1]).toMatchObject({ strokeStyle: "rgb(232 87 156 / 0.35)" });
  });

  it("Night, grid and lined: light lines and a lighter pink margin", () => {
    const grid = recorder();
    drawPaper(grid.ctx, { tone: "night", pattern: "grid" }, 1600, 1200);
    expect(ops(grid.calls, "stroke")[0]).toMatchObject({ strokeStyle: "rgb(255 255 255 / 0.17)" });
    const lined = recorder();
    drawPaper(lined.ctx, { tone: "night", pattern: "lined" }, 1600, 1200);
    expect(ops(lined.calls, "stroke")[1]).toMatchObject({
      strokeStyle: "rgb(244 143 190 / 0.45)",
    });
  });

  it("the lines are at least 1 px on a small canvas", () => {
    const { calls, ctx } = recorder();
    drawPaper(ctx, { tone: "white", pattern: "grid" }, 400, 300);
    expect(ops(calls, "stroke")[0]!.lineWidth).toBe(1);
  });
});

// --- The engine ---

type Rig = ReturnType<typeof rig>;
function rig() {
  const calls: CanvasCall[] = [];
  const canvases: Record<string, FakeCanvas> = {};
  const decoded: Blob[] = [];
  const pngs: unknown[] = [];
  const flattened = vi.fn<(upTo: number) => void>();
  let failDecode = false;
  const engine = new PageEngine({
    makeCanvas: (w, h, purpose) => {
      const c = fakeCanvas(purpose, w, h, calls);
      canvases[purpose] = c;
      return c as unknown as HTMLCanvasElement;
    },
    decode: async (png) => {
      decoded.push(png);
      if (failDecode) throw new Error("not a picture");
      return { picture: png } as unknown as CanvasImageSource;
    },
    toPng: async (c) => {
      pngs.push(c);
      return new Promise<Blob>((res) =>
        (c as unknown as FakeCanvas).toBlob((b) => res(b!), "image/png"),
      );
    },
    onFlattened: flattened,
  });
  return {
    engine,
    calls,
    canvases,
    decoded,
    pngs,
    flattened,
    failDecodes: () => (failDecode = true),
    reset: () => (calls.length = 0),
  };
}

/** A stroke entry told apart by where it starts (x across, in page units). */
function stroke(
  seq: number | null,
  id: number,
  x: number,
  by: "host" | "guest" = "host",
  tool: "brush" | "eraser" = "brush",
): Entry {
  return {
    seq,
    by,
    id,
    action: {
      k: "stroke",
      tool,
      colour: "#2f62d6",
      size: 18,
      pts: encodePoints([
        [x, 0.5],
        [x + 0.05, 0.6],
      ]),
    },
  };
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

/** Where each stroke drawn on a canvas starts (x in page units), in order. */
const strokesOn = (r: Rig, on: string) =>
  r.calls
    .filter((c) => c.on === on && (c.op === "moveTo" || c.op === "arc"))
    .map((c) => Math.round(((c.args[0] as number) / r.canvases[on]!.width) * 1000) / 1000);
const callsOn = (r: Rig, on: string, op?: string) =>
  r.calls.filter((c) => c.on === on && (!op || c.op === op));

const blobText = (b: Blob) => b.text();

describe("#80 P3: the page is its own 1600 × 1200 pixels", () => {
  it("the base and the drawing are 1600 × 1200", async () => {
    const r = rig();
    await r.engine.update(view());
    expect(r.canvases.base).toMatchObject({ width: 1600, height: 1200 });
    expect(r.canvases.drawing).toMatchObject({ width: 1600, height: 1200 });
  });
});

describe("#80 P7: the entries, drawn in order", () => {
  let r: Rig;
  beforeEach(() => (r = rig()));

  it("draws every stroke onto the drawing in the list's order", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(3, 3, 0.3)] }),
    );
    expect(strokesOn(r, "drawing")).toEqual([0.1, 0.2, 0.3]);
  });

  it("draws each stroke at the page's size, in its colour and width", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1)] }));
    expect(callsOn(r, "drawing", "moveTo")[0]!.args).toEqual([160, 600]);
    expect(callsOn(r, "drawing", "stroke")[0]).toMatchObject({
      strokeStyle: "#2f62d6",
      lineWidth: 18,
    });
  });

  it("appending a stroke draws only the new one (nothing earlier again, nothing cleared)", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2)] }));
    r.reset();
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(3, 3, 0.3)] }),
    );
    expect(strokesOn(r, "drawing")).toEqual([0.3]);
    expect(callsOn(r, "drawing", "clearRect")).toHaveLength(0);
  });

  it("the same entries again draw nothing", async () => {
    const v = view({ entries: [stroke(1, 1, 0.1)] });
    await r.engine.update(v);
    r.reset();
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1)] }));
    expect(callsOn(r, "drawing")).toHaveLength(0);
  });

  it("my waiting stroke getting its number (same place) draws nothing again", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1), stroke(null, 50, 0.5, "guest")] }));
    r.reset();
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1), stroke(2, 50, 0.5, "guest")] }));
    expect(callsOn(r, "drawing")).toHaveLength(0);
  });

  it("the same id from the other person is a different stroke", async () => {
    await r.engine.update(view({ entries: [stroke(1, 5, 0.1, "host")] }));
    r.reset();
    await r.engine.update(view({ entries: [stroke(1, 5, 0.4, "guest")] }));
    expect(strokesOn(r, "drawing")).toEqual([0.4]);
    expect(callsOn(r, "drawing", "clearRect")).toHaveLength(1);
  });

  it("a partner's stroke numbered before my waiting one: re-drawn from the base in the new order", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1), stroke(null, 50, 0.5, "guest")] }));
    r.reset();
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(null, 50, 0.5, "guest")] }),
    );
    expect(callsOn(r, "drawing", "clearRect")[0]!.args).toEqual([0, 0, 1600, 1200]);
    expect(strokesOn(r, "drawing")).toEqual([0.1, 0.2, 0.5]);
  });

  it("P5: an eraser entry rubs out on the drawing only; the paper is never on the drawing", async () => {
    await r.engine.update(
      view({
        paper: { tone: "night", pattern: "grid" },
        entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2, "host", "eraser")],
      }),
    );
    const s = callsOn(r, "drawing", "stroke");
    expect(s.map((c) => c.gco)).toEqual(["source-over", "destination-out"]);
    expect(callsOn(r, "drawing", "fillRect")).toHaveLength(0);
    expect(r.calls.filter((c) => c.gco === "destination-out" && c.on !== "drawing")).toHaveLength(
      0,
    );
  });

  it("ignores what part 1 doesn't draw (undo, clear, paper) and strokes whose points don't read", async () => {
    const odd = (id: number, action: DoodleAction): Entry => ({ seq: id, by: "host", id, action });
    await r.engine.update(
      view({
        entries: [
          odd(1, { k: "undo", targets: [9] }),
          odd(2, { k: "clear" }),
          odd(3, { k: "paper", paper: { tone: "night", pattern: "blank" } }),
          odd(4, { k: "stroke", tool: "brush", colour: "#ef4444", size: 6, pts: "!!" }),
          stroke(5, 5, 0.3),
        ],
      }),
    );
    expect(strokesOn(r, "drawing")).toEqual([0.3]);
  });
});

describe("#80 P8: an undo re-draws from the base", () => {
  let r: Rig;
  beforeEach(() => (r = rig()));

  it("an entry gone from the list: the drawing is cleared, the base put down, and the rest drawn again", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(3, 3, 0.3)] }),
    );
    r.reset();
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1), stroke(3, 3, 0.3)] }));
    const on = callsOn(r, "drawing").filter((c) => c.op === "clearRect" || c.op === "drawImage");
    expect(on.map((c) => c.op)).toEqual(["clearRect", "drawImage"]);
    expect(on[1]!.args[0]).toBe(r.canvases.base);
    expect(strokesOn(r, "drawing")).toEqual([0.1, 0.3]);
    expect(callsOn(r, "base")).toHaveLength(0);
  });

  it("only what's after the base is drawn again (merged strokes never are)", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(3, 3, 0.3)], flattenUpTo: 1 }),
    );
    r.reset();
    // The ledger leaves the merged one out once told; then 3 is undone.
    await r.engine.update(view({ entries: [stroke(2, 2, 0.2)], flattenUpTo: 1 }));
    expect(strokesOn(r, "drawing")).toEqual([0.2]);
    expect(callsOn(r, "base")).toHaveLength(0);
  });

  it("undoing everything leaves just the base", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1)] }));
    r.reset();
    await r.engine.update(view({ entries: [] }));
    expect(callsOn(r, "drawing").map((c) => c.op)).toEqual(["clearRect", "drawImage"]);
  });
});

describe("#80 P8, P10: flattening into the base", () => {
  let r: Rig;
  beforeEach(() => (r = rig()));

  it("merges the strokes at or below flattenUpTo into the base once, and says so once", async () => {
    const entries = [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(3, 3, 0.3)];
    await r.engine.update(view({ entries, flattenUpTo: 2 }));
    expect(strokesOn(r, "base")).toEqual([0.1, 0.2]);
    expect(r.flattened).toHaveBeenCalledTimes(1);
    expect(r.flattened).toHaveBeenCalledWith(2);
    r.reset();
    // Before the ledger drops them, the same view again: nothing merged or drawn twice.
    await r.engine.update(view({ entries, flattenUpTo: 2 }));
    expect(r.calls).toHaveLength(0);
    expect(r.flattened).toHaveBeenCalledTimes(1);
  });

  it("after the ledger drops the merged ones, nothing is re-drawn", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(3, 3, 0.3)], flattenUpTo: 2 }),
    );
    r.reset();
    await r.engine.update(view({ entries: [stroke(3, 3, 0.3)], flattenUpTo: 2 }));
    expect(r.calls).toHaveLength(0);
    await r.engine.update(
      view({ entries: [stroke(3, 3, 0.3), stroke(4, 4, 0.4)], flattenUpTo: 2 }),
    );
    expect(strokesOn(r, "drawing")).toEqual([0.4]);
  });

  it("a higher flattenUpTo merges the next ones and reports the new number", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2)], flattenUpTo: 1 }),
    );
    await r.engine.update(view({ entries: [stroke(2, 2, 0.2)], flattenUpTo: 2 }));
    expect(strokesOn(r, "base")).toEqual([0.1, 0.2]);
    expect(r.flattened.mock.calls).toEqual([[1], [2]]);
  });

  it("never merges my waiting strokes (no number yet)", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(null, 9, 0.9, "guest")], flattenUpTo: 5 }),
    );
    expect(strokesOn(r, "base")).toEqual([0.1]);
  });

  it("reports a flatten with nothing drawable to merge (so the ledger can forget)", async () => {
    await r.engine.update(view({ entries: [], flattenUpTo: 3 }));
    expect(r.flattened).toHaveBeenCalledWith(3);
    expect(callsOn(r, "base", "moveTo")).toHaveLength(0);
  });

  it("an eraser merged into the base rubs out on the base too", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1, "host", "eraser")], flattenUpTo: 1 }));
    expect(callsOn(r, "base", "stroke")[0]!.gco).toBe("destination-out");
  });

  it("merging a stroke the drawing didn't have yet (a partner's, before my waiting one) re-draws from the base", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1), stroke(null, 50, 0.5, "guest")] }));
    r.reset();
    await r.engine.update(
      view({
        entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(null, 50, 0.5, "guest")],
        flattenUpTo: 2,
      }),
    );
    expect(strokesOn(r, "base")).toEqual([0.1, 0.2]);
    expect(callsOn(r, "drawing", "drawImage")[0]!.args[0]).toBe(r.canvases.base);
    expect(strokesOn(r, "drawing")).toEqual([0.5]);
  });

  it("an undo after a merge goes back to the merged base, not the empty one", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(3, 3, 0.3)], flattenUpTo: 1 }),
    );
    r.reset();
    await r.engine.update(view({ entries: [stroke(3, 3, 0.3)], flattenUpTo: 1 }));
    expect(callsOn(r, "drawing", "drawImage")[0]!.args[0]).toBe(r.canvases.base);
    expect(strokesOn(r, "drawing")).toEqual([0.3]);
  });
});

describe("#80 P10: a new starting picture (a catch-up or the device copy)", () => {
  let r: Rig;
  beforeEach(() => (r = rig()));

  it("loads the PNG as the base and draws the entries on top", async () => {
    const png = new Blob(["png"], { type: "image/png" });
    await r.engine.update(view({ base: png, baseKey: 1, entries: [stroke(10, 1, 0.6)] }));
    expect(r.decoded).toEqual([png]);
    const put = callsOn(r, "base", "drawImage");
    expect(put).toHaveLength(1);
    expect(put[0]!.args).toEqual([{ picture: png }, 0, 0, 1600, 1200]);
    const order = callsOn(r, "drawing").map((c) => c.op);
    expect(order.indexOf("drawImage")).toBeLessThan(order.indexOf("moveTo"));
    expect(strokesOn(r, "drawing")).toEqual([0.6]);
  });

  it("the same baseKey doesn't load it again", async () => {
    const png = new Blob(["png"]);
    await r.engine.update(view({ base: png, baseKey: 1 }));
    await r.engine.update(view({ base: png, baseKey: 1, entries: [stroke(11, 1, 0.1)] }));
    expect(r.decoded).toHaveLength(1);
  });

  it("a new base throws away what was merged and drawn before", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2)], flattenUpTo: 1 }),
    );
    r.reset();
    const png = new Blob(["png"]);
    await r.engine.update(view({ base: png, baseKey: 2, entries: [stroke(2, 2, 0.2)] }));
    expect(callsOn(r, "base").map((c) => c.op)).toEqual(["clearRect", "drawImage"]);
    expect(callsOn(r, "drawing", "clearRect")).toHaveLength(1);
    // Even an entry that was already on the drawing is drawn again on the new base.
    expect(strokesOn(r, "drawing")).toEqual([0.2]);
  });

  it("back to no picture: the base is emptied", async () => {
    await r.engine.update(view({ base: new Blob(["png"]), baseKey: 1 }));
    r.reset();
    await r.engine.update(view({ base: null, baseKey: 2 }));
    expect(callsOn(r, "base").map((c) => c.op)).toEqual(["clearRect"]);
    expect(callsOn(r, "drawing").map((c) => c.op)).toEqual(["clearRect", "drawImage"]);
  });

  it("flattening starts again with the new base (the same number is merged and reported again)", async () => {
    await r.engine.update(view({ entries: [stroke(3, 3, 0.3)], flattenUpTo: 3 }));
    await r.engine.update(view({ baseKey: 5, entries: [stroke(3, 3, 0.4)], flattenUpTo: 3 }));
    expect(r.flattened.mock.calls).toEqual([[3], [3]]);
  });

  it("a picture that won't open: a blank base, and the entries still drawn", async () => {
    r.failDecodes();
    await r.engine.update(
      view({ base: new Blob(["junk"]), baseKey: 1, entries: [stroke(4, 1, 0.4)] }),
    );
    expect(callsOn(r, "base").map((c) => c.op)).toEqual(["clearRect"]);
    expect(strokesOn(r, "drawing")).toEqual([0.4]);
  });

  it("updates made while a picture loads are applied after it, in order", async () => {
    const png = new Blob(["png"]);
    const a = r.engine.update(view({ base: png, baseKey: 1, entries: [stroke(1, 1, 0.1)] }));
    const b = r.engine.update(
      view({ base: png, baseKey: 1, entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2)] }),
    );
    await Promise.all([a, b]);
    expect(r.decoded).toHaveLength(1);
    const d = callsOn(r, "drawing").map((c) => c.op);
    expect(d.indexOf("drawImage")).toBeLessThan(d.indexOf("moveTo"));
    expect(strokesOn(r, "drawing")).toEqual([0.1, 0.2]);
  });
});

describe("#80 P6, P13: showing, live strokes and the two PNGs", () => {
  let r: Rig;
  beforeEach(() => (r = rig()));
  const live = (x: number, tool: "brush" | "eraser" = "brush"): LiveStroke => ({
    id: 1,
    by: "guest",
    tool,
    colour: "#ffd43b",
    size: 6,
    pts: [
      [x, 0.2],
      [x + 0.1, 0.3],
    ],
  });
  const target = (w: number, h: number) =>
    fakeCanvas("target", w, h, r.calls) as unknown as HTMLCanvasElement;

  it("drawTo: the paper, then the drawing scaled to the shown size", async () => {
    await r.engine.update(
      view({ paper: { tone: "night", pattern: "blank" }, entries: [stroke(1, 1, 0.1)] }),
    );
    r.reset();
    r.engine.drawTo(target(800, 600));
    const t = callsOn(r, "target");
    expect(t[0]).toMatchObject({ op: "fillRect", args: [0, 0, 800, 600], fillStyle: "#211c38" });
    const img = t.find((c) => c.op === "drawImage")!;
    expect(img.args).toEqual([r.canvases.drawing, 0, 0, 800, 600]);
  });

  it("drawTo before any update shows a blank White page", () => {
    r.engine.drawTo(target(400, 300));
    expect(callsOn(r, "target")[0]).toMatchObject({ op: "fillRect", fillStyle: "#ffffff" });
  });

  it("live strokes go on their own layer on top, never on the drawing or the base", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1)], live: [live(0.7)] }));
    expect(strokesOn(r, "drawing")).toEqual([0.1]);
    expect(callsOn(r, "base", "moveTo")).toHaveLength(0);
    r.reset();
    r.engine.drawTo(target(800, 600));
    const l = callsOn(r, "live");
    expect(l[0]!.op).toBe("clearRect");
    expect(l.find((c) => c.op === "drawImage")!.args[0]).toBe(r.canvases.drawing);
    expect(strokesOn(r, "live")).toEqual([0.7]);
    // The target gets the paper then the live layer (which has the drawing under the live strokes).
    const t = callsOn(r, "target");
    expect(t.map((c) => c.op)).toEqual(["fillRect", "drawImage"]);
    expect(t[1]!.args).toEqual([r.canvases.live, 0, 0, 800, 600]);
  });

  it("a live eraser rubs out on the live layer, never the paper on the target", async () => {
    await r.engine.update(view({ live: [live(0.3, "eraser")] }));
    r.engine.drawTo(target(800, 600));
    expect(callsOn(r, "live", "stroke")[0]!.gco).toBe("destination-out");
    expect(callsOn(r, "target").every((c) => c.gco === "source-over")).toBe(true);
  });

  it("the live layer is made again only when something changed", async () => {
    await r.engine.update(view({ live: [live(0.3)] }));
    r.engine.drawTo(target(800, 600));
    r.reset();
    r.engine.drawTo(target(800, 600));
    expect(callsOn(r, "live")).toHaveLength(0);
    await r.engine.update(view({ live: [{ ...live(0.3), pts: [...live(0.3).pts, [0.5, 0.5]] }] }));
    r.engine.drawTo(target(800, 600));
    expect(strokesOn(r, "live")).toEqual([0.3]);
  });

  it("drawingPng: the drawing alone, 1600 × 1200, with no paper and no live strokes", async () => {
    await r.engine.update(
      view({
        paper: { tone: "night", pattern: "lined" },
        entries: [stroke(1, 1, 0.1)],
        live: [live(0.7)],
      }),
    );
    r.engine.drawTo(target(390, 292));
    const png = await r.engine.drawingPng();
    expect(await blobText(png)).toBe("drawing 1600x1200");
    expect(png.type).toBe("image/png");
    expect(callsOn(r, "drawing", "fillRect")).toHaveLength(0);
    expect(strokesOn(r, "drawing")).toEqual([0.1]);
  });

  it("drawingPng(entries): the base and what's merged, then only those entries (never my waiting ones), no paper", async () => {
    await r.engine.update(
      view({
        paper: { tone: "night", pattern: "lined" },
        entries: [stroke(1, 1, 0.1), stroke(2, 2, 0.2), stroke(null, 9, 0.9, "guest")],
        flattenUpTo: 1,
        live: [live(0.7)],
      }),
    );
    r.reset();
    // The sync names the numbered ones (the merged 1 included: it's skipped, already in the base).
    const png = await r.engine.drawingPng([stroke(1, 1, 0.1), stroke(2, 2, 0.2)]);
    expect(await blobText(png)).toBe("png 1600x1200");
    const p = callsOn(r, "png");
    expect(p.filter((c) => c.op === "drawImage").map((c) => c.args)).toEqual([
      [r.canvases.base, 0, 0],
    ]);
    expect(strokesOn(r, "png")).toEqual([0.2]);
    expect(p.filter((c) => c.op === "fillRect")).toHaveLength(0);
    // Nothing shown changes.
    expect(callsOn(r, "drawing")).toHaveLength(0);
  });

  it("drawingPng(entries) waits for an update still loading its starting picture", async () => {
    let open!: () => void;
    const r2 = rig();
    const slow = new Promise<void>((res) => (open = res));
    const decode = r2.engine["opts"].decode;
    r2.engine["opts"].decode = async (b) => {
      await slow;
      return decode(b);
    };
    void r2.engine.update(view({ base: new Blob(["start"]), baseKey: 5 }));
    const png = r2.engine.drawingPng([stroke(3, 3, 0.3)]);
    let done = false;
    void png.then(() => (done = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toBe(false);
    open();
    await png;
    expect(callsOn(r2, "png", "drawImage").map((c) => c.args)).toEqual([[r2.canvases.base, 0, 0]]);
    expect(strokesOn(r2, "png")).toEqual([0.3]);
    // The base had the starting picture by then.
    expect(callsOn(r2, "base", "drawImage")).toHaveLength(1);
  });

  it("savePng: the paper and the drawing at 1600 × 1200, whatever the shown size, without live strokes", async () => {
    await r.engine.update(
      view({
        paper: { tone: "night", pattern: "grid" },
        entries: [stroke(1, 1, 0.1)],
        live: [live(0.7)],
      }),
    );
    r.engine.drawTo(target(390, 292));
    r.reset();
    const png = await r.engine.savePng();
    expect(await blobText(png)).toBe("save 1600x1200");
    const s = callsOn(r, "save");
    expect(s[0]).toMatchObject({ op: "fillRect", args: [0, 0, 1600, 1200], fillStyle: "#211c38" });
    expect(s.some((c) => c.op === "stroke" && c.strokeStyle === "rgb(255 255 255 / 0.17)")).toBe(
      true,
    );
    const img = s.filter((c) => c.op === "drawImage");
    expect(img).toHaveLength(1);
    expect(img[0]!.args).toEqual([r.canvases.drawing, 0, 0, 1600, 1200]);
    expect(callsOn(r, "live")).toHaveLength(0);
  });

  it("pixelAt: the drawing's colour at a page pixel", async () => {
    await r.engine.update(view());
    expect(r.engine.pixelAt(12.4, 30.6)).toEqual([7, 7, 7, 7]);
    expect(callsOn(r, "drawing", "getImageData")[0]!.args).toEqual([12, 30, 1, 1]);
    expect(r.engine.pixelAt(-5, 4000)).toEqual([7, 7, 7, 7]);
    expect(callsOn(r, "drawing", "getImageData")[1]!.args).toEqual([0, 1199, 1, 1]);
  });
});
