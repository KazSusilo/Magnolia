// MOCKUP (exp/doodle-mockups), rounds 1 to 5: the drawing itself, on a page of its own 1,600 × 1,200 pixels. Everything on the page is a list of strokes and placed
// pictures, in page units (0–1 across, 0–1 down), so both screens draw the same thing at any size. The eraser rubs
// out on the drawing's own layer, so the paper shows through (and pasted pictures can be rubbed out too).

export type Pt = [number, number];
export type Tool = "brush" | "eraser" | "bucket" | "picker" | "wand" | "select";
export type Ink = "brush" | "eraser";
export type Who = "me" | "partner";
export type Box = { x0: number; y0: number; x1: number; y1: number };
export interface StrokeOp {
  kind: "stroke";
  who: Who;
  tool: Ink;
  colour: string;
  /** The brush's width in the page's own pixels (1,600 across). */
  size: number;
  pts: Pt[];
  /** (The pretend partner's live strokes: cleared when their little show starts again.) */
  scripted?: boolean;
  /** (In the partner's script only: not a stroke but a bucket fill at pts[0].) */
  bucket?: boolean;
}
export interface PicOp {
  kind: "pic";
  who: Who;
  img: CanvasImageSource;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Turned this far (radians), round its middle. */
  rot: number;
}
/** A bucket fill. What goes between the screens is the action: where (and the selection, if any), the colour, and
 * the filled pixels themselves as runs (`runs`), worked out once by the person who filled. Both screens paint exactly
 * those pixels, in the same place in the order as the strokes, so the result is the same on both even if two
 * browsers draw a line's soft edge a pixel differently. */
export interface FillOp {
  kind: "fill";
  who: Who;
  colour: string;
  at: Pt;
  box?: Box;
  runs: Uint32Array;
  /** (Made from `runs` on arrival: the filled pixels in the colour.) */
  patch: HTMLCanvasElement;
  /** Painted under what's already there (a fill of an empty area), so the lines' soft edges stay soft. */
  under?: boolean;
  scripted?: boolean;
}
/** Lifting a selection out ("everything inside"): its box is rubbed out, then it's put back as a picture. */
export interface CutOp {
  kind: "cut";
  who: Who;
  box: Box;
  /** (A magic-wand selection: only these pixels are rubbed out, not the whole box; sent as runs.) */
  runs?: Uint32Array;
  mask?: HTMLCanvasElement;
}
export type Op = StrokeOp | PicOp | FillOp | CutOp;

/** The page's own pixels (the saved picture's size, whatever the screen). */
export const BASE_W = 1600;
export const BASE_H = 1200;

/** The eight colour boxes (the colour wheel does the rest). */
export const PRESETS = [
  ["#2a2340", "Ink"],
  ["#ffffff", "White"],
  ["#ef4444", "Red"],
  ["#f97316", "Orange"],
  ["#ffd43b", "Yellow"],
  ["#16a34a", "Green"],
  ["#2f62d6", "Blue"],
  ["#e8579c", "Pink"],
] as const;
export const INK = "#2a2340";
export const WHITE = "#ffffff";

/** The three brush sizes, in the page's own pixels (the slider goes 1 to 80). */
export const SIZES = [
  [6, "Thin"],
  [18, "Medium"],
  [48, "Thick"],
] as const;
export const SIZE_MAX = 80;

/** Paper: a colour (White or Night) and a pattern (Blank, Grid or Lined). */
export const TONES = {
  white: {
    name: "White",
    colour: "#ffffff",
    line: "rgb(124 92 255 / 0.18)",
    margin: "rgb(232 87 156 / 0.35)",
  },
  night: {
    name: "Night",
    colour: "#211c38",
    line: "rgb(255 255 255 / 0.17)",
    margin: "rgb(244 143 190 / 0.45)",
  },
} as const;
export const PATTERNS = { blank: "Blank", grid: "Grid", lined: "Lined" } as const;
export type Tone = keyof typeof TONES;
export type Pattern = keyof typeof PATTERNS;
export type Paper = { tone: Tone; pattern: Pattern };
export const paperName = (p: Paper) =>
  p.pattern === "blank"
    ? TONES[p.tone].name
    : `${TONES[p.tone].name}, ${PATTERNS[p.pattern].toLowerCase()}`;
export const samePaper = (a: Paper, b: Paper) => a.tone === b.tone && a.pattern === b.pattern;

export function drawStroke(ctx: CanvasRenderingContext2D, s: StrokeOp, W: number, H: number) {
  ctx.save();
  ctx.globalCompositeOperation = s.tool === "eraser" ? "destination-out" : "source-over";
  ctx.strokeStyle = ctx.fillStyle = s.tool === "eraser" ? "#000" : s.colour;
  const lw = (s.size * W) / BASE_W;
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

export function drawPic(l: CanvasRenderingContext2D, op: PicOp, W: number, H: number) {
  l.save();
  l.translate((op.x + op.w / 2) * W, (op.y + op.h / 2) * H);
  l.rotate(op.rot);
  l.drawImage(op.img, (-op.w * W) / 2, (-op.h * H) / 2, op.w * W, op.h * H);
  l.restore();
}

/** The drawing's own layer (strokes, pictures, fills and the eraser's holes), in order. */
export function drawLayer(l: CanvasRenderingContext2D, ops: readonly Op[], W: number, H: number) {
  l.clearRect(0, 0, W, H);
  for (const op of ops) {
    if (op.kind === "stroke") drawStroke(l, op, W, H);
    else if (op.kind === "pic") drawPic(l, op, W, H);
    else if (op.kind === "fill") {
      l.save();
      if (op.under) l.globalCompositeOperation = "destination-over";
      l.drawImage(op.patch, 0, 0, W, H);
      l.restore();
    } else if (op.mask) {
      l.save();
      l.globalCompositeOperation = "destination-out";
      l.drawImage(op.mask, 0, 0, W, H);
      l.restore();
    } else {
      l.save();
      l.globalCompositeOperation = "destination-out";
      l.fillStyle = "#000";
      l.fillRect(
        op.box.x0 * W,
        op.box.y0 * H,
        (op.box.x1 - op.box.x0) * W,
        (op.box.y1 - op.box.y0) * H,
      );
      l.restore();
    }
  }
}

/** Draws the paper, then the drawing's layer on top: the eraser only ever rubs out the drawing, so a new paper shows
 * through everywhere and nothing is lost by switching. */
export function render(
  target: HTMLCanvasElement,
  layer: HTMLCanvasElement,
  ops: readonly Op[],
  paper: Paper,
  live: readonly Op[] = [],
) {
  const W = target.width;
  const H = target.height;
  if (layer.width !== W || layer.height !== H) {
    layer.width = W;
    layer.height = H;
  }
  drawLayer(layer.getContext("2d")!, [...ops, ...live], W, H);
  const t = target.getContext("2d")!;
  drawPaper(t, paper, W, H);
  t.drawImage(layer, 0, 0);
}

// --- The paint bucket ---

/** The pixels a fill or a magic-wand click at (sx, sy) covers: everything joined to that pixel whose colour is
 * within a small tolerance of it (the paper doesn't count, only what's drawn), kept inside `clip` (a selection) and
 * `within` (a magic-wand selection) if there are, then its soft edge too (see `growEdge`). */
export function floodMask(
  data: Uint8ClampedArray,
  W: number,
  H: number,
  sx: number,
  sy: number,
  clip?: { x0: number; y0: number; x1: number; y1: number },
  /** (Only inside this mask: a magic-wand selection.) */
  within?: Uint8Array,
): Uint8Array {
  const c = clip ?? { x0: 0, y0: 0, x1: W, y1: H };
  const mask = new Uint8Array(W * H);
  if (sx < c.x0 || sy < c.y0 || sx >= c.x1 || sy >= c.y1) return mask;
  const i0 = (sy * W + sx) * 4;
  const [r, g, b, a] = [data[i0]!, data[i0 + 1]!, data[i0 + 2]!, data[i0 + 3]!];
  const like = (i: number) => {
    if (within && !within[i]) return false;
    const k = i * 4;
    return (
      Math.abs(data[k]! - r) +
        Math.abs(data[k + 1]! - g) +
        Math.abs(data[k + 2]! - b) +
        Math.abs(data[k + 3]! - a) <=
      TOLERANCE
    );
  };
  const stack = [sx, sy];
  while (stack.length) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    while (x > c.x0 && !mask[y * W + x - 1] && like(y * W + x - 1)) x--;
    let up = false;
    let down = false;
    for (; x < c.x1; x++) {
      const i = y * W + x;
      if (mask[i] || !like(i)) break;
      mask[i] = 1;
      if (y > c.y0) {
        const j = i - W;
        const open = !mask[j] && like(j);
        if (open && !up) stack.push(x, y - 1);
        up = open;
      }
      if (y < c.y1 - 1) {
        const j = i + W;
        const open = !mask[j] && like(j);
        if (open && !down) stack.push(x, y + 1);
        down = open;
      }
    }
  }
  growEdge(data, W, H, mask, i0, c, within);
  return mask;
}

/** A line's soft edge: the browser draws the outermost pixel or two of every line as a blend of the line's colour and
 * what's next to it (the empty layer, or another line it crosses). The flood stops short of them, so on their own a
 * wand selection leaves a faint outline behind and a fill leaves a thin halo. This takes them too: a pixel next to
 * the area is part of its edge if its colour lies between the area's colour and a neighbour's colour (or empty),
 * with at least a little of the area's colour in it. In premultiplied colour (colour × opacity) a blend is exactly
 * a point on the straight line between the two, so the test is: how far along (t), and how far off the line. */
export const EDGE_RINGS = 3;
function growEdge(
  data: Uint8ClampedArray,
  W: number,
  H: number,
  mask: Uint8Array,
  seedK: number,
  c: { x0: number; y0: number; x1: number; y1: number },
  within?: Uint8Array,
) {
  const pm = (k: number, o: number[]) => {
    const al = data[k + 3]! / 255;
    o[0] = data[k]! * al;
    o[1] = data[k + 1]! * al;
    o[2] = data[k + 2]! * al;
    o[3] = data[k + 3]!;
    return o;
  };
  const C = pm(seedK, [0, 0, 0, 0]);
  const P = [0, 0, 0, 0];
  const B = [0, 0, 0, 0];
  const ok = (x: number, y: number) => x >= c.x0 && y >= c.y0 && x < c.x1 && y < c.y1;
  // (Up to 3 rings out from the area: the browsers' soft edges are a pixel or two wide, with the faintest a third.)
  let front: number[] = [];
  for (let y = c.y0; y < c.y1; y++)
    for (let x = c.x0; x < c.x1; x++) {
      const i = y * W + x;
      if (!mask[i]) continue;
      if (
        (x > c.x0 && !mask[i - 1]) ||
        (x < c.x1 - 1 && !mask[i + 1]) ||
        (y > c.y0 && !mask[i - W]) ||
        (y < c.y1 - 1 && !mask[i + W])
      )
        front.push(i);
    }
  const blendsIn = (i: number) => {
    pm(i * 4, P);
    const x = i % W;
    const y = (i - x) / W;
    // The other end of the blend: empty, or one of the pixel's own neighbours outside the area.
    for (let n = -1; n < 9; n++) {
      if (n === 4) continue;
      if (n < 0) B.fill(0);
      else {
        const nx = x + (n % 3) - 1;
        const ny = y + Math.floor(n / 3) - 1;
        if (!ok(nx, ny) || mask[ny * W + nx]) continue;
        pm((ny * W + nx) * 4, B);
      }
      let vv = 0;
      let pv = 0;
      for (let ch = 0; ch < 4; ch++) {
        const v = C[ch]! - B[ch]!;
        vv += v * v;
        pv += (P[ch]! - B[ch]!) * v;
      }
      if (vv < 24 * 24) continue; // (the two ends are the same colour: no blend to find)
      const t = pv / vv;
      // (Against empty, even a faint pixel is the line's; against another colour, only a clear share of it.)
      if (t < (n < 0 ? 0.01 : 0.04) || t > 1.05) continue;
      let off = 0;
      for (let ch = 0; ch < 4; ch++) {
        const d = P[ch]! - B[ch]! - t * (C[ch]! - B[ch]!);
        off += d * d;
      }
      if (off <= 20 * 20) return true;
    }
    return false;
  };
  for (let ring = 0; ring < EDGE_RINGS && front.length; ring++) {
    const seen = new Set<number>();
    for (const i of front) {
      const x = i % W;
      const y = (i - x) / W;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          if (!ok(x + dx, y + dy)) continue;
          const j = i + dy * W + dx;
          if (mask[j] || seen.has(j) || (within && !within[j])) continue;
          seen.add(j);
        }
    }
    const took = [...seen].filter(blendsIn);
    for (const j of took) mask[j] = 1;
    front = took;
  }
}

/** The mask as runs (off, on, off, on… pixel counts, row after row): what the action carries. */
export function toRuns(mask: Uint8Array): Uint32Array {
  const runs: number[] = [];
  let cur = 0;
  let n = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === cur) n++;
    else {
      runs.push(n);
      cur = mask[i]!;
      n = 1;
    }
  }
  runs.push(n);
  return Uint32Array.from(runs);
}

/** About how many bytes the runs take on the wire (each a variable-length number). */
export const runBytes = (runs: Uint32Array) =>
  runs.reduce((t, n) => t + (n < 128 ? 1 : n < 16384 ? 2 : n < 2097152 ? 3 : 4), 0);

/** The filled pixels, in the colour, from the runs (on both screens, the same pixels). */
export function patchFrom(
  runs: Uint32Array,
  colour: string,
  W = BASE_W,
  H = BASE_H,
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const img = g.createImageData(W, H);
  const [r, gg, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
  let i = 0;
  let on = false;
  for (const n of runs) {
    if (on)
      for (let k = i; k < i + n; k++) {
        img.data[k * 4] = r;
        img.data[k * 4 + 1] = gg;
        img.data[k * 4 + 2] = b;
        img.data[k * 4 + 3] = 255;
      }
    i += n;
    on = !on;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** How alike two colours must be for the bucket and the magic wand (the sum of the four channels' differences).
 * Fixed: there's no setting for it, the soft edges are taken separately. */
export const TOLERANCE = 48;

/** The page's drawing as pixels (the ops so far, in order, on a fresh copy). */
export function pixelsOf(ops: readonly Op[]): Uint8ClampedArray {
  const c = document.createElement("canvas");
  c.width = BASE_W;
  c.height = BASE_H;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  drawLayer(g, ops, BASE_W, BASE_H);
  return g.getImageData(0, 0, BASE_W, BASE_H).data;
}

const px = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.floor(v * max)));

/** The connected area like the pixel at `at`, with its soft edge (the bucket's and the magic wand's), on a screen's
 * copy of the page. `empty`: the pixel clicked is (nearly) empty, so a fill there goes under the lines' soft edges. */
export function maskAt(
  ops: readonly Op[],
  at: Pt,
  o: { box?: Box; within?: Uint8Array } = {},
): { mask: Uint8Array; empty: boolean } {
  const clip = o.box && {
    x0: px(o.box.x0, BASE_W),
    y0: px(o.box.y0, BASE_H),
    x1: px(o.box.x1, BASE_W) + 1,
    y1: px(o.box.y1, BASE_H) + 1,
  };
  const data = pixelsOf(ops);
  const sx = px(at[0], BASE_W);
  const sy = px(at[1], BASE_H);
  return {
    mask: floodMask(data, BASE_W, BASE_H, sx, sy, clip, o.within),
    empty: data[(sy * BASE_W + sx) * 4 + 3]! < 128,
  };
}

/** Works out a fill on a screen's copy of the page (the ops so far, in order): the runs to send, and whether it goes
 * under what's there (a fill of an empty area: the lines' soft edges then blend into the fill, no halo) or over it
 * (refilling something drawn: its soft edge is replaced too). */
export function computeFill(
  ops: readonly Op[],
  at: Pt,
  box?: Box,
  within?: Uint8Array,
): { runs: Uint32Array; under: boolean } {
  const { mask, empty } = maskAt(ops, at, { box, within });
  return { runs: toRuns(mask), under: empty };
}

/** A mask's box, in page units (null if it's empty). */
export function maskBox(mask: Uint8Array): Box | null {
  let [x0, y0, x1, y1] = [BASE_W, BASE_H, -1, -1];
  for (let y = 0; y < BASE_H; y++) {
    const row = y * BASE_W;
    for (let x = 0; x < BASE_W; x++)
      if (mask[row + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  }
  if (x1 < 0) return null;
  return { x0: x0 / BASE_W, y0: y0 / BASE_H, x1: (x1 + 1) / BASE_W, y1: (y1 + 1) / BASE_H };
}

/** An op's box in page units (a stroke's points, padded by half its width; a picture's corners, turned). */
export function opBox(op: Op, aspect: number): Box {
  if (op.kind === "cut") return op.box;
  if (op.kind === "fill") return fillBox(op.runs);
  if (op.kind === "stroke") {
    const px = op.size / BASE_W / 2;
    const py = px * aspect;
    let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9];
    for (const [x, y] of op.pts) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    return { x0: x0 - px, y0: y0 - py, x1: x1 + px, y1: y1 + py };
  }
  const cx = op.x + op.w / 2;
  const cy = op.y + op.h / 2;
  const c = Math.abs(Math.cos(op.rot));
  const s = Math.abs(Math.sin(op.rot));
  // (In pixels the picture is w·aspect by h; turned, its box grows.)
  const hw = (op.w * c + (op.h / aspect) * s) / 2;
  const hh = (op.w * aspect * s + op.h * c) / 2;
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
}

/** A fill's box (the rows and columns its runs touch). */
function fillBox(runs: Uint32Array): Box {
  let [x0, y0, x1, y1] = [BASE_W, BASE_H, 0, 0];
  let i = 0;
  let on = false;
  for (const n of runs) {
    if (on && n) {
      const a = i;
      const b = i + n - 1;
      const ya = Math.floor(a / BASE_W);
      const yb = Math.floor(b / BASE_W);
      y0 = Math.min(y0, ya);
      y1 = Math.max(y1, yb);
      if (ya === yb) {
        x0 = Math.min(x0, a % BASE_W);
        x1 = Math.max(x1, b % BASE_W);
      } else {
        x0 = 0;
        x1 = BASE_W - 1;
      }
    }
    i += n;
    on = !on;
  }
  return { x0: x0 / BASE_W, y0: y0 / BASE_H, x1: (x1 + 1) / BASE_W, y1: (y1 + 1) / BASE_H };
}

// --- Shapes for the pretend drawing (points about 0.004 apart, so the live ones draw at an even speed) ---

function line(a: Pt, b: Pt): Pt[] {
  const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.004));
  return Array.from({ length: n + 1 }, (_, i) => [
    a[0] + ((b[0] - a[0]) * i) / n,
    a[1] + ((b[1] - a[1]) * i) / n,
  ]);
}
const path = (...pts: Pt[]): Pt[] =>
  pts.slice(1).flatMap((p, i) => line(pts[i]!, p).slice(i ? 1 : 0));

/** A loop round (cx, cy), r across; `aspect` keeps it round on a page that isn't square; `wobble` hand-drawn. */
function loop(cx: number, cy: number, r: number, aspect: number, turns = 1, wobble = 0): Pt[] {
  const n = Math.ceil((2 * Math.PI * r * turns) / 0.004);
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2 * turns;
    const rr = r * (1 + wobble * Math.sin(a * 3 + 1));
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a) * aspect];
  });
}

function heart(cx: number, cy: number, s: number, aspect: number): Pt[] {
  const n = 160;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = Math.PI + (i / n) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    return [cx + (x * s) / 16, cy - ((y * s) / 16) * aspect];
  });
}

function wave(x0: number, x1: number, y: number, amp: number, waves: number): Pt[] {
  const n = Math.ceil((x1 - x0) / 0.004);
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = x0 + ((x1 - x0) * i) / n;
    return [x, y + amp * Math.sin((i / n) * Math.PI * 2 * waves)];
  });
}

// (Sizes below were picked on a 1,200 px page in round 2: scaled up to the 1,600 px page.)
const st = (who: Who, colour: string, size: number, pts: Pt[], tool: Ink = "brush"): StrokeOp => ({
  kind: "stroke",
  who,
  tool,
  colour,
  size: Math.round((size * 4) / 3),
  pts,
});

/** What's already on the page when the mockup opens: your hills and house, your partner's heart. `aspect` is the
 * page's width over its height. */
export function seed(aspect: number): Op[] {
  const a = aspect;
  const k = 4 / 3 / a; // (a wide page squashes things down a bit less)
  return [
    st("me", "#16a34a", 18, wave(0.0, 1.0, 0.84, 0.035 * k, 1.5)),
    st("me", "#16a34a", 10, wave(0.0, 1.0, 0.92, 0.02 * k, 2.5)),
    // The house.
    st("me", "#2f62d6", 8, path([0.17, 0.5], [0.17, 0.8], [0.33, 0.8], [0.33, 0.5], [0.17, 0.5])),
    st("me", "#2f62d6", 8, path([0.15, 0.52], [0.25, 0.5 - 0.17 * k], [0.35, 0.52])),
    st("me", "#f97316", 8, path([0.23, 0.8], [0.23, 0.66], [0.27, 0.66], [0.27, 0.8])),
    st("me", "#ffd43b", 14, path([0.195, 0.58], [0.205, 0.58])),
    // Your partner's heart, earlier.
    st("partner", "#e8579c", 9, heart(0.55, 0.42, 0.05, a)),
    st("partner", "#e8579c", 7, heart(0.55, 0.425, 0.03, a)),
  ];
}

/** Your partner's little show, drawn live: the sun, its rays, a cloud, then two flowers. */
export function partnerScript(aspect: number): StrokeOp[] {
  const a = aspect;
  const cx = 0.83;
  const cy = 0.2;
  const rays = Array.from({ length: 8 }, (_, i) => {
    const ang = (i / 8) * Math.PI * 2 - Math.PI / 2;
    return st(
      "partner",
      "#f97316",
      7,
      line(
        [cx + 0.075 * Math.cos(ang), cy + 0.075 * Math.sin(ang) * a],
        [cx + 0.11 * Math.cos(ang), cy + 0.11 * Math.sin(ang) * a],
      ),
    );
  });
  const flower = (x: number, y: number, colour: string) => [
    st("partner", "#16a34a", 7, path([x, y + 0.04 * a], [x + 0.005, y + 0.15 * a])),
    st("partner", colour, 9, loop(x, y, 0.03, a, 1, 0.25)),
    st("partner", "#ffd43b", 16, loop(x, y, 0.006, a, 1)),
  ];
  return [
    st("partner", "#f97316", 9, loop(cx, cy, 0.06, a, 1)),
    st("partner", "#ffd43b", 26, loop(cx, cy, 0.03, a, 1.6)),
    ...rays,
    st("partner", "#7cc4f5", 12, [
      ...loop(0.42, 0.16, 0.035, a, 0.5),
      ...loop(0.48, 0.13, 0.045, a, 0.5),
      ...loop(0.54, 0.16, 0.035, a, 0.5),
    ]),
    // Then a bucket fill: inside the little heart, on their screen, sent to yours.
    { ...st("partner", "#ffc2dc", 1, [[0.55, 0.425]]), bucket: true },
    ...flower(0.7, 0.62, "#e8579c"),
    ...flower(0.84, 0.66, "#a78bfa"),
  ].map((s) => ({ ...s, scripted: true }));
}

/** A made-up holiday photo (so the mockup never fetches one): a sunset over the sea. */
export function samplePhoto(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 480;
  c.height = 360;
  const g = c.getContext("2d")!;
  const sky = g.createLinearGradient(0, 0, 0, 220);
  sky.addColorStop(0, "#6d5bd0");
  sky.addColorStop(0.55, "#f28ab2");
  sky.addColorStop(1, "#ffc36b");
  g.fillStyle = sky;
  g.fillRect(0, 0, 480, 220);
  g.fillStyle = "#ffe08a";
  g.beginPath();
  g.arc(240, 220, 62, Math.PI, 0);
  g.fill();
  const sea = g.createLinearGradient(0, 220, 0, 360);
  sea.addColorStop(0, "#3f63b8");
  sea.addColorStop(1, "#1f2f6b");
  g.fillStyle = sea;
  g.fillRect(0, 220, 480, 140);
  g.strokeStyle = "rgba(255,224,138,0.7)";
  g.lineWidth = 4;
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.moveTo(190 + i * 6, 238 + i * 18);
    g.lineTo(290 - i * 6, 238 + i * 18);
    g.stroke();
  }
  // Two people on the sand, holding hands.
  g.fillStyle = "#2a2340";
  g.fillRect(0, 318, 480, 42);
  for (const x of [205, 262]) {
    g.beginPath();
    g.arc(x, 262, 11, 0, Math.PI * 2);
    g.fill();
    g.fillRect(x - 10, 274, 20, 44);
  }
  g.fillRect(213, 288, 42, 6);
  return c;
}

// --- Colours (the wheel works in hue, saturation and brightness) ---

export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return `#${[f(5), f(3), f(1)]
    .map((x) =>
      Math.round(x * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  return { h: (h + 360) % 360, s: max ? d / max : 0, v: max };
}
