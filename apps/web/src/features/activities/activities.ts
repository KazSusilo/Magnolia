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
  },
  {
    id: "draw",
    name: "Draw Together",
    description: "Doodle on the same page at the same time.",
    status: "coming-soon",
    href: "/draw",
    accent: "blue",
    icon: Brush,
  },
  {
    id: "questions",
    name: "Questions",
    description: "Ask each other anything, live or one a day.",
    status: "coming-soon",
    href: "/questions",
    accent: "pink",
    icon: MessageCircleQuestionMark,
  },
  {
    id: "mini-games",
    name: "Mini-games",
    description: "Quick two-player games to play together.",
    status: "coming-soon",
    href: "/games",
    accent: "blue",
    icon: Gamepad2,
  },
];
