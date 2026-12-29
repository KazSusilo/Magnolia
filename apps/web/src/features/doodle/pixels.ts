import {
  DOODLE_H,
  DOODLE_W,
  encodeAreaRaw,
  LIMITS,
  squeezedFormat,
  type PixelBox,
} from "@magnolia/shared";

/**
 * #82 P15, P16, P17: the pixel maths of the paint bucket, the colour picker and the magic wand, on plain pixel arrays
 * (the drawing as `getImageData` gives it: 1600 × 1200, RGBA, not premultiplied, no paper). Carried over from the
 * mockup's paint.ts (floodMask, growEdge, maskAt), not redrawn: only the page size is fixed and the clip is a box of
 * whole pixels.
 */

const W = DOODLE_W;
const H = DOODLE_H;

/** How alike two colours must be for the bucket and the magic wand (the sum of the four channels' differences).
 * Fixed: there's no setting for it, the soft edges are taken separately. */
export const TOLERANCE = 48;
/** (Up to 3 rings out from the area: the browsers' soft edges are a pixel or two wide, with the faintest a third.) */
export const EDGE_RINGS = 3;

interface Clip {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The bucket's and the wand's area at a page pixel (whole numbers): everything joined to it (through its four sides)
 * whose colour is within the tolerance of it, kept inside `clip` (a selection's box) and `within` (a magic-wand
 * selection) if given, then its soft edge too (`growEdge`). `empty`: the pixel clicked is (nearly) empty, so a fill
 * there goes under the lines (their soft edges stay soft). A click outside the clip (or the page): an empty mask.
 */
export function floodArea(
  data: Uint8ClampedArray,
  at: readonly [number, number],
  opts: {
    clip?: PixelBox;
    within?: Uint8Array;
    /** (Tests: counts every pixel read, so its cost is checked as work, not time.) */
    work?: { reads: number };
  } = {},
): { mask: Uint8Array; empty: boolean } {
  const sx = Math.floor(at[0]);
  const sy = Math.floor(at[1]);
  const b = opts.clip;
  const c: Clip = b
    ? {
        x0: Math.max(0, b.x),
        y0: Math.max(0, b.y),
        x1: Math.min(W, b.x + b.w),
        y1: Math.min(H, b.y + b.h),
      }
    : { x0: 0, y0: 0, x1: W, y1: H };
  const mask = new Uint8Array(W * H);
  if (!(sx >= c.x0 && sy >= c.y0 && sx < c.x1 && sy < c.y1)) return { mask, empty: true };
  floodMask(data, mask, sx, sy, c, opts.within, opts.work);
  return { mask, empty: data[(sy * W + sx) * 4 + 3]! < 128 };
}

/** #91 P1: dust, a pixel the soft edge leaves (under its 1 %, so invisible): opacity 1 or 2 of 255. */
export const DUST_ALPHA = 2;

/**
 * #80 P17, #91 P1: the magic wand's area at a page pixel (whole numbers): the bucket's flood and soft edge, then the
 * dust next to it (one ring of its 8 neighbours with opacity 1 or 2), so a Delete leaves nothing of the line. (The
 * browsers' soft edges fade out to pixels of the line's full colour at opacity 1 or 2, which the soft edge's 1 % leaves.)
 * The bucket doesn't take the dust: painted over a line it would make the fill a pixel wider; on an empty pixel the
 * flood already takes it (premultiplied, it's nearly empty).
 */
export function wandArea(data: Uint8ClampedArray, at: readonly [number, number]): Uint8Array {
  const { mask } = floodArea(data, at);
  // (Marked 2 while scanning, so each is taken once and dust never grows from dust; then made 1.)
  let dust = 0;
  for (let i = 0; i < W * H; i++) {
    if (mask[i] !== 1) continue;
    const x = i % W;
    const y = (i - x) / W;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        const a = data[j * 4 + 3]!;
        if (!mask[j] && a > 0 && a <= DUST_ALPHA) {
          mask[j] = 2;
          dust++;
        }
      }
  }
  if (dust) for (let i = 0; i < W * H; i++) if (mask[i] === 2) mask[i] = 1;
  return mask;
}

function floodMask(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  sx: number,
  sy: number,
  c: Clip,
  within?: Uint8Array,
  work?: { reads: number },
) {
  const i0 = (sy * W + sx) * 4;
  // #91 P2: alike as stored (as #82) **or** premultiplied (colour × opacity, as you see it), so a nearly invisible
  // pixel is nearly empty whatever its colour (the browsers' dust, e.g. (255, 0, 0, 2), is 4 from empty, not 257),
  // and nothing #82 joined is lost (premultiplied alone, White at 240 is 60 from opaque White: the review's case).
  const [r, g, b, a] = [data[i0]!, data[i0 + 1]!, data[i0 + 2]!, data[i0 + 3]!];
  const s0 = a / 255;
  const [pr, pg, pb] = [r * s0, g * s0, b * s0];
  const like = (i: number) => {
    if (work) work.reads++;
    if (within && !within[i]) return false;
    const k = i * 4;
    const [kr, kg, kb, ka] = [data[k]!, data[k + 1]!, data[k + 2]!, data[k + 3]!];
    const da = Math.abs(ka - a);
    if (Math.abs(kr - r) + Math.abs(kg - g) + Math.abs(kb - b) + da <= TOLERANCE) return true;
    const s = ka / 255;
    return Math.abs(kr * s - pr) + Math.abs(kg * s - pg) + Math.abs(kb * s - pb) + da <= TOLERANCE;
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
  growEdge(data, mask, i0, c, within, work);
}

/** A line's soft edge: the browser draws the outermost pixel or two of every line as a blend of the line's colour and
 * what's next to it (the empty layer, or another line it crosses). The flood stops short of them, so on their own a
 * wand selection leaves a faint outline behind and a fill leaves a thin halo. This takes them too: a pixel next to
 * the area is part of its edge if its colour lies between the area's colour and a neighbour's colour (or empty),
 * with at least a little of the area's colour in it. In premultiplied colour (colour × opacity) a blend is exactly
 * a point on the straight line between the two, so the test is: how far along (t), and how far off the line. */
function growEdge(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  seedK: number,
  c: Clip,
  within?: Uint8Array,
  work?: { reads: number },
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
  let front: number[] = [];
  if (work) work.reads += (c.x1 - c.x0) * (c.y1 - c.y0);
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
    if (work) work.reads++;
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
        if (work) work.reads++;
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

const rgbOf = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/**
 * Would painting the mask in the colour (fully opaque; under the lines, or over them) change any pixel? Under: only
 * where something isn't opaque. Over: where a pixel isn't already exactly that colour, opaque. (For the screen's
 * "Nothing to fill there".)
 */
export function fillChanges(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  colour: string,
  under: boolean,
): boolean {
  const [r, g, b] = rgbOf(colour);
  for (let i = 0; i < W * H; i++) {
    if (!mask[i]) continue;
    const k = i * 4;
    if (data[k + 3]! !== 255) return true;
    if (!under && (data[k] !== r || data[k + 1] !== g || data[k + 2] !== b)) return true;
  }
  return false;
}

/** The smallest of an area's forms, or null when even it is over the wire's 240 KiB (or there are none). */
export function smallestArea(
  forms: readonly Uint8Array[],
  limit: number = LIMITS.doodleAreaBytes,
): Uint8Array | null {
  let best: Uint8Array | null = null;
  for (const f of forms) if (!best || f.byteLength < best.byteLength) best = f;
  return best && best.byteLength <= limit ? best : null;
}

/** Raw deflate, with the browser's own CompressionStream. */
async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  // (Not awaited: the reading below is what lets it through; a failure shows up there.)
  writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => {});
  writer.close().catch(() => {});
  const reader = cs.readable.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.byteLength;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

/** A raw form squeezed: its own first byte's squeezed form, then the rest deflated. */
async function squeezed(raw: Uint8Array): Promise<Uint8Array> {
  const body = await deflateRaw(raw.subarray(1));
  const out = new Uint8Array(1 + body.byteLength);
  out[0] = squeezedFormat(raw[0]!);
  out.set(body, 1);
  return out;
}

/**
 * An area (1 = in it, one byte a pixel) as it travels: the smallest of the counts and the 1-bit mask, each as it is
 * or squeezed. Null for an empty area (nothing to fill or select), or if even the smallest is over 240 KiB (it can't
 * be: the raw mask is 240,001 bytes).
 */
export async function encodeArea(mask: Uint8Array): Promise<Uint8Array | null> {
  let any = false;
  for (let i = 0; i < W * H && !any; i++) if (mask[i]) any = true;
  if (!any) return null;
  const raw = encodeAreaRaw(mask);
  const forms = [raw.runs, raw.mask, await squeezed(raw.runs), await squeezed(raw.mask)];
  return smallestArea(forms);
}

/** The colour you see where a drawing pixel (r, g, b, a, not premultiplied) lies over the paper: "#rrggbb". */
export function seenHex(rgba: ArrayLike<number>, paperHex: string): string {
  const a = rgba[3]! / 255;
  const p = rgbOf(paperHex.toLowerCase());
  return (
    "#" +
    [0, 1, 2]
      .map((ch) =>
        Math.round(rgba[ch]! * a + p[ch]! * (1 - a))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
