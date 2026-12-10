import { LAYOUTS, type LayoutId } from "./booth";
import { CardDateSchema, type Frame } from "./frames";
import { colourOf, gradientText, type ColourId } from "./colours";

export { FRAMES, FrameSchema, CardDateSchema, type Frame } from "./frames";

/**
 * Style (#19): the card's frame, the same card on screen and in the download, and its date (the host's).
 */

export const FRAME_NAMES: Record<Frame, string> = {
  black: "Black",
  white: "White",
  cream: "Cream",
  pink: "Pink",
  blue: "Blue",
  mint: "Mint",
  slate: "Slate",
  gradient: "Gradient",
};

/** The plain styles: the frame's colour, and a text colour that reads on it (#19 P2). */
const PLAIN: Record<Exclude<Frame, "gradient">, { fill: string; text: string }> = {
  black: { fill: "#1b1c1f", text: "#ffffff" },
  white: { fill: "#ffffff", text: "#1f1b24" },
  cream: { fill: "#f3e6d3", text: "#5c4a32" },
  pink: { fill: "#fbd3e1", text: "#8a2c4f" },
  blue: { fill: "#d4e3fb", text: "#2a4f8a" },
  mint: { fill: "#d6efe2", text: "#2f5e45" },
  slate: { fill: "#5b5e63", text: "#ffffff" },
};

/** Each of you, in your own colour (#20 P13; null: not chosen yet, so the seat's starting one). */
export type CoupleColours = { host: ColourId | null; guest: ColourId | null };
const STARTING_COLOURS: CoupleColours = { host: null, guest: null };

/**
 * A frame's fill (one colour, or top to bottom) and its text colour (#19 P2). Gradient is the couple's own colours
 * (#20 P15), the host's at the top, with whichever text reads better against both (P17).
 */
export function frameLook(
  frame: Frame,
  colours: CoupleColours = STARTING_COLOURS,
): { fill: string[]; text: string } {
  if (frame === "gradient") {
    const host = colourOf(colours.host, "host");
    const guest = colourOf(colours.guest, "guest");
    return { fill: [host.colour, guest.colour], text: gradientText(host.id, guest.id) };
  }
  const { fill, text } = PLAIN[frame];
  return { fill: [fill], text };
}

/**
 * How each card is drawn (#18 P5, #19 P7): its outside edge (`border`), the gaps between photos (`gap`), the band
 * at the bottom for Magnolia and the date (`band`) and its text (`text`), as fractions of the card's width. Grid's
 * gaps are half its edge (#32 P31); the others' are the same as their edge.
 */
export const CARD_FRAME: Record<
  LayoutId,
  { border: number; gap: number; band: number; text: number }
> = {
  "4-cut": { border: 0.035, gap: 0.035, band: 0.13, text: 0.065 },
  "2-cut": { border: 0.035, gap: 0.035, band: 0.1, text: 0.045 },
  grid: { border: 0.025, gap: 0.0125, band: 0.06, text: 0.028 },
  polaroid: { border: 0.04, gap: 0.04, band: 0.1, text: 0.04 },
};
/** The date's text, as a share of Magnolia's. */
export const DATE_TEXT = 0.72;

/**
 * The downloaded card's width; its height follows from the card's own proportions (#19 P7). Each is the smallest
 * width where a photo's space comes out at exactly 1920 × 1080, so a 960 × 1080 half lands on it dot for dot
 * (#27 P4; the math is in docs/specs/27-sharper-photos.md).
 */
const CARD_WIDTH: Record<LayoutId, number> = {
  "4-cut": 2064,
  grid: 4095,
  "2-cut": 2064,
  polaroid: 2086,
};

export interface CardPlan {
  width: number;
  height: number;
  border: number;
  /** Between photos. */
  gap: number;
  /** Each slot, in order (left to right, then down). */
  photos: Array<{ x: number; y: number; w: number; h: number }>;
  band: { y: number; h: number };
  /** Magnolia's text size, and the date's. */
  text: number;
  dateText: number;
}

/** Where everything goes on the downloaded card, in pixels (#19 P7): exactly the card on screen. */
export function cardPlan(layoutId: LayoutId): CardPlan {
  const layout = LAYOUTS.find((l) => l.id === layoutId)!;
  const look = CARD_FRAME[layoutId];
  const width = CARD_WIDTH[layoutId];
  const across = layout.orientation === "sideways" ? 2 : 1;
  const down = layout.shots / across;
  // The frame and the band are rounded down to whole dots, never up (#27 P4); the photos are never rounded.
  const border = Math.floor(look.border * width);
  const gap = Math.floor(look.gap * width);
  const w = (width - 2 * border - (across - 1) * gap) / across;
  const h = Math.round(w / layout.photoAspect);
  const photos = Array.from({ length: layout.shots }, (_, i) => ({
    x: border + (i % across) * (w + gap),
    y: border + Math.floor(i / across) * (h + gap),
    w,
    h,
  }));
  const bandY = border + down * h + (down - 1) * gap;
  const band = { y: bandY, h: Math.floor(look.band * width) };
  const text = look.text * width;
  return {
    width,
    height: bandY + band.h,
    border,
    gap,
    photos,
    band,
    text,
    dateText: text * DATE_TEXT,
  };
}

export const CARD_PIXELS = Object.fromEntries(
  LAYOUTS.map((l) => {
    const { width, height } = cardPlan(l.id);
    return [l.id, { width, height }];
  }),
) as Record<LayoutId, { width: number; height: number }>;

const DAY_MS = 86_400_000;

/** Whether `date` is a real date that is today somewhere on Earth: the UTC day before, of, or after `now`. */
export function plausibleCardDate(date: string, now: number): boolean {
  if (!CardDateSchema.safeParse(date).success) return false;
  const at = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== date) return false;
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return Math.abs(at - today) <= DAY_MS;
}

/** Your own date (local time), as YYYY-MM-DD. */
export function localCardDate(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 6, 2026": as written on the card, the same in every time zone. */
export function formatCardDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${MONTHS[m! - 1]} ${d}, ${y}`;
}

/** magnolia-<layout>-<date>.jpg (#19 P6). */
export function cardFileName(layout: LayoutId, date: string): string {
  return `magnolia-${layout}-${date}.jpg`;
}
