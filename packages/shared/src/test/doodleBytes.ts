import { encodeAreaRaw } from "../index";

// (Bytes for the #82 tests: a PNG header, a small area.)

/** The first bytes of a PNG this size (enough for the header check). */
export function pngHeader(w: number, h: number, total = 64): Uint8Array {
  const b = new Uint8Array(total);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}
/** A small area (a box of pixels), as its counts. */
export function areaBytes(): Uint8Array {
  const m = new Uint8Array(1600 * 1200);
  for (let y = 10; y < 20; y++) m.fill(1, y * 1600 + 10, y * 1600 + 30);
  return encodeAreaRaw(m).runs;
}
