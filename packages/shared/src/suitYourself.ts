import { z } from "zod";

/**
 * Suit Yourself (#59): a card game of hunches and memory. Take turns calling the next card, four calls in a row to
 * win (red or black, higher or lower, in between or outside, then the suit), from one real deck that's only
 * reshuffled when it must be. The room holds the deck, deals, judges and keeps time; the browsers never see the
 * deck's order. docs/specs/59-suit-yourself.md has the promises.
 *
 * A card is its value then its suit's letter: "2h", "10s", "Ac" (hearts, diamonds, clubs, spades).
 */

/** P1: lowest to highest; Ace is always high. */
export const CARD_VALUES = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
] as const;
export const SUITS = ["hearts", "diamonds", "clubs", "spades"] as const;
export type Suit = (typeof SUITS)[number];
const SUIT_LETTERS = { hearts: "h", diamonds: "d", clubs: "c", spades: "s" } as const;

export const PlayingCardSchema = z.string().regex(/^(10|[2-9JQKA])[hdcs]$/);
export type PlayingCard = z.infer<typeof PlayingCardSchema>;

export function cardValue(c: PlayingCard): number {
  return CARD_VALUES.indexOf(c.slice(0, -1) as (typeof CARD_VALUES)[number]);
}
export function cardSuit(c: PlayingCard): Suit {
  const letter = c.slice(-1);
  return SUITS.find((s) => SUIT_LETTERS[s] === letter)!;
}
export const isRed = (c: PlayingCard) => cardSuit(c) === "hearts" || cardSuit(c) === "diamonds";

/** The 52 cards, in order (no jokers). */
export function fullDeck(): PlayingCard[] {
  return SUITS.flatMap((s) => CARD_VALUES.map((v) => `${v}${SUIT_LETTERS[s]}`));
}

/**
 * P1: an unbiased shuffle (Fisher–Yates): every order equally likely, given `randomInt(n)`, a whole number in
 * [0, n) (the room's comes from cryptographic randomness, without modulo bias).
 */
export function shuffleDeck(
  deck: readonly PlayingCard[],
  randomInt: (n: number) => number,
): PlayingCard[] {
  const d = [...deck];
  for (let i = d.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [d[i], d[j]] = [d[j]!, d[i]!];
  }
  return d;
}

/** P2: the four trials, in order, and each one's choices. */
export const TRIALS = ["colour", "higher-lower", "in-out", "suit"] as const;
export type Trial = (typeof TRIALS)[number];
export const TRIAL_CHOICES = {
  colour: ["red", "black"],
  "higher-lower": ["higher", "lower"],
  "in-out": ["between", "outside"],
  suit: SUITS,
} as const satisfies Record<Trial, readonly string[]>;
export const GuessSchema = z.enum([
  "red",
  "black",
  "higher",
  "lower",
  "between",
  "outside",
  ...SUITS,
]);
export type Guess = z.infer<typeof GuessSchema>;
export type Verdict = "right" | "wrong" | "free";

/**
 * P2, P3: a card drawn for a trial against the run so far: right, wrong, or a free pass (trial 2: equal to card 1;
 * trial 3: equal to either edge). In between and outside are strict.
 */
export function judgeCard(
  trial: Trial,
  run: readonly PlayingCard[],
  card: PlayingCard,
  guess: Guess,
): Verdict {
  const v = cardValue(card);
  switch (trial) {
    case "colour":
      return (guess === "red") === isRed(card) ? "right" : "wrong";
    case "higher-lower": {
      const r = cardValue(run[0]!);
      if (v === r) return "free";
      return (guess === "higher") === v > r ? "right" : "wrong";
    }
    case "in-out": {
      const [lo, hi] = [cardValue(run[0]!), cardValue(run[1]!)].sort((a, b) => a - b) as [
        number,
        number,
      ];
      if (v === lo || v === hi) return "free";
      return (guess === "between") === (v > lo && v < hi) ? "right" : "wrong";
    }
    case "suit":
      return guess === cardSuit(card) ? "right" : "wrong";
  }
}

/** P4: the most cards one run can use: 4 trials + 3 free passes on trial 2 + 3 on trial 3. */
export const MOST_CARDS_A_RUN = 10;
/** P7: each pick's time, its grace (network delay), and how early a pick may come (two clocks). */
export const PICK_MS = 30_000;
export const PICK_GRACE_MS = 1000;
export const EARLY_PICK_MS = 1000;
/** P7: the same person's time running out this many times in a row pauses the game (nobody there). */
export const TIMEOUTS_TO_PAUSE = 2;
/**
 * P7: how long the screens take to show what just happened, before the next 30 s start (part 2's animations must
 * fit inside these: the opening, a reshuffle, a right card, a free pass, a miss and its sweep).
 */
export const SHOW_MS = {
  opening: 5500,
  reshuffle: 3000,
  right: 1800,
  free: 2900,
  wrong: 3400,
} as const;

const RoleSchema = z.enum(["host", "guest"]);
type Role = z.infer<typeof RoleSchema>;
const perSeat = <T extends z.ZodTypeAny>(t: T) => z.object({ host: t, guest: t });
const count = z.number().int().nonnegative();

/** The game, in the booth's state. The deck is the room's alone: browsers are told only how many are left. */
export const SuitStateSchema = z.object({
  /** Which game this is in the booth (1, 2, …): a new number means a fresh deck (the screens play the opening). */
  game: count,
  /** The cards left, next first. Hidden: empty in what a browser is told (see `suitFor`). */
  deck: z.array(PlayingCardSchema).max(52),
  left: z.number().int().min(0).max(52),
  /** The used pile: its top card (the only one shown) and how many. */
  usedTop: PlayingCardSchema.nullable(),
  usedCount: z.number().int().min(0).max(52),
  /** The current run: the cards kept so far (its length is the trial being played, 0-3). */
  run: z.array(PlayingCardSchema).max(4),
  turn: RoleSchema,
  starter: RoleSchema,
  /** Who is on their rebuttal run (the starter finished first): null otherwise. */
  rebuttal: RoleSchema.nullable(),
  /** Picks so far this game: a pick must name this number (once per card). */
  picks: count,
  /** The last pick, for both screens to show: who, what, the card it drew, and how it went. */
  last: z
    .object({
      by: RoleSchema,
      trial: z.number().int().min(0).max(3),
      guess: GuessSchema,
      card: PlayingCardSchema,
      verdict: z.enum(["right", "wrong", "free"]),
      timedOut: z.boolean(),
    })
    .nullable(),
  /** The current pick's 30 s: from `startsAt` (room clock); paused while someone's away. Null: none running. */
  timer: z.object({ startsAt: z.number(), pausedAt: z.number().nullable() }).nullable(),
  /** Each person's time-outs in a row (P7). */
  timeouts: perSeat(count),
  /** Nobody there (P7): waiting for Continue. */
  paused: z.boolean(),
  /** How many times the deck was reshuffled this game (a new number: the screens play it). */
  shuffles: count,
  /** Free passes and time-outs so far (for the stats, part 3). */
  freePasses: count,
  timeoutsTotal: count,
  turns: count,
  outcome: z.union([RoleSchema, z.literal("draw")]).nullable(),
});
export type SuitState = z.infer<typeof SuitStateSchema>;

const otherRole = (r: Role): Role => (r === "host" ? "guest" : "host");

/** P1, P5: a new game: a fresh shuffled deck; `starter` has the first turn, after the opening. */
export function newSuitGame(opts: {
  starter: Role;
  game: number;
  now: number;
  randomInt: (n: number) => number;
}): SuitState {
  const deck = shuffleDeck(fullDeck(), opts.randomInt);
  return {
    game: opts.game,
    deck,
    left: deck.length,
    usedTop: null,
    usedCount: 0,
    run: [],
    turn: opts.starter,
    starter: opts.starter,
    rebuttal: null,
    picks: 0,
    last: null,
    timer: { startsAt: opts.now + SHOW_MS.opening, pausedAt: null },
    timeouts: { host: 0, guest: 0 },
    paused: false,
    shuffles: 0,
    freePasses: 0,
    timeoutsTotal: 0,
    turns: 1,
    outcome: null,
  };
}

/** P5: Again: whoever lost starts; after a draw, random. */
export function suitStarter(outcome: Role | "draw", randomInt: (n: number) => number): Role {
  if (outcome === "draw") return randomInt(2) === 0 ? "host" : "guest";
  return otherRole(outcome);
}

/** P1: what a browser is told: everything but the deck's order. */
export function suitFor(s: SuitState): SuitState {
  return s.deck.length === 0 ? s : { ...s, deck: [] };
}

/** When the room must pick for them (P7): 1 s after the 30 s are up; null if no clock is running. */
export function suitDueAt(s: SuitState): number | null {
  if (!s.timer || s.timer.pausedAt !== null || s.paused || s.outcome) return null;
  return s.timer.startsAt + PICK_MS + PICK_GRACE_MS;
}

/**
 * P4: a new turn for `who`: the run starts again; with fewer than 10 left, all 52 come back, shuffled. Returns the
 * state and whether it reshuffled.
 */
function startTurn(
  s: SuitState,
  who: Role,
  rebuttal: Role | null,
  randomInt: (n: number) => number,
): { s: SuitState; reshuffled: boolean } {
  const base: SuitState = { ...s, turn: who, rebuttal, run: [], turns: s.turns + 1 };
  if (s.left >= MOST_CARDS_A_RUN) return { s: base, reshuffled: false };
  const deck = shuffleDeck(fullDeck(), randomInt);
  return {
    s: {
      ...base,
      deck,
      left: deck.length,
      usedTop: null,
      usedCount: 0,
      shuffles: s.shuffles + 1,
    },
    reshuffled: true,
  };
}

/**
 * P2-P7: a pick by `role`, naming how many picks came before it (`seq`), at `now`. Null: refused (not their turn,
 * not this trial's choice, already picked, outside its time, paused, or the game's over).
 */
export function suitPick(
  s: SuitState,
  role: Role,
  seq: number,
  guess: Guess,
  now: number,
  randomInt: (n: number) => number,
  timedOut = false,
  judgeAt = now,
): SuitState | null {
  if (s.outcome || s.paused || !s.timer || s.timer.pausedAt !== null) return null;
  if (role !== s.turn || seq !== s.picks) return null;
  const trial = TRIALS[s.run.length]!;
  if (!(TRIAL_CHOICES[trial] as readonly string[]).includes(guess)) return null;
  if (judgeAt < s.timer.startsAt - EARLY_PICK_MS) return null;
  if (judgeAt > s.timer.startsAt + PICK_MS + PICK_GRACE_MS) return null;
  const [card, ...deck] = s.deck;
  if (!card) return null;

  const verdict = judgeCard(trial, s.run, card, guess);
  const timeouts = { ...s.timeouts, [role]: timedOut ? s.timeouts[role] + 1 : 0 };
  let next: SuitState = {
    ...s,
    deck,
    left: deck.length,
    picks: s.picks + 1,
    last: { by: role, trial: s.run.length, guess, card, verdict, timedOut },
    timeouts,
    timeoutsTotal: s.timeoutsTotal + (timedOut ? 1 : 0),
  };
  let showMs: number = SHOW_MS[verdict];

  if (verdict === "free") {
    next = { ...next, usedTop: card, usedCount: s.usedCount + 1, freePasses: s.freePasses + 1 };
  } else if (verdict === "right") {
    const run = [...s.run, card];
    next = { ...next, run };
    if (run.length === TRIALS.length) {
      // P6: four in a row.
      if (s.rebuttal === role) return { ...next, outcome: "draw", timer: null };
      if (role !== s.starter) return { ...next, outcome: role, timer: null };
      // The starter finished first: the other gets one rebuttal run (the run goes to the used pile).
      const used = { ...next, usedTop: card, usedCount: s.usedCount + run.length };
      const t = startTurn(used, otherRole(role), otherRole(role), randomInt);
      next = t.s;
      showMs = SHOW_MS.wrong + (t.reshuffled ? SHOW_MS.reshuffle : 0);
    }
  } else {
    // P2: a miss: the run goes to the used pile; on a rebuttal, the starter wins.
    const used = { ...next, usedTop: card, usedCount: s.usedCount + s.run.length + 1, run: [] };
    if (s.rebuttal === role) return { ...used, outcome: otherRole(role), timer: null };
    const t = startTurn(used, otherRole(role), null, randomInt);
    next = t.s;
    if (t.reshuffled) showMs += SHOW_MS.reshuffle;
  }

  // P7: two time-outs in a row by the same person: nobody's there, so the game waits for Continue.
  if (timeouts[role] >= TIMEOUTS_TO_PAUSE) return { ...next, paused: true, timer: null };
  return { ...next, timer: { startsAt: now + showMs, pausedAt: null } };
}

/** P7: the time's up (1 s after): the room picks one of the trial's choices at random for whoever's turn it is. */
export function suitTimeOut(
  s: SuitState,
  now: number,
  randomInt: (n: number) => number,
): SuitState {
  const due = suitDueAt(s);
  if (due === null || now < due) return s;
  const choices = TRIAL_CHOICES[TRIALS[s.run.length]!];
  const guess = choices[randomInt(choices.length)]!;
  // (At the very end of its time: inside the 1 s grace, so it always counts.)
  // (Judged at the end of its 30 s, so it always counts; the next 30 s start from now, after its card is shown:
  // review M2.)
  return (
    suitPick(s, s.turn, s.picks, guess, now, randomInt, true, s.timer!.startsAt + PICK_MS) ?? s
  );
}

/**
 * P7: Continue after a pause (either of you): a fresh 30 s, and the time-outs start counting again. With your
 * partner away (P8), the fresh 30 s stand still until they're back (review M1).
 */
export function suitContinue(s: SuitState, now: number, partnerAway = false): SuitState {
  if (!s.paused || s.outcome) return s;
  return {
    ...s,
    paused: false,
    timeouts: { host: 0, guest: 0 },
    timer: { startsAt: now, pausedAt: partnerAway ? now : null },
  };
}

/** P8: someone's away: the clock stands still from `at`. */
export function suitPause(s: SuitState, at: number): SuitState {
  if (!s.timer || s.timer.pausedAt !== null) return s;
  return { ...s, timer: { ...s.timer, pausedAt: at } };
}

/** P8: …and carries on where it stood (moved on by the time they were away). */
export function suitResume(s: SuitState, now: number): SuitState {
  if (!s.timer || s.timer.pausedAt === null) return s;
  const away = Math.max(0, now - s.timer.pausedAt);
  return { ...s, timer: { startsAt: s.timer.startsAt + away, pausedAt: null } };
}
