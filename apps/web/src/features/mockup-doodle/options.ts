"use client";

// MOCKUP (exp/doodle-mockups), rounds 1 to 3: the options to compare. Each is read from the page's address first
// (?cams=corners&tools=top…, so a screenshot can pick one) and then from this browser (the panel keeps them).
import { useSyncExternalStore } from "react";

export const OPTIONS_EVENT = "doodle-mockup-options";

export const OPTIONS = {
  colours: {
    label: "Colours",
    choices: [
      ["brush", "Inside the brush's pop-over (one row fewer)"],
      ["bar", "The 9 colour boxes on the toolbar"],
    ],
    def: "brush",
  },
  notyet: {
    label: "Pressed Finish",
    choices: [
      ["yellow", 'Stays yellow, "Not yet"'],
      ["lilac", 'Turns lilac, "Not yet"'],
    ],
    def: "yellow",
  },
  pick: {
    label: "Select picks up",
    choices: [
      ["all", "Everything inside the box (yours and theirs)"],
      ["mine", "Only your own lines and pictures"],
    ],
    def: "all",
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

export function choose(k: OptionKey, v: string) {
  localStorage.setItem(`mockup:doodle:${k}`, v);
  const url = new URL(location.href);
  url.searchParams.set(k, v);
  history.replaceState(null, "", url);
  window.dispatchEvent(new Event(OPTIONS_EVENT));
}

/** The moments the panel can jump to (also ?at=…). */
export const MOMENTS = [
  ["start", "Both just came in: a blank White page"],
  ["draw", "Drawing together (some drawn already)"],
  ["pen-still", "Your partner's pen, still for 3 s (dimmed)"],
  ["brush", "The brush pop-over (colours, wheel, hex, sizes)"],
  ["wheel", "The colour wheel open (hex code, recent colours)"],
  ["size", "The brush size pop-over (colour boxes on the toolbar)"],
  ["picker", "The colour picker over the page"],
  ["wand", "A magic-wand selection (the house's walls)"],
  ["wand-turn", "A magic-wand selection being turned"],
  ["tolerance", "The bucket and wand's tolerance pop-over"],
  ["paper", "The paper pop-over"],
  ["paper-ask", "You propose Night, waiting for your partner"],
  ["paper-partner", "Your partner proposes Night"],
  ["zoom", "The zoom pop-over, zoomed in"],
  ["bucket", "You fill the house (paint bucket)"],
  ["bucket-partner", "Your partner fills the little heart"],
  ["picture", "A pasted picture, being placed"],
  ["picture-turn", "Turning a picture (the angle showing)"],
  ["drop", "Dragging a picture over the page"],
  ["select", "A selection (move, resize, turn, delete)"],
  ["select-turn", "A selection being turned"],
  ["select-partner", "A box round your partner's sun"],
  ["clear", "You ask to clear"],
  ["clear-partner", "Your partner asks to clear"],
  ["finish", "You press Finish (Not yet)"],
  ["finish-partner", "Your partner wants to finish"],
  ["done", "The last look"],
  ["done-keep", "The last look: you press Keep drawing"],
  ["done-partner", "The last look: your partner wants the lobby"],
] as const;
export type Moment = (typeof MOMENTS)[number][0];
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
