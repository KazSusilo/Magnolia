import {
  cardPlan,
  formatCardDate,
  frameLook,
  type CoupleColours,
  type Frame,
  type LayoutId,
} from "@magnolia/shared";

/**
 * The downloaded card (#19 P6, P7): drawn in your browser from the full-quality photos, exactly the card on screen,
 * saved as a JPEG. Nothing is uploaded.
 */

/** Something that can be drawn, with its size (an opened photo). */
export type CardImage = CanvasImageSource & { width: number; height: number };

export interface CardRequest {
  layout: LayoutId;
  frame: Frame;
  /** The card's date (the host's), YYYY-MM-DD. */
  date: string;
  /** Each slot's photo, as its two halves, left then right (as on screen). */
  photos: Array<[Blob, Blob]>;
  /** The font the card's text uses on screen ("Magnolia"). */
  font: string;
  /** The date's font on screen (#30 P29: Gaegu); the logo's if not given. */
  dateFont?: string;
  /** Your two colours, for Gradient (#20 P15); the starting ones if not given. */
  colours?: CoupleColours;
}

const JPEG_QUALITY = 0.92;

/** Draws the card: the frame, each photo's halves in its slot (cut to fit from the middle), then the text. */
export function drawCard(
  ctx: CanvasRenderingContext2D,
  card: Omit<CardRequest, "photos"> & { photos: Array<[CardImage, CardImage]> },
) {
  const plan = cardPlan(card.layout);
  const look = frameLook(card.frame, card.colours);
  if (look.fill.length > 1) {
    const g = ctx.createLinearGradient(0, 0, 0, plan.height);
    look.fill.forEach((c, i) => g.addColorStop(i / (look.fill.length - 1), c));
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = look.fill[0]!;
  }
  ctx.fillRect(0, 0, plan.width, plan.height);

  ctx.imageSmoothingQuality = "high";
  plan.photos.forEach((slot, i) => {
    const halves = card.photos[i];
    if (!halves) return;
    const w = slot.w / 2;
    halves.forEach((img, side) => cover(ctx, img, slot.x + side * w, slot.y, w, slot.h));
  });

  const middle = plan.band.y + plan.band.h / 2;
  ctx.fillStyle = look.text;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `bold ${plan.text}px ${card.font}`;
  ctx.fillText("Magnolia", plan.border, middle);
  ctx.textAlign = "right";
  ctx.font = `${plan.dateText}px ${card.dateFont ?? card.font}`;
  ctx.fillText(formatCardDate(card.date), plan.width - plan.border, middle);
}

/** Draws `img` filling the box without stretching: the middle of it, cut to the box's shape. */
function cover(
  ctx: CanvasRenderingContext2D,
  img: CardImage,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

export interface CardDeps {
  createCanvas: () => HTMLCanvasElement;
  /** Opens a photo (null if it doesn't open). */
  loadImage: (photo: Blob) => Promise<CardImage | null>;
}

/** Makes the card's JPEG (null if a photo doesn't open or the browser can't draw it). */
export async function renderCard(card: CardRequest, deps: CardDeps): Promise<Blob | null> {
  const images = await Promise.all(card.photos.flat().map((p) => deps.loadImage(p)));
  // Each opened photo is released once drawn (or if another didn't open): phones have little memory for them.
  const release = () => images.forEach((i) => (i as { close?: () => void } | null)?.close?.());
  if (images.some((i) => !i)) {
    release();
    return null;
  }
  const pairs = card.photos.map(
    (_, i) => [images[2 * i]!, images[2 * i + 1]!] as [CardImage, CardImage],
  );
  const plan = cardPlan(card.layout);
  const canvas = deps.createCanvas();
  try {
    canvas.width = plan.width;
    canvas.height = plan.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    drawCard(ctx, { ...card, photos: pairs });
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
  } finally {
    release();
    // (And the canvas emptied, so its memory goes too.)
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** The browser's own: a canvas, and photos opened as images. */
export const browserCardDeps: CardDeps = {
  createCanvas: () => document.createElement("canvas"),
  loadImage: async (photo) => {
    try {
      return await createImageBitmap(photo);
    } catch {
      return null;
    }
  },
};

/** Makes the card in this browser, once the card's font has loaded (so the text is drawn in it). */
export async function makeCardInBrowser(card: CardRequest): Promise<Blob | null> {
  try {
    // (Both weights: Magnolia is bold, the date isn't.)
    await Promise.all([
      document.fonts?.load(`bold 40px ${card.font}`),
      document.fonts?.load(`40px ${card.font}`),
      document.fonts?.load(`40px ${card.dateFont ?? card.font}`),
    ]);
  } catch {
    // (drawn in the fallback font)
  }
  return renderCard(card, browserCardDeps);
}

/** Saves the file to your downloads (a link to it, clicked, then released). */
export function saveFileInBrowser(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // (Released a minute later: Safari on an iPhone asks first, and the link must still work when you answer.)
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
