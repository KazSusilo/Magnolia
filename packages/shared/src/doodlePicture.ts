import { LIMITS } from "./limits";

// (A stand-in until the picture checks land: PNG only. Replaced by the real one.)
export function isWirePicture(b: Uint8Array): boolean {
  if (b.byteLength < 24 || b.byteLength > LIMITS.doodlePictureBytes) return false;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (sig.some((v, i) => b[i] !== v)) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const w = v.getUint32(16);
  const h = v.getUint32(20);
  return w >= 1 && h >= 1 && w <= LIMITS.doodlePictureMaxW && h <= LIMITS.doodlePictureMaxH;
}
