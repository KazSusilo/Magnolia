import { z } from "zod";

/**
 * The activities you can choose in the lobby (#20 P2), in the home page's order. Only available ones can be
 * chosen (the room refuses the rest); the website shows the others as "Coming soon". Each has its group, the
 * lobby's tab (#67 P5): `play` is shown as Versus, `make` as Co-op, `time` (Spend time) has none yet.
 */
export const ROOM_ACTIVITIES = [
  { id: "photobooth", available: true, group: "make" },
  { id: "colour-match", available: true, group: "play" },
  // #59: Suit Yourself (live since #62).
  { id: "suit-yourself", available: true, group: "play" },
  // #63: Dialed In (live since #66).
  { id: "dialed-in", available: true, group: "play" },
  // #68: Stacked (Coming soon until its part 3; PREVIEW_ACTIVITIES=stacked switches it on early).
  { id: "stacked", available: false, group: "play" },
  { id: "draw", available: false, group: "make" },
  { id: "word-chain", available: false, group: "play" },
] as const;

/** The lobby's groups (#30 P16, #67 P1). */
export const ACTIVITY_GROUPS = ["make", "play", "time"] as const;
export type ActivityGroup = (typeof ACTIVITY_GROUPS)[number];
/** The tab Random was pressed in (#67 P4): All, or one of the groups. */
export const RollTabSchema = z.enum(["all", ...ACTIVITY_GROUPS]);
export type RollTab = z.infer<typeof RollTabSchema>;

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
 * available (nothing to choose between). `random` gives a number in [0, 1).
 *
 * #67 P4: from the open tab only (`tab`, All when not said): one available in it, that one (even if it's
 * `current`); none, null.
 */
export function rollActivity(
  available: readonly ActivityId[],
  current: ActivityId,
  random: () => number,
  tab: RollTab = "all",
): ActivityId | null {
  if (available.length < 2) return null;
  const inTab = tab === "all" ? available : available.filter((id) => activityGroup(id) === tab);
  if (inTab.length === 0) return null;
  const options = inTab.filter((id) => id !== current);
  const from = options.length > 0 ? options : inTab;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))]!;
}

/** An activity's group (#67 P5). */
export function activityGroup(id: ActivityId): ActivityGroup {
  return ROOM_ACTIVITIES.find((a) => a.id === id)!.group;
}

/**
 * Your local time (#30 P11), as minutes ahead of UTC (UTC+9 is 540, UTC-5 is -300): UTC-12 to UTC+14. Only the
 * offset is shared, never a city or time-zone name; null means "don't show my time".
 */
export const TimeOffsetSchema = z.number().int().min(-720).max(840);
