"use client";
/* eslint-disable @next/next/no-html-link-for-pages, @next/next/no-location-assign-relative-destination -- (a mockup panel: full page loads are fine) */

// MOCKUP (exp/cube-count-mockups): the floating panel, as in Dialed In's mockups: the pages to visit, the options to
// compare (kept in this browser, so a reload keeps them) and the moments to jump to.
//
// Locked in (round 4): the name Stacked with the boxes icon; both press Next after a reveal; counting starts at 0;
// a cube the same size all game; scored on time, 5 s for each cube off. Round 5: lilac stone cubes in both modes on a
// lilac window; "Partner", never a made-up name. Round 6: the crown line; the plain how-it's-played; the cubes show in
// the counting window with the controls hidden; counting rolls in with a little bounce.
import { useState, useSyncExternalStore } from "react";

const EVENT = "cc-mockup-options";
export const JUMP_EVENT = "cc-mockup-jump";
const GAME = "/mockup/cubes/game";
export const NAME = "Stacked";

export const OPTIONS = {
  card: {
    label: "Home card line",
    choices: [
      ["counts", "A counting game where every cube counts"],
      ["peeks", "A counting game of quick peeks and hidden blocks"],
      ["adds", "A counting game where it all adds up"],
      ["top", "A counting game, take it from the top"],
      ["pressure", "A counting game where the pressure stacks up"],
      ["blinks", "A counting game of blocks, blinks, and bold guesses"],
    ],
    def: "counts",
  },
  sum: {
    label: "The reveal's sum (card size)",
    choices: [
      ["fixed", "Cards are full size all round (room saved for the sum)"],
      ["ticker", "Cards stay small; the sum rolls by in one line"],
    ],
    def: "fixed",
  },
  lock: {
    label: "Locked in looks",
    choices: [
      ["click", "Just the corner padlock (the glow means the round's winner)"],
      ["glow", "The corner padlock, and a glow in your colour"],
    ],
    def: "click",
  },
  note: {
    label: "Settings: a hint",
    choices: [
      ["under", "Don't forget the cubes hiding underneath"],
      ["psst", "Psst: count the ones holding the others up too"],
      ["cant", "Remember the cubes you can't see"],
      ["none", "No hint"],
    ],
    def: "under",
  },
  roundN: {
    label: "Get ready: which round",
    choices: [
      ["bar", "Only in the glass bar (as the other games)"],
      ["box", "Also at the top of the countdown box"],
    ],
    def: "bar",
  },
} as const satisfies Record<
  string,
  { label: string; choices: ReadonlyArray<readonly [string, string]>; def: string }
>;
export type OptionKey = keyof typeof OPTIONS;

const read = (k: OptionKey): string => {
  try {
    const v = localStorage.getItem(`mockup:cc:${k}`);
    return v !== null && OPTIONS[k].choices.some(([x]) => x === v) ? v : OPTIONS[k].def;
  } catch {
    return OPTIONS[k].def;
  }
};

export function useMockup(k: OptionKey): string {
  return useSyncExternalStore(
    (changed) => {
      window.addEventListener(EVENT, changed);
      return () => window.removeEventListener(EVENT, changed);
    },
    () => read(k),
    () => OPTIONS[k].def,
  );
}

/** An option's words (the lines), not its key. */
export function useLine(k: "card" | "note"): string {
  const v = useMockup(k);
  return (OPTIONS[k].choices as ReadonlyArray<readonly [string, string]>).find(
    ([x]) => x === v,
  )![1];
}

/** Locked in (round 6): its page's line, and how it's played. */
export const TAGLINE = "Stack it up, count it down, sharpest eye takes the crown";
export const ABOUT =
  "See a stack of cubes for a moment, then count them from memory, quickest and closest wins";

function choose(k: OptionKey, v: string) {
  localStorage.setItem(`mockup:cc:${k}`, v);
  window.dispatchEvent(new Event(EVENT));
}

export const JUMPS = [
  ["settings", "The settings"],
  ["ready", "A round: get ready"],
  ["appear", "A round: it appears"],
  ["fly", "A round: it flies past"],
  ["pattern", "A round: a pattern flash"],
  ["count", "A round: counting"],
  ["locked", "A round: you're locked in"],
  ["reveal", "A reveal: you're closer"],
  ["reveal2", "A reveal: your partner's closer"],
  ["won", "Who won: you"],
  ["lost", "Who won: your partner"],
] as const;

export function MockupPanel() {
  const [open, setOpen] = useState(true);
  const values = Object.fromEntries(
    (Object.keys(OPTIONS) as OptionKey[]).map((k) => [k, useMockup(k)]), // eslint-disable-line react-hooks/rules-of-hooks
  ) as Record<OptionKey, string>;
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-3 bottom-3 z-[60] rounded-full bg-foreground px-3 py-1.5 text-xs font-bold text-background"
      >
        Mockup controls
      </button>
    );
  const link = "rounded-full bg-secondary px-2.5 py-1 hover:underline";
  return (
    <div className="fixed right-3 bottom-3 z-[60] flex max-h-[90dvh] w-[28rem] flex-col gap-1.5 overflow-auto rounded-2xl bg-card/95 p-3 text-xs font-bold shadow-[0_0_0_2px_var(--border),0_8px_24px_rgb(0_0_0/0.15)]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-foreground px-2.5 py-1 text-background">MOCKUP</span>
        <a href="/" className={link}>
          Home
        </a>
        <a href="/cubes" className={link}>
          Its page
        </a>
        <a href="/mockup/cubes/lobby" className={link}>
          Lobby
        </a>
        <a href={GAME} className={link}>
          The game
        </a>
        <a href="/mockup/cubes" className={link}>
          Difficulty
        </a>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="ml-auto rounded-full bg-secondary px-2.5 py-1"
        >
          Hide ✕
        </button>
      </div>
      {(Object.keys(OPTIONS) as OptionKey[]).map((k) => (
        <label key={k} className="flex items-center gap-2">
          <span className="w-32 shrink-0 text-ink-soft">{OPTIONS[k].label}</span>
          <select
            value={values[k]}
            onChange={(e) => choose(k, e.target.value)}
            className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-2 py-1"
          >
            {OPTIONS[k].choices.map(([v, text]) => (
              <option key={v} value={v}>
                {text}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label className="flex items-center gap-2">
        <span className="w-32 shrink-0 text-ink-soft">Jump to</span>
        <select
          value=""
          onChange={(e) => {
            const to = e.target.value;
            if (!to) return;
            if (location.pathname !== GAME) {
              sessionStorage.setItem("mockup:cc:jump", to);
              location.href = GAME;
            } else window.dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: to }));
          }}
          className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-2 py-1"
        >
          <option value="">Pick a moment…</option>
          {JUMPS.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** The home card's line: the panel's choice. */
export function MockCardLine() {
  return <>{useLine("card")}</>;
}

/** The cubes' colours (a class for the page round them): lilac stone in both modes (locked in, round 5). */
export function usePaint(): string {
  return "cc-lilac";
}

/** The window's background (a class for the window itself): lilac (locked in, round 5). */
export function useWindowPaint(): string {
  return "cc-win-lilac";
}
