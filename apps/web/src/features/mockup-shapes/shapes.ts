// MOCKUP (exp/shape-cut-mockups): random shapes from random numbers. A shape is pieces (filled outlines, each with
// its own holes) and bites (taken out of everything). Every number comes from a seeded random generator, so the same
// seed always makes the same shape (how both screens would see the same one).

export type Pt = [number, number];
export interface Piece {
  fill: Pt[];
  holes: Pt[][];
}
export interface Shape {
  kind: string;
  pieces: Piece[];
  bites: Pt[][];
}
export type Level = "easy" | "medium" | "hard";

/** A seeded random number generator (mulberry32): the same seed, the same numbers. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type R = () => number;
const between = (r: R, lo: number, hi: number) => lo + r() * (hi - lo);
const pick = <T>(r: R, xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;

const rotate = (pts: Pt[], a: number): Pt[] =>
  pts.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
const circle = (cx: number, cy: number, r: number, n = 48): Pt[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

/** A closed curve through the points (Catmull-Rom), for smooth blobs. */
function smooth(pts: Pt[], per = 10): Pt[] {
  const out: Pt[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

/** Points round a centre at random distances: a lumpy polygon (or, smoothed, a blob). */
function radial(r: R, n: number, lo: number, hi: number, cx = 0, cy = 0, scale = 1): Pt[] {
  const offsets = Array.from({ length: n }, () => between(r, -0.35, 0.35));
  return Array.from({ length: n }, (_, i) => {
    const a = ((i + offsets[i]!) / n) * Math.PI * 2;
    const d = between(r, lo, hi) * scale;
    return [cx + d * Math.cos(a), cy + d * Math.sin(a)];
  });
}

/** Moves and scales a shape so it fills the box from -1 to 1 (its widest side). */
function fit(s: Shape): Shape {
  const all = [...s.pieces.flatMap((p) => p.fill)];
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = 2 / Math.max(x1 - x0, y1 - y0);
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const f = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [(x - mx) * k, (y - my) * k]);
  return {
    kind: s.kind,
    pieces: s.pieces.map((p) => ({ fill: f(p.fill), holes: p.holes.map(f) })),
    bites: s.bites.map(f),
  };
}
const one = (kind: string, fill: Pt[], holes: Pt[][] = [], bites: Pt[][] = []): Shape => ({
  kind,
  pieces: [{ fill, holes }],
  bites,
});

// --- Easy: one clean outline, no holes. ---
function triangle(r: R): Shape {
  if (r() < 0.4) {
    // A right angle: two legs of random lengths.
    const a = between(r, 0.6, 1.4);
    const b = between(r, 0.6, 1.4);
    return one("Right-angled triangle", rotate([[0, 0], [a, 0], [0, b]], r() * Math.PI * 2));
  }
  for (;;) {
    const p = radial(r, 3, 0.6, 1);
    const [[ax, ay], [bx, by], [cx, cy]] = p as [Pt, Pt, Pt];
    if (Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) > 0.5) return one("Triangle", p);
  }
}
function convex(r: R): Shape {
  const n = pick(r, [4, 5, 6] as const);
  return one(`${["", "", "", "", "Four", "Five", "Six"][n]}-sided`, radial(r, n, 0.85, 1));
}
function rectangle(r: R): Shape {
  const w = between(r, 0.5, 1);
  const h = between(r, 0.2, 0.6);
  return one("Rectangle", rotate([[-w, -h], [w, -h], [w, h], [-w, h]], r() * Math.PI));
}

// --- Medium: dents, arms and curves. ---
function star(r: R): Shape {
  const n = Math.floor(between(r, 4, 8));
  const pts: Pt[] = [];
  const inner = between(r, 0.35, 0.6);
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    const d = i % 2 ? inner * between(r, 0.8, 1.2) : between(r, 0.8, 1);
    pts.push([d * Math.cos(a), d * Math.sin(a)]);
  }
  return one(`${n}-pointed star`, pts);
}
function lumpy(r: R): Shape {
  return one("Lumpy polygon", radial(r, Math.floor(between(r, 7, 13)), 0.35, 1));
}
function blob(r: R): Shape {
  return one("Blob", smooth(radial(r, Math.floor(between(r, 5, 9)), 0.5, 1)));
}
function letter(r: R): Shape {
  const t = between(r, 0.25, 0.45);
  const w = between(r, 0.8, 1.2);
  const h = between(r, 0.8, 1.2);
  const kind = pick(r, ["L", "U", "T", "Z"] as const);
  const shapes: Record<typeof kind, Pt[]> = {
    L: [[0, 0], [w, 0], [w, t], [t, t], [t, h], [0, h]],
    U: [[0, 0], [w, 0], [w, h], [w - t, h], [w - t, t], [t, t], [t, h], [0, h]],
    T: [[0, 0], [w, 0], [w, t], [w / 2 + t / 2, t], [w / 2 + t / 2, h], [w / 2 - t / 2, h], [w / 2 - t / 2, t], [0, t]],
    Z: [[0, 0], [w, 0], [w, t], [t, h - t], [w, h - t], [w, h], [0, h], [0, h - t], [w - t, t], [0, t]],
  };
  return one(`${kind} shape`, rotate(shapes[kind], r() * Math.PI * 2));
}

// --- Hard: holes, bites and loops. ---
function holey(r: R): Shape {
  const outer = smooth(radial(r, Math.floor(between(r, 5, 8)), 0.75, 1));
  const holes = Array.from({ length: Math.floor(between(r, 1, 4)) }, () => {
    const a = r() * Math.PI * 2;
    const d = between(r, 0, 0.4);
    return smooth(radial(r, 5, 0.7, 1, d * Math.cos(a), d * Math.sin(a), between(r, 0.12, 0.22)));
  });
  return one(holes.length === 1 ? "Blob with a hole" : `Blob with ${holes.length} holes`, outer, holes);
}
function bitten(r: R): Shape {
  const outer = circle(0, 0, 1);
  if (r() < 0.5) {
    // A crescent: a circle with a bigger bite.
    const a = r() * Math.PI * 2;
    const d = between(r, 0.35, 0.6);
    return one("Crescent", outer, [], [circle(d * Math.cos(a), d * Math.sin(a), between(r, 0.75, 0.95))]);
  }
  const bites = Array.from({ length: Math.floor(between(r, 2, 5)) }, () => {
    const a = r() * Math.PI * 2;
    return circle(Math.cos(a), Math.sin(a), between(r, 0.2, 0.45));
  });
  return one("Bitten cookie", smooth(radial(r, 9, 0.92, 1)), [], bites);
}
function pretzel(r: R): Shape {
  // Loops that overlap: each a ring (a blob with a hole in it).
  const n = pick(r, [2, 3, 3, 4] as const);
  const pieces: Piece[] = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + between(r, -0.3, 0.3);
    const d = between(r, 0.35, 0.55);
    const size = between(r, 0.45, 0.65);
    const cx = d * Math.cos(a);
    const cy = d * Math.sin(a);
    return {
      fill: smooth(radial(r, 6, 0.85, 1, cx, cy, size)),
      holes: [smooth(radial(r, 6, 0.85, 1, cx, cy, size * between(r, 0.45, 0.65)))],
    };
  });
  return { kind: `Pretzel (${n} loops)`, pieces, bites: [] };
}
function archipelago(r: R): Shape {
  const n = Math.floor(between(r, 2, 4));
  const pieces = Array.from({ length: n }, () => ({
    fill: smooth(radial(r, 6, 0.6, 1, between(r, -0.7, 0.7), between(r, -0.7, 0.7), between(r, 0.25, 0.5))),
    holes: [],
  }));
  return { kind: `${n} islands`, pieces, bites: [] };
}

const MAKERS: Record<Level, Array<(r: R) => Shape>> = {
  easy: [triangle, triangle, convex, rectangle],
  medium: [star, lumpy, blob, letter, letter],
  hard: [holey, bitten, pretzel, pretzel, archipelago],
};

/** A shape from a seed: the same seed, the same shape. */
export function makeShape(seed: number, level: Level): Shape {
  const r = rng(seed);
  return fit(pick(r, MAKERS[level])(r));
}

/** The shape's filled pixels, `size` × `size` (1 where it's filled), drawn the same way as on screen. */
export function drawShape(ctx: CanvasRenderingContext2D, s: Shape, size: number, pad = 0.1) {
  const k = (size / 2) * (1 - pad);
  const path = (pts: Pt[]) => {
    const p = new Path2D();
    pts.forEach(([x, y], i) => (i ? p.lineTo(size / 2 + x * k, size / 2 + y * k) : p.moveTo(size / 2 + x * k, size / 2 + y * k)));
    p.closePath();
    return p;
  };
  const tmp = document.createElement("canvas");
  tmp.width = tmp.height = size;
  const t = tmp.getContext("2d")!;
  ctx.save();
  for (const piece of s.pieces) {
    t.globalCompositeOperation = "source-over";
    t.clearRect(0, 0, size, size);
    t.fillStyle = ctx.fillStyle;
    t.fill(path(piece.fill));
    t.globalCompositeOperation = "destination-out";
    for (const h of piece.holes) t.fill(path(h));
    ctx.drawImage(tmp, 0, 0);
  }
  ctx.globalCompositeOperation = "destination-out";
  for (const b of s.bites) ctx.fill(path(b));
  ctx.restore();
}

export function mask(s: Shape, size: number): Uint8Array {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#000";
  drawShape(ctx, s, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  const out = new Uint8Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + 3]! > 127 ? 1 : 0;
  return out;
}

/** The share of the shape on the left of the line from a to b (0-1): pixels counted. */
export function split(m: Uint8Array, size: number, a: Pt, b: Pt): number {
  let left = 0;
  let total = 0;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!m[y * size + x]) continue;
      total++;
      if (dx * (y + 0.5 - a[1]) - dy * (x + 0.5 - a[0]) > 0) left++;
    }
  return total ? left / total : 0.5;
}

/** The perfect cut at the same angle: slid until it's exactly half and half. */
export function perfectCut(m: Uint8Array, size: number, a: Pt, b: Pt): [Pt, Pt] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  let lo = -size;
  let hi = size;
  const at = (o: number): [Pt, Pt] => [
    [a[0] + nx * o, a[1] + ny * o],
    [b[0] + nx * o, b[1] + ny * o],
  ];
  const f0 = split(m, size, ...at(lo));
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    const f = split(m, size, ...at(mid));
    if (f0 < 0.5 ? f < 0.5 : f > 0.5) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2);
}
