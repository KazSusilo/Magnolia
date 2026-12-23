import { DOODLE_H, DOODLE_W } from "./doodle";
import { LIMITS } from "./limits";

/**
 * Doodle part 2 (#82, P15, P17, P18): an area of the page (a fill's pixels, a magic-wand selection), as it travels.
 * The first byte says how it's written:
 * - 0x01 counts: alternating off/on pixel counts over the 1600 × 1200 grid, row after row, each a variable-length
 *   number (7 bits a byte, low first, at most 3 bytes, no padding); the first may be 0, no other; they add up to
 *   exactly 1,920,000.
 * - 0x02 mask: one bit a pixel (the first pixel in the top bit), exactly 240,000 bytes.
 * - 0x11 and 0x12: the same, squeezed (raw deflate). Read only up to what a real area can be (1,920,001 bytes of
 *   counts, 240,000 of mask): past that it's a bomb, refused at once.
 * At most 240 KiB in all. An area with no pixel in it is refused (there's nothing to fill or select).
 */

export const AREA_PIXELS = DOODLE_W * DOODLE_H;
const MASK_BYTES = AREA_PIXELS / 8;
/** The longest real counts: every pixel its own count of 1, after a first count of 0. */
const MAX_RUNS_BYTES = AREA_PIXELS + 1;
const RUNS = 0x01;
const MASK = 0x02;
const SQUEEZED = 0x10;

/** A box of whole page pixels. */
export interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A mask (1 = in the area, one byte a pixel) as both raw forms: the counts and the 1-bit mask. */
export function encodeAreaRaw(mask: Uint8Array): { runs: Uint8Array; mask: Uint8Array } {
  const bits = new Uint8Array(1 + MASK_BYTES);
  bits[0] = MASK;
  const out: number[] = [RUNS];
  let cur = 0;
  let n = 0;
  for (let i = 0; i < AREA_PIXELS; i++) {
    const v = mask[i] ? 1 : 0;
    if (v) bits[1 + (i >> 3)]! |= 0x80 >> (i & 7);
    if (v === cur) n++;
    else {
      pushVarint(out, n);
      cur = v;
      n = 1;
    }
  }
  pushVarint(out, n);
  return { runs: Uint8Array.from(out), mask: bits };
}

function pushVarint(out: number[], n: number) {
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
}

/** The squeezed form's first byte, for a raw one's. */
export const squeezedFormat = (raw: number) => raw | SQUEEZED;

/** An area read back as a mask (1 = in it, one byte a pixel), or null when it's malformed or a bomb. */
export function decodeArea(bytes: Uint8Array): Uint8Array | null {
  return decodeAreaBox(bytes)?.mask ?? null;
}

/**
 * An area read back as a mask and the whole pixels it covers (worked out while it's read, from its counts or its
 * mask's bytes: never a second scan of the page), or null when it's malformed or a bomb.
 */
export function decodeAreaBox(bytes: Uint8Array): { mask: Uint8Array; box: PixelBox } | null {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 2) return null;
  if (bytes.byteLength > LIMITS.doodleAreaBytes) return null;
  const f = bytes[0]!;
  const kind = f & ~SQUEEZED;
  if ((f & ~(SQUEEZED | 0x03)) !== 0 || (kind !== RUNS && kind !== MASK)) return null;
  let body: Uint8Array | null = bytes.subarray(1);
  if (f & SQUEEZED) body = inflateRaw(body, kind === RUNS ? MAX_RUNS_BYTES : MASK_BYTES);
  if (!body) return null;
  return kind === RUNS ? readRuns(body) : readMask(body);
}

/** The box being worked out as an area is read: its rows and columns so far. */
class BoxSoFar {
  x0 = DOODLE_W;
  y0 = DOODLE_H;
  x1 = -1;
  y1 = -1;
  /** Pixels `from` to `to` (inclusive, page order) are in the area. */
  add(from: number, to: number) {
    const ya = Math.floor(from / DOODLE_W);
    const yb = Math.floor(to / DOODLE_W);
    if (ya < this.y0) this.y0 = ya;
    if (yb > this.y1) this.y1 = yb;
    // (Over a row's end: from the left edge in the next row, to the right edge in this one.)
    const xa = ya === yb ? from - ya * DOODLE_W : 0;
    const xb = ya === yb ? to - yb * DOODLE_W : DOODLE_W - 1;
    if (xa < this.x0) this.x0 = xa;
    if (xb > this.x1) this.x1 = xb;
  }
  box(): PixelBox | null {
    return this.x1 < 0
      ? null
      : { x: this.x0, y: this.y0, w: this.x1 - this.x0 + 1, h: this.y1 - this.y0 + 1 };
  }
}

function readRuns(b: Uint8Array): { mask: Uint8Array; box: PixelBox } | null {
  const mask = new Uint8Array(AREA_PIXELS);
  const seen = new BoxSoFar();
  let at = 0;
  let i = 0;
  let on = false;
  let first = true;
  while (i < b.length) {
    let n = 0;
    let shift = 0;
    let k = 0;
    for (;;) {
      if (i >= b.length || k === 3) return null;
      const v = b[i++]!;
      n |= (v & 0x7f) << shift;
      shift += 7;
      k++;
      if (!(v & 0x80)) {
        if (k > 1 && v === 0) return null; // (padded: one way to write each number)
        break;
      }
    }
    if (n === 0 && !first) return null;
    if (at + n > AREA_PIXELS) return null;
    if (on && n) {
      mask.fill(1, at, at + n);
      seen.add(at, at + n - 1);
    }
    at += n;
    on = !on;
    first = false;
  }
  const box = seen.box();
  return at === AREA_PIXELS && box ? { mask, box } : null;
}

function readMask(b: Uint8Array): { mask: Uint8Array; box: PixelBox } | null {
  if (b.length !== MASK_BYTES) return null;
  const mask = new Uint8Array(AREA_PIXELS);
  const seen = new BoxSoFar();
  for (let j = 0; j < MASK_BYTES; j++) {
    const v = b[j]!;
    if (!v) continue;
    // (A row is 200 whole bytes, so a byte's 8 pixels are in one row: its first set bit and its last.)
    // (Pixel k is bit 0x80 >> k: the highest set bit is the first pixel, the lowest the last.)
    seen.add(j * 8 + Math.clz32(v) - 24, j * 8 + Math.clz32(v & -v) - 24);
    for (let k = 0; k < 8; k++) if (v & (0x80 >> k)) mask[j * 8 + k] = 1;
  }
  const box = seen.box();
  return box ? { mask, box } : null;
}

/** The whole pixels an area covers, or null for none. */
export function areaBox(mask: Uint8Array): PixelBox | null {
  let x0 = DOODLE_W;
  let y0 = DOODLE_H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < DOODLE_H; y++) {
    const row = y * DOODLE_W;
    let first = -1;
    let last = -1;
    for (let x = 0; x < DOODLE_W; x++)
      if (mask[row + x]) {
        if (first < 0) first = x;
        last = x;
      }
    if (first < 0) continue;
    if (y0 === DOODLE_H) y0 = y;
    y1 = y;
    if (first < x0) x0 = first;
    if (last > x1) x1 = last;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// --- Raw inflate (RFC 1951), read only up to `max` bytes: past that, null (a bomb), never all of it ---

const LEN_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];
const LEN_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** A canonical Huffman code: how many codes of each length, and the symbols in code order. */
interface Huff {
  counts: Uint16Array;
  symbols: Uint16Array;
}

class Bad extends Error {}

function huff(lengths: ArrayLike<number>, n: number): Huff {
  const counts = new Uint16Array(16);
  for (let i = 0; i < n; i++) counts[lengths[i]!]!++;
  counts[0] = 0;
  // Over-subscribed codes are refused (incomplete ones are allowed, as zlib's are for one distance code).
  let left = 1;
  for (let len = 1; len < 16; len++) {
    left = left * 2 - counts[len]!;
    if (left < 0) throw new Bad();
  }
  const offs = new Uint16Array(16);
  for (let len = 1; len < 15; len++) offs[len + 1] = offs[len]! + counts[len]!;
  const symbols = new Uint16Array(n);
  for (let i = 0; i < n; i++) if (lengths[i]) symbols[offs[lengths[i]!]!++] = i;
  return { counts, symbols };
}

let FIXED: { lit: Huff; dist: Huff } | null = null;
function fixed() {
  if (!FIXED) {
    const l = new Uint8Array(288);
    l.fill(8, 0, 144);
    l.fill(9, 144, 256);
    l.fill(7, 256, 280);
    l.fill(8, 280, 288);
    FIXED = { lit: huff(l, 288), dist: huff(new Uint8Array(30).fill(5), 30) };
  }
  return FIXED;
}

/** (Tests: every byte `inflateRaw` has written, so a bomb's cost is checked as work, not time.) */
export const inflateWork = { bytes: 0 };

/** Inflates raw deflate data into at most `max` bytes; null if it's malformed, cut off or would be longer. */
export function inflateRaw(src: Uint8Array, max: number): Uint8Array | null {
  const out = new Uint8Array(max);
  let o = 0;
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;
  const bits = (need: number): number => {
    while (bitCnt < need) {
      if (pos >= src.length) throw new Bad();
      bitBuf |= src[pos++]! << bitCnt;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << need) - 1);
    bitBuf >>>= need;
    bitCnt -= need;
    return v;
  };
  const decode = (h: Huff): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = h.counts[len]!;
      if (code - count < first) return h.symbols[index + (code - first)]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Bad();
  };
  try {
    let last = 0;
    while (!last) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitBuf = 0;
        bitCnt = 0;
        if (pos + 4 > src.length) return null;
        const len = src[pos]! | (src[pos + 1]! << 8);
        const nlen = src[pos + 2]! | (src[pos + 3]! << 8);
        pos += 4;
        if (len !== (~nlen & 0xffff) || pos + len > src.length) return null;
        if (o + len > max) return null;
        out.set(src.subarray(pos, pos + len), o);
        o += len;
        pos += len;
        continue;
      }
      let lit: Huff;
      let dist: Huff;
      if (type === 1) ({ lit, dist } = fixed());
      else if (type === 2) {
        const nlen = bits(5) + 257;
        const ndist = bits(5) + 1;
        const ncode = bits(4) + 4;
        if (nlen > 286 || ndist > 30) return null;
        const cl = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) cl[CL_ORDER[i]!] = bits(3);
        const clh = huff(cl, 19);
        const lengths = new Uint8Array(nlen + ndist);
        for (let i = 0; i < nlen + ndist;) {
          const sym = decode(clh);
          if (sym < 16) lengths[i++] = sym;
          else {
            let rep = 0;
            let val = 0;
            if (sym === 16) {
              if (i === 0) return null;
              val = lengths[i - 1]!;
              rep = 3 + bits(2);
            } else if (sym === 17) rep = 3 + bits(3);
            else rep = 11 + bits(7);
            if (i + rep > nlen + ndist) return null;
            lengths.fill(val, i, i + rep);
            i += rep;
          }
        }
        if (!lengths[256]) return null;
        lit = huff(lengths.subarray(0, nlen), nlen);
        dist = huff(lengths.subarray(nlen), ndist);
      } else return null;
      for (;;) {
        const sym = decode(lit);
        if (sym < 256) {
          if (o >= max) return null;
          out[o++] = sym;
        } else if (sym === 256) break;
        else {
          const li = sym - 257;
          if (li >= 29) return null;
          const len = LEN_BASE[li]! + bits(LEN_EXTRA[li]!);
          const di = decode(dist);
          if (di >= 30) return null;
          const d = DIST_BASE[di]! + bits(DIST_EXTRA[di]!);
          if (d > o || o + len > max) return null;
          for (let k = 0; k < len; k++, o++) out[o] = out[o - d]!;
        }
      }
    }
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  } finally {
    inflateWork.bytes += o;
  }
  return out.subarray(0, o);
}
