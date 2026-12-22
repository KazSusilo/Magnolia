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
      ["stack", "Stacked on the left, the controls under them"],
    ],
    def: "side",
  },
  tools: {
    label: "Toolbar",
    choices: [
      ["top", "Above the page (cameras beside)"],
      ["bottom", "Under the page (cameras beside)"],
      ["left", "Down the left of the page (cameras beside)"],
    ],
    def: "top",
  },
  shape: {
    label: "Page shape",
    choices: [
      ["best", "The biggest for this layout"],
      ["4:3", "4 : 3"],
      ["16:10", "16 : 10"],
      ["3:2", "3 : 2"],
      ["1:1", "1 : 1"],
      ["16:9", "16 : 9"],
    ],
    def: "best",
  },
  pen: {
    label: "Partner's pen",
    choices: [
      ["over", "Showing while it's over the page"],
      ["drawing", "Only while they draw"],
    ],
    def: "over",
  },
  start: {
    label: "Starting",
    choices: [
      ["card", "A start card: pick the paper, both Ready"],
      ["straight", "Straight onto a white page"],
    ],
    def: "card",
  },
  zoom: {
    label: "Extra: zoom",
    choices: [
      ["off", "Off"],
      ["on", "On (your screen only)"],
    ],
    def: "off",
  },
  select: {
    label: "Extra: select",
    choices: [
      ["off", "Off"],
      ["on", "On (a box to move or delete)"],
    ],
    def: "off",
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
  ["start", "The start card"],
  ["draw", "Drawing together (your partner draws live)"],
  ["pen-still", "Your partner's pen, still for 3 s (dimmed)"],
  ["wheel", "The colour wheel open"],
  ["paper", "The paper menu open"],
  ["paper-partner", "Your partner switches the paper"],
  ["picture", "A pasted picture, being placed (move, resize, turn)"],
  ["drop", "Dragging a picture over the page"],
  ["clear", "You press Clear"],
  ["clear-partner", "Your partner asks to clear"],
  ["finish", "You press Finish"],
  ["finish-partner", "Your partner has finished"],
  ["done", "The last look"],
  ["zoom", "Zoomed in (Extra: zoom)"],
  ["select", "A selection (Extra: select)"],
  ["select-partner", "A selection where your partner is drawing"],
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

export function askedMoment(): boolean {
  return new URLSearchParams(location.search).has("at");
}
