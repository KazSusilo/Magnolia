// (Node's zlib, for the area tests only: it writes the squeezed areas a browser would, to check we read them.)
declare module "node:zlib" {
  export function deflateRawSync(
    data: Uint8Array,
    options?: { level?: number; strategy?: number },
  ): Uint8Array;
}
