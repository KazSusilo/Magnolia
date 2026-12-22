// MOCKUP (exp/doodle-mockups), round 1: the drawing itself. Everything on the page is a list of strokes and placed
// pictures, in page units (0–1 across, 0–1 down), so both screens draw the same thing at any size. The eraser rubs
// out on the drawing's own layer, so the paper shows through (and pasted pictures can be rubbed out too).

export type Pt = [number, number];
export type Tool = "brush" | "eraser" | "select";
export type Ink = "brush" | "eraser";
export type Who = "me" | "partner";
export interface StrokeOp {
  kind: "stroke";
  who: Who;
  tool: Ink;
  colour: string;
  /** The brush's width in pixels on a 1,200 px wide page. */
  size: number;
  pts: Pt[];
  /** (The pretend partner's live strokes: cleared when their little show starts again.) */
  scripted?: boolean;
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
export type Op = StrokeOp | PicOp;

/** The page's own pixels across (the saved picture's width). */
export const BASE_W = 1200;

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

/** The three brush sizes (the slider goes 1 to 60). */
export const SIZES = [
  [5, "Thin"],
  [14, "Medium"],
  [36, "Thick"],
] as const;

export const PAPERS = {
  white: { name: "White", colour: "#ffffff", line: null },
  cream: { name: "Cream", colour: "#fbf5e6", line: null },
  night: { name: "Night", colour: "#211c38", line: null },
  grid: { name: "Grid", colour: "#ffffff", line: "rgb(124 92 255 / 0.16)" },
  lined: { name: "Lined", colour: "#fffdf7", line: "rgb(47 98 214 / 0.2)" },
} as const;
export type Paper = keyof typeof PAPERS;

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

/** The paper itself (its colour, and the grid's or the lines' lines), drawn under the drawing. */
export function drawPaper(t: CanvasRenderingContext2D, paper: Paper, W: number, H: number) {
  const p = PAPERS[paper];
  t.fillStyle = p.colour;
  t.fillRect(0, 0, W, H);
  if (!p.line) return;
  t.strokeStyle = p.line;
  t.lineWidth = Math.max(1, W / 900);
  const step = W / 30;
  t.beginPath();
  if (paper === "grid")
    for (let x = step; x < W; x += step) {
      t.moveTo(x, 0);
      t.lineTo(x, H);
    }
  for (
    let y = paper === "lined" ? step * 1.6 : step;
    y < H;
    y += paper === "lined" ? step * 1.1 : step
  ) {
    t.moveTo(0, y);
    t.lineTo(W, y);
  }
  t.stroke();
  if (paper === "lined") {
    t.strokeStyle = "rgb(232 87 156 / 0.35)";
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

/** Draws the paper, then the drawing's layer (strokes, pictures and the eraser's holes) on top: the eraser only ever
 * rubs out the drawing, so a new paper shows through everywhere and nothing is lost by switching. */
export function render(
  target: HTMLCanvasElement,
  layer: HTMLCanvasElement,
  ops: readonly Op[],
  paper: Paper,
  live: readonly StrokeOp[] = [],
) {
  const W = target.width;
  const H = target.height;
  if (layer.width !== W || layer.height !== H) {
    layer.width = W;
    layer.height = H;
  }
  const l = layer.getContext("2d")!;
  l.clearRect(0, 0, W, H);
  for (const op of [...ops, ...live]) {
    if (op.kind === "stroke") drawStroke(l, op, W, H);
    else drawPic(l, op, W, H);
  }
  const t = target.getContext("2d")!;
  drawPaper(t, paper, W, H);
  t.drawImage(layer, 0, 0);
}

/** An op's box in page units (a stroke's points, padded by half its width; a picture's corners, turned). */
export function opBox(op: Op, aspect: number): { x0: number; y0: number; x1: number; y1: number } {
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

export function moveOp(op: Op, dx: number, dy: number) {
  if (op.kind === "pic") {
    op.x += dx;
    op.y += dy;
    return;
  }
  for (const p of op.pts) {
    p[0] += dx;
    p[1] += dy;
  }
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

const st = (who: Who, colour: string, size: number, pts: Pt[], tool: Ink = "brush"): StrokeOp => ({
  kind: "stroke",
  who,
  tool,
  colour,
  size,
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
