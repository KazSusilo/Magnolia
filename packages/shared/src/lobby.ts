import { z } from "zod";

/**
 * The activities you can choose in the lobby (#20 P2), in the home page's order. Only available ones can be
 * chosen (the room refuses the rest); the website shows the others as "Coming soon".
 */
export const ROOM_ACTIVITIES = [
  { id: "photobooth", available: true },
  { id: "draw", available: false },
  { id: "questions", available: false },
  { id: "mini-games", available: false },
] as const;

export type ActivityId = (typeof ROOM_ACTIVITIES)[number]["id"];
export const ActivityIdSchema = z.enum(
  ROOM_ACTIVITIES.map((a) => a.id) as [ActivityId, ...ActivityId[]],
);

export function activityAvailable(id: ActivityId): boolean {
  return ROOM_ACTIVITIES.find((a) => a.id === id)!.available;
}
