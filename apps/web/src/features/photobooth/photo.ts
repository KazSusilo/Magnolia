import type { ShootSettings } from "@magnolia/shared";

/** Photos are kept at the camera's own resolution, up to this (a 4K camera is scaled down). */
const MAX_LONG_SIDE = 1920;
const MAX_SHORT_SIDE = 1080;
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
 * Which part of your camera becomes your half of the photo (#17 P3).
 * - Halves: the middle of your camera, cut to half the photo's shape (so the two halves meet in the middle).
 * - Full: your whole camera, nothing cut (placed next to your partner's when the card is made).
 */
export function cropFor(
  videoW: number,
  videoH: number,
  photoAspect: number,
  crop: ShootSettings["crop"],
): Crop {
  let sw = videoW;
  let sh = videoH;
  if (crop === "halves") {
    const half = photoAspect / 2;
    if (videoW / videoH > half) sw = Math.round(videoH * half);
    else sh = Math.round(videoW / half);
  }
  const scale = Math.min(
    1,
    MAX_LONG_SIDE / Math.max(videoW, videoH),
    MAX_SHORT_SIDE / Math.min(videoW, videoH),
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
 * Takes your photo from your own camera's video (full resolution, not your partner's compressed copy), mirrored
 * exactly as you see yourself, as a JPEG. It stays in this tab: nothing is uploaded.
 */
export async function capturePhoto(
  video: HTMLVideoElement,
  photoAspect: number,
  crop: ShootSettings["crop"],
  createCanvas: () => CanvasLike = () => document.createElement("canvas"),
): Promise<Blob | null> {
  if (!video.videoWidth || !video.videoHeight) return null;
  const c = cropFor(video.videoWidth, video.videoHeight, photoAspect, crop);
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
