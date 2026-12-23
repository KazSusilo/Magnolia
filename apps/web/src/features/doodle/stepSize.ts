import { BRUSH_SIZES } from "@magnolia/shared";

/**
 * P14: [ and ] step through the three sizes (Thin 6, Medium 18, Thick 48) from any size the slider left: ] to the
 * first one bigger, [ to the last one smaller. Never the wrong way: with none further, the size stays as it is.
 */
export function stepSize(size: number, dir: 1 | -1): number {
  const sizes = BRUSH_SIZES.map(([s]) => s as number);
  const next = dir > 0 ? sizes.find((s) => s > size) : [...sizes].reverse().find((s) => s < size);
  return next ?? size;
}
