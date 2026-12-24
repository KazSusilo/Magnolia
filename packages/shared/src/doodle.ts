import { z } from "zod";
import { LIMITS } from "./limits";

/**
 * Doodle (#80): one shared page you both draw on. The drawing goes straight between your two browsers over a data
 * channel (never through the room), so everything here is checked on arrival like the room's messages: anything
 * else is ignored (and counted toward the cut-off, P12). The room only knows the page number and the screen.
 */

// --- The page (P3) ---

/** The page's own pixels (the saved picture's size, whatever the screen). */
export const DOODLE_W = 1600;
export const DOODLE_H = 1200;
/** Points are whole 1/32s of a page pixel: x in 0..51200, y in 0..38400 (so they fit in 16 bits). */
export const POINT_SCALE = 32;
const UNITS_X = DOODLE_W * POINT_SCALE;
const UNITS_Y = DOODLE_H * POINT_SCALE;

// --- Brush, colours and paper (P4, P23: carried over from the mockup's paint.ts) ---

/** The eight colour boxes (the colour wheel does the rest). */
export const BRUSH_PRESETS = [
  ["#2a2340", "Ink"],
  ["#ffffff", "White"],
  ["#ef4444", "Red"],
  ["#f97316", "Orange"],
  ["#ffd43b", "Yellow"],
  ["#16a34a", "Green"],
  ["#2f62d6", "Blue"],
  ["#e8579c", "Pink"],
] as const;
export const INK = "#2a2340";
export const WHITE = "#ffffff";

/** The three brush sizes, in the page's own pixels (the slider goes 1 to 80). */
export const BRUSH_SIZES = [
  [6, "Thin"],
  [18, "Medium"],
  [48, "Thick"],
] as const;
export const SIZE_MIN = 1;
export const SIZE_MAX = 80;

/** Paper: a colour (White or Night) and a pattern (Blank, Grid or Lined). */
export const TONES = {
  white: {
    name: "White",
    colour: "#ffffff",
    line: "rgb(124 92 255 / 0.18)",
    margin: "rgb(232 87 156 / 0.35)",
  },
  night: {
    name: "Night",
    colour: "#211c38",
    line: "rgb(255 255 255 / 0.17)",
    margin: "rgb(244 143 190 / 0.45)",
  },
} as const;
export const PATTERNS = { blank: "Blank", grid: "Grid", lined: "Lined" } as const;
export type Tone = keyof typeof TONES;
export type Pattern = keyof typeof PATTERNS;
export const PaperSchema = z.object({
  tone: z.enum(["white", "night"]),
  pattern: z.enum(["blank", "grid", "lined"]),
});
export type Paper = { tone: Tone; pattern: Pattern };
/** Every page starts White (P1). */
export const WHITE_PAPER: Paper = { tone: "white", pattern: "blank" };
/** "White", "White, grid", "Night, lined"… (the words in P21's requests). */
export const paperName = (p: Paper) =>
  p.pattern === "blank"
    ? TONES[p.tone].name
    : `${TONES[p.tone].name}, ${PATTERNS[p.pattern].toLowerCase()}`;
export const samePaper = (a: Paper, b: Paper) => a.tone === b.tone && a.pattern === b.pattern;

/** A colour: # and 6 hex digits, nothing else (P4, P7). */
export const HexColourSchema = z.string().regex(/^#[0-9a-f]{6}$/i);

// --- Points (P3) ---

/** A point in page units: 0 to 1 across and down. */
export type Pt = [number, number];

const unit = (v: number, steps: number) =>
  Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * steps) : 0;

/**
 * A point rounded to 1/32 of a page pixel, held to the page's edges. Your own stroke is drawn from these, the same
 * points your partner gets, so both screens draw the same line.
 */
export function roundDoodlePoint([x, y]: Pt): Pt {
  return [unit(x, UNITS_X) / UNITS_X, unit(y, UNITS_Y) / UNITS_Y];
}

/** Points as little-endian uint16 pairs (x, y in 1/32 px), in base64: 4 bytes a point. */
export function encodePoints(pts: Pt[]): string {
  let bytes = "";
  for (const [x, y] of pts) {
    const ux = unit(x, UNITS_X);
    const uy = unit(y, UNITS_Y);
    bytes += String.fromCharCode(ux & 0xff, ux >> 8, uy & 0xff, uy >> 8);
  }
  return btoa(bytes);
}

/** Strict base64: whole groups of 4, padding only at the end. */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
/** The longest encoded stroke: 5,000 points × 4 bytes, in base64. */
const MAX_POINTS_CHARS = Math.ceil((LIMITS.doodleMaxStrokePoints * 4) / 3) * 4;

/**
 * Reads points back, or null when they're malformed: not base64, not whole points, none, more than 5,000, or a
 * point outside the page.
 */
export function decodePoints(s: string): Pt[] | null {
  if (s.length === 0 || s.length > MAX_POINTS_CHARS || !BASE64.test(s)) return null;
  const bytes = atob(s);
  if (bytes.length % 4 !== 0) return null;
  const pts: Pt[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    const ux = bytes.charCodeAt(i) | (bytes.charCodeAt(i + 1) << 8);
    const uy = bytes.charCodeAt(i + 2) | (bytes.charCodeAt(i + 3) << 8);
    if (ux > UNITS_X || uy > UNITS_Y) return null;
    pts.push([ux / UNITS_X, uy / UNITS_Y]);
  }
  // (At most 5,000: the length cap above allows 20,001 bytes at most, and a 5,001st point needs 20,004.)
  return pts;
}

/** Encoded points that decode: 1 to 5,000 of them, all on the page. */
const PointsSchema = z
  .string()
  .max(MAX_POINTS_CHARS)
  .refine((s) => decodePoints(s) !== null);

// --- The booth (what the room keeps) ---

const MAX_INT = 2 ** 31 - 1;
/** A page number, a sequence number, an author's id: whole numbers 1..2^31-1. */
const PositiveInt = z.number().int().min(1).max(MAX_INT);

/** Doodle in the room (P1): its page number (new each time you come in from the lobby) and the screen. */
export const DoodleStateSchema = z.object({
  page: PositiveInt,
  /** The page, or the last look (#83, P24). The page number stays the same across both. */
  screen: z.enum(["draw", "done"]),
});
export type DoodleState = z.infer<typeof DoodleStateSchema>;

// --- Actions: what goes in the numbered list (P7) ---

const ToolSchema = z.enum(["brush", "eraser"]);
const RoleSchema = z.enum(["host", "guest"]);
/**
 * #83: the request a numbered clear or paper settles: who asked (`by`) and the asker's own id for it. The guest's
 * browser takes one only if it agreed to that request (P21); without it, a partner's clear or paper is refused.
 */
export const RequestRefSchema = z.object({ by: RoleSchema, id: PositiveInt });
export type RequestRef = z.infer<typeof RequestRefSchema>;
const SizeSchema = z.number().int().min(SIZE_MIN).max(SIZE_MAX);

// --- Part 2 (#82): the pixel actions. Their heavy part (an area, a picture) travels as bytes straight after the
// message (`area` and `img` say how many); in memory it's the action's `bin` (the area's bytes, then the picture's). ---

/** A turn, in millionths of a radian: 0 up to (not including) a whole turn. */
export const ROT_SCALE = 1_000_000;
export const ROT_MAX = Math.round(2 * Math.PI * ROT_SCALE);
/** A box of whole page pixels, on the page. */
export const PixelBoxSchema = z
  .object({
    x: z
      .number()
      .int()
      .min(0)
      .max(DOODLE_W - 1),
    y: z
      .number()
      .int()
      .min(0)
      .max(DOODLE_H - 1),
    w: z.number().int().min(1).max(DOODLE_W),
    h: z.number().int().min(1).max(DOODLE_H),
  })
  .refine((b) => b.x + b.w <= DOODLE_W && b.y + b.h <= DOODLE_H);
/** How many bytes of area follow (the smallest area is 2 bytes), at most 240 KiB. */
const AreaLenSchema = z.number().int().min(2).max(LIMITS.doodleAreaBytes);
/** How many bytes of picture follow, at most 2 MiB. */
const ImgLenSchema = z.number().int().min(1).max(LIMITS.doodlePictureBytes);
/** (In memory only: JSON never makes one, so a message carrying `bin` is refused.) */
const BinSchema = z.custom<Uint8Array>((v) => v instanceof Uint8Array).optional();
/**
 * Where a picture goes: its middle (x, y) and its width and height, in 1/32 page px (its middle may be off the page,
 * up to a page beyond; at most 4 pages wide or tall), and its turn.
 */
const PlaceShape = {
  x: z
    .number()
    .int()
    .min(-UNITS_X)
    .max(2 * UNITS_X),
  y: z
    .number()
    .int()
    .min(-UNITS_Y)
    .max(2 * UNITS_Y),
  w: z
    .number()
    .int()
    .min(1)
    .max(4 * UNITS_X),
  h: z
    .number()
    .int()
    .min(1)
    .max(4 * UNITS_Y),
  rot: z
    .number()
    .int()
    .min(0)
    .max(ROT_MAX - 1),
};
/** A cut or a move takes a box or an area: exactly one. */
const oneOf = (a: { box?: unknown; area?: unknown }) =>
  (a.box === undefined) !== (a.area === undefined);

/** A stroke is clipped to a box or an area, or neither: never both. */
const atMostOne = (a: { clip?: unknown; area?: unknown }) =>
  a.clip === undefined || a.area === undefined;

export const DoodleActionSchema = z.discriminatedUnion("k", [
  /**
   * A finished stroke: the brush or the eraser, its colour and width (page px), its points. #82: with a selection,
   * clipped to it: `clip`, a box of whole page pixels (nothing follows), or `area`, a wand's pixels as an area (its
   * bytes follow, as a fill's). At most one of them.
   */
  z
    .object({
      k: z.literal("stroke"),
      tool: ToolSchema,
      colour: HexColourSchema,
      size: SizeSchema,
      pts: PointsSchema,
      clip: PixelBoxSchema.optional(),
      area: AreaLenSchema.optional(),
      bin: BinSchema,
    })
    .refine(atMostOne),
  /** Takes back the sender's own actions, by number (several: one multi-step action, part 2). */
  z.object({ k: z.literal("undo"), targets: z.array(PositiveInt).min(1).max(8) }),
  /**
   * Clear the page and change the paper: both need agreeing (#83 P21). The host numbers one when a request is agreed,
   * naming the request it settles (`req`); a partner's without one is refused.
   */
  z.object({ k: z.literal("clear"), req: RequestRefSchema.optional() }),
  z.object({ k: z.literal("paper"), paper: PaperSchema, req: RequestRefSchema.optional() }),
  /** The paint bucket (P15): its colour, under the lines (an empty pixel) or over, and its area's byte count. */
  z.object({
    k: z.literal("fill"),
    colour: HexColourSchema,
    under: z.boolean(),
    area: AreaLenSchema,
    bin: BinSchema,
  }),
  /** Delete on a selection (P18): what was in a box, or a magic-wand area, is rubbed out. */
  z
    .object({
      k: z.literal("cut"),
      box: PixelBoxSchema.optional(),
      area: AreaLenSchema.optional(),
      bin: BinSchema,
    })
    .refine(oneOf),
  /** A picture placed (P19): a re-saved PNG or JPEG of `img` bytes, and where it goes. */
  z.object({ k: z.literal("pic"), img: ImgLenSchema, ...PlaceShape, bin: BinSchema }),
  /**
   * A selection lifted and placed (P18: one action, one undo): what it took (a box or an area) is cut, and the lifted
   * pixels (a PNG of the box, `img` bytes) go where it was put. Without `img` (over 2 MiB), each screen lifts the
   * same pixels from its own page at this point in the order (D10).
   */
  z
    .object({
      k: z.literal("move"),
      box: PixelBoxSchema.optional(),
      area: AreaLenSchema.optional(),
      img: ImgLenSchema.optional(),
      ...PlaceShape,
      bin: BinSchema,
    })
    .refine(oneOf),
]);
export type DoodleAction = z.infer<typeof DoodleActionSchema>;
export type HeavyAction = Extract<DoodleAction, { k: "fill" | "cut" | "pic" | "move" }>;

/** How many bytes follow the action's message (its area's, then its picture's): 0 for the rest. */
export function heavyLength(a: DoodleAction): number {
  switch (a.k) {
    case "stroke":
      return a.area ?? 0;
    case "fill":
      return a.area;
    case "cut":
      return a.area ?? 0;
    case "pic":
      return a.img;
    case "move":
      return (a.area ?? 0) + (a.img ?? 0);
    default:
      return 0;
  }
}

// --- The channel's messages (P6, P7, P10) ---

/** Every message names its page: anything for another page number is ignored (P1). */
const p = PositiveInt;

/** #83: what a request asks for: to clear the page, or one paper (its colour and pattern together). */
export const WantedSchema = z.discriminatedUnion("k", [
  z.object({ k: z.literal("clear") }),
  z.object({ k: z.literal("paper"), paper: PaperSchema }),
]);
export type Wanted = z.infer<typeof WantedSchema>;
export type RequestKind = Wanted["k"];

const MainMessageSchema = z.discriminatedUnion("t", [
  /** The first message each way when the channel opens: the highest number I have, and whether I've caught up. */
  z.object({
    t: z.literal("hello"),
    p,
    have: z.number().int().min(0).max(MAX_INT),
    caught: z.boolean(),
  }),
  /** A stroke still being drawn: the next batch of its points, `from` = the index of this batch's first point. */
  z.object({
    t: z.literal("live"),
    p,
    id: PositiveInt,
    tool: ToolSchema,
    colour: HexColourSchema,
    size: SizeSchema,
    pts: PointsSchema,
    /** #82: the stroke's selection, as a box (a wand's: the box round its pixels), to preview it clipped. */
    clip: PixelBoxSchema.optional(),
    from: z
      .number()
      .int()
      .min(0)
      .max(LIMITS.doodleMaxStrokePoints - 1),
  }),
  /** A live stroke given up (a second finger came down: a pinch). */
  z.object({ t: z.literal("drop"), p, id: PositiveInt }),
  /** A finished action: the guest's without a number (the host gives it one); the host's with its number. */
  z.object({
    t: z.literal("act"),
    p,
    id: PositiveInt,
    by: RoleSchema,
    seq: PositiveInt.optional(),
    a: DoodleActionSchema,
  }),
  /** From the host: your action `id` got number `seq`. */
  z.object({ t: z.literal("num"), p, id: PositiveInt, seq: PositiveInt }),
  /**
   * #83 P21: "I'd like to clear the page / change the paper to …", with the asker's own request id (a number that only
   * grows, starting at a random one). A newer ask of the same kind replaces the waiting one.
   */
  z.object({ t: z.literal("ask"), p, id: PositiveInt, what: WantedSchema }),
  /** An answer to the partner's waiting request, by its id (the guest's: the host numbers what it agrees to). */
  z.object({ t: z.literal("agree"), p, id: PositiveInt }),
  /** Not now: the partner's waiting request, declined. */
  z.object({ t: z.literal("no"), p, id: PositiveInt }),
  /** The asker takes their own waiting request back (Cancel, or picking the paper you already have). */
  z.object({ t: z.literal("cancel"), p, id: PositiveInt }),
  /** A whole page follows: exactly `size` bytes of PNG (binary), the drawing at number `seq`, on this paper. */
  z.object({
    t: z.literal("page"),
    p,
    seq: z.number().int().min(0).max(MAX_INT),
    size: z.number().int().min(1).max(LIMITS.doodleCatchUpBytes),
    paper: PaperSchema,
  }),
]);
/** Your partner's pointer over the page (x, y in 1/32 px), or that it left the page. */
const PointerSchema = z.union([
  z.object({
    t: z.literal("pt"),
    p,
    x: z.number().int().min(0).max(UNITS_X),
    y: z.number().int().min(0).max(UNITS_Y),
    colour: HexColourSchema,
    tool: ToolSchema,
  }),
  z.object({ t: z.literal("pt"), p, away: z.literal(true) }),
]);
export const DoodleMessageSchema = z.union([MainMessageSchema, PointerSchema]);
export type DoodleMessage = z.infer<typeof DoodleMessageSchema>;
export type DoodleHello = Extract<DoodleMessage, { t: "hello" }>;

/** Reads a text message from the channel: null for anything invalid, or longer than 32 KB. */
export function parseDoodleMessage(text: string): DoodleMessage | null {
  if (typeof text !== "string" || text.length > LIMITS.doodleMessageChars) return null;
  try {
    const result = DoodleMessageSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** The message as text: an action's bytes (`bin`) never go in it (they follow it, as binary). */
export function encodeDoodleMessage(m: DoodleMessage): string {
  return JSON.stringify(m, (k, v: unknown) => (k === "bin" ? undefined : v));
}
