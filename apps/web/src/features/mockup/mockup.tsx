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
      ["Pitch Perfect", "Pitch Perfect (your pick for now)"],
      ["Same Wavelength", "Same Wavelength"],
      ["Note to Self", "Note to Self"],
      ["Pitch Please", "Pitch Please"],
      ["Tuned In", "Tuned In"],
      ["Ear Candy", "Ear Candy"],
      ["Hear Me Out", "Hear Me Out"],
    ],
    def: "Pitch Perfect",
  },
  tone: {
    label: "Tone",
    choices: [
      ["room", "1. Pure, with a soft room around it"],
      ["warm", "2. Pure and warm (a whisper of overtones)"],
      ["glass", "3. Glassy (a bell-like shine)"],
      ["pad", "4. Soft pad (a gentle shimmer)"],
      ["pure", "5. Pure, plain (round 1's)"],
    ],
    def: "room",
  },
  wave: {
    label: "Wave look",
    choices: [
      ["ribbon", "A. A ribbon of fine lines, twisting"],
      ["glow", "B. A glowing neon line"],
      ["strings", "C. Strings, vibrating together"],
      ["filled", "D. A filled wave, mirrored"],
      ["flow", "E. The flowing wave (round 2's)"],
    ],
    def: "ribbon",
  },
  marker: {
    label: "The note at the reveal",
    choices: [
      ["pin", "A. A pin: \"The note\" above the line"],
      ["zone", "B. A glowing zone on the line"],
    ],
    def: "pin",
  },
  listenPicture: {
    label: "While the note plays",
    choices: [
      ["hidden", "The picture doesn't follow the note (your idea)"],
      ["accurate", "The picture follows the note"],
    ],
    def: "hidden",
  },
  recap: {
    label: "Who won's rounds",
    choices: [
      ["scale", "A. A little scale: the note's star and both guesses"],
      ["waves", "B. The note's wave and both guesses' waves"],
    ],
    def: "scale",
  },
  guess: {
    label: "Your guess plays",
    choices: [
      ["always", "All the time, until Lock in (your pick)"],
      ["drag", "Only while you drag"],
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
  home: {
    label: "Home page",
    choices: [
      ["4+1", "4 in a row, Doodle under"],
      ["5", "All 5 in a row"],
      ["3+2", "3, then 2"],
    ],
    def: "4+1",
  },
  picture: {
    label: "Its page's picture",
    choices: [
      ["round", "A. A round: the wave, the slider, the reveal"],
      ["waves", "B. Two waves finding each other"],
      ["dial", "C. A dial turning to the note"],
    ],
    def: "round",
  },
  tagline: {
    label: "Its page's line",
    choices: [
      ["Listen close, hold the tone, slide it home, make it your own", "Listen close, hold the tone, slide it home, make it your own"],
      ["Listen close, hum it back, slide it home, stay on track", "Listen close, hum it back, slide it home, stay on track"],
      ["Listen close, keep it near, slide it home, bring it here", "Listen close, keep it near, slide it home, bring it here"],
      ["Listen close, hold the sound, slide on in, win the round", "Listen close, hold the sound, slide on in, win the round"],
      ["Hear it once, find it again, closest ear wins", "Hear it once, find it again, closest ear wins (round 1)"],
    ],
    def: "Listen close, hold the tone, slide it home, make it your own",
  },
  homeLine: {
    label: "Home page line",
    choices: [
      ["A listening game for two pairs of ears", "A listening game for two pairs of ears"],
      ["How in tune are you two?", "How in tune are you two?"],
      ["A memory game for your ears", "A memory game for your ears"],
      ["Hear it, then find it, from memory", "Hear it, then find it, from memory"],
    ],
    def: "A listening game for two pairs of ears",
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
