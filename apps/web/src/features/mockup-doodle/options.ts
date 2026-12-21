"use client";

// MOCKUP (exp/doodle-mockups), round 1: the options to compare. Each is read from the page's address first
// (?cams=corners&tools=top…, so a screenshot can pick one) and then from this browser (the panel keeps them).
import { useSyncExternalStore } from "react";

export const OPTIONS_EVENT = "doodle-mockup-options";

export const OPTIONS = {
  cams: {
    label: "Cameras",
    choices: [
      ["side", "Left and right, beside the page"],
      ["corners", "Small, over the page's top corners"],
      ["above", "In a row above the page"],
    ],
    def: "side",
  },
  tools: {
    label: "Toolbar",
    choices: [
      ["top", "Along the top"],
      ["left", "Down the left (phones: the bottom)"],
      ["bottom", "Along the bottom"],
    ],
    def: "top",
  },
  size: {
    label: "Brush size",
    choices: [
      ["three", "Three sizes"],
      ["slider", "A slider"],
    ],
    def: "three",
  },
  wheel: {
    label: "Colour wheel",
    choices: [
      ["popup", "Opens from the rainbow box"],
      ["inline", "Always showing (left toolbar only)"],
    ],
    def: "popup",
  },
  clear: {
    label: "Clear",
    choices: [
      ["confirm", "Clear for both, after an Are you sure?"],
      ["agree", "Both must agree"],
    ],
    def: "confirm",
  },
  end: {
    label: "How it ends",
    choices: [
      ["lobby", "Lobby (both agree), from the toolbar"],
      ["finish", "Finish (both agree), then a last look"],
    ],
    def: "lobby",
  },
  start: {
    label: "Starting",
    choices: [
      ["straight", "Straight onto a blank page"],
      ["card", "A start card: pick the paper, both Ready"],
    ],
    def: "straight",
  },
  aspect: {
    label: "Page shape",
    choices: [
      ["4:3", "4 : 3"],
      ["16:9", "16 : 9 (wide)"],
    ],
    def: "4:3",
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
  ["draw", "Drawing together (your partner draws live)"],
  ["wheel", "The colour wheel open"],
  ["picture", "A pasted picture, being placed"],
  ["drop", "Dragging a picture over the page"],
  ["clear", "You press Clear"],
  ["clear-partner", "Your partner asks to clear (both agree)"],
  ["lobby", "You press Lobby / Finish"],
  ["lobby-partner", "Your partner wants to stop"],
  ["start", "The start card (Starting: start card)"],
  ["done", "The last look (How it ends: Finish)"],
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
  return (MOMENTS.find(([m]) => m === at)?.[0] ?? "draw") as Moment;
}
