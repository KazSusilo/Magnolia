import { z } from "zod";
import { STACKED_SHORT_ROUNDS } from "./clock";
import {
  STACKED_FLOOR,
  STACKED_LEVELS,
  type StackedDifficulty,
  type StackedRoundRule,
} from "./stackedPiles";

/**
 * Stacked (#68): a pile of cubes shows for a moment, each of you counts it from memory (the hidden ones included),
 * and the quickest and closest wins over 10 rounds. The room picks the piles (from the fixed set, ./stackedSet.ts),
 * holds the counts and scores them (the browsers never do). #74: the room builds them live (./stackedMaker.ts), the
 * set only a rare fallback. These are the shared rules; docs/specs/68-stacked.md has
 * the promises.
 */

/** P1: the levels, in the order they're shown. */
export const STACKED_DIFFICULTIES = [
  "easy",
  "normal",
  "hard",
] as const satisfies readonly StackedDifficulty[];
export const StackedDifficultySchema = z.enum(STACKED_DIFFICULTIES);

export const StackedSettingsSchema = z.object({ level: StackedDifficultySchema });
export type StackedSettings = z.infer<typeof StackedSettingsSchema>;

/** P1: Normal (the owner, mockup round 4). */
export const DEFAULT_STACKED_SETTINGS: StackedSettings = { level: "normal" };

/** P2: ten rounds a game, every level. */
export const STACKED_ROUNDS = 10;
/** P3, #74 P7: how many piles the bank (the set made ahead of time) has for each round of each level (3,000). */
export const STACKED_SET_SIZE = 100;
/** P4: the 3-2-1 before each pile (a second each). */
export const STACKED_GET_READY_MS = 3000;
/** P5: the count's ends (whole numbers). */
export const STACKED_MAX_COUNT = 99;
/** P5: after this long counting, whatever you have is locked in for you, at this time. */
export const STACKED_AUTO_LOCK_MS = 60_000;
/** P5: a lock-in up to this long after the 60 s still counts (network delay); then the room locks you in itself. */
export const STACKED_LOCK_GRACE_MS = 1000;
/** P5: a lock-in this close before the pile is gone counts (the two clocks are never quite the same), as Dialed In. */
export const STACKED_EARLY_LOCK_MS = 500;
/** P5: your browser's time may be at most this much more than the room saw (the network), else the room's is kept. */
export const STACKED_TIME_SLACK_MS = 1000;
/** P6: 5 s for every cube off. */
export const STACKED_PENALTY_MS = 5000;
/** P5 (the screens): holding − or + steps once, then after 0.38 s every 0.085 s. */
export const STACKED_HOLD_DELAY_MS = 380;
export const STACKED_HOLD_EVERY_MS = 85;
/** P7 (the screens): Space doesn't press Next in the reveal's first 0.6 s. */
export const STACKED_NEXT_SPACE_MS = 600;
/**
 * #73 (the owner): after both press Next, the next round's 3-2-1 starts this much later: once the reveal has slid out
 * (0.32 s) and the round slid in (0.42 s), so its 3 shows a whole second, as the mockup's.
 */
export const STACKED_NEXT_START_MS = 720;
/** #73 (the owner): the first round's, after both press Ready on the settings (the round slides in over 0.42 s). */
export const STACKED_READY_START_MS = 500;
/** P7 (the screens): the 10th round's reveal stays 6.5 s, then who won, by itself. */
export const STACKED_LAST_REVEAL_MS = 6500;

/** P2: a round of a level (0 = the first). */
export function stackedRule(level: StackedDifficulty, index: number): StackedRoundRule {
  const rule = STACKED_LEVELS[level][index];
  if (!rule) throw new Error(`No round ${index + 1} in ${level}`);
  return rule;
}

/** P3 (the screens): one cube size all game: the level's tallest stack (the floor is always 5 × 5). */
export function stackedTallest(level: StackedDifficulty): number {
  return Math.max(...STACKED_LEVELS[level].map((r) => r.maxHeight ?? r.pattern!.layers));
}

/**
 * P4, P5: a round's moments on the room's clock: the 3-2-1 ends, the pile is gone (counting starts), and the 60 s
 * are up (auto lock-in). The room and the screens both use this, so their clocks can't disagree.
 */
export function stackedTimes(
  round: { startedAt: number },
  level: StackedDifficulty,
  index: number,
): { readyEnds: number; goneAt: number; autoAt: number } {
  const readyEnds = round.startedAt + STACKED_GET_READY_MS;
  const goneAt = readyEnds + stackedRule(level, index).ms;
  return { readyEnds, goneAt, autoAt: goneAt + STACKED_AUTO_LOCK_MS };
}

/**
 * P4: where a round is: the 3-2-1, the pile showing, or counting (until `endsAt`: the 60 s). While someone is away
 * (P9) it stands still where it was when they left.
 */
export function stackedPhase(
  round: { startedAt: number; pausedAt: number | null },
  level: StackedDifficulty,
  index: number,
  now: number,
): { phase: "ready" | "show" | "count"; endsAt: number } {
  const at = round.pausedAt ?? now;
  const t = stackedTimes(round, level, index);
  if (at < t.readyEnds) return { phase: "ready", endsAt: t.readyEnds };
  if (at < t.goneAt) return { phase: "show", endsAt: t.goneAt };
  return { phase: "count", endsAt: t.autoAt };
}

/**
 * P5: the time the room keeps (ms): the browser's own (rounded to the ms), unless it's less than 0 or more than the
 * room saw since the pile was gone plus 1 s; then the room's. Never more than 60 s.
 */
export function stackedKeptMs(sent: number, roomSaw: number): number {
  const saw = Math.max(0, roomSaw);
  const ms = sent >= 0 && sent <= saw + STACKED_TIME_SLACK_MS ? sent : saw;
  return Math.min(STACKED_AUTO_LOCK_MS, Math.round(ms));
}

/** P6: a round's total (ms): your time + 5 s for every cube off. */
export function stackedTotalMs(count: number, cubes: number, ms: number): number {
  return ms + STACKED_PENALTY_MS * Math.abs(count - cubes);
}

/** P6: a time as shown, in tenths of a second (12,345 ms is 123; 12,350 is 124): what ties are judged on. */
const tenths = (ms: number) => Math.round(ms / 100);

/** P6: a time as shown, to one decimal (seconds): 12,345 ms is 12.3; 12,350 is 12.4. Ties are equal shown. */
export function stackedSeconds(ms: number): number {
  return tenths(ms) / 10;
}

export type StackedWon = "host" | "guest" | "both";

/** P6: the round's quicker (the lower total, as shown); equal to one decimal: both. */
export function stackedRoundWon(totals: { host: number; guest: number }): StackedWon {
  const [host, guest] = [tenths(totals.host), tenths(totals.guest)];
  return host === guest ? "both" : host < guest ? "host" : "guest";
}

/** P6: the game's totals (ms): each round's added up. */
export function stackedGameTotals(
  rounds: ReadonlyArray<{ totals: { host: number; guest: number } }>,
): {
  host: number;
  guest: number;
} {
  return rounds.reduce(
    (t, r) => ({ host: t.host + r.totals.host, guest: t.guest + r.totals.guest }),
    { host: 0, guest: 0 },
  );
}

/**
 * P6: who won (null: not over yet, under the game's `length` rounds: 10, or a test room's 2, #85 P15): the lower game
 * total, as shown; equal: a draw.
 */
export function stackedOutcome(
  rounds: ReadonlyArray<{ totals: { host: number; guest: number } }>,
  length: number = STACKED_ROUNDS,
): "host" | "guest" | "draw" | null {
  if (rounds.length < length) return null;
  const won = stackedRoundWon(stackedGameTotals(rounds));
  return won === "both" ? "draw" : won;
}

const perSeat = <T extends z.ZodTypeAny>(t: T) => z.object({ host: t, guest: t });

const height = z
  .number()
  .int()
  .min(0)
  .max(
    Math.max(
      ...Object.values(STACKED_LEVELS).flatMap((l) =>
        l.map((r) => r.maxHeight ?? r.pattern!.layers),
      ),
    ),
  );
const onFloor = z
  .number()
  .int()
  .min(0)
  .max(STACKED_FLOOR - 1);

/** P3, P4: a pile as the browsers get it: the heights (3-5 a side), where it stands, its balls (0-2). */
export const StackedPileSchema = z.object({
  heights: z.array(z.array(height).min(3).max(STACKED_FLOOR)).min(3).max(STACKED_FLOOR),
  at: z.tuple([onFloor, onFloor]),
  balls: z.array(z.object({ x: onFloor, y: onFloor, z: height })).max(2),
});

/**
 * #74 P7: where a round's pile came from: built live by the room, or (rarely) the bank, the set made ahead of time.
 * (Rounds saved before #74 were all the set's.)
 */
const FromSchema = z.enum(["live", "bank"]).default("bank");
/** P5: a count: a whole number, 0-99. */
export const StackedCountSchema = z.number().int().min(0).max(STACKED_MAX_COUNT);
/** P5: a time the room kept (ms): 0-60 s. */
const KeptMsSchema = z.number().int().min(0).max(STACKED_AUTO_LOCK_MS);

/**
 * The game, in the booth's state. The room keeps the counts until both are in, and tells each of you only your own
 * (see `stackedFor`).
 */
export const StackedStateSchema = z.object({
  /** Each person's own level (P1); the game starts on it once they're the same and you're both ready. */
  picks: perSeat(StackedSettingsSchema),
  /** What the game is played with (the picks you agreed on). */
  settings: StackedSettingsSchema,
  /** Settings, a round (3-2-1, the pile, counting), its reveal, or who won. */
  screen: z.enum(["settings", "round", "reveal", "end"]),
  /** The round being played (null on the other screens). Its index is `rounds.length`. */
  round: z
    .object({
      /** When its 3-2-1 started (the room's clock). */
      startedAt: z.number(),
      /** Someone is away (P9): the round stands still from then. */
      pausedAt: z.number().nullable(),
      from: FromSchema,
      /** P4: the pile, sent only from this round's 3-2-1 on. */
      pile: StackedPileSchema,
      locked: perSeat(z.boolean()),
      /** Hidden: your partner's is null for you until you're both in. */
      counts: perSeat(StackedCountSchema.nullable()),
      /** The time the room kept for each (ms). Hidden like the counts. */
      ms: perSeat(KeptMsSchema.nullable()),
      /** Locked in by the 60 s (your browser's own at 60 s, or the room's for a stuck tab), for the stats (#68 review). */
      auto: perSeat(z.boolean()).default({ host: false, guest: false }),
    })
    .nullable(),
  /** The rounds played. */
  rounds: z
    .array(
      z.object({
        from: FromSchema,
        pile: StackedPileSchema,
        /** How many cubes it had. */
        count: z.number().int().min(0),
        counts: perSeat(StackedCountSchema),
        ms: perSeat(KeptMsSchema),
        /** Locked in by the 60 s (the browser's own at 60 s, or the room's for a stuck tab): for the stats. */
        auto: perSeat(z.boolean()),
        /** Each round's total (ms): the time + 5 s for each cube off. */
        totals: perSeat(z.number().int().min(0)),
        /** The quicker (the lower total, as shown); equal: both glow. */
        won: z.enum(["host", "guest", "both"]),
      }),
    )
    .max(STACKED_ROUNDS),
  /**
   * #85 P15: a test room's short game (only ever 2, and only on the browser tests' own servers: see clock.ts). Absent:
   * 10 rounds.
   */
  length: z.literal(STACKED_SHORT_ROUNDS).optional(),
});
export type StackedState = z.infer<typeof StackedStateSchema>;

export function newStacked(settings: StackedSettings = DEFAULT_STACKED_SETTINGS): StackedState {
  return {
    picks: { host: settings, guest: settings },
    settings,
    screen: "settings",
    round: null,
    rounds: [],
  };
}

export const DEFAULT_STACKED: StackedState = newStacked();

/**
 * #85 P15: how many rounds this game has: 10, or 2 in a test room's short game. `follows` (always said, so it's never
 * left out by accident): whether this follows a test room: the room itself does; a real website never does (10).
 */
export function stackedRounds(g: Pick<StackedState, "length">, follows: boolean): number {
  return follows && g.length === STACKED_SHORT_ROUNDS ? STACKED_SHORT_ROUNDS : STACKED_ROUNDS;
}

/** What one of you is told: your partner's count and time stay hidden until the round is scored (P5). */
export function stackedFor(s: StackedState, role: "host" | "guest"): StackedState {
  const r = s.round;
  if (!r) return s;
  const partner = role === "host" ? "guest" : "host";
  if (r.counts[partner] === null && r.ms[partner] === null) return s;
  return {
    ...s,
    round: {
      ...r,
      counts: { ...r.counts, [partner]: null },
      ms: { ...r.ms, [partner]: null },
    },
  };
}

export function sameStackedSettings(a: StackedSettings, b: StackedSettings | undefined): boolean {
  return !!b && a.level === b.level;
}
