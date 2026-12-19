"use client";

// MOCKUP (exp/perfect-pitch-mockups), round 4 (the owner): rows of no more than 4, as even as they can be: 5 is
// 3 + 2, 6 is 3 + 3, 7 is 4 + 3, 8 is 4 + 4, 9 is 3 + 3 + 3. Each row centred. (Two a row on a phone, as now.)
import type { CSSProperties } from "react";
import { AudioLines, AudioWaveform, Disc3, Ear, Gauge, Headphones, Music, Radio, type LucideIcon } from "lucide-react";
import { useMockup } from "@/features/mockup/mockup";
import { ActivityCard } from "./ActivityCard";
import { ACTIVITIES, type Activity } from "./activities";

/** Perfect Pitch's icon, to compare (round 12). */
const ICONS: Record<string, LucideIcon> = {
  waveform: AudioWaveform,
  lines: AudioLines,
  gauge: Gauge,
  radio: Radio,
  ear: Ear,
  headphones: Headphones,
  music: Music,
  disc: Disc3,
};

/** How many a row on a wide screen: the fewest rows of at most 4, then as even as they can be. */
export function perRow(n: number): number {
  const rows = Math.ceil(n / 4);
  return Math.ceil(n / rows);
}

export function ActivityGrid({ activities = ACTIVITIES }: { activities?: readonly Activity[] }) {
  // Locked in (round 13): Dialed In, the sound bars.
  const name = "Dialed In";
  const icon = ICONS.lines ?? AudioWaveform;
  const shown = activities.map((a) => (a.id === "perfect-pitch" ? { ...a, name, icon } : a));
  const across = perRow(shown.length);
  return (
    <ul
      className="flex flex-wrap justify-center gap-x-4 gap-y-7 sm:gap-x-6 sm:gap-y-8"
      style={{ ["--across" as string]: across } as CSSProperties}
    >
      {shown.map((activity) => (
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
