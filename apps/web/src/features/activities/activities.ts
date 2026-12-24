import { previewActivities, type ActivityGroup } from "@magnolia/shared";
import { AudioLines, Boxes, Brush, Camera, Palette, Spade, type LucideIcon } from "lucide-react";

/** What the lobby says about an activity being tried out early (#57). */
const PREVIEW_LINES: Record<string, string> = {
  "colour-match": "A colour shows for a moment. Make it again from memory. Closest gets the point",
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
  /** The lobby's tab (#30 P16): `play` shows as Versus, `make` as Co-op (#67 P1); the room's list has the same. */
  group: ActivityGroup;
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
    // #62 P17: third, in Word Chain's place (Word Chain comes back later).
    id: "suit-yourself",
    name: "Suit Yourself",
    description: "A card game of hunches, hearts, and high hopes",
    status: "available",
    href: "/suit-yourself",
    accent: "pink",
    icon: Spade,
    // #59 P19 (the owner agreed).
    about:
      "Call the next card four times in a row, its colour, higher or lower than the first, in between or outside the first two, then its suit",
    time: "About 5 minutes",
    group: "play",
  },
  {
    // #66 P17: fourth, Doodle fifth (the owner).
    id: "dialed-in",
    name: "Dialed In",
    description: "A listening game with all the twists and tunes",
    status: "available",
    href: "/dialed-in",
    accent: "blue",
    // #63 P19: the sound bars (the owner, mockup round 13).
    icon: AudioLines,
    // #63 P19 (the owner agreed).
    about:
      "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point",
    time: "About 3 minutes",
    group: "play",
  },
  {
    // #73 (#68 P15): fifth, Doodle sixth (the owner).
    id: "stacked",
    name: "Stacked",
    description: "A counting game that piles on the pressure",
    status: "available",
    href: "/stacked",
    accent: "pink",
    // #68 P15: lucide's Boxes (the owner, mockup round 4).
    icon: Boxes,
    // #68 P17 (the owner, mockup round 10).
    about:
      "See a stack of cubes for a moment, then count them from memory, ignore the distractions, quickest and closest wins",
    time: "About 4 minutes",
    group: "play",
  },
  {
    // #83 (#80 P25): sixth, live; its page is /doodle (D13), its id stays `draw`.
    id: "draw",
    name: "Doodle",
    // #80 P25 (the owner, mockup round 8).
    description: "Draw on the same canvas to your heart's content",
    status: "available",
    href: "/doodle",
    // #73 (#68 P15): blue now (Stacked is pink), so the colours still alternate.
    accent: "blue",
    icon: Brush,
    // #80 P28 (the owner, mockup round 8).
    about: "Draw, colour, and create together on one shared canvas",
    time: "As long as you like",
    group: "make",
  },
];

/**
 * #57: activities switched on early in the lobby for trying them locally (the git-ignored .env.local and the
 * automated tests' build only; never production's). The home page keeps them Coming soon.
 */
const PREVIEW = previewActivities(process.env.NEXT_PUBLIC_PREVIEW_ACTIVITIES) as readonly string[];

/** The activities as the lobby's picker shows them (#30 P14–P17), in the room's order. */
export const LOBBY_ACTIVITIES = ACTIVITIES.map((a) => ({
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
