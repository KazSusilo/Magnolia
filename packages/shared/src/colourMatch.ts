import { z } from "zod";

/**
 * Colour Match (#55): a colour shows for a moment, each of you makes it again from memory with three bars, and the
 * closer guess gets the point. The room picks the colour, holds the guesses and scores them (the browsers never
 * do). These are the shared rules; docs/specs/55-colour-match.md has the promises.
 */

/** P1: the choices, in the order they're shown. */
export const SEE_SECONDS = [1, 3, 5] as const;
export const ANSWER_SECONDS = [10, 20, 30, null] as const;
export const BEST_OF = [3, 5, 7] as const;

export const ColourSettingsSchema = z.object({
  /** How long the colour shows (s). */
  see: z.union([z.literal(1), z.literal(3), z.literal(5)]),
  /** How long you have to match it (s); null: no limit. */
  answer: z.union([z.literal(10), z.literal(20), z.literal(30), z.null()]),
  /** Best of N: first to ⌈N/2⌉. */
  bestOf: z.union([z.literal(3), z.literal(5), z.literal(7)]),
});
export type ColourSettings = z.infer<typeof ColourSettingsSchema>;

/** #59 P11: best of 5 by default (was best of 3). */
export const DEFAULT_COLOUR_SETTINGS: ColourSettings = { see: 5, answer: null, bestOf: 5 };

/** A colour as the bars give it: hue 0-359, saturation and brightness 0-100, whole numbers. */
export const HsbSchema = z.object({
  h: z.number().int().min(0).max(359),
  s: z.number().int().min(0).max(100),
  b: z.number().int().min(0).max(100),
});
export type Hsb = z.infer<typeof HsbSchema>;

/** P3, P7: a lock-in up to this long after time's up still counts (network delay); then it's no answer. */
export const LOCK_GRACE_MS = 1000;
/** P3: a lock-in this close before the colour's time is up counts (the two clocks are never quite the same). */
export const EARLY_LOCK_MS = 500;
/** The most rounds a match can have: best of 7, won 4-3. */
export const MAX_ROUNDS = 7;

/**
 * P2: the room's colour, from three random numbers in [0, 1): hue 0-359, saturation and brightness 30-100 (no
 * near-greys or near-blacks).
 */
export function randomColour(random: () => number): Hsb {
  const pick = (from: number, to: number) =>
    from + Math.min(to - from, Math.floor(random() * (to - from + 1)));
  const h = pick(0, 359);
  const s = pick(30, 100);
  const b = pick(30, 100);
  return { h, s, b };
}

/** The colour on screen: 8-bit sRGB, as the hex code shows it (and as it's scored). */
export function hsbToRgb({ h, s, b }: Hsb): [number, number, number] {
  const v = b / 100;
  const c = v * (s / 100);
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, bl] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [r, g, bl].map((n) => Math.round((n + m) * 255)) as [number, number, number];
}

/** P4b: `#RRGGBB`, capitals. */
export function hex(c: Hsb): string {
  return (
    "#" +
    hsbToRgb(c)
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

export interface Lab {
  L: number;
  a: number;
  b: number;
}

/** 8-bit sRGB to CIE Lab (D65 white), the standard way. */
export function rgbToLab(rgb: readonly [number, number, number]): Lab {
  const [r, g, b] = rgb.map((n) => {
    const c = n / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  const fx = f(X);
  const fy = f(Y);
  const fz = f(Z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** P4: how different two colours look to the human eye (CIEDE2000, kL = kC = kH = 1). */
export function ciede2000(x: Lab, y: Lab): number {
  const C1 = Math.hypot(x.a, x.b);
  const C2 = Math.hypot(y.a, y.b);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const a1 = (1 + G) * x.a;
  const a2 = (1 + G) * y.a;
  const C1p = Math.hypot(a1, x.b);
  const C2p = Math.hypot(a2, y.b);
  const hue = (b: number, a: number) => {
    if (a === 0 && b === 0) return 0;
    const h = deg(Math.atan2(b, a));
    return h < 0 ? h + 360 : h;
  };
  const h1p = hue(x.b, a1);
  const h2p = hue(y.b, a2);

  const dLp = y.L - x.L;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));

  const Lbarp = (x.L + y.L) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
    else hbarp = (h1p + h2p - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos(rad(hbarp - 30)) +
    0.24 * Math.cos(rad(2 * hbarp)) +
    0.32 * Math.cos(rad(3 * hbarp + 6)) -
    0.2 * Math.cos(rad(4 * hbarp - 63));
  const dTheta = 30 * Math.exp(-(((hbarp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbarp ** 7 / (Cbarp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbarp - 50) ** 2) / Math.sqrt(20 + (Lbarp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  return Math.sqrt(
    (dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh),
  );
}

/** P4: out of 100, one decimal: 100 − 2 × the difference, never below 0. No answer: 0. */
export function colourScore(target: Hsb, guess: Hsb | null): number {
  if (!guess) return 0;
  const dE = ciede2000(rgbToLab(hsbToRgb(target)), rgbToLab(hsbToRgb(guess)));
  return Math.max(0, Math.round((100 - 2 * dE) * 10) / 10);
}

export type RoundPoint = "host" | "guest" | "both" | "none";

/**
 * P4: the closer guess gets the point; equal (to one decimal): a point each, unless both are 0.0 (#59 P10). No answer never gets it: one of you
 * answered, they do; neither did, nobody does (#57).
 */
export function roundPoint(
  scores: { host: number; guest: number },
  answered: { host: boolean; guest: boolean } = { host: true, guest: true },
): RoundPoint {
  if (!answered.host && !answered.guest) return "none";
  if (!answered.host) return "guest";
  if (!answered.guest) return "host";
  // (#59 P10: a tie at 0.0, two complete misses, gets nobody the point.)
  if (scores.host === scores.guest) return scores.host === 0 ? "none" : "both";
  return scores.host > scores.guest ? "host" : "guest";
}

/** P5: best of N is first to ⌈N/2⌉. */
export function pointsToWin(bestOf: ColourSettings["bestOf"]): number {
  return Math.ceil(bestOf / 2);
}

export function matchTotals(points: readonly RoundPoint[]): { host: number; guest: number } {
  const t = { host: 0, guest: 0 };
  for (const p of points) {
    if (p === "host" || p === "both") t.host++;
    if (p === "guest" || p === "both") t.guest++;
  }
  return t;
}

/**
 * P5: who won (null: not over yet). You both get there on the same round: a draw. Never more than N rounds (#57):
 * after round N, more points wins and the same is a draw.
 */
export function matchOutcome(
  points: readonly RoundPoint[],
  bestOf: ColourSettings["bestOf"],
): "host" | "guest" | "draw" | null {
  const t = matchTotals(points);
  const need = pointsToWin(bestOf);
  if (t.host >= need && t.guest >= need) return "draw";
  if (t.host >= need) return "host";
  if (t.guest >= need) return "guest";
  if (points.length >= bestOf)
    return t.host === t.guest ? "draw" : t.host > t.guest ? "host" : "guest";
  return null;
}

/**
 * P2, P3: where a round is, on the room's clock: the colour showing (until `endsAt`), or matching (until `endsAt`,
 * null: no limit). While someone is away (P7) it stands still where it was when they left.
 */
export function roundPhase(
  round: { startedAt: number; pausedAt: number | null },
  settings: ColourSettings,
  now: number,
): { phase: "see" | "match"; endsAt: number | null } {
  const at = round.pausedAt ?? now;
  const seeEnds = round.startedAt + settings.see * 1000;
  if (at < seeEnds) return { phase: "see", endsAt: seeEnds };
  return {
    phase: "match",
    endsAt: settings.answer === null ? null : seeEnds + settings.answer * 1000,
  };
}

const perSeat = <T extends z.ZodTypeAny>(t: T) => z.object({ host: t, guest: t });

/**
 * The match, in the booth's state. The room keeps the guesses until both are in, and tells each of you only your
 * own (see `colourMatchFor`).
 */
export const ColourMatchStateSchema = z.object({
  /** Each person's own settings (P1); the match starts on them once they're the same and you're both ready. */
  picks: perSeat(ColourSettingsSchema),
  /** What the match is played with (the picks you agreed on). */
  settings: ColourSettingsSchema,
  /** Settings, a round (the colour, then matching), its reveal, or who won. */
  screen: z.enum(["settings", "round", "reveal", "end"]),
  /** The round being played (null on the other screens). */
  round: z
    .object({
      /** When the colour started showing (the room's clock). */
      startedAt: z.number(),
      /** Someone is away (P7): the round stands still from then. */
      pausedAt: z.number().nullable(),
      target: HsbSchema,
      locked: perSeat(z.boolean()),
      /** Hidden: your partner's is null for you until you're both in. */
      guesses: perSeat(HsbSchema.nullable()),
    })
    .nullable(),
  /** The rounds played: null guess: no answer. */
  rounds: z
    .array(
      z.object({
        target: HsbSchema,
        guesses: perSeat(HsbSchema.nullable()),
        scores: perSeat(z.number().min(0).max(100)),
        point: z.enum(["host", "guest", "both", "none"]),
      }),
    )
    .max(MAX_ROUNDS),
});
export type ColourMatchState = z.infer<typeof ColourMatchStateSchema>;

export function newColourMatch(
  settings: ColourSettings = DEFAULT_COLOUR_SETTINGS,
): ColourMatchState {
  return {
    picks: { host: settings, guest: settings },
    settings,
    screen: "settings",
    round: null,
    rounds: [],
  };
}

export const DEFAULT_COLOUR_MATCH: ColourMatchState = newColourMatch();

/** What one of you is told: your partner's guess stays hidden until you're both in (P3). */
export function colourMatchFor(m: ColourMatchState, role: "host" | "guest"): ColourMatchState {
  if (!m.round) return m;
  const partner = role === "host" ? "guest" : "host";
  if (m.round.guesses[partner] === null) return m;
  return { ...m, round: { ...m.round, guesses: { ...m.round.guesses, [partner]: null } } };
}

export function sameSettings(a: ColourSettings, b: ColourSettings | undefined): boolean {
  return !!b && a.see === b.see && a.answer === b.answer && a.bestOf === b.bestOf;
}
