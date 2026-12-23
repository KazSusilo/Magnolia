import { LIMITS, isWirePicture, pictureType, sniffPicture } from "@magnolia/shared";

/**
 * #82 Doodle part 2, P19 and P20: your own picture in (Add picture, paste, drop), checked and re-saved before anything
 * shows (docs/specs/82-doodle-pixels.md, "Pictures in: the checks, in order"). Each step refuses with null, which
 * the screen shows as "That picture can't be added", and nothing is sent:
 *
 * 1. its first bytes say PNG, JPEG, GIF or WebP (never SVG, whatever its name or type says);
 * 2. at most 20 MB (only its first bytes are read to get this far);
 * 3. width × height by its header at most 40 megapixels, before it's opened;
 * 4. opened once (a GIF's first frame), upright by its own orientation, redrawn into a new picture fitted inside
 *    1600 × 1200, never enlarged;
 * 5. saved again: JPEG at 0.9, 0.8, 0.7, 0.6, 0.5, then 80 % smaller each time at 0.5, until at most 2 MiB; PNG (80 %
 *    smaller each time) if anything is see-through. Only the encoder's output leaves: no place, time or camera.
 */
export const CANT_ADD = "That picture can't be added";

export type PreparedPicture = {
  bytes: Uint8Array<ArrayBuffer>;
  type: "image/png" | "image/jpeg";
  w: number;
  h: number;
};

export type OpenedPicture = { width: number; height: number; close?(): void };
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** The browser's parts, swappable for tests (jsdom has no canvas). */
export type PictureDeps = {
  decode(blob: Blob): Promise<OpenedPicture>;
  makeCanvas(w: number, h: number): unknown;
  draw(canvas: unknown, picture: OpenedPicture, w: number, h: number): void;
  readPixels(canvas: unknown): Uint8ClampedArray;
  encode(canvas: unknown, type: "image/png" | "image/jpeg", quality?: number): Promise<Blob | null>;
};

/** How much of the file is read for its kind; a JPEG's frame header may come after big segments: up to 1 MiB. */
const HEAD_BYTES = 64 * 1024;
const JPEG_HEAD_BYTES = 1024 * 1024;
const QUALITIES = [0.9, 0.8, 0.7, 0.6, 0.5];
const SMALLEST_QUALITY = 0.5;
const SHRINK = 0.8;

async function decode(blob: Blob): Promise<OpenedPicture> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch (e) {
    // A browser that doesn't know the option: its default is the picture's own orientation (from-image).
    if (e instanceof TypeError) return createImageBitmap(blob);
    throw e;
  }
}

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function context(canvas: unknown): OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D {
  const ctx = (canvas as AnyCanvas).getContext("2d") as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new Error("no 2d canvas");
  return ctx;
}

function draw(canvas: unknown, picture: OpenedPicture, w: number, h: number): void {
  const ctx = context(canvas);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture as CanvasImageSource, 0, 0, w, h);
}

function readPixels(canvas: unknown): Uint8ClampedArray {
  const c = canvas as AnyCanvas;
  return context(c).getImageData(0, 0, c.width, c.height).data;
}

function encode(canvas: unknown, type: string, quality?: number): Promise<Blob | null> {
  const c = canvas as AnyCanvas;
  if ("convertToBlob" in c) return c.convertToBlob({ type, quality }).catch(() => null);
  return new Promise((resolve) => c.toBlob(resolve, type, quality));
}

const BROWSER: PictureDeps = { decode, makeCanvas, draw, readPixels, encode };

/** Fitted inside 1600 × 1200, shape kept, never enlarged; whole pixels, at least 1. */
function fit(w: number, h: number): [number, number] {
  const scale = Math.min(1, LIMITS.doodlePictureMaxW / w, LIMITS.doodlePictureMaxH / h);
  return [
    Math.min(LIMITS.doodlePictureMaxW, Math.max(1, Math.round(w * scale))),
    Math.min(LIMITS.doodlePictureMaxH, Math.max(1, Math.round(h * scale))),
  ];
}

function opaque(px: Uint8ClampedArray): boolean {
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) return false;
  return true;
}

async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

async function head(file: Blob, n: number): Promise<Uint8Array> {
  return bytesOf(file.slice(0, Math.min(n, file.size)));
}

/** The file checked and re-saved, or null ("That picture can't be added"). */
export async function preparePicture(
  file: Blob,
  deps: Partial<PictureDeps> = {},
): Promise<PreparedPicture | null> {
  const d: PictureDeps = { ...BROWSER, ...deps };
  // 1. The kind, by the first bytes.
  let first: Uint8Array;
  try {
    first = await head(file, HEAD_BYTES);
  } catch {
    return null;
  }
  const kind = pictureType(first);
  if (!kind) return null;
  // 2. Its size in bytes (from the file, nothing more read).
  if (file.size > LIMITS.doodleFileBytes) return null;
  // 3. Its size in pixels, by its header, before it's opened.
  let header = sniffPicture(first);
  // (A JPEG's frame header, or a GIF's first frame, may come after big metadata: up to 1 MiB is read for it.)
  if (!header && (kind === "jpeg" || kind === "gif") && file.size > first.byteLength) {
    try {
      header = sniffPicture(await head(file, JPEG_HEAD_BYTES));
    } catch {
      return null;
    }
  }
  if (!header || header.w * header.h > LIMITS.doodleFilePixels) return null;
  // 4. Opened (once), upright, redrawn fitted.
  let picture: OpenedPicture;
  try {
    picture = await d.decode(file);
  } catch {
    return null;
  }
  try {
    return await resave(picture, d);
  } catch {
    return null;
  } finally {
    picture.close?.();
  }
}

async function resave(picture: OpenedPicture, d: PictureDeps): Promise<PreparedPicture | null> {
  const { width, height } = picture;
  if (!(width >= 1 && height >= 1) || width * height > LIMITS.doodleFilePixels) return null;
  let [w, h] = fit(width, height);
  const redraw = (cw: number, ch: number) => {
    const c = d.makeCanvas(cw, ch);
    d.draw(c, picture, cw, ch);
    return c;
  };
  let canvas = redraw(w, h);
  const type = opaque(d.readPixels(canvas)) ? "image/jpeg" : "image/png";
  // 5. Saved again until it fits: a JPEG's qualities first, then smaller each time.
  const fits = async (q?: number): Promise<PreparedPicture | null | "too big"> => {
    const blob = await d.encode(canvas, type, q);
    if (!blob) return null;
    if (blob.size > LIMITS.doodlePictureBytes) return "too big";
    const bytes = await bytesOf(blob);
    // Our own bug guard: only what a partner would accept leaves.
    const out = sniffPicture(bytes);
    if (!isWirePicture(bytes) || out?.type !== (type === "image/png" ? "png" : "jpeg")) return null;
    return { bytes, type, w: out.w, h: out.h };
  };
  const qualities = type === "image/jpeg" ? QUALITIES : [undefined];
  for (const q of qualities) {
    const r = await fits(q);
    if (r !== "too big") return r;
  }
  const last = type === "image/jpeg" ? SMALLEST_QUALITY : undefined;
  while (w > 1 || h > 1) {
    w = Math.max(1, Math.floor(w * SHRINK));
    h = Math.max(1, Math.floor(h * SHRINK));
    canvas = redraw(w, h);
    const r = await fits(last);
    if (r !== "too big") return r;
  }
  return null;
}
