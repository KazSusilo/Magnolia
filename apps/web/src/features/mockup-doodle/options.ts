"use client";

// MOCKUP (exp/doodle-mockups), rounds 1 to 8: the options to compare. Each is read from the page's address first
// (?cams=corners&tools=top…, so a screenshot can pick one) and then from this browser (the panel keeps them).
import { COLOURS } from "@magnolia/shared";
import { useSyncExternalStore } from "react";

export const OPTIONS_EVENT = "doodle-mockup-options";

export const OPTIONS = {
  name: {
    label: "Partner's name",
    choices: [
      ["named", 'Has a name ("Sam wants to finish")'],
      ["none", 'No name ("Your partner wants to finish")'],
    ],
    def: "none",
  },
  // Round 8: the people's colours, from the room's own palette (the lobby's), to see tiles, pointers, badges and
  // tinted requests in other colours.
  you: {
    label: "Your colour",
    choices: COLOURS.map((c) => [c.id, c.name] as const),
    def: "blue",
  },
  partner: {
    label: "Partner's colour",
    choices: COLOURS.map((c) => [c.id, c.name] as const),
    def: "pink",
  },
  // (After round 8: how the brush pop-over shows Recent colours.)
  recent: {
    label: "Recent colours",
    choices: [
      ["today", "Today's: hidden until used, up to 6"],
      ["slots", "9 slots from the start, empty"],
      ["slots4", "9 slots, 4 filled (the mixed state)"],
    ],
    // (Round 9b: the owner picked the 9 empty slots.)
    def: "slots",
  },
  // (Round 9b: how the eraser's icon shows its size. Colourless, a pair with the brush's colour badge.)
  eraserBadge: {
    label: "Eraser badge",
    choices: [
      ["steps", "A dot in 3 clear steps (S, M, L)"],
      ["number", "The size as a small number"],
      ["scale", "A ring that grows from a clear minimum"],
    ],
    def: "steps",
  },
} as const satisfies Record<
  string,
  { label: string; choices: ReadonlyArray<readonly [string, string]>; def: string }
>;
export type OptionKey = keyof typeof OPTIONS;
export type Options = { [K in OptionKey]: (typeof OPTIONS)[K]["choices"][number][0] };

const valid = (k: OptionKey, v: string | null): v is string =>
  v !== null && OPTIONS[k].choices.some(([x]) => x === v);

function read(k: OptionKey): string {
  try {
    const fromUrl = new URLSearchParams(location.search).get(k);
    if (valid(k, fromUrl)) return fromUrl;
    const kept = localStorage.getItem(`mockup:doodle:${k}`);
    return valid(k, kept) ? kept : OPTIONS[k].def;
  } catch {
    return OPTIONS[k].def;
  }
}

const subscribe = (changed: () => void) => {
  window.addEventListener(OPTIONS_EVENT, changed);
  window.addEventListener("popstate", changed);
  return () => {
    window.removeEventListener(OPTIONS_EVENT, changed);
    window.removeEventListener("popstate", changed);
  };
};

export function useOption<K extends OptionKey>(k: K): Options[K] {
  return useSyncExternalStore(
    subscribe,
    () => read(k),
    () => OPTIONS[k].def,
  ) as Options[K];
}

/** The people's colours (round 8: the panel picks them). */
export function usePeople() {
  const you = useOption("you");
  const partner = useOption("partner");
  return {
    ME: COLOURS.find((c) => c.id === you)!,
    THEM: COLOURS.find((c) => c.id === partner)!,
  };
}

export function choose(k: OptionKey, v: string) {
  localStorage.setItem(`mockup:doodle:${k}`, v);
  const url = new URL(location.href);
  url.searchParams.set(k, v);
  history.replaceState(null, "", url);
  window.dispatchEvent(new Event(OPTIONS_EVENT));
}

/** The moments the panel can jump to (also ?at=…). */
export const MOMENTS = [
  ["home", "Home: the Doodle card, live"],
  ["page", "Doodle's own page (/draw): Create, Join and the picture"],
  ["lobby", "Lobby: the Co-op tab with Doodle picked"],
  ["lobby-partner", "Lobby: your partner picked Doodle"],
  ["start", "Both just came in: a blank White page"],
  ["draw", "Drawing together"],
  ["finish-partner", "Your partner asks to finish"],
  ["paper-partner", "Your partner asks to change the paper (colour and pattern, one request)"],
  ["paper-changed", "Your partner changes their paper request while it's waiting"],
  ["clear-partner", "Your partner asks to clear the page"],
  ["done", "The last look"],
  ["select-turn", "A selection being turned"],
  ["picture-turn", "A picture being turned"],
  // (Not in the panel's list since round 5, still there for ?at=…: the screenshots use them.)
  ["pen-still", "Your partner's pen, still for 3 s (dimmed)"],
  ["brush", "The brush pop-over (colours, wheel, hex, sizes)"],
  ["eraser", "The eraser's own sizes (its pop-over)"],
  ["picker", "The colour picker over the page"],
  ["wand", "A magic-wand selection (the house's walls)"],
  ["wand-turn", "A magic-wand selection being turned"],
  ["paper", "The paper pop-over"],
  ["paper-ask", "You ask for Night, grid, waiting for your partner"],
  ["zoom", "The zoom pop-over, zoomed in"],
  ["bucket", "You fill the house (paint bucket)"],
  ["bucket-partner", "Your partner fills the little heart"],
  ["picture", "A pasted picture, being placed"],
  ["drop", "Dragging a picture over the page"],
  ["select", "A selection (move, resize, turn, delete)"],
  ["select-partner", "A box round your partner's sun"],
  ["clear", "You ask to clear"],
  ["finish", "You press Finish (Not yet)"],
  ["done-keep", "The last look: you press Keep drawing"],
  ["done-partner", "The last look: your partner wants the lobby"],
] as const;
export type Moment = (typeof MOMENTS)[number][0];
/** The panel's list: the moments the owner wants to look at (round 5). */
export const JUMPS: readonly Moment[] = [
  "draw",
  "finish-partner",
  "paper-partner",
  "paper-changed",
  "clear-partner",
  "done",
  "select-turn",
  "picture-turn",
];
/** The moments outside the room (the home page, Doodle's page, the lobby). */
export const SURFACES = ["home", "page", "lobby", "lobby-partner"] as const;
export type Surface = (typeof SURFACES)[number];
export const isSurface = (m: string | null): m is Surface => SURFACES.includes(m as Surface);
export const JUMP_EVENT = "doodle-mockup-jump";

export function jump(to: Moment) {
  const url = new URL(location.href);
  url.searchParams.set("at", to);
  history.replaceState(null, "", url);
  window.dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: to }));
}

export function firstMoment(): Moment {
  const at = new URLSearchParams(location.search).get("at");
  return (MOMENTS.find(([m]) => m === at)?.[0] ?? "start") as Moment;
}

export function askedMoment(): boolean {
  return new URLSearchParams(location.search).has("at");
}
