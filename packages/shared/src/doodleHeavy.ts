import { heavyLength, type DoodleAction } from "./doodle";
import { decodeArea } from "./doodleArea";
import { isWirePicture } from "./doodlePicture";

/**
 * Doodle part 2 (#82): a pixel action's bytes, checked before they're used (a partner's, or a device copy's): exactly
 * as many as its message said, its area one that reads (exactly 1,920,000 pixels, no bomb), its picture a real PNG or
 * JPEG at most 1600 × 1200 by its header. Why it's refused, or null.
 */
export function checkHeavy(a: DoodleAction): string | null {
  const n = heavyLength(a);
  if (!("bin" in a) || a.bin === undefined) return n === 0 ? null : "its pixels are missing";
  if (!(a.bin instanceof Uint8Array) || a.bin.byteLength !== n) return "not the pixels it said";
  if (n === 0) return null;
  const areaLen = a.k === "pic" ? 0 : (a.area ?? 0);
  if (areaLen && !decodeArea(a.bin.subarray(0, areaLen))) return "an area that doesn't read";
  const img = a.k === "pic" ? a.img : a.k === "move" ? a.img : undefined;
  if (img !== undefined && !isWirePicture(a.bin.subarray(areaLen))) return "not a picture we take";
  return null;
}

/** About how many bytes an action takes (its message and its pixels): the kept tail's 16 MiB, the device copy's 8. */
export function actionBytes(a: DoodleAction): number {
  return (
    JSON.stringify(a, (k, v: unknown) => (k === "bin" ? undefined : v)).length +
    (a.k === "fill" || a.k === "cut" || a.k === "pic" || a.k === "move"
      ? (a.bin?.byteLength ?? 0)
      : 0)
  );
}
