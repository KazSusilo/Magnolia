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
  // Most photos are one camera's shape (16:9): in Halves, each of you is an almost-square 8:9 half (the user).
  // `crop`: "choice" means Halves or Full on Get ready; "halves" means always Halves (#17 P3).
  {
    id: "4-cut",
    name: "4-cut",
    shots: 4,
    format: "strip",
    orientation: "upright",
    photoAspect: 16 / 9,
    crop: "halves",
  },
  {
    id: "3-cut",
    name: "3-cut",
    shots: 3,
    format: "strip",
    orientation: "upright",
    photoAspect: 16 / 9,
    crop: "halves",
  },
  {
    id: "2-cut",
    name: "2-cut",
    shots: 2,
    format: "card",
    orientation: "upright",
    photoAspect: 16 / 9,
    crop: "choice",
  },
  // Sideways (6×4 in), so each photo is wide enough for two people side by side.
  {
    id: "grid",
    name: "Grid W", // (wide)
    shots: 4,
    format: "card",
    orientation: "sideways",
    photoAspect: 16 / 9,
    crop: "choice",
  },
  // Upright (4×6 in), 2×2 square photos with room for the date; always Halves (#17, the user).
  {
    id: "grid-vertical",
    name: "Grid L", // (long)
    shots: 4,
    format: "card",
    orientation: "upright",
    photoAspect: 1,
    crop: "halves",
  },
  // A real Polaroid's shape: one square photo, a thick bottom border; always Halves (#17, the user).
  {
    id: "polaroid",
    name: "Polaroid",
    shots: 1,
    format: "card",
    orientation: "polaroid",
    photoAspect: 1,
    crop: "halves",
  },
] as const;

export type LayoutId = (typeof LAYOUTS)[number]["id"];
export type LayoutFormat = (typeof LAYOUTS)[number]["format"];
export const LayoutIdSchema = z.enum(LAYOUTS.map((l) => l.id) as [LayoutId, ...LayoutId[]]);

/** The steps of the photobooth, in order. */
export const STEPS = ["layout", "shoot", "pick", "style", "done"] as const;
export type Step = (typeof STEPS)[number];

/** Photos taken beyond the layout's, so the Pick step has a choice. */
export const EXTRA_PHOTOS = 2;
/** How many photos the shoot takes for a layout. */
export function photoCount(layout: LayoutId): number {
  return LAYOUTS.find((l) => l.id === layout)!.shots + EXTRA_PHOTOS;
}
/** The timer's choices (seconds), in the order a click cycles through them. */
export const TIMERS = [3, 5, 10] as const;
export type TimerSeconds = (typeof TIMERS)[number];
export function nextTimer(t: TimerSeconds): TimerSeconds {
  return TIMERS[(TIMERS.indexOf(t) + 1) % TIMERS.length]!;
}
const SideSchema = z.enum(["host", "guest"]);
const MAX_PHOTOS = Math.max(...LAYOUTS.map((l) => l.shots)) + EXTRA_PHOTOS;

/** The Get ready settings (either person changes them; locked once the shoot starts). */
export const ShootSettingsSchema = z.object({
  /**
   * With 1 by 1, the time from both pressing Take photo to the photo; automatic, the time between photos.
   */
  timer: z.union([z.literal(3), z.literal(5), z.literal(10)]),
  /** On (the default): manual, you both press Take photo for each. Off: automatic. */
  oneByOne: z.boolean(),
  crop: z.enum(["halves", "full"]),
});
export type ShootSettings = z.infer<typeof ShootSettingsSchema>;

/**
 * The shoot, refereed by the room. No timers anywhere: a run is a start time (the room's clock) and a count, and
 * which photos have been taken is worked out from the time whenever anyone asks (see ./shoot).
 */
export const ShootStateSchema = ShootSettingsSchema.extend({
  screen: z.enum(["get-ready", "shooting", "done"]),
  /** The photos that count so far: who was on the left in each. */
  photos: z.array(SideSchema).max(MAX_PHOTOS),
  run: z
    .object({
      startedAt: z.number().int().nonnegative(),
      count: z.number().int().min(1).max(MAX_PHOTOS),
      /** Who was on the left for this run's photos taken before a swap (recorded at the swap). */
      sides: z.array(SideSchema).max(MAX_PHOTOS),
    })
    .nullable(),
  /** Why the last run stopped early (shown: "Sam left, so the shoot stopped"); null once it starts again. */
  stopped: z
    .object({ by: SideSchema, reason: z.enum(["stop", "camera-off", "left", "connection"]) })
    .nullable(),
});
export type ShootState = z.infer<typeof ShootStateSchema>;
export type ShootRun = NonNullable<ShootState["run"]>;

export const DEFAULT_SHOOT: ShootState = {
  timer: 3,
  oneByOne: true,
  crop: "halves",
  screen: "get-ready",
  photos: [],
  run: null,
  stopped: null,
};

export const BoothStateSchema = z.object({
  layout: LayoutIdSchema,
  /** Who's on the left on BOTH screens (Swap sides flips it). */
  left: z.enum(["host", "guest"]),
  step: z.enum(STEPS),
  /** Who has pressed Ready on this step (both: you move on together). */
  ready: z.object({ host: z.boolean(), guest: z.boolean() }),
  shoot: ShootStateSchema,
});
export type BoothState = z.infer<typeof BoothStateSchema>;

export const DEFAULT_BOOTH: BoothState = {
  layout: "4-cut",
  left: "host",
  step: "layout",
  ready: { host: false, guest: false },
  shoot: DEFAULT_SHOOT,
};

/** Halves or Full is a choice on the 2-cut and the Grid; the rest are always Halves (Full would make you tiny). */
export function canChooseCrop(id: LayoutId): boolean {
  return LAYOUTS.find((l) => l.id === id)!.crop === "choice";
}

export function layoutName(id: LayoutId): string {
  return LAYOUTS.find((l) => l.id === id)!.name;
}
