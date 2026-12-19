import { z } from "zod";

/**
 * Dialed In (#63): a note plays for a moment, each of you turns a dial to find it again by ear, and the closer guess
 * gets the point. The room picks the note, holds the guesses and scores them (the browsers never do). These are the
 * shared rules; docs/specs/63-dialed-in.md has the promises.
 */

/** P1: the choices, in the order they're shown. */
export const HEAR_SECONDS = [1, 3, 5] as const;
export const DIALED_ANSWER_SECONDS = [10, 20, 30, null] as const;
export const FIRST_TO = [3, 5] as const;

export const DialedSettingsSchema = z.object({
  /** How long the note plays (s). */
  hear: z.union([z.literal(1), z.literal(3), z.literal(5)]),
  /** How long you have to find it (s); null: no limit. */
  answer: z.union([z.literal(10), z.literal(20), z.literal(30), z.null()]),
  /** First to N points. */
  firstTo: z.union([z.literal(3), z.literal(5)]),
});
export type DialedSettings = z.infer<typeof DialedSettingsSchema>;

/** P1: 3 s to hear, 20 s to answer, first to 3 (the owner, mockup round 8). */
export const DEFAULT_DIALED_SETTINGS: DialedSettings = { hear: 3, answer: 20, firstTo: 3 };

/** P3: the dial's ends (the owner, round 3). */
export const PITCH_LOW_HZ = 150;
export const PITCH_HIGH_HZ = 1200;
/** P2: the note keeps this far (of the dial) from each end, so an end can't be used as a wall for a free 100. */
export const NOTE_MARGIN = 0.05;
/** P2: the 3-2-1 before each note. */
export const GET_READY_MS = 3000;
/** P4: within this many cents (a tenth of a semitone) is a full 100. */
export const SPOT_ON_CENTS = 10;
/** P4: and this many (an octave) is 0. */
export const HALF_EVERY_CENTS = 300;
/** P3: a lock-in up to this long after time's up still counts (network delay), as Colour Match. */
export const DIALED_LOCK_GRACE_MS = 1000;
/** P3: a lock-in this close before the note's time is up counts (the two clocks are never quite the same). */
export const DIALED_EARLY_LOCK_MS = 500;
/** P6: the longest match: first to 5, 9 rounds. */
export const DIALED_MAX_ROUNDS = 9;

/** A pitch on the dial: 150-1,200 Hz, a real number. */
export const PitchSchema = z.number().finite().min(PITCH_LOW_HZ).max(PITCH_HIGH_HZ);

/** #65 (the owner): only what's shown counts, a whole Hz. */
const wholeHz = (hz: number) => Math.round(hz);

/** The dial's position (0-1) as a pitch: spaced the way we hear, so each step sounds the same size. */
export const dialToHz = (pos: number) => PITCH_LOW_HZ * Math.pow(PITCH_HIGH_HZ / PITCH_LOW_HZ, pos);

/** P2: the room's note, from a random number in [0, 1): the middle 90% of the dial, evenly to the ear. */
export function randomNote(random: () => number): number {
  return wholeHz(dialToHz(NOTE_MARGIN + random() * (1 - 2 * NOTE_MARGIN)));
}

/** How far off, in cents (100 a semitone, 1,200 an octave): + is high. */
export const centsOff = (guess: number, target: number) => 1200 * Math.log2(guess / target);

/** P4: out of 100, one decimal: 100 within 10 cents, then halving every 300 cents further (#65). No answer: 0. */
export function pitchScore(target: number, guess: number | null): number {
  if (guess === null) return 0;
  const c = Math.abs(centsOff(guess, target));
  // (A hair of rounding error at exactly 10 cents still counts as 10.)
  if (c <= SPOT_ON_CENTS + 1e-9) return 100;
  const s = 100 * Math.pow(0.5, (c - SPOT_ON_CENTS) / HALF_EVERY_CENTS);
  return Math.max(0, Math.round(s * 10) / 10);
}

export type PitchPoint = "host" | "guest" | "both" | "none";

/**
 * P5: the higher score gets the point. Equal scores: fewer whole Hz off (#65: only what's shown counts); the same Hz
 * off: a point each; both 0 (misses, or no answers): nobody.
 */
export function pitchPoint(
  target: number,
  guesses: { host: number | null; guest: number | null },
): PitchPoint {
  const host = pitchScore(target, guesses.host);
  const guest = pitchScore(target, guesses.guest);
  if (host !== guest) return host > guest ? "host" : "guest";
  if (host === 0) return "none";
  const off = (g: number) => Math.abs(wholeHz(g) - wholeHz(target));
  const [a, b] = [off(guesses.host!), off(guesses.guest!)];
  return a === b ? "both" : a < b ? "host" : "guest";
}

/** P6: the most rounds a match can have: first to N, at most 2N − 1. */
export const dialedMaxRounds = (firstTo: DialedSettings["firstTo"]) => 2 * firstTo - 1;

/**
 * P6: who won (null: not over yet). First to N; both there on the same round: a draw. After the last round, more
 * points wins, the same is a draw.
 */
export function dialedOutcome(
  points: readonly PitchPoint[],
  firstTo: DialedSettings["firstTo"],
): "host" | "guest" | "draw" | null {
  let host = 0;
  let guest = 0;
  for (const p of points) {
    if (p === "host" || p === "both") host++;
    if (p === "guest" || p === "both") guest++;
  }
  if (host >= firstTo && guest >= firstTo) return "draw";
  if (host >= firstTo) return "host";
  if (guest >= firstTo) return "guest";
  if (points.length >= dialedMaxRounds(firstTo))
    return host === guest ? "draw" : host > guest ? "host" : "guest";
  return null;
}

/**
 * P2: a round's moments on the room's clock: the 3-2-1 ends, the note stops, time's up (null: no limit). The room
 * and the screens both use this, so their clocks can't disagree (the independent review, part 1).
 */
export function dialedTimes(
  round: { startedAt: number },
  settings: DialedSettings,
): { readyEnds: number; listenEnds: number; endsAt: number | null } {
  const readyEnds = round.startedAt + GET_READY_MS;
  const listenEnds = readyEnds + settings.hear * 1000;
  return {
    readyEnds,
    listenEnds,
    endsAt: settings.answer === null ? null : listenEnds + settings.answer * 1000,
  };
}

/**
 * P2: where a round is: the 3-2-1, the note playing, or matching (until `endsAt`, null: no limit). While someone is
 * away (P8) it stands still where it was when they left.
 */
export function dialedPhase(
  round: { startedAt: number; pausedAt: number | null },
  settings: DialedSettings,
  now: number,
): { phase: "ready" | "listen" | "match"; endsAt: number | null } {
  const at = round.pausedAt ?? now;
  const t = dialedTimes(round, settings);
  if (at < t.readyEnds) return { phase: "ready", endsAt: t.readyEnds };
  if (at < t.listenEnds) return { phase: "listen", endsAt: t.listenEnds };
  return { phase: "match", endsAt: t.endsAt };
}

const perSeat = <T extends z.ZodTypeAny>(t: T) => z.object({ host: t, guest: t });

/**
 * The match, in the booth's state. The room keeps the guesses until both are in, and tells each of you only your
 * own (see `dialedInFor`).
 */
export const DialedInStateSchema = z.object({
  /** Each person's own settings (P1); the match starts on them once they're the same and you're both ready. */
  picks: perSeat(DialedSettingsSchema),
  /** What the match is played with (the picks you agreed on). */
  settings: DialedSettingsSchema,
  /** Settings, a round (3-2-1, the note, matching), its reveal, or who won. */
  screen: z.enum(["settings", "round", "reveal", "end"]),
  /** The round being played (null on the other screens). */
  round: z
    .object({
      /** When its 3-2-1 started (the room's clock). */
      startedAt: z.number(),
      /** Someone is away (P8): the round stands still from then. */
      pausedAt: z.number().nullable(),
      target: PitchSchema,
      locked: perSeat(z.boolean()),
      /** Hidden: your partner's is null for you until you're both in. */
      guesses: perSeat(PitchSchema.nullable()),
    })
    .nullable(),
  /** The rounds played: a null guess is no answer. */
  rounds: z
    .array(
      z.object({
        target: PitchSchema,
        guesses: perSeat(PitchSchema.nullable()),
        scores: perSeat(z.number().min(0).max(100)),
        point: z.enum(["host", "guest", "both", "none"]),
      }),
    )
    .max(DIALED_MAX_ROUNDS),
});
export type DialedInState = z.infer<typeof DialedInStateSchema>;

export function newDialedIn(settings: DialedSettings = DEFAULT_DIALED_SETTINGS): DialedInState {
  return {
    picks: { host: settings, guest: settings },
    settings,
    screen: "settings",
    round: null,
    rounds: [],
  };
}

export const DEFAULT_DIALED_IN: DialedInState = newDialedIn();

/** What one of you is told: your partner's guess stays hidden until the round is scored (P3). */
export function dialedInFor(m: DialedInState, role: "host" | "guest"): DialedInState {
  if (!m.round) return m;
  const partner = role === "host" ? "guest" : "host";
  if (m.round.guesses[partner] === null) return m;
  return { ...m, round: { ...m.round, guesses: { ...m.round.guesses, [partner]: null } } };
}

export function sameDialedSettings(a: DialedSettings, b: DialedSettings | undefined): boolean {
  return !!b && a.hear === b.hear && a.answer === b.answer && a.firstTo === b.firstTo;
}

/** P3: a guess as the room keeps it: the whole Hz the dial shows (#65). */
export const keptPitch = (hz: number) => wholeHz(hz);

/**
 * P14 (#65): the lines under each guess at the reveal, three a band, by score (the owner, rounds 13-16; the bands moved
 * with the exponential score): 100; 90 to 99.9; 75 to 89.9; 55 to 74.9; 35 to 54.9; 15 to 34.9; under 15.
 */
export const DIALED_LINES: ReadonlyArray<readonly [number, readonly [string, string, string]]> = [
  [100, ["Are you cheating?", "FBI hearing division?", "Show-off"]],
  [90, ["Smooth operator", "Okay, Mozart", "Your ears went to private school"]],
  [75, ["Respectfully, almost", "Close enough for jazz", "Your ears had a good day"]],
  [55, ["Respectable. Barely.", "Not bad for a human", "Points for confidence"]],
  [35, ["Off key, but brave", "The vibes were there", "Karaoke-level accuracy"]],
  [15, ["Did you mute the tab?", "That was a guess, wasn't it?", "Not even in the same key"]],
  [
    0,
    [
      "Are you deaf or something?",
      "Different postcode entirely",
      "That's not a note, that's a cry for help",
    ],
  ],
];

/**
 * P14 (#65): which line a guess gets. `seat` 0 is the host, 1 the guest; `round` counts from 0; `start` is the
 * match's first note. The line turns one along each round and the guest's is one along from the host's, so (three a
 * band) you never get your partner's line, nor your own last round's in the same band. The mockup's offWords.
 */
export function dialedLine(score: number, seat: 0 | 1, round: number, start: number): string {
  const lines = DIALED_LINES.find(([min]) => score >= min)![1];
  return lines[(Math.round(start) + round + seat) % lines.length]!;
}
