import type { CSSProperties } from "react";
import { ActivityCard } from "./ActivityCard";
import { ACTIVITIES, type Activity } from "./activities";

/**
 * #66 P17 (the owner, mockup round 4): how many a row on a wide screen: the fewest rows of at most 4, then as even
 * as they can be (5 is 3 + 2, 6 is 3 + 3, 7 is 4 + 3, 9 is 3 + 3 + 3). Each row centred; two a row on a phone.
 */
export function perRow(n: number): number {
  const rows = Math.ceil(n / 4);
  return Math.ceil(n / rows);
}

export function ActivityGrid({ activities = ACTIVITIES }: { activities?: readonly Activity[] }) {
  return (
    <ul
      className="flex flex-wrap justify-center gap-x-4 gap-y-7 sm:gap-x-6 sm:gap-y-8"
      style={{ ["--across" as string]: perRow(activities.length) } as CSSProperties}
    >
      {activities.map((activity) => (
        <li
          key={activity.id}
          className="w-[calc((100%-1rem)/2)] sm:w-[calc((100%-1.5rem)/2)] lg:w-[calc((100%-(var(--across)-1)*1.5rem)/var(--across))]"
        >
          <ActivityCard activity={activity} />
        </li>
      ))}
    </ul>
  );
}
