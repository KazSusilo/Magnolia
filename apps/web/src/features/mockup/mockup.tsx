"use client";

// MOCKUP (exp/perfect-pitch-mockups): the options the owner compares in Perfect Pitch's mockup, and the floating
// panel to switch them. Each choice is kept in this browser (localStorage) so a reload keeps it.
import { useState, useSyncExternalStore } from "react";

const EVENT = "mockup-options";
/** The game listens for this to jump to a moment (a round's listening, the reveal, who won…). */
export const JUMP_EVENT = "mockup-jump";

export const OPTIONS = {
  name: {
    label: "Name",
    choices: [
      ["Pitch Perfect", "Pitch Perfect"],
      ["Tuned In", "Tuned In"],
      ["In Tune", "In Tune"],
      ["Fine Tune", "Fine Tune"],
      ["Stay Tuned", "Stay Tuned"],
      ["Tune Up", "Tune Up"],
      ["Carry a Tune", "Carry a Tune"],
      ["Tuned Together", "Tuned Together"],
    ],
    def: "Pitch Perfect",
  },
  tone: {
    label: "Tone",
    choices: [
      ["room", "1. Pure, a soft room (your pick)"],
      ["hall", "2. Pure, a big hall"],
      ["cathedral", "3. Pure, a cathedral (the longest ring)"],
      ["plate", "4. Pure, a bright plate"],
      ["echo", "5. Pure, with an echo repeating"],
      ["shimmer", "6. Pure, a shimmering hall"],
    ],
    def: "room",
  },
  dial: {
    label: "The dial",
    choices: [
      ["radio", "A. A radio's tuning dial (a needle)"],
      ["knob", "B. A knob you turn"],
    ],
    def: "radio",
  },
  wave: {
    label: "Wave look",
    choices: [
      ["strings", "C. Strings (your pick)"],
      ["three", "C2. Three strings, cleaner"],
      ["harp", "C3. A harp: six strings side by side"],
      ["plucked", "C4. Plucked: rings out and fades, again"],
      ["echo", "C5. Echoes trailing behind"],
    ],
    def: "strings",
  },
  listenPicture: {
    label: "While the note plays",
    choices: [
      ["question", "A. Just a ? (nothing to see)"],
      ["blur", "B. The strings, blurred"],
      ["fixed", "C. The strings, not following the note"],
      ["follows", "D. The strings, following the note"],
    ],
    def: "question",
  },
  marker: {
    label: "The note at the reveal",
    choices: [
      ["pin", "A. A gold pin"],
      ["flag", "B. A gold flag"],
      ["diamond", "C. A gold diamond"],
      ["dial", "D. On the dial: a gold needle and yours"],
    ],
    def: "pin",
  },
  recap: {
    label: "Who won's rounds",
    choices: [
      ["waves", "B. The three waves, stacked (your pick)"],
      ["overlay", "B2. The three waves on top of each other"],
      ["dial", "B3. A little dial with the three needles"],
    ],
    def: "waves",
  },
  guess: {
    label: "Your guess plays",
    choices: [
      ["always", "All the time, until Lock in (your pick)"],
      ["drag", "Only while you turn"],
    ],
    def: "always",
  },
  score: {
    label: "Scoring",
    choices: [
      ["octave", "0 points at an octave off (recommended)"],
      ["half", "0 points at half an octave off (harder)"],
    ],
    def: "octave",
  },
  tagline: {
    label: "Its page's line",
    choices: [
      ["Catch the tone, dial it in, closest ear takes the win", "Catch the tone, dial it in, closest ear takes the win"],
      ["Hear it ring, give a spin, closest tune takes the win", "Hear it ring, give a spin, closest tune takes the win"],
      ["Lend an ear, tune it near, hit the note and give a cheer", "Lend an ear, tune it near, hit the note and give a cheer"],
      ["One sound, one shot, turn the dial and hit the spot", "One sound, one shot, turn the dial and hit the spot"],
      ["Listen in, then turn the dial, find the note and win in style", "Listen in, then turn the dial, find the note and win in style"],
    ],
    def: "Catch the tone, dial it in, closest ear takes the win",
  },
} as const;
export type OptionKey = keyof typeof OPTIONS;

const read = (k: OptionKey) => {
  try {
    const v = localStorage.getItem(`mockup:pp:${k}`);
    // (A choice from an earlier round that's gone now: the default.)
    return v !== null && (OPTIONS[k].choices as ReadonlyArray<readonly [string, string]>).some(([x]) => x === v)
      ? v
      : OPTIONS[k].def;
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
  localStorage.setItem(`mockup:pp:${k}`, v);
  window.dispatchEvent(new Event(EVENT));
}

const JUMPS = [
  ["settings", "The settings (and the sound check)"],
  ["listen", "A round: listening"],
  ["match", "A round: matching"],
  ["reveal", "A reveal"],
  ["won", "Who won: you"],
  ["draw", "Who won: a draw"],
] as const;

/** A test tone at the range's ends (the owner: check neither end hurts). */
export const TEST_EVENT = "mockup-test-tone";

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
    <div className="fixed right-3 bottom-3 z-[60] flex max-h-[90dvh] w-[26rem] flex-col gap-1.5 overflow-auto rounded-2xl bg-card/95 p-3 text-xs font-bold shadow-[0_0_0_2px_var(--border),0_8px_24px_rgb(0_0_0/0.15)]">
      <div className="flex items-center gap-1.5">
        <span className="rounded-full bg-secondary px-2.5 py-1">MOCKUP</span>
        <a href="/" className="rounded-full bg-secondary px-2.5 py-1 hover:underline">
          Home
        </a>
        <a href="/perfect-pitch" className="rounded-full bg-secondary px-2.5 py-1 hover:underline">
          Its page
        </a>
        <a href="/mockup/perfect-pitch" className="rounded-full bg-secondary px-2.5 py-1 hover:underline">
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
      <div className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-ink-soft">Test the range</span>
        {(["low", "high"] as const).map((end) => (
          <button
            key={end}
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(TEST_EVENT, { detail: end }))}
            className="rounded-lg bg-secondary px-2 py-1 hover:underline"
          >
            Play the {end === "low" ? "lowest" : "highest"}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2">
        <span className="w-28 shrink-0 text-ink-soft">Jump to</span>
        <select
          value=""
          onChange={(e) => {
            const to = e.target.value;
            if (!to) return;
            if (!location.pathname.startsWith("/mockup/perfect-pitch")) {
              sessionStorage.setItem("mockup:pp:jump", to);
              location.href = "/mockup/perfect-pitch";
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
