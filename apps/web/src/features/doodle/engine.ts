import {
  decodePoints,
  DOODLE_H,
  DOODLE_W,
  TONES,
  WHITE_PAPER,
  type DoodleAction,
  type Entry,
  type Paper,
  type Pt,
} from "@magnolia/shared";
import type { DoodleView, Ink, LiveStroke, PageEngineLike } from "./types";

/**
 * #80 P3, P5, P7, P8, P10, P13: the page engine. The page's own pixels are always 1600 × 1200, whatever the screen.
 * Three layers: the base (the starting picture from a catch-up or the device copy, plus everything merged into it
 * because it can't change any more), the drawing (the base plus the entries after it, in order) and, while someone
 * is drawing, the live layer (the drawing plus the strokes being drawn). The paper is drawn under, never into them,
 * so the eraser only rubs out the drawing and the paper shows through.
 */

// --- Carried over from the mockup's paint.ts ---

export interface StrokeLike {
  tool: Ink;
  colour: string;
  /** The brush's width in the page's own pixels (1,600 across). */
  size: number;
  pts: readonly Pt[];
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: StrokeLike, W: number, H: number) {
  ctx.save();
  ctx.globalCompositeOperation = s.tool === "eraser" ? "destination-out" : "source-over";
  ctx.strokeStyle = ctx.fillStyle = s.tool === "eraser" ? "#000" : s.colour;
  const lw = (s.size * W) / DOODLE_W;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const p = s.pts.map(([x, y]) => [x * W, y * H] as const);
  if (p.length === 1) {
    ctx.beginPath();
    ctx.arc(p[0]![0], p[0]![1], lw / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (p.length > 1) {
    ctx.beginPath();
    ctx.moveTo(p[0]![0], p[0]![1]);
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i]![0] + p[i + 1]![0]) / 2;
      const my = (p[i]![1] + p[i + 1]![1]) / 2;
      ctx.quadraticCurveTo(p[i]![0], p[i]![1], mx, my);
    }
    ctx.lineTo(p[p.length - 1]![0], p[p.length - 1]![1]);
    ctx.stroke();
  }
  ctx.restore();
}

/** The paper itself (its colour, and the grid's or the lines' lines, light on Night), under the drawing. */
export function drawPaper(t: CanvasRenderingContext2D, paper: Paper, W: number, H: number) {
  const tone = TONES[paper.tone];
  t.fillStyle = tone.colour;
  t.fillRect(0, 0, W, H);
  if (paper.pattern === "blank") return;
  const lined = paper.pattern === "lined";
  t.strokeStyle = tone.line;
  t.lineWidth = Math.max(1, W / 900);
  const step = W / 30;
  t.beginPath();
  if (!lined)
    for (let x = step; x < W; x += step) {
      t.moveTo(x, 0);
      t.lineTo(x, H);
    }
  for (let y = lined ? step * 1.6 : step; y < H; y += lined ? step * 1.1 : step) {
    t.moveTo(0, y);
    t.lineTo(W, y);
  }
  t.stroke();
  if (lined) {
    t.strokeStyle = tone.margin;
    t.beginPath();
    t.moveTo(step * 2.4, 0);
    t.lineTo(step * 2.4, H);
    t.stroke();
  }
}

// --- The engine ---

/** Which of the engine's canvases is being made (so tests can tell them apart). */
export type CanvasPurpose = "base" | "drawing" | "live" | "save" | "png";

export interface PageEngineOptions {
  /** Makes a canvas of the given size (default: a `<canvas>` element). */
  makeCanvas?: (w: number, h: number, purpose: CanvasPurpose) => HTMLCanvasElement;
  /** Opens a PNG to draw (default: `createImageBitmap`). */
  decode?: (png: Blob) => Promise<CanvasImageSource>;
  /** Saves a canvas as a PNG (default: `canvas.toBlob`). */
  toPng?: (canvas: HTMLCanvasElement) => Promise<Blob>;
  /**
   * Everything numbered at or below `upTo` is now in the base: the sync tells the ledger (`flattened(upTo)`), which
   * then leaves those out of `visible()`. Called once for each new `flattenUpTo`.
   */
  onFlattened?: (upTo: number) => void;
}

const defaultCanvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
const defaultDecode = (png: Blob): Promise<CanvasImageSource> => createImageBitmap(png);
const defaultToPng = (c: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("no PNG"))), "image/png"),
  );

type StrokeAction = Extract<DoodleAction, { k: "stroke" }>;
const keyOf = (e: Entry) => `${e.by}:${e.id}`;

export class PageEngine implements PageEngineLike {
  /** Merged-in picture: never re-drawn from entries. */
  private readonly base: HTMLCanvasElement;
  /** The base plus `drawn`, in order. */
  private readonly drawing: HTMLCanvasElement;
  private live: HTMLCanvasElement | null = null;
  private readonly opts: Required<Omit<PageEngineOptions, "onFlattened">>;
  onFlattened: ((upTo: number) => void) | undefined;

  private paper: Paper = WHITE_PAPER;
  private baseKey: number | null = null;
  /** The highest flattenUpTo merged into the base (and reported) since it was last replaced. */
  private mergedUpTo = 0;
  /** The keys of the entries on the drawing after the base, in order. */
  private drawn: string[] = [];
  private liveStrokes: readonly LiveStroke[] = [];
  private liveDirty = true;
  /** Decoded points, kept as long as their action is (ids and actions never change). */
  private readonly points = new WeakMap<StrokeAction, Pt[] | null>();

  private queue: Promise<void> = Promise.resolve();
  private wanted: DoodleView | null = null;

  constructor(options: PageEngineOptions = {}) {
    this.opts = {
      makeCanvas: options.makeCanvas ?? defaultCanvas,
      decode: options.decode ?? defaultDecode,
      toPng: options.toPng ?? defaultToPng,
    };
    this.onFlattened = options.onFlattened;
    this.base = this.opts.makeCanvas(DOODLE_W, DOODLE_H, "base");
    this.drawing = this.opts.makeCanvas(DOODLE_W, DOODLE_H, "drawing");
  }

  /** Updates are applied one at a time, in order; while one waits for a picture, only the newest view is kept. */
  update(view: DoodleView): Promise<void> {
    this.wanted = view;
    this.queue = this.queue.then(async () => {
      const v = this.wanted;
      if (!v) return;
      this.wanted = null;
      await this.apply(v);
    });
    return this.queue;
  }

  drawTo(target: HTMLCanvasElement) {
    const W = target.width;
    const H = target.height;
    const t = target.getContext("2d")!;
    drawPaper(t, this.paper, W, H);
    t.drawImage(this.liveStrokes.length ? this.liveLayer() : this.drawing, 0, 0, W, H);
  }

  drawingPng(entries?: readonly Entry[]): Promise<Blob> {
    if (!entries) return this.opts.toPng(this.drawing);
    // (After any update still waiting, so the base is the latest view's.) The base, then only the entries named
    // (the numbered ones: never your waiting strokes), leaving out what's already merged into the base.
    return this.queue.then(() => {
      const c = this.opts.makeCanvas(DOODLE_W, DOODLE_H, "png");
      const t = this.ctx(c);
      t.drawImage(this.base, 0, 0);
      for (const e of entries) if (!(e.seq !== null && e.seq <= this.mergedUpTo)) this.paint(t, e);
      return this.opts.toPng(c);
    });
  }

  savePng(): Promise<Blob> {
    const c = this.opts.makeCanvas(DOODLE_W, DOODLE_H, "save");
    const t = c.getContext("2d")!;
    drawPaper(t, this.paper, DOODLE_W, DOODLE_H);
    t.drawImage(this.drawing, 0, 0, DOODLE_W, DOODLE_H);
    return this.opts.toPng(c);
  }

  /** The drawing's colour (r, g, b, a) at a page pixel (held to the page). */
  pixelAt(x: number, y: number): [number, number, number, number] {
    const px = Math.min(DOODLE_W - 1, Math.max(0, Math.floor(x)));
    const py = Math.min(DOODLE_H - 1, Math.max(0, Math.floor(y)));
    const d = this.ctx(this.drawing).getImageData(px, py, 1, 1).data;
    return [d[0]!, d[1]!, d[2]!, d[3]!];
  }

  // --- Inside ---

  private ctx(c: HTMLCanvasElement) {
    return c.getContext("2d")!;
  }

  private async apply(view: DoodleView) {
    this.paper = view.paper;
    this.liveStrokes = view.live;
    this.liveDirty = true;
    let redraw = false;
    if (view.baseKey !== this.baseKey) {
      this.baseKey = view.baseKey;
      await this.loadBase(view.base);
      this.mergedUpTo = 0;
      redraw = true;
    }

    // What's already in the base (merged, and the ledger hasn't dropped it yet) is skipped.
    const entries = view.entries.filter(
      (e) => !(e.seq !== null && e.seq <= this.mergedUpTo) && this.strokeOf(e),
    );

    // Merge what can't change any more into the base, once.
    if (view.flattenUpTo > this.mergedUpTo) {
      let k = 0;
      while (k < entries.length && entries[k]!.seq !== null && entries[k]!.seq! <= view.flattenUpTo)
        k++;
      const merged = entries.splice(0, k);
      const b = this.ctx(this.base);
      for (const e of merged) this.paint(b, e);
      // The drawing stays right if it had exactly those first (now in the base, the rest on top).
      if (!redraw && merged.every((e, i) => this.drawn[i] === keyOf(e)))
        this.drawn = this.drawn.slice(merged.length);
      else redraw = true;
      this.mergedUpTo = view.flattenUpTo;
      this.onFlattened?.(view.flattenUpTo);
    }

    const keys = entries.map(keyOf);
    const d = this.ctx(this.drawing);
    if (!redraw && this.drawn.every((k, i) => keys[i] === k)) {
      // Only new ones on top.
      for (const e of entries.slice(this.drawn.length)) this.paint(d, e);
    } else {
      // Something before the end changed (an undo, a new order): from the base again.
      d.clearRect(0, 0, DOODLE_W, DOODLE_H);
      d.drawImage(this.base, 0, 0);
      for (const e of entries) this.paint(d, e);
    }
    this.drawn = keys;
  }

  private async loadBase(png: Blob | null) {
    let img: CanvasImageSource | null = null;
    if (png) {
      try {
        img = await this.opts.decode(png);
      } catch {
        img = null; // A picture that won't open: start blank.
      }
    }
    const b = this.ctx(this.base);
    b.clearRect(0, 0, DOODLE_W, DOODLE_H);
    if (img) {
      b.drawImage(img, 0, 0, DOODLE_W, DOODLE_H);
      if ("close" in img && typeof img.close === "function") img.close();
    }
  }

  /** The stroke's action and points, or null for what part 1 doesn't draw (or points that don't read). */
  private strokeOf(e: Entry): StrokeLike | null {
    const a = e.action;
    if (a.k !== "stroke") return null;
    let pts = this.points.get(a);
    if (pts === undefined) {
      pts = decodePoints(a.pts);
      this.points.set(a, pts);
    }
    return pts ? { tool: a.tool, colour: a.colour, size: a.size, pts } : null;
  }

  private paint(ctx: CanvasRenderingContext2D, e: Entry) {
    const s = this.strokeOf(e);
    if (s) drawStroke(ctx, s, DOODLE_W, DOODLE_H);
  }

  /** The drawing with the live strokes on top (the eraser rubs out only the drawing, never the paper). */
  private liveLayer(): HTMLCanvasElement {
    const l = (this.live ??= this.opts.makeCanvas(DOODLE_W, DOODLE_H, "live"));
    if (this.liveDirty) {
      const c = this.ctx(l);
      c.clearRect(0, 0, DOODLE_W, DOODLE_H);
      c.drawImage(this.drawing, 0, 0);
      for (const s of this.liveStrokes) drawStroke(c, s, DOODLE_W, DOODLE_H);
      this.liveDirty = false;
    }
    return l;
  }
}
