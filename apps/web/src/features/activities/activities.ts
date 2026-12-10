import { Brush, Camera, Link2, Palette, type LucideIcon } from "lucide-react";

export type ActivityStatus = "available" | "coming-soon";
export type Accent = "pink" | "blue";

export interface Activity {
  id: string;
  name: string;
  description: string;
  status: ActivityStatus;
  /** Where the card links to. Only used when the activity is available. */
  href: string;
  accent: Accent;
  icon: LucideIcon;
  /** The lobby's panel (#30 P14): two lines at most, and how long it takes. */
  about: string;
  time: string;
  /** The lobby's group tab (#30 P16). */
  group: "make" | "play" | "time";
}

/** Every activity shown on the home page, in display order. Add new ones here. */
export const ACTIVITIES: readonly Activity[] = [
  {
    id: "photobooth",
    name: "Photobooth",
    description: "Create memories with a digital photo strip",
    status: "available",
    href: "/photobooth",
    accent: "pink",
    icon: Camera,
    about: "Take photos together, pick your favourites, and create memories to keep",
    time: "About 5 minutes",
    group: "make",
  },
  {
    id: "draw",
    name: "Doodle",
    description: "Draw on the same page at the same time",
    status: "coming-soon",
    href: "/draw",
    accent: "blue",
    icon: Brush,
    about: "Draw on the same page at the same time",
    time: "As long as you like",
    group: "make",
  },
  {
    id: "word-chain",
    name: "Word Chain",
    description: "Coming soon",
    status: "coming-soon",
    href: "/word-chain",
    accent: "pink",
    icon: Link2,
    about: "Coming soon",
    time: "A few minutes",
    group: "play",
  },
  {
    id: "colour-match",
    name: "Colour Match",
    description: "Coming soon",
    status: "coming-soon",
    href: "/colour-match",
    accent: "blue",
    icon: Palette,
    about: "Coming soon",
    time: "A few minutes",
    group: "play",
  },
];

/** The activities as the lobby's picker shows them (#30 P14–P17). */
export const LOBBY_ACTIVITIES = ACTIVITIES.map((a) => ({
  id: a.id,
  name: a.name,
  line: a.about,
  time: a.time,
  available: a.status === "available",
  group: a.group,
  icon: a.icon,
}));
