import { z } from "zod";

/**
 * The activities you can choose in the lobby (#20 P2), in the home page's order. Only available ones can be
 * chosen (the room refuses the rest); the website shows the others as "Coming soon".
 */
export const ROOM_ACTIVITIES = [
  { id: "photobooth", available: true },
  { id: "colour-match", available: true },
  // #59: Suit Yourself (live since #62).
  { id: "suit-yourself", available: true },
  // #63: Dialed In (Coming soon until part 3).
  { id: "dialed-in", available: false },
  { id: "draw", available: false },
  { id: "word-chain", available: false },
] as const;

export type ActivityId = (typeof ROOM_ACTIVITIES)[number]["id"];
export const ActivityIdSchema = z.enum(
  ROOM_ACTIVITIES.map((a) => a.id) as [ActivityId, ...ActivityId[]],
);

/**
 * Which activities can be started now. The room asks this object (not the list directly), so its tests can pretend
 * more are available (as they will be) to test Random (#30 P17).
 */
export const activityRules = {
  availableIds(): ActivityId[] {
    return ROOM_ACTIVITIES.filter((a) => a.available).map((a) => a.id);
  },
};

export function activityAvailable(id: ActivityId, preview: readonly ActivityId[] = []): boolean {
  return activityRules.availableIds().includes(id) || preview.includes(id);
}

/** #61: what Random can land on: the released activities and any switched on early, in the lobby's order. */
export function rollableActivities(preview: readonly ActivityId[] = []): ActivityId[] {
  return ROOM_ACTIVITIES.map((a) => a.id).filter((id) => activityAvailable(id, preview));
}

/**
 * #57: activities switched on early for trying them out locally (a comma-separated list, e.g. "colour-match"), from
 * the git-ignored local settings and the automated tests' servers only, never production's. Unknown names are
 * ignored.
 */
export function previewActivities(raw: string | undefined): ActivityId[] {
  const known = ROOM_ACTIVITIES.map((a) => a.id) as readonly string[];
  return (raw ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter((x): x is ActivityId => known.includes(x));
}

/** How long Random's roll plays on both screens (#30 P17); picks and Ready wait for it. */
export const ROLL_MS = 2500;

/**
 * Random (#30 P17): one of the available activities, not `current` when there's another; null with fewer than 2
 * (nothing to choose between). `random` gives a number in [0, 1).
 */
export function rollActivity(
  available: readonly ActivityId[],
  current: ActivityId,
  random: () => number,
): ActivityId | null {
  if (available.length < 2) return null;
  const options = available.filter((id) => id !== current);
  const from = options.length > 0 ? options : available;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))]!;
}

/**
 * Your local time (#30 P11), as minutes ahead of UTC (UTC+9 is 540, UTC-5 is -300): UTC-12 to UTC+14. Only the
 * offset is shared, never a city or time-zone name; null means "don't show my time".
 */
export const TimeOffsetSchema = z.number().int().min(-720).max(840);
