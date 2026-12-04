import { z } from "zod";

/**
 * The photobooth's shared choices: the strip layout and who's on the left. Group decisions: either person can
 * change them, both see it live, and the room keeps the order (its answer is what both screens show).
 */
export const LAYOUTS = [
  { id: "strip-4", name: "Classic strip", shots: 4 },
  { id: "grid-2x2", name: "Grid", shots: 4 },
  { id: "strip-3", name: "Short strip", shots: 3 },
  { id: "strip-2", name: "2-cut", shots: 2 },
  { id: "single", name: "Single photo", shots: 1 },
] as const;

export type LayoutId = (typeof LAYOUTS)[number]["id"];
export const LayoutIdSchema = z.enum(LAYOUTS.map((l) => l.id) as [LayoutId, ...LayoutId[]]);

export const BoothStateSchema = z.object({
  layout: LayoutIdSchema,
  /** Who's on the left on BOTH screens (Swap sides flips it). */
  left: z.enum(["host", "guest"]),
});
export type BoothState = z.infer<typeof BoothStateSchema>;

export const DEFAULT_BOOTH: BoothState = { layout: "strip-4", left: "host" };

export function layoutName(id: LayoutId): string {
  return LAYOUTS.find((l) => l.id === id)!.name;
}
