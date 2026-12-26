/**
 * #84: a saved Doodle is the picture and nothing else. Firefox writes a private chunk of its own ("deBG", different on
 * every page) into each PNG it saves from a canvas, so two saves of the same picture were different files. This keeps
 * the chunks that make the picture (header, palette, colour information, pixels, end) and drops the rest: private
 * chunks (second letter lower case, by the PNG rules), text, time and camera blocks. Anything that isn't a well-formed
 * PNG is returned as it was, so a save never breaks.
 */
const KEEP = new Set([
  "IHDR",
  "PLTE",
  "IDAT",
  "IEND",
  "tRNS",
  "sRGB",
  "gAMA",
  "cHRM",
  "iCCP",
  "sBIT",
  "pHYs",
]);
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function cleanPng(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b)) return bytes;
  const keep: Array<[number, number]> = [];
  let dropped = false;
  let p = 8;
  let ended = false;
  while (p < bytes.length) {
    if (p + 12 > bytes.length) return bytes;
    const len =
      ((bytes[p]! << 24) | (bytes[p + 1]! << 16) | (bytes[p + 2]! << 8) | bytes[p + 3]!) >>> 0;
    const end = p + 12 + len;
    if (end > bytes.length) return bytes;
    const type = String.fromCharCode(bytes[p + 4]!, bytes[p + 5]!, bytes[p + 6]!, bytes[p + 7]!);
    if (KEEP.has(type)) keep.push([p, end]);
    else dropped = true;
    p = end;
    if (type === "IEND") {
      ended = true;
      break;
    }
  }
  if (!ended) return bytes;
  if (!dropped) return bytes;
  const out = new Uint8Array(8 + keep.reduce((n, [a, b]) => n + b - a, 0));
  out.set(bytes.subarray(0, 8), 0);
  let at = 8;
  for (const [a, b] of keep) {
    out.set(bytes.subarray(a, b), at);
    at += b - a;
  }
  return out;
}

/** The same, for a saved Blob. */
export async function cleanPngBlob(blob: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const clean = cleanPng(bytes);
  return clean === bytes ? blob : new Blob([clean as BlobPart], { type: "image/png" });
}
