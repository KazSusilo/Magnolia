// Suit Yourself's cards on screen (#61, carried over from the mockup's deck.ts, exp/card-streak-mockups). The rules
// themselves are the room's (packages/shared/src/suitYourself.ts); this only turns its cards ("10h") into what the
// screens draw, with the mockup's words.
import {
  cardSuit,
  SUITS,
  TRIAL_CHOICES,
  TRIALS,
  type Guess,
  type PlayingCard as RoomCard,
  type Suit,
  type Trial,
} from "@magnolia/shared";

export { SUITS, TRIALS, type Guess, type Suit, type Trial };

/** 2 is lowest, Ace highest (the owner: Ace is always high). */
export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"] as const;
export type Rank = (typeof RANKS)[number];
export interface Card {
  rank: Rank;
  suit: Suit;
}

/** The room's card ("10h", "Ac") as the screens draw it. */
export function toCard(c: RoomCard): Card {
  return { rank: c.slice(0, -1) as Rank, suit: cardSuit(c) };
}

export const SUIT_SYMBOL: Record<Suit, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠",
};
export const isRed = (c: Card) => c.suit === "hearts" || c.suit === "diamonds";
export const value = (c: Card) => RANKS.indexOf(c.rank);
export const cardKey = (c: Card) => `${c.rank}-${c.suit}`;

export const TRIAL_TITLE: Record<Trial, string> = {
  colour: "Red or black?",
  "higher-lower": "Higher or lower?",
  "in-out": "In between or outside?",
  suit: "Which suit?",
};

export const CHOICES: Record<Trial, readonly Guess[]> = TRIAL_CHOICES as Record<
  Trial,
  readonly Guess[]
>;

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
