import { z } from "zod";

/**
 * Style (#19): the styles, in the order they're offered (White is the default), and the card's date. Kept apart
 * from style.ts so the booth can use them.
 */
export const FRAMES = [
  "black",
  "white",
  "cream",
  "pink",
  "blue",
  "mint",
  "slate",
  "gradient",
] as const;
export type Frame = (typeof FRAMES)[number];
export const FrameSchema = z.enum(FRAMES);

/** A calendar date, YYYY-MM-DD (only digits and dashes: nothing else can reach the card). */
export const CardDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
