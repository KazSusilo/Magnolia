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
  // Part 3 adds "done" (the last look).
  screen: z.enum(["draw"]),
});
export type DoodleState = z.infer<typeof DoodleStateSchema>;

// --- Actions: what goes in the numbered list (P7) ---

const ToolSchema = z.enum(["brush", "eraser"]);
const SizeSchema = z.number().int().min(SIZE_MIN).max(SIZE_MAX);

export const DoodleActionSchema = z.discriminatedUnion("k", [
  /** A finished stroke: the brush or the eraser, its colour and width (page px), its points. */
  z.object({
    k: z.literal("stroke"),
    tool: ToolSchema,
    colour: HexColourSchema,
    size: SizeSchema,
    pts: PointsSchema,
  }),
  /** Takes back the sender's own actions, by number (several: one multi-step action, part 2). */
  z.object({ k: z.literal("undo"), targets: z.array(PositiveInt).min(1).max(8) }),
  /** Clear the page and change the paper: both need agreeing (part 3); refused from a partner until then. */
  z.object({ k: z.literal("clear") }),
  z.object({ k: z.literal("paper"), paper: PaperSchema }),
  // Part 2 adds fill, cut and pic.
]);
export type DoodleAction = z.infer<typeof DoodleActionSchema>;

// --- The channel's messages (P6, P7, P10) ---

const RoleSchema = z.enum(["host", "guest"]);
/** Every message names its page: anything for another page number is ignored (P1). */
const p = PositiveInt;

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

export function encodeDoodleMessage(m: DoodleMessage): string {
  return JSON.stringify(m);
}
