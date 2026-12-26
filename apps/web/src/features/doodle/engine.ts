import {
  areaBox,
  decodeAreaBox,
  decodePoints,
  DOODLE_H,
  DOODLE_W,
  POINT_SCALE,
  ROT_SCALE,
  TONES,
  WHITE_PAPER,
  type DoodleAction,
  type Entry,
  type Paper,
  type PixelBox,
  type Pt,
} from "@magnolia/shared";
import type {
  DoodleView,
  Ink,
  LiveStroke,
  PageEngineLike,
  PixelSelection,
  StrokeClip,
} from "./types";
import { cleanPngBlob } from "./pngClean";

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

/** A placed picture (the mockup's drawPic): its middle, size (1/32 page px) and turn (millionths of a radian). */
export function drawPlaced(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  at: { x: number; y: number; w: number; h: number; rot: number },
) {
  const w = at.w / POINT_SCALE;
  const h = at.h / POINT_SCALE;
  ctx.save();
  ctx.translate(at.x / POINT_SCALE, at.y / POINT_SCALE);
  ctx.rotate(at.rot / ROT_SCALE);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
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
export type CanvasPurpose =
  | "base"
  | "drawing"
  | "live"
  | "save"
  | "png"
  // #82: an area's pixels in a colour; a lifted box; the 1-pixel colour picker; the shown page with a lift hidden;
  // a redraw with pictures, painted aside before it's shown.
  | "patch"
  | "lift"
  | "pick"
  | "hide"
  | "redraw"
  // #82: a stroke clipped to a wand's area, drawn aside and kept only on the area's pixels.
  | "clip";

/** A picture opened to draw (an ImageBitmap: closed when it's no longer kept). */
export type OpenPicture = CanvasImageSource & { close?: () => void };
export type PictureType = "image/png" | "image/jpeg";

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
  /** #82: opens a placed picture's bytes (default: `createImageBitmap`). Called one at a time, never in parallel. */
  decodeImage?: (bytes: Uint8Array, type: PictureType) => Promise<OpenPicture>;
  /** #82: an action whose pixels don't read (an area, or a picture that won't open): once for each. */
  onBadPixels?: () => void;
}

/** #82 P19: at most this many opened pictures are kept (the rest are closed; a redraw opens them again). */
export const PICTURES_KEPT = 4;
/**
 * And at most this many bytes of areas read back, each kept as only its box's pixels (one byte each): a page of many
 * small fills stays kept (an undo reads none of them again); a whole-page one is 1.9 MB, so 8 of those.
 */
export const AREA_BYTES_KEPT = 16 * 1024 * 1024;
/** What a kept area costs besides its pixels (so even many tiny or unreadable ones are bounded). */
const AREA_OVERHEAD = 64;

const defaultCanvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
const defaultDecode = (png: Blob): Promise<CanvasImageSource> => createImageBitmap(png);
const defaultDecodeImage = (bytes: Uint8Array, type: PictureType): Promise<OpenPicture> =>
  createImageBitmap(new Blob([bytes as BlobPart], { type }));
/** A picture on the wire is a PNG or a JPEG, by its first bytes (the sync has checked it; this only says which). */
function pictureType(b: Uint8Array): PictureType | null {
  if (b.byteLength >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return "image/png";
  if (b.byteLength >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}
const defaultToPng = (c: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("no PNG"))), "image/png"),
  );

type StrokeAction = Extract<DoodleAction, { k: "stroke" }>;
type PlacedAction = Extract<DoodleAction, { k: "pic" | "move" }>;
/** An area read back: its box, and its pixels in the box (1 = in it, one byte a pixel, `box.w` a row). */
interface Area {
  mask: Uint8Array;
  box: PixelBox;
}
/** A selection to cut or lift, read: a box, or an area. */
type Taken = { box: PixelBox; area?: undefined } | { box: PixelBox; area: Area };
/** Whether painting the entry may wait for a picture to open. */
const opensPicture = (a: DoodleAction) => a.k === "pic" || (a.k === "move" && a.img !== undefined);
const keyOf = (e: Entry) => `${e.by}:${e.id}`;
/** No entry's key: what's drawn after an update that threw, so the next one draws from the base again. */
const BROKEN = "broken";

/** A full-page mask's pixels in its box only (what's kept: `box.w × box.h` bytes, not the page's 1.9 MB). */
function cropped(mask: Uint8Array, box: PixelBox): Area {
  const out = new Uint8Array(box.w * box.h);
  for (let yy = 0; yy < box.h; yy++) {
    const from = (box.y + yy) * DOODLE_W + box.x;
    out.set(mask.subarray(from, from + box.w), yy * box.w);
  }
  return { mask: out, box };
}
const keptBytes = (a: Area | null) => AREA_OVERHEAD + (a ? a.mask.byteLength : 0);

export class PageEngine implements PageEngineLike {
  /** Merged-in picture: never re-drawn from entries. */
  private readonly base: HTMLCanvasElement;
  /** The base plus `drawn`, in order. */
  private readonly drawing: HTMLCanvasElement;
  private live: HTMLCanvasElement | null = null;
  private readonly opts: Required<Omit<PageEngineOptions, "onFlattened" | "onBadPixels">>;
  onFlattened: ((upTo: number) => void) | undefined;
  onBadPixels: (() => void) | undefined;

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

  // --- #82: the pixel actions ---
  /** Opened pictures, the most recently used last (at most PICTURES_KEPT). */
  private readonly pictures = new Map<DoodleAction, OpenPicture>();
  /** Pictures open one at a time: each waits for the one before. */
  private pictureTurn: Promise<unknown> = Promise.resolve();
  /** Areas read back, the most recently used last (at most AREA_BYTES_KEPT of them). */
  private readonly areas = new Map<DoodleAction, Area | null>();
  private areaBytes = 0;
  /** Actions already reported as bad (once each). */
  private readonly reported = new WeakSet<DoodleAction>();
  /** The page-sized canvas an area is put down on in its colour, and what's on it now. */
  private patch: HTMLCanvasElement | null = null;
  private patchHolds: { mask: Uint8Array; colour: string } | null = null;
  /** A move's copy of what it takes (one, the box's size each time). */
  private liftLayer: HTMLCanvasElement | null = null;
  private pick: HTMLCanvasElement | null = null;
  private hideLayer: HTMLCanvasElement | null = null;
  private redrawLayer: HTMLCanvasElement | null = null;
  /** Areas hidden while placing, read (the same one, frame after frame). */
  private readonly hiddenAreas = new WeakMap<Uint8Array, Area | null>();
  /** The page-sized canvas a wand-clipped stroke is drawn on before it's kept to its area (one, reused). */
  private clipLayer: HTMLCanvasElement | null = null;
  /** My own live stroke's wand area, read once by its bytes (the same bytes for the whole stroke, and the selection). */
  private readonly liveAreas = new WeakMap<Uint8Array, Area | null>();

  constructor(options: PageEngineOptions = {}) {
    this.opts = {
      makeCanvas: options.makeCanvas ?? defaultCanvas,
      decode: options.decode ?? defaultDecode,
      toPng: options.toPng ?? defaultToPng,
      decodeImage: options.decodeImage ?? defaultDecodeImage,
    };
    this.onFlattened = options.onFlattened;
    this.onBadPixels = options.onBadPixels;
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
      try {
        await this.apply(v);
      } catch {
        // Something that can't happen with real canvases did (one couldn't be made): the drawing may be half done,
        // so the next update draws it again from the base; and the updates after this one still come.
        this.drawn = [BROKEN];
        this.liveDirty = true;
      }
    });
    return this.queue;
  }

  drawTo(target: HTMLCanvasElement, hide?: PixelSelection) {
    const W = target.width;
    const H = target.height;
    const t = target.getContext("2d")!;
    drawPaper(t, this.paper, W, H);
    const layer = this.shown();
    t.drawImage(hide ? this.hidden(layer, hide) : layer, 0, 0, W, H);
  }

  drawingPng(entries?: readonly Entry[]): Promise<Blob> {
    if (!entries) return this.opts.toPng(this.drawing);
    // (After any update still waiting, so the base is the latest view's.) The base, then only the entries named
    // (the numbered ones: never your waiting strokes), leaving out what's already merged into the base.
    return this.queue.then(async () => {
      const c = this.opts.makeCanvas(DOODLE_W, DOODLE_H, "png");
      const t = this.ctx(c);
      t.drawImage(this.base, 0, 0);
      for (const e of entries)
        if (!(e.seq !== null && e.seq <= this.mergedUpTo)) await this.paint(c, e);
      return this.opts.toPng(c);
    });
  }

  savePng(): Promise<Blob> {
    const c = this.opts.makeCanvas(DOODLE_W, DOODLE_H, "save");
    const t = c.getContext("2d")!;
    drawPaper(t, this.paper, DOODLE_W, DOODLE_H);
    t.drawImage(this.drawing, 0, 0, DOODLE_W, DOODLE_H);
    // #84: only the picture (Firefox adds a chunk of its own that differs on every page).
    return this.opts.toPng(c).then(cleanPngBlob);
  }

  /** The drawing's colour (r, g, b, a) at a page pixel (held to the page). */
  pixelAt(x: number, y: number): [number, number, number, number] {
    const px = Math.min(DOODLE_W - 1, Math.max(0, Math.floor(x)));
    const py = Math.min(DOODLE_H - 1, Math.max(0, Math.floor(y)));
    const d = this.ctx(this.drawing).getImageData(px, py, 1, 1).data;
    return [d[0]!, d[1]!, d[2]!, d[3]!];
  }

  drawingPixels(): Uint8ClampedArray {
    return this.ctx(this.drawing).getImageData(0, 0, DOODLE_W, DOODLE_H).data;
  }

  seenColourAt(x: number, y: number): string {
    const px = Math.min(DOODLE_W - 1, Math.max(0, Math.floor(x)));
    const py = Math.min(DOODLE_H - 1, Math.max(0, Math.floor(y)));
    const c = (this.pick ??= this.opts.makeCanvas(1, 1, "pick"));
    const t = this.ctx(c);
    t.save();
    t.translate(0 - px, 0 - py);
    drawPaper(t, this.paper, DOODLE_W, DOODLE_H);
    t.drawImage(this.shown(), 0, 0);
    t.restore();
    // (The paper is opaque, so what's there is what you see.)
    const d = t.getImageData(0, 0, 1, 1).data;
    return `#${[d[0]!, d[1]!, d[2]!].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }

  async liftPng(sel: PixelSelection): Promise<Uint8Array> {
    await this.queue;
    const taken = this.taken(sel);
    if (!taken) return new Uint8Array(0);
    const c = this.opts.makeCanvas(taken.box.w, taken.box.h, "lift");
    const blob = await this.opts.toPng(this.lift(this.drawing, taken, c));
    return new Uint8Array(await blob.arrayBuffer());
  }

  // --- Inside ---

  /** What's shown: the drawing, or the live layer while someone draws. */
  private shown() {
    return this.liveStrokes.length ? this.liveLayer() : this.drawing;
  }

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
      (e) => !(e.seq !== null && e.seq <= this.mergedUpTo) && this.drawable(e),
    );

    // Merge what can't change any more into the base, once.
    if (view.flattenUpTo > this.mergedUpTo) {
      let k = 0;
      while (k < entries.length && entries[k]!.seq !== null && entries[k]!.seq! <= view.flattenUpTo)
        k++;
      const merged = entries.splice(0, k);
      for (const e of merged) await this.paint(this.base, e);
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
      for (const e of entries.slice(this.drawn.length)) await this.paint(this.drawing, e);
    } else if (entries.some((e) => opensPicture(e.action))) {
      // From the base again, with pictures to open: painted aside first, so the page is never shown half drawn.
      const r = (this.redrawLayer ??= this.opts.makeCanvas(DOODLE_W, DOODLE_H, "redraw"));
      const rc = this.ctx(r);
      rc.clearRect(0, 0, DOODLE_W, DOODLE_H);
      rc.drawImage(this.base, 0, 0);
      for (const e of entries) await this.paint(r, e);
      d.clearRect(0, 0, DOODLE_W, DOODLE_H);
      d.drawImage(r, 0, 0);
    } else {
      // Something before the end changed (an undo, a new order): from the base again.
      d.clearRect(0, 0, DOODLE_W, DOODLE_H);
      d.drawImage(this.base, 0, 0);
      for (const e of entries) await this.paint(this.drawing, e);
    }
    this.drawn = keys;
    // (Anything shown while a picture opened is made again.)
    this.liveDirty = true;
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

  /** What the engine draws: strokes whose points read, and the pixel actions (whose bytes are read as they're painted). */
  private drawable(e: Entry) {
    const k = e.action.k;
    return k === "fill" || k === "cut" || k === "pic" || k === "move" || this.strokeOf(e) !== null;
  }

  /** Paints one entry onto a canvas (a picture may have to open first: then it's a promise). */
  private paint(c: HTMLCanvasElement, e: Entry): void | Promise<void> {
    const a = e.action;
    const ctx = this.ctx(c);
    switch (a.k) {
      case "stroke": {
        const s = this.strokeOf(e);
        if (!s) return;
        // #82: clipped to a selection: a box, or a wand's area (read like a fill's; one that doesn't: nothing, reported).
        if (a.clip) return this.strokeInBox(ctx, s, a.clip);
        if (a.area !== undefined) {
          const area = this.areaOf(a, a.bin?.subarray(0, a.area), a.area);
          if (!area) return this.bad(a);
          return this.strokeInArea(ctx, s, area);
        }
        drawStroke(ctx, s, DOODLE_W, DOODLE_H);
        return;
      }
      case "fill": {
        const area = this.areaOf(a, a.bin?.subarray(0, a.area), a.area);
        if (!area) return this.bad(a);
        this.putArea(ctx, area, a.colour, a.under ? "destination-over" : "source-over");
        return;
      }
      case "cut": {
        const taken = this.takenOf(a);
        if (!taken) return this.bad(a);
        this.cut(ctx, taken);
        return;
      }
      case "pic": {
        if (!a.bin || a.bin.byteLength !== a.img) return this.bad(a);
        return this.withPicture(a, a.bin, (img) => drawPlaced(ctx, img, a));
      }
      case "move": {
        const taken = this.takenOf(a);
        if (!taken) return this.bad(a);
        if (a.img === undefined) {
          // D10: lifted from this page, at this point in the order, before it's cut.
          const copy = this.lift(c, taken, this.liftCanvas(taken.box));
          this.cut(ctx, taken);
          drawPlaced(ctx, copy, a);
          return;
        }
        const areaLen = a.area ?? 0;
        if (!a.bin || a.bin.byteLength !== areaLen + a.img) return this.bad(a);
        return this.withPicture(a, a.bin.subarray(areaLen), (img) => {
          this.cut(ctx, taken);
          drawPlaced(ctx, img, a);
        });
      }
      default:
        return;
    }
  }

  private bad(a: DoodleAction) {
    if (this.reported.has(a)) return;
    this.reported.add(a);
    this.onBadPixels?.();
  }

  /** An action's area, read back once and kept a while (null: it doesn't read). */
  private areaOf(a: DoodleAction, bytes: Uint8Array | undefined, len: number): Area | null {
    if (this.areas.has(a)) {
      const kept = this.areas.get(a)!;
      this.areas.delete(a);
      this.areas.set(a, kept);
      return kept;
    }
    const read = bytes && bytes.byteLength === len ? decodeAreaBox(bytes) : null;
    const area = read && cropped(read.mask, read.box);
    this.areas.set(a, area);
    this.areaBytes += keptBytes(area);
    while (this.areaBytes > AREA_BYTES_KEPT && this.areas.size > 1) {
      const [old, kept] = this.areas.entries().next().value!;
      this.areas.delete(old);
      this.areaBytes -= keptBytes(kept);
    }
    return area;
  }

  /** What a cut or a move takes: its box, or its area (the first bytes), or null if those don't read. */
  private takenOf(a: Extract<DoodleAction, { k: "cut" | "move" }>): Taken | null {
    if (a.box) return { box: a.box };
    const area = this.areaOf(a, a.bin?.subarray(0, a.area), a.area ?? -1);
    return area && { box: area.box, area };
  }

  /** #82: a stroke drawn only inside a box of whole page pixels. */
  private strokeInBox(ctx: CanvasRenderingContext2D, s: StrokeLike, b: PixelBox) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.x, b.y, b.w, b.h);
    ctx.clip();
    drawStroke(ctx, s, DOODLE_W, DOODLE_H);
    ctx.restore();
  }

  /**
   * #82: a stroke drawn only on an area's pixels: on the scratch canvas (its box emptied; the eraser's line opaque, as
   * nothing is there to rub out), kept only on the area (destination-in with the area, opaque), then put on the page
   * over (the brush) or rubbing out (the eraser: so only inside the area). Only the area's box is touched.
   */
  private strokeInArea(ctx: CanvasRenderingContext2D, s: StrokeLike, area: Area) {
    const c = (this.clipLayer ??= this.opts.makeCanvas(DOODLE_W, DOODLE_H, "clip"));
    const cc = this.ctx(c);
    const { x, y, w, h } = area.box;
    const eraser = s.tool === "eraser";
    cc.save();
    cc.beginPath();
    cc.rect(x, y, w, h);
    cc.clip();
    cc.clearRect(x, y, w, h);
    drawStroke(cc, eraser ? { ...s, tool: "brush", colour: "#000000" } : s, DOODLE_W, DOODLE_H);
    cc.globalCompositeOperation = "destination-in";
    cc.drawImage(this.patchOf(area, "#000000"), x, y, w, h, x, y, w, h);
    cc.restore();
    ctx.save();
    ctx.globalCompositeOperation = eraser ? "destination-out" : "source-over";
    ctx.drawImage(c, x, y, w, h, x, y, w, h);
    ctx.restore();
  }

  /** #82: a live stroke, clipped as its clip says (my own wand's area read once by its bytes; unreadable: nothing). */
  private drawLive(ctx: CanvasRenderingContext2D, s: LiveStroke) {
    const clip: StrokeClip | undefined = s.clip;
    if (!clip) return drawStroke(ctx, s, DOODLE_W, DOODLE_H);
    if (!clip.area) return this.strokeInBox(ctx, s, clip.box);
    let area = this.liveAreas.get(clip.area);
    if (area === undefined) {
      const read = decodeAreaBox(clip.area);
      area = read && cropped(read.mask, read.box);
      this.liveAreas.set(clip.area, area);
    }
    if (area) this.strokeInArea(ctx, s, area);
  }

  /** A selection the screen gives (a box, or a mask). */
  private taken(sel: PixelSelection): Taken | null {
    if ("box" in sel) return { box: sel.box };
    let area = this.hiddenAreas.get(sel.mask);
    if (area === undefined) {
      const box = areaBox(sel.mask);
      area = box && cropped(sel.mask, box);
      this.hiddenAreas.set(sel.mask, area);
    }
    return area && { box: area.box, area };
  }

  /** Puts an area's pixels on the patch in a colour, fully opaque (only its box; the same one isn't put down twice). */
  private patchOf(area: Area, colour: string): HTMLCanvasElement {
    const p = (this.patch ??= this.opts.makeCanvas(DOODLE_W, DOODLE_H, "patch"));
    const h = this.patchHolds;
    if (h && h.mask === area.mask && h.colour === colour) return p;
    const { x, y, w, h: bh } = area.box;
    const pc = this.ctx(p);
    const img = pc.createImageData(w, bh);
    const r = parseInt(colour.slice(1, 3), 16);
    const g = parseInt(colour.slice(3, 5), 16);
    const b = parseInt(colour.slice(5, 7), 16);
    const d = img.data;
    const m = area.mask;
    for (let i = 0; i < m.length; i++)
      if (m[i]) {
        const k = i * 4;
        d[k] = r;
        d[k + 1] = g;
        d[k + 2] = b;
        d[k + 3] = 255;
      }
    pc.putImageData(img, x, y);
    this.patchHolds = { mask: area.mask, colour };
    return p;
  }

  /** An area painted in a colour with a compositing operation, exactly its whole pixels. */
  private putArea(
    ctx: CanvasRenderingContext2D,
    area: Area,
    colour: string,
    op: GlobalCompositeOperation,
  ) {
    const p = this.patchOf(area, colour);
    const { x, y, w, h } = area.box;
    ctx.save();
    ctx.globalCompositeOperation = op;
    ctx.drawImage(p, x, y, w, h, x, y, w, h);
    ctx.restore();
  }

  /** Rubs out what a selection took: a box's whole pixels, or exactly an area's. */
  private cut(ctx: CanvasRenderingContext2D, t: Taken) {
    if (t.area) this.putArea(ctx, t.area, "#000000", "destination-out");
    else ctx.clearRect(t.box.x, t.box.y, t.box.w, t.box.h);
  }

  /** The one canvas a move's copy is made on, the box's size and empty. */
  private liftCanvas(box: PixelBox): HTMLCanvasElement {
    const l = this.liftLayer;
    if (!l) return (this.liftLayer = this.opts.makeCanvas(box.w, box.h, "lift"));
    // (A new size empties it.)
    if (l.width !== box.w || l.height !== box.h) {
      l.width = box.w;
      l.height = box.h;
    } else this.ctx(l).clearRect(0, 0, box.w, box.h);
    return l;
  }

  /** A copy of a canvas's pixels in a selection's box (an area: only its pixels), on `l` (empty, the box's size). */
  private lift(from: HTMLCanvasElement, t: Taken, l: HTMLCanvasElement): HTMLCanvasElement {
    const { x, y, w, h } = t.box;
    const lc = this.ctx(l);
    lc.drawImage(from, x, y, w, h, 0, 0, w, h);
    if (t.area) {
      const p = this.patchOf(t.area, "#000000");
      lc.save();
      lc.globalCompositeOperation = "destination-in";
      lc.drawImage(p, x, y, w, h, 0, 0, w, h);
      lc.restore();
    }
    return l;
  }

  /**
   * Opens an action's picture (one at a time: each waits for the one before) or uses it if it's still open, then
   * draws with it straight away. A picture that won't open: nothing drawn, reported.
   */
  private withPicture(
    a: PlacedAction,
    bytes: Uint8Array,
    draw: (img: CanvasImageSource) => void,
  ): Promise<void> {
    const turn = this.pictureTurn.then(async () => {
      let img = this.pictures.get(a);
      if (img) {
        this.pictures.delete(a);
      } else {
        const type = pictureType(bytes);
        if (!type) return this.bad(a);
        try {
          img = await this.opts.decodeImage(bytes, type);
        } catch {
          return this.bad(a);
        }
      }
      this.pictures.set(a, img);
      while (this.pictures.size > PICTURES_KEPT) {
        const [old, open] = this.pictures.entries().next().value!;
        this.pictures.delete(old);
        open.close?.();
      }
      draw(img);
    });
    this.pictureTurn = turn.catch(() => {});
    return turn;
  }

  /** The page with a selection rubbed out (on your screen only, while you place it). */
  private hidden(layer: HTMLCanvasElement, sel: PixelSelection): HTMLCanvasElement {
    const h = (this.hideLayer ??= this.opts.makeCanvas(DOODLE_W, DOODLE_H, "hide"));
    const hc = this.ctx(h);
    hc.clearRect(0, 0, DOODLE_W, DOODLE_H);
    hc.drawImage(layer, 0, 0);
    const t = this.taken(sel);
    if (t) this.cut(hc, t);
    return h;
  }

  /** The drawing with the live strokes on top (the eraser rubs out only the drawing, never the paper). */
  private liveLayer(): HTMLCanvasElement {
    const l = (this.live ??= this.opts.makeCanvas(DOODLE_W, DOODLE_H, "live"));
    if (this.liveDirty) {
      const c = this.ctx(l);
      c.clearRect(0, 0, DOODLE_W, DOODLE_H);
      c.drawImage(this.drawing, 0, 0);
      for (const s of this.liveStrokes) this.drawLive(c, s);
      this.liveDirty = false;
    }
    return l;
  }
}
