"use client";

// MOCKUP: a client list, so the cards can read the panel.
import { ActivityCard } from "./ActivityCard";
import { ACTIVITIES, type Activity } from "./activities";

export function ActivityGrid({ activities = ACTIVITIES }: { activities?: readonly Activity[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:gap-x-6 sm:gap-y-8 lg:grid-cols-4">
      {activities.map((activity) => (
        <li key={activity.id}>
          <ActivityCard activity={activity} />
        </li>
      ))}
    </ul>
  );
}
