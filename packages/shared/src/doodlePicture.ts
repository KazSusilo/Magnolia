import { LIMITS } from "./limits";

/**
 * #82 Doodle part 2, P19: a picture's kind and size by its own bytes, before anything opens it (docs/specs/
 * 82-doodle-pixels.md, "Pictures in: the checks, in order" and "A picture on the wire").
 *
 * The kind comes from the first bytes only (never a file's name or type: an SVG or HTML page is never a picture),
 * the size from the header (PNG's IHDR, JPEG's frame header, GIF's screen and first frame, WebP's VP8 / VP8L /
 * VP8X). No size found, a 0 size, or cut short: null. Every read is bounded by the bytes given; the JPEG walk always moves forward.
 */
export type PictureKind = "png" | "jpeg" | "gif" | "webp";
export type PictureHeader = { type: PictureKind; w: number; h: number };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(b: Uint8Array, at: number, sig: readonly number[]): boolean {
  if (b.byteLength < at + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (b[at + i] !== sig[i]) return false;
  return true;
}
function ascii(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0));
}
const IHDR = ascii("IHDR");
const GIF87 = ascii("GIF87a");
const GIF89 = ascii("GIF89a");
const RIFF = ascii("RIFF");
const WEBP = ascii("WEBP");
const VP8 = ascii("VP8 ");
const VP8L = ascii("VP8L");
const VP8X = ascii("VP8X");

/** The kind by the first bytes alone (PNG, JPEG, GIF or WebP), or null. */
export function pictureType(b: Uint8Array): PictureKind | null {
  if (startsWith(b, 0, PNG_SIGNATURE)) return "png";
  if (startsWith(b, 0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(b, 0, GIF87) || startsWith(b, 0, GIF89)) return "gif";
  if (startsWith(b, 0, RIFF) && startsWith(b, 8, WEBP)) return "webp";
  return null;
}

function sized(type: PictureKind, w: number, h: number): PictureHeader | null {
  return w >= 1 && h >= 1 ? { type, w, h } : null;
}

function pngSize(b: Uint8Array, v: DataView): PictureHeader | null {
  // IHDR must be the first chunk, 13 long: its width and height are the first 8 bytes of it.
  if (b.byteLength < 24 || v.getUint32(8) !== 13 || !startsWith(b, 12, IHDR)) return null;
  return sized("png", v.getUint32(16), v.getUint32(20));
}

/** (Tests: every step of the header walks, so "it never hangs" is checked as work, not time.) */
export const pictureWork = { steps: 0 };

/** JPEG's frame headers: SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC). */
function isFrame(m: number): boolean {
  return m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
}

function jpegSize(b: Uint8Array, v: DataView): PictureHeader | null {
  let i = 2; // after SOI
  const n = b.byteLength;
  while (i < n) {
    pictureWork.steps++;
    if (b[i] !== 0xff) return null; // garbage where a marker should be
    // Fill bytes.
    while (i < n && b[i] === 0xff) {
      pictureWork.steps++;
      i++;
    }
    if (i >= n) return null;
    const m = v.getUint8(i++);
    // Markers with no length: TEM, restarts, a second SOI. EOI or SOS before a frame: no size.
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) continue;
    if (m === 0xd9 || m === 0xda || m === 0x00) return null;
    if (i + 2 > n) return null;
    const len = v.getUint16(i);
    if (len < 2) return null;
    if (isFrame(m)) {
      // length(2) precision(1) height(2) width(2)
      if (len < 7 || i + 7 > n) return null;
      return sized("jpeg", v.getUint16(i + 5), v.getUint16(i + 3));
    }
    if (i + len > n) return null;
    i += len;
  }
  return null;
}

/**
 * A GIF's size: its logical screen's, or its first frame's (its place and size) if that's bigger, as a decoder may
 * open it at the frame's size (a 1 × 1 screen can hold a 30,000 × 30,000 frame). The frame's image descriptor is
 * found past the global colour table and any extensions; none within the bytes given (cut short, the trailer
 * first, or a block that isn't one): null.
 */
function gifSize(b: Uint8Array, v: DataView): PictureHeader | null {
  const n = b.byteLength;
  if (n < 13) return null;
  const packed = b[10]!;
  // The global colour table, if its flag says so: 3 × 2^(size + 1) bytes.
  let i = 13 + (packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0);
  while (i < n) {
    pictureWork.steps++;
    const block = b[i]!;
    if (block === 0x2c) {
      // Image descriptor: left(2) top(2) width(2) height(2) packed(1).
      if (i + 10 > n) return null;
      const [sw, sh] = [v.getUint16(6, true), v.getUint16(8, true)];
      const [fw, fh] = [v.getUint16(i + 5, true), v.getUint16(i + 7, true)];
      if (!(sw >= 1 && sh >= 1 && fw >= 1 && fh >= 1)) return null;
      return sized(
        "gif",
        Math.max(sw, v.getUint16(i + 1, true) + fw),
        Math.max(sh, v.getUint16(i + 3, true) + fh),
      );
    }
    if (block !== 0x21 || i + 2 > n) return null; // (the trailer, or not a block)
    // An extension: its label, then sub-blocks (a length byte, that many bytes) up to a 0.
    i += 2;
    for (;;) {
      pictureWork.steps++;
      if (i >= n) return null;
      const len = b[i]!;
      i += 1 + len;
      if (len === 0) break;
    }
  }
  return null;
}

function webpSize(b: Uint8Array, v: DataView): PictureHeader | null {
  if (startsWith(b, 12, VP8)) {
    // A key frame's 3-byte tag, the start code 9D 01 2A, then 14-bit width and height (2 top bits: scaling).
    if (b.byteLength < 30 || !startsWith(b, 23, [0x9d, 0x01, 0x2a])) return null;
    return sized("webp", v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
  }
  if (startsWith(b, 12, VP8L)) {
    // 0x2F, then width − 1 and height − 1, 14 bits each.
    if (b.byteLength < 25 || b[20] !== 0x2f) return null;
    const bits = v.getUint32(21, true);
    return sized("webp", (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (startsWith(b, 12, VP8X)) {
    // flags(1) reserved(3), then canvas width − 1 and height − 1, 24 bits each.
    if (b.byteLength < 30) return null;
    const w = v.getUint16(24, true) | (v.getUint8(26) << 16);
    const h = v.getUint16(27, true) | (v.getUint8(29) << 16);
    return sized("webp", w + 1, h + 1);
  }
  return null;
}

/** The kind by its first bytes and the size by its header, or null (not a picture, no size, 0, cut short). */
export function sniffPicture(b: Uint8Array): PictureHeader | null {
  const type = pictureType(b);
  if (!type) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (type === "png") return pngSize(b, v);
  if (type === "jpeg") return jpegSize(b, v);
  if (type === "gif") return gifSize(b, v);
  return webpSize(b, v);
}

/**
 * A picture as it may arrive from a partner (or leave this device): at most 2 MiB, a real PNG or JPEG by its first
 * bytes (only the re-saved kinds travel), its header's size at least 1 × 1 and at most 1600 × 1200.
 */
export function isWirePicture(b: Uint8Array): boolean {
  if (b.byteLength > LIMITS.doodlePictureBytes) return false;
  const s = sniffPicture(b);
  if (!s || (s.type !== "png" && s.type !== "jpeg")) return false;
  return s.w <= LIMITS.doodlePictureMaxW && s.h <= LIMITS.doodlePictureMaxH;
}
