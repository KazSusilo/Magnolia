"use client";

// MOCKUP ONLY (exp/card-streak-mockups): the options being compared, chosen from a floating panel and kept in this
// browser (localStorage), so they stay as you move between the home page, Card Streak's page and the game.
import { useState, useSyncExternalStore } from "react";

const EVENT = "mockup-change";
/** The game listens for this to jump to a moment (a new game, near a shuffle, a rebuttal…). */
export const JUMP_EVENT = "mockup-jump";

// Locked in (round 3): the Magnolia table, cards left shown, the 30 s timer, the banner on each turn, the tagline
// "Read the cards, trust your gut…".
export const OPTIONS = {
  back: {
    label: "Card back centre",
    choices: [
      ["m", "The handwritten M"],
      ["trumpet", "Lily 1: trumpet"],
      ["star", "Lily 2: open, from the front"],
      ["calla", "Lily 3: calla"],
      ["pair", "Lily 4: bud and bloom"],
      ["simple", "Lily 5: simple three-petal"],
      ["line", "Lily 6: one line"],
    ],
    def: "m",
  },
  backBg: {
    label: "Card back",
    choices: [
      ["stripes", "Yellow stripes"],
      ["frame", "White, gold frame"],
      ["lattice", "Cream, gold lattice"],
      ["sunburst", "Yellow sunburst"],
      ["inset", "Plain yellow, white inner line"],
    ],
    def: "stripes",
  },
  backDark: {
    label: "Card back (dark mode)",
    choices: [
      ["dark", "Its dark version (ink and gold)"],
      ["same", "The same as in light mode"],
    ],
    def: "dark",
  },
  ring: {
    label: "Whose turn (camera)",
    choices: [
      ["glow", "D. A glow in their colour; talking still pulses the ring"],
      ["glow-tag", "E. The glow; talking shows as bars on their name tag"],
      ["lift", "G. The glow, and their camera lifts a little"],
      ["sweep", "F. A light running round their ring"],
      ["own", "B. Their colour full and steady (like talking)"],
      ["gold", "A. A gold ring outside their colour"],
    ],
    def: "glow",
  },
  talking: {
    label: "Talking (mic on)",
    choices: [
      ["none", "Nobody"],
      ["alex", "Alex is talking"],
      ["you", "You're talking"],
    ],
    def: "none",
  },
  colours: {
    label: "Camera colours",
    choices: [
      ["blue-pink", "You Blue, Alex Pink"],
      ["orange-lime", "You Orange, Alex Lime"],
      ["violet-green", "You Violet, Alex Green"],
    ],
    def: "blue-pink",
  },
  pick: {
    label: "A pick, shown",
    choices: [
      ["fill", "Filled yellow"],
      ["ring", "A gold ring"],
    ],
    def: "fill",
  },
  slots: {
    label: "Under each place",
    choices: [
      ["words", "Words (Red or black…)"],
      ["symbols", "Symbols (♥♦ | ♣♠, ↑ | ↓…)"],
    ],
    def: "words",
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
    choices: [["Suit Yourself", "Suit Yourself"]],
    def: "Suit Yourself",
  },
  tile: {
    label: "Home tile line",
    choices: [
      ["1", "A card game of hunches, hearts and high hopes"],
      ["2", "A card game of lucky guesses and good memory"],
      ["3", "Guess the next card, four times in a row"],
      ["4", "A card game of gut feelings and lucky streaks"],
      ["5", "Call the next card, from colour to suit"],
      ["6", "A card game of hunches, highs and lows"],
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
  ["alex-turn", "Alex's turn (no new deck)"],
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
        <a href="/mockup/logos" className="rounded-full bg-secondary px-2.5 py-1 hover:underline">
          Logos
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
