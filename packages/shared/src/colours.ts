import { z } from "zod";

/**
 * Each person's colour (#20 P13): set in the lobby, shown on their tag, their camera's outline and glow, the
 * Gradient style and their cursor. `ink` is a darker shade for text, `tint` a pale one for the tag. In the user's
 * order (#36 P3: Yellow and Teal gone, Baby Blue and Lime in; Blue and Green a little deeper so they don't blur
 * into them).
 */
export const COLOURS = [
  { id: "blue", name: "Blue", colour: "#2f62d6", ink: "#1e4bb0", tint: "#e0e9fc" },
  { id: "pink", name: "Pink", colour: "#e8579c", ink: "#b3264f", tint: "#ffe3ee" },
  { id: "red", name: "Red", colour: "#ef4444", ink: "#b91c1c", tint: "#fee2e2" },
  { id: "green", name: "Green", colour: "#16a34a", ink: "#166534", tint: "#dcfce7" },
  { id: "violet", name: "Violet", colour: "#a78bfa", ink: "#6d28d9", tint: "#ede9fe" },
  { id: "baby-blue", name: "Baby Blue", colour: "#7cc4f5", ink: "#1d6aa0", tint: "#e3f3fd" },
  { id: "lime", name: "Lime", colour: "#a3e635", ink: "#4d7c0f", tint: "#f0fbd5" },
  { id: "orange", name: "Orange", colour: "#f97316", ink: "#c2410c", tint: "#ffedd5" },
] as const;

export type ColourId = (typeof COLOURS)[number]["id"];
export type Colour = (typeof COLOURS)[number];
export const ColourIdSchema = z.enum(COLOURS.map((c) => c.id) as [ColourId, ...ColourId[]]);

type Seat = "host" | "guest";
const STARTING: Record<Seat, ColourId> = { host: "pink", guest: "blue" };

/** The colour each seat starts with (P13): the host Pink, the guest Blue. */
export function startingColour(role: Seat): ColourId {
  return STARTING[role];
}

/** A colour's values; an unset colour (null) is the seat's starting one. */
export function colourOf(id: ColourId | null, role: Seat = "host"): Colour {
  const wanted = id ?? STARTING[role];
  return COLOURS.find((c) => c.id === wanted)!;
}

/**
 * Your colour when you arrive (P14): the one you'd have (remembered, or else your starting one), unless it's your
 * partner's; then the first free one in the list, starting from your starting colour.
 */
export function arrivalColour(
  role: Seat,
  wanted: ColourId | undefined | null,
  partner: ColourId | null,
): ColourId {
  const first = wanted ?? STARTING[role];
  if (first !== partner) return first;
  const start = COLOURS.findIndex((c) => c.id === STARTING[role]);
  for (let i = 0; i < COLOURS.length; i++) {
    const c = COLOURS[(start + i) % COLOURS.length]!.id;
    if (c !== partner) return c;
  }
  return first; // (unreachable: there are 8)
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio between two colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

const WHITE = "#ffffff";

/**
 * #57: a colour for big text on a white card (a score): the colour itself if it reads (3:1, the rule for large
 * text), else its darker shade.
 */
export function largeTextShade(c: { colour: string; ink: string }): string {
  return contrast(c.colour, WHITE) >= 3 ? c.colour : c.ink;
}

/**
 * Gradient's text (P17): white or the darker of the two inks, whichever reads better against both colours (the
 * one whose worse contrast is higher). Pink and blue keep white.
 */
export function gradientText(a: ColourId, b: ColourId): string {
  const [x, y] = [colourOf(a), colourOf(b)];
  const ink = luminance(x.ink) <= luminance(y.ink) ? x.ink : y.ink;
  const worst = (t: string) => Math.min(contrast(t, x.colour), contrast(t, y.colour));
  return worst(ink) > worst(WHITE) ? ink : WHITE;
}
