"use client";

// MOCKUP ONLY (exp/card-streak-mockups): the options being compared, chosen from a floating panel and kept in this
// browser (localStorage), so they stay as you move between the home page, Card Streak's page and the game.
import { useState, useSyncExternalStore } from "react";

const EVENT = "mockup-change";
/** The game listens for this to jump to a moment (a new game, near a shuffle, a rebuttal…). */
export const JUMP_EVENT = "mockup-jump";

export const OPTIONS = {
  look: {
    label: "Table",
    choices: [
      ["magnolia", "A. Magnolia (cream card)"],
      ["felt", "B. Green felt (classic table)"],
    ],
    def: "magnolia",
  },
  back: {
    label: "Card back (A)",
    choices: [
      ["stripes", "1. Yellow stripes with the M"],
      ["bloom", "2. Lilac with a magnolia flower"],
      ["duo", "3. Yellow and pink halves (you two), a heart"],
      ["night", "4. Night ink with gold stars"],
      ["frame", "5. White with a gold frame and the M"],
      ["grid", "6. The page's lilac grid, a yellow seal"],
    ],
    def: "stripes",
  },
  count: {
    label: "Cards left",
    choices: [
      ["shown", "Shown (a number on the deck)"],
      ["hidden", "Hidden (just the deck's thickness)"],
    ],
    def: "shown",
  },
  timer: {
    label: "Timer",
    choices: [
      ["30", "30 s built in (picks at random at 0)"],
      ["none", "No timer"],
    ],
    def: "30",
  },
  turn: {
    label: "Whose turn",
    choices: [
      ["banner", "A. Bar pill, camera ring and a banner on each change"],
      ["quiet", "B. Bar pill and camera ring only"],
    ],
    def: "banner",
  },
  end: {
    label: "Lobby / Again",
    choices: [
      ["both", "Both yellow; pressed turns lilac 'Not yet' (like the Photobooth)"],
      ["again", "Again yellow, Lobby lilac"],
    ],
    def: "both",
  },
  name: {
    label: "Name",
    choices: [
      ["Suit Yourself", "Suit Yourself"],
      ["Card Streak", "Card Streak"],
      ["In the Cards", "In the Cards"],
      ["Ride or Die", "Ride or Die"],
      ["Lucky Streak", "Lucky Streak"],
      ["Big Deal", "Big Deal"],
    ],
    def: "Suit Yourself",
  },
  tagline: {
    label: "Tagline",
    choices: [
      ["1", "Read the cards, trust your gut, four in a row before the cut"],
      ["2", "Shuffle up and deal it out, four right calls, no room for doubt"],
      ["3", "Play your hand and call it true, four in a row and the win's on you"],
      ["4", "Hold your nerve and watch the pile, four in a row in winning style"],
      ["5", "Watch them come and watch them go, then call four right in a row"],
      ["6", "Lady luck or a memory sharp, four in a row to win their heart"],
      ["7", "Don't fold now, read the deal, four in a row and the win is real"],
    ],
    def: "1",
  },
  tile: {
    label: "Home tile line",
    choices: [
      ["1", "Wear your heart on your suit"],
      ["2", "Every card counts, and so does your memory"],
      ["3", "Read the deck, play your hand"],
      ["4", "A game of hunches and a good memory"],
      ["5", "Call the cards before they're dealt"],
      ["6", "Luck, nerve and a sharp memory"],
      ["7", "Follow your gut, card by card"],
      ["8", "Count the cards, then call the next"],
    ],
    def: "1",
  },
} as const;
export type OptionKey = keyof typeof OPTIONS;

const read = (k: OptionKey) => {
  try {
    return localStorage.getItem(`mockup:cs:${k}`) ?? OPTIONS[k].def;
  } catch {
    return OPTIONS[k].def;
  }
};

/** The option chosen in the panel (the default on the server, then this browser's choice). */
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

function choose(k: OptionKey, v: string) {
  localStorage.setItem(`mockup:cs:${k}`, v);
  window.dispatchEvent(new Event(EVENT));
}

export const choiceText = (k: OptionKey, v: string) =>
  (OPTIONS[k].choices as ReadonlyArray<readonly [string, string]>).find(([x]) => x === v)?.[1] ?? "";

const JUMPS = [
  ["you-start", "New game, you start"],
  ["partner-start", "New game, Alex starts"],
  ["near-shuffle", "Near a shuffle (11 cards left)"],
  ["shuffle-now", "A shuffle now (9 cards left)"],
  ["free-pass", "A free pass next (equal card)"],
  ["your-rebuttal", "Alex finished: your rebuttal"],
  ["one-to-go", "You're on the suit (last trial)"],
  ["timer-low", "Your timer at 5 s"],
  ["won", "Who won: you"],
  ["draw", "Who won: a draw"],
] as const;

/** The floating panel: every option, a click to change it; hideable. */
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
  return (
    <div className="fixed right-3 bottom-3 z-[60] flex w-[25rem] flex-col gap-1.5 rounded-2xl bg-card/95 p-3 text-xs font-bold shadow-[0_0_0_2px_var(--border),0_8px_24px_rgb(0_0_0/0.15)]">
      <div className="flex items-center gap-1.5">
        <span className="rounded-full bg-secondary px-2.5 py-1">MOCKUP</span>
        <a href="/" className="rounded-full bg-secondary px-2.5 py-1 hover:underline">
          Home
        </a>
        <a href="/card-streak" className="rounded-full bg-secondary px-2.5 py-1 hover:underline">
          Its page
        </a>
        <a
          href="/mockup/card-streak"
          className="rounded-full bg-secondary px-2.5 py-1 hover:underline"
        >
          The game
        </a>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="ml-auto rounded-full bg-foreground px-2.5 py-1 text-background"
        >
          Hide ✕
        </button>
      </div>
      {(Object.keys(OPTIONS) as OptionKey[]).map((k) => (
        <label key={k} className="flex items-center gap-2">
          <span className="w-28 shrink-0 text-ink-soft">{OPTIONS[k].label}</span>
          <select
            value={values[k]}
            onChange={(e) => choose(k, e.target.value)}
            className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-2 py-1"
          >
            {OPTIONS[k].choices.map(([v, name]) => (
              <option key={v} value={v}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-ink-soft">Jump to</span>
        <select
          value=""
          onChange={(e) => {
            const to = e.target.value;
            if (!to) return;
            if (!location.pathname.startsWith("/mockup/card-streak")) {
              sessionStorage.setItem("mockup:cs:jump", to);
              location.href = "/mockup/card-streak";
            } else window.dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: to }));
          }}
          className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-2 py-1"
        >
          <option value="">Pick a moment…</option>
          {JUMPS.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
