/** Photos are kept at the camera's own resolution, up to this (a 4K camera is scaled down). */
const MAX_LONG_SIDE = 1920;
const MAX_SHORT_SIDE = 1080;
/**
 * A half's largest size (#27 review): what your partner's browser accepts (LIMITS.maxPhotoHeight) and what a card
 * places dot for dot. A phone held upright at 1080p gives a 1080 × 1215 cut-out: shrunk to 960 × 1080.
 */
const MAX_HALF_WIDTH = 960;
const MAX_HALF_HEIGHT = 1080;
const JPEG_QUALITY = 0.92;

export interface Crop {
  /** The part of the camera picture used. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** The photo's size. */
  outW: number;
  outH: number;
}

/**
 * Which part of your camera becomes your half of the photo (#17 P3, Halves only): the middle of your camera, cut to
 * half the photo's shape, so the two halves meet in the middle.
 */
export function cropFor(videoW: number, videoH: number, photoAspect: number): Crop {
  const half = photoAspect / 2;
  let sw = videoW;
  let sh = videoH;
  if (videoW / videoH > half) sw = Math.round(videoH * half);
  else sh = Math.round(videoW / half);
  const scale = Math.min(
    1,
    MAX_LONG_SIDE / Math.max(videoW, videoH),
    MAX_SHORT_SIDE / Math.min(videoW, videoH),
    MAX_HALF_WIDTH / sw,
    MAX_HALF_HEIGHT / sh,
  );
  return {
    sx: Math.round((videoW - sw) / 2),
    sy: Math.round((videoH - sh) / 2),
    sw,
    sh,
    outW: Math.round(sw * scale),
    outH: Math.round(sh * scale),
  };
}

type CanvasLike = Pick<HTMLCanvasElement, "width" | "height" | "getContext" | "toBlob">;

/**
 * Takes a photo from a video on your screen (your own camera, at full resolution; or, as a preview, your
 * partner's), mirrored exactly as you see it, as a JPEG. It stays in this tab: nothing is uploaded.
 */
export async function capturePhoto(
  video: HTMLVideoElement,
  photoAspect: number,
  createCanvas: () => CanvasLike = () => document.createElement("canvas"),
): Promise<Blob | null> {
  if (!video.videoWidth || !video.videoHeight) return null;
  const c = cropFor(video.videoWidth, video.videoHeight, photoAspect);
  const canvas = createCanvas();
  canvas.width = c.outW;
  canvas.height = c.outH;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
  if (!ctx) return null;
  ctx.translate(c.outW, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, c.sx, c.sy, c.sw, c.sh, 0, 0, c.outW, c.outH);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
}
