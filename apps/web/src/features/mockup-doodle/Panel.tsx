"use client";
/* eslint-disable @next/next/no-html-link-for-pages -- (a mockup panel: full page loads are fine) */

// MOCKUP (exp/doodle-mockups), round 1: the floating panel, as in the other games' mockups: the options to compare
// (kept in this browser and in the address, so a reload or a shared link keeps them) and the moments to jump to.
import { useState, useSyncExternalStore } from "react";
import { choose, jump, MOMENTS, OPTIONS, useOption, type Moment, type OptionKey } from "./options";

const noop = () => () => {};

export function MockupPanel() {
  const hiddenByUrl = useSyncExternalStore(
    noop,
    () => new URLSearchParams(location.search).get("panel") === "0",
    () => false,
  );
  const [open, setOpen] = useState(true);
  const values = Object.fromEntries(
    (Object.keys(OPTIONS) as OptionKey[]).map((k) => [k, useOption(k)]), // eslint-disable-line react-hooks/rules-of-hooks
  ) as Record<OptionKey, string>;
  if (hiddenByUrl) return null;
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
    <div className="fixed right-3 bottom-3 z-[60] flex max-h-[90dvh] w-[min(26rem,calc(100vw-1.5rem))] flex-col gap-1.5 overflow-auto rounded-2xl bg-card/95 p-3 text-xs font-bold shadow-[0_0_0_2px_var(--border),0_8px_24px_rgb(0_0_0/0.15)]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-foreground px-2.5 py-1 text-background">
          MOCKUP · Doodle round 1
        </span>
        <a href="/" className={link}>
          Home
        </a>
        <a href="/mockups/doodle" className={link}>
          Start over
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
          <span className="w-24 shrink-0 text-ink-soft">{OPTIONS[k].label}</span>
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
        <span className="w-24 shrink-0 text-ink-soft">Jump to</span>
        <select
          value=""
          onChange={(e) => e.target.value && jump(e.target.value as Moment)}
          className="min-w-0 flex-1 truncate rounded-lg bg-secondary px-2 py-1"
        >
          <option value="">Pick a moment…</option>
          {MOMENTS.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <p className="font-medium text-ink-soft">
        Draw with the mouse or a finger. Paste a picture (Ctrl/Cmd+V), drop one on the page, or use
        Add picture. Keys: B brush, E eraser, [ ] size, Ctrl/Cmd+Z undo.
      </p>
    </div>
  );
}
