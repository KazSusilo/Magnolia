import { z } from "zod";
import { CardDateSchema, FrameSchema } from "./frames";
import { ColourIdSchema } from "./colours";
import { ColourMatchStateSchema } from "./colourMatch";
import { DialedInStateSchema } from "./dialedIn";
import { StackedStateSchema } from "./stacked";
import { DoodleStateSchema } from "./doodle";
import { SuitStateSchema } from "./suitYourself";
import { ActivityIdSchema, RollTabSchema, TimeOffsetSchema } from "./lobby";
import { MAX_NAME_LENGTH } from "./names";

/**
 * The photobooth's shared state: the layout, who's on the left, which step you're on and who's ready. Group
 * decisions: either person can change them, both see it live, and the room keeps the order (its answer is what
 * both screens show).
 *
 * Two print sizes, like a real photobooth: a **strip** is 2×6 in (printed as two identical strips side by side on
 * a 4×6 sheet); a **card** is a full 4×6 in, so its photos are bigger.
 */
export const LAYOUTS = [
  // Every photo is one camera's shape (16:9), always in Halves: each of you is an almost-square 8:9 half (#17).
  // `line`: the short line under the name on the Layout step. `cardAspect`: the print's shape (width ÷ height),
  // made to fit its 16:9 photos with a little room for the date.
  {
    id: "4-cut",
    name: "4 cut",
    line: "Classic",
    shots: 4,
    format: "strip",
    orientation: "upright",
    photoAspect: 16 / 9,
    cardAspect: 2 / 5,
  },
  // Sideways (6×4 in), so each photo is wide enough for two people side by side.
  {
    id: "grid",
    name: "Grid",
    line: "2×2",
    shots: 4,
    format: "card",
    orientation: "sideways",
    photoAspect: 16 / 9,
    cardAspect: 6 / 4,
  },
  {
    id: "2-cut",
    name: "2 cut",
    line: "Two shots",
    shots: 2,
    format: "card",
    orientation: "upright",
    photoAspect: 16 / 9,
    cardAspect: 4 / 5,
  },
  // A wide Polaroid: one photo over a thick bottom border.
  {
    id: "polaroid",
    name: "Polaroid",
    line: "Instant photo",
    shots: 1,
    format: "card",
    orientation: "polaroid",
    photoAspect: 16 / 9,
    cardAspect: 4 / 3,
  },
] as const;

export type LayoutId = (typeof LAYOUTS)[number]["id"];
export type LayoutFormat = (typeof LAYOUTS)[number]["format"];
export const LayoutIdSchema = z.enum(LAYOUTS.map((l) => l.id) as [LayoutId, ...LayoutId[]]);

/** The steps of the photobooth, in order. */
export const STEPS = ["layout", "shoot", "pick", "style", "done"] as const;
/** Where the room is: the lobby (#20), a step of the Photobooth, or Colour Match (#55: one step, its own screens). */
export type Step =
  | "lobby"
  | (typeof STEPS)[number]
  | "colour-match"
  | "suit-yourself"
  | "dialed-in"
  | "stacked"
  | "draw";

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
/** The most photos a shoot takes (4-cut and Grid: 6), and the most slots a card has (4). */
export const MAX_PHOTOS = Math.max(...LAYOUTS.map((l) => l.shots)) + EXTRA_PHOTOS;
export const MAX_SLOTS = Math.max(...LAYOUTS.map((l) => l.shots));
/** A photo on the card: its index in the shoot (0 = the first). */
export const PhotoIndexSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_PHOTOS - 1);
/** The card (#18 Pick): the photo in each slot, or null (empty). */
export const CardSchema = z.array(PhotoIndexSchema.nullable()).max(MAX_SLOTS);

/** The Get ready settings (either person changes them; locked once the shoot starts). */
export const ShootSettingsSchema = z.object({
  /**
   * With 1 by 1, the time from both pressing Take photo to the photo; automatic, the time between photos.
   */
  timer: z.union([z.literal(3), z.literal(5), z.literal(10)]),
  /** On (the default): manual, you both press Take photo for each. Off: automatic. */
  oneByOne: z.boolean(),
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
  screen: "get-ready",
  photos: [],
  run: null,
  stopped: null,
};

/** One thing per seat (#20): the host's and the guest's. */
const perSeat = <T extends z.ZodTypeAny>(t: T) => z.object({ host: t, guest: t });

export const BoothStateSchema = z.object({
  /** The activity chosen in the lobby (#20 P2): the Photobooth, the only one so far. */
  activity: ActivityIdSchema.default("photobooth"),
  /** Each person's own pick in the lobby (#30 P15); it starts when both match and both are Ready. */
  picks: perSeat(ActivityIdSchema).default({ host: "photobooth", guest: "photobooth" }),
  /** Each person's local time as a UTC offset in minutes (#30 P11); null: not shown. */
  times: perSeat(TimeOffsetSchema.nullable()).default({ host: null, guest: null }),
  /**
   * Random's last roll (#30 P17): where it lands and when it started (both screens play it). #67 P4: and the tab it
   * was pressed in, so both screens go to it (an older saved roll: All).
   */
  roll: z
    .object({ activity: ActivityIdSchema, at: z.number(), tab: RollTabSchema.default("all") })
    .nullable()
    .default(null),
  /** Each person's colour (#20 P13): null until they first arrive. */
  colours: perSeat(ColourIdSchema.nullable()).default({ host: null, guest: null }),
  /** Each person's name as the room keeps it (#20 P10: a reconnect in an activity keeps it); null until they arrive. */
  names: perSeat(z.string().max(MAX_NAME_LENGTH).nullable()).default({ host: null, guest: null }),
  layout: LayoutIdSchema,
  /** Who's on the left on BOTH screens (Swap sides flips it). */
  left: z.enum(["host", "guest"]),
  step: z.enum([
    "lobby",
    ...STEPS,
    "colour-match",
    "suit-yourself",
    "dialed-in",
    "stacked",
    "draw",
  ]),
  /** Who has pressed Ready on this step (both: you move on together). */
  ready: z.object({ host: z.boolean(), guest: z.boolean() }),
  /**
   * You both selected, but different ones (#32 P12): both Selects were cleared; "You both need to pick the same
   * one" shows until either of you picks or selects again.
   */
  clash: z.boolean().default(false),
  shoot: ShootStateSchema,
  /** The card on Pick (#18): one entry per slot (empty until the shoot is done). */
  pick: CardSchema.default([]),
  /** Who put each slot's photo there (#30 P35), slot by slot; null: empty. */
  pickBy: z
    .array(z.enum(["host", "guest"]).nullable())
    .max(MAX_SLOTS)
    .default([]),
  /** Each person's own pick on Layout and on Style (#30 P33, P38); the card's changes once they're the same. */
  layouts: perSeat(LayoutIdSchema).default({ host: "4-cut", guest: "4-cut" }),
  frames: perSeat(FrameSchema).default({ host: "white", guest: "white" }),
  /** The card's frame on Style (#19 P2). */
  frame: FrameSchema.default("white"),
  /** The card's date: the host's, YYYY-MM-DD (#19 P9); null until the host's browser has said. */
  date: CardDateSchema.nullable().default(null),
  /**
   * On the Done screen (#25 P2): what the Readys are for, Go again or Back to lobby (one choice clears the other);
   * null until someone chooses.
   */
  choice: z.enum(["again", "lobby"]).nullable().default(null),
  /**
   * Someone new took this seat during this round (#25 P9): this round's photos aren't theirs, so the browser in
   * the other seat doesn't send them any. Cleared by a new round.
   */
  newPerson: perSeat(z.boolean()).default({ host: false, guest: false }),
  /** Colour Match (#55): the settings, the round, the scores; null unless you're in it (kept small). */
  colourMatch: ColourMatchStateSchema.nullable().default(null),
  /** Suit Yourself (#59): the game (its deck kept by the room); null unless you're in it. */
  suitYourself: SuitStateSchema.nullable().default(null),
  /** Dialed In (#63): the settings, the round, the scores; null unless you're in it. */
  dialedIn: DialedInStateSchema.nullable().default(null),
  /** Stacked (#68): the settings, the round, the totals; null unless you're in it. */
  stacked: StackedStateSchema.nullable().default(null),
  /** Doodle (#80): its page number and screen (the drawing itself never reaches the room); null unless you're in it. */
  doodle: DoodleStateSchema.nullable().default(null),
});
export type BoothState = z.infer<typeof BoothStateSchema>;

export const DEFAULT_BOOTH: BoothState = {
  activity: "photobooth",
  picks: { host: "photobooth", guest: "photobooth" },
  times: { host: null, guest: null },
  roll: null,
  colours: { host: null, guest: null },
  names: { host: null, guest: null },
  layout: "4-cut",
  left: "host",
  // #20 P1: a new room starts in the lobby.
  step: "lobby",
  ready: { host: false, guest: false },
  clash: false,
  shoot: DEFAULT_SHOOT,
  pick: [],
  pickBy: [],
  layouts: { host: "4-cut", guest: "4-cut" },
  frames: { host: "white", guest: "white" },
  frame: "white",
  date: null,
  choice: null,
  newPerson: { host: false, guest: false },
  colourMatch: null,
  suitYourself: null,
  dialedIn: null,
  stacked: null,
  doodle: null,
};

export function layoutName(id: LayoutId): string {
  return LAYOUTS.find((l) => l.id === id)!.name;
}
