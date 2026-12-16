// MOCKUP (exp/card-streak-mockups): Card Streak's rules, run in the browser for the mockup. The real game will run
// these in the room (the server), so neither browser ever knows the deck's order.

export const SUITS = ["hearts", "diamonds", "clubs", "spades"] as const;
export type Suit = (typeof SUITS)[number];
/** 2 is lowest, Ace highest (the owner: Ace is always high). */
export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"] as const;
export type Rank = (typeof RANKS)[number];
export interface Card {
  rank: Rank;
  suit: Suit;
}

export const SUIT_SYMBOL: Record<Suit, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠",
};
export const SUIT_NAME: Record<Suit, string> = {
  hearts: "Hearts",
  diamonds: "Diamonds",
  clubs: "Clubs",
  spades: "Spades",
};
export const isRed = (c: Card) => c.suit === "hearts" || c.suit === "diamonds";
export const value = (c: Card) => RANKS.indexOf(c.rank);
export const cardKey = (c: Card) => `${c.rank}-${c.suit}`;

/**
 * The most cards one run can use: 4 trials, plus up to 3 free passes on Higher or lower (the other three cards of
 * the first card's value) and up to 3 on In between or outside (what's left of the two edges' values).
 */
export const MOST_CARDS_A_RUN = 10;

export function freshDeck(): Card[] {
  const deck = SUITS.flatMap((suit) => RANKS.map((rank) => ({ rank, suit })));
  // Fisher–Yates with the browser's strong random numbers (the room will do the same).
  for (let i = deck.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0]! % (i + 1);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

export const TRIALS = ["colour", "higher-lower", "in-out", "suit"] as const;
export type Trial = (typeof TRIALS)[number];
export type Guess =
  | "red"
  | "black"
  | "higher"
  | "lower"
  | "between"
  | "outside"
  | Suit;

export const TRIAL_TITLE: Record<Trial, string> = {
  colour: "Red or black?",
  "higher-lower": "Higher or lower?",
  "in-out": "In between or outside?",
  suit: "Which suit?",
};

export const CHOICES: Record<Trial, readonly Guess[]> = {
  colour: ["red", "black"],
  "higher-lower": ["higher", "lower"],
  "in-out": ["between", "outside"],
  suit: SUITS,
};

export type Verdict = "right" | "wrong" | "free";

/** The card drawn for a trial, against the run so far: right, wrong, or a free pass (equal to an edge: go again). */
export function judge(trial: Trial, run: readonly Card[], card: Card, guess: Guess): Verdict {
  const v = value(card);
  switch (trial) {
    case "colour":
      return (guess === "red") === isRed(card) ? "right" : "wrong";
    case "higher-lower": {
      const r = value(run[0]!);
      if (v === r) return "free";
      return (guess === "higher") === v > r ? "right" : "wrong";
    }
    case "in-out": {
      const [a, b] = [value(run[0]!), value(run[1]!)].sort((x, y) => x - y) as [number, number];
      if (v === a || v === b) return "free";
      const inside = v > a && v < b;
      return (guess === "between") === inside ? "right" : "wrong";
    }
    case "suit":
      return guess === card.suit ? "right" : "wrong";
  }
}

/** The pretend partner's pick: a sensible player (the mockup only). */
export function partnerGuess(trial: Trial, run: readonly Card[]): Guess {
  const coin = () => Math.random() < 0.5;
  switch (trial) {
    case "colour":
      return coin() ? "red" : "black";
    case "higher-lower": {
      const r = value(run[0]!);
      return r < 6 ? "higher" : r > 6 ? "lower" : coin() ? "higher" : "lower";
    }
    case "in-out": {
      const [a, b] = [value(run[0]!), value(run[1]!)].sort((x, y) => x - y) as [number, number];
      const inside = b - a - 1;
      const outside = a + (12 - b);
      return inside > outside ? "between" : "outside";
    }
    case "suit":
      return SUITS[Math.floor(Math.random() * 4)]!;
  }
}

export const GUESS_LABEL: Record<Guess, string> = {
  red: "Red",
  black: "Black",
  higher: "Higher",
  lower: "Lower",
  between: "In between",
  outside: "Outside",
  hearts: "Hearts",
  diamonds: "Diamonds",
  clubs: "Clubs",
  spades: "Spades",
};
