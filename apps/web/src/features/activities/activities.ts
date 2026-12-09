import { Brush, Camera, Gamepad2, MessageCircleQuestionMark, type LucideIcon } from "lucide-react";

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
    description: "Snap a photo strip together, live.",
    status: "available",
    href: "/photobooth",
    accent: "pink",
    icon: Camera,
    about: "Take four photos together, pick your favourites and download a card to keep.",
    time: "About 5 minutes",
    group: "make",
  },
  {
    id: "draw",
    name: "Draw Together",
    description: "Doodle on the same page at the same time.",
    status: "coming-soon",
    href: "/draw",
    accent: "blue",
    icon: Brush,
    about: "One canvas, two pens: draw at the same time and save what you made.",
    time: "As long as you like",
    group: "make",
  },
  {
    id: "questions",
    name: "Questions",
    description: "Ask each other anything, live or one a day.",
    status: "coming-soon",
    href: "/questions",
    accent: "pink",
    icon: MessageCircleQuestionMark,
    about: "Answer the same question, then see each other's answers.",
    time: "About 10 minutes",
    group: "time",
  },
  {
    id: "mini-games",
    name: "Mini-games",
    description: "Quick two-player games to play together.",
    status: "coming-soon",
    href: "/games",
    accent: "blue",
    icon: Gamepad2,
    about: "Quick head-to-head games: who's faster, who knows the other better.",
    time: "A few minutes each",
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
