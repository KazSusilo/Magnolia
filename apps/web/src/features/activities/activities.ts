import { previewActivities } from "@magnolia/shared";
import { Brush, Camera, Link2, Palette, Spade, type LucideIcon } from "lucide-react";

/** What the lobby says about an activity being tried out early (#57). */
const PREVIEW_LINES: Record<string, string> = {
  "colour-match": "A colour shows for a moment. Make it again from memory. Closest gets the point",
  // #59 P19 (the owner agreed, to see on the dev).
  "suit-yourself": "Four right calls in a row: colour, higher or lower, in or out, then the suit",
};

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
    id: "colour-match",
    name: "Colour Match",
    description: "A memory game in every shade and form",
    status: "available",
    href: "/colour-match",
    accent: "blue",
    icon: Palette,
    about: "See a colour for a moment, then mix it from memory, closest gets the point",
    time: "About 3 minutes",
    group: "play",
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
];

/**
 * #57: activities switched on early in the lobby for trying them locally (the git-ignored .env.local and the
 * automated tests' build only; never production's). The home page keeps them Coming soon.
 */
const PREVIEW = previewActivities(process.env.NEXT_PUBLIC_PREVIEW_ACTIVITIES) as readonly string[];

/**
 * #61: Suit Yourself in the lobby only where the preview switch has it, in Word Chain's place (as part 3 does on the
 * home page: Photobooth, Colour Match, Suit Yourself, Doodle), until part 3 makes it available everywhere.
 */
const IN_LOBBY_ONLY: readonly Activity[] = PREVIEW.includes("suit-yourself")
  ? [
      {
        id: "suit-yourself",
        name: "Suit Yourself",
        description: "A card game of hunches, hearts, and high hopes",
        status: "coming-soon",
        href: "/suit-yourself",
        accent: "pink",
        icon: Spade,
        about: "Coming soon",
        time: "About 5 minutes",
        group: "play",
      },
    ]
  : [];

/** The activities as the lobby's picker shows them (#30 P14–P17), in the room's order. */
export const LOBBY_ACTIVITIES = [
  ...ACTIVITIES.slice(0, 2),
  ...IN_LOBBY_ONLY,
  ...ACTIVITIES.slice(2).filter((a) => !(IN_LOBBY_ONLY.length && a.id === "word-chain")),
].map((a) => ({
  id: a.id,
  name: a.name,
  line:
    PREVIEW.includes(a.id) && a.status !== "available" ? (PREVIEW_LINES[a.id] ?? a.about) : a.about,
  time: a.time,
  available: a.status === "available" || PREVIEW.includes(a.id),
  preview: a.status !== "available" && PREVIEW.includes(a.id),
  group: a.group,
  icon: a.icon,
}));
