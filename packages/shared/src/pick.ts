import type { BoothState } from "./booth";

/**
 * The Pick rules (#18), shared by the room (the referee) and both browsers. One card for you both: `pick[slot]` is
 * the photo (its index in the shoot) in that slot, or null (empty). Each photo can be in only one slot.
 */

/**
 * Puts photo `photo` in slot `slot` (null: takes the slot's photo off), as seen by someone who saw `was` there.
 * A photo already on the card moves, swapping with what was in the slot; a new one replaces it (the old one
 * goes back to the photos). Returns null when the move doesn't count: not on Pick, a slot or photo that doesn't
 * exist, the slot changed since you saw it (your partner got there first), or nothing would change.
 */
export function placePhoto(
  b: BoothState,
  slot: number,
  photo: number | null,
  was: number | null,
): BoothState | null {
  if (b.step !== "pick") return null;
  if (!Number.isInteger(slot) || slot < 0 || slot >= b.pick.length) return null;
  if (photo !== null && (!Number.isInteger(photo) || photo < 0 || photo >= b.shoot.photos.length)) {
    return null;
  }
  const current = b.pick[slot] ?? null;
  if (current !== was || current === photo) return null;
  const pick = [...b.pick];
  if (photo !== null) {
    const from = pick.indexOf(photo);
    if (from !== -1) pick[from] = current;
  }
  pick[slot] = photo;
  return { ...b, pick, ready: { host: false, guest: false } };
}

/** Every slot has a photo (Next needs it). */
export function cardFull(b: BoothState): boolean {
  return b.pick.length > 0 && b.pick.every((p) => p !== null);
}

/** An empty card for the layout (one slot per photo on it). */
export function emptyCard(shots: number): Array<number | null> {
  return Array.from({ length: shots }, () => null);
}
