"use client";

// MOCKUP (exp/perfect-pitch-mockups): five cards, laid out three ways to compare (the panel's "Home page").
import { useMockup } from "@/features/mockup/mockup";
import { ActivityCard } from "./ActivityCard";
import { ACTIVITIES, type Activity } from "./activities";

export function ActivityGrid({ activities = ACTIVITIES }: { activities?: readonly Activity[] }) {
  const layout = useMockup("home");
  const name = useMockup("name");
  const line = useMockup("homeLine");
  const shown = activities.map((a) =>
    a.id === "perfect-pitch" ? { ...a, name, description: line } : a,
  );
  // (Each row centred, so a short last row sits in the middle.)
  const width =
    layout === "5"
      ? "lg:w-[calc((100%-4*1.5rem)/5)]"
      : layout === "3+2"
        ? "lg:w-[calc((100%-2*1.5rem)/3)]"
        : "lg:w-[calc((100%-3*1.5rem)/4)]";
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-7 sm:gap-x-6 sm:gap-y-8">
      {shown.map((activity) => (
        <li key={activity.id} className={`w-[calc((100%-1rem)/2)] sm:w-[calc((100%-1.5rem)/2)] ${width}`}>
          <ActivityCard activity={activity} />
        </li>
      ))}
    </ul>
  );
}
