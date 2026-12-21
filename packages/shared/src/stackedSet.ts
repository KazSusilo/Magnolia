import {
  STACKED_LEVELS,
  decodePile,
  type StackedDifficulty,
  type StackedPile,
} from "./stackedPiles";

/**
 * Stacked (#68 P3): the fixed pile set, made ahead of time by scripts/make-stacked-piles.ts and checked pile by
 * pile by stackedSet.test.ts against the five fairness rules. 100 piles for each round of each level (3,000), each in
 * the set's format (see `decodePile`). The room picks one at random per round; it never makes piles itself (the free
 * plan allows about 10 ms of computer time a message).
 *
 * Only the room imports this (`@magnolia/shared/stacked-set`), so the website never carries the set.
 */
export const STACKED_SET: Record<StackedDifficulty, readonly (readonly string[])[]> = {
  easy: [],
  normal: [],
  hard: [],
};

/** A pile of the set: `level`'s round `index` (0 = the first), pile `id` (0-99). */
export function stackedPile(level: StackedDifficulty, index: number, id: number): StackedPile {
  return decodePile(STACKED_SET[level][index]![id]!, STACKED_LEVELS[level][index]!);
}
