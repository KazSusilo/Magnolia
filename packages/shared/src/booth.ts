import { z } from "zod";

/**
 * The photobooth's shared state: the layout, who's on the left, which step you're on and who's ready. Group
 * decisions: either person can change them, both see it live, and the room keeps the order (its answer is what
 * both screens show).
 *
 * Two print sizes, like a real photobooth: a **strip** is 2×6 in (printed as two identical strips side by side on
 * a 4×6 sheet); a **card** is a full 4×6 in, so its photos are bigger.
 */
export const LAYOUTS = [
  { id: "4-cut", name: "4-cut", shots: 4, format: "strip" },
  { id: "3-cut", name: "3-cut", shots: 3, format: "strip" },
  { id: "2-cut", name: "2-cut", shots: 2, format: "card" },
  { id: "grid", name: "Grid", shots: 4, format: "card" },
  { id: "polaroid", name: "Polaroid", shots: 1, format: "card" },
] as const;

export type LayoutId = (typeof LAYOUTS)[number]["id"];
export type LayoutFormat = (typeof LAYOUTS)[number]["format"];
export const LayoutIdSchema = z.enum(LAYOUTS.map((l) => l.id) as [LayoutId, ...LayoutId[]]);

/** The steps of the photobooth, in order. */
export const STEPS = ["layout", "shoot", "pick", "frame", "done"] as const;
export type Step = (typeof STEPS)[number];

export const BoothStateSchema = z.object({
  layout: LayoutIdSchema,
  /** Who's on the left on BOTH screens (Swap sides flips it). */
  left: z.enum(["host", "guest"]),
  step: z.enum(STEPS),
  /** Who has pressed Ready on this step (both: you move on together). */
  ready: z.object({ host: z.boolean(), guest: z.boolean() }),
});
export type BoothState = z.infer<typeof BoothStateSchema>;

export const DEFAULT_BOOTH: BoothState = {
  layout: "4-cut",
  left: "host",
  step: "layout",
  ready: { host: false, guest: false },
};

export function layoutName(id: LayoutId): string {
  return LAYOUTS.find((l) => l.id === id)!.name;
}
