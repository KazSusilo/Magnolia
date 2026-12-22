"use client";
/* eslint-disable @next/next/no-html-link-for-pages -- (a mockup panel: full page loads are fine) */

// MOCKUP (exp/doodle-mockups), round 1: the floating panel, as in the other games' mockups: the options to compare
// (kept in this browser and in the address, so a reload or a shared link keeps them) and the moments to jump to.
import { useEffect, useState, useSyncExternalStore } from "react";
import { choose, jump, MOMENTS, OPTIONS, useOption, type Moment, type OptionKey } from "./options";

const noop = () => () => {};

export function MockupPanel() {
  const hiddenByUrl = useSyncExternalStore(
    noop,
    () => new URLSearchParams(location.search).get("panel") === "0",
    () => false,
  );
  const [open, setOpen] = useState(true);
  const [areas, setAreas] = useState<Areas | null>(null);
  useEffect(() => {
    const on = (e: Event) => setAreas((e as CustomEvent<Areas>).detail);
    window.addEventListener("doodle-areas", on);
    return () => window.removeEventListener("doodle-areas", on);
  }, []);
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
          MOCKUP · Doodle round 2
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
      {areas && <ShapeNote a={areas} />}
      <p className="font-medium text-ink-soft">
        Draw with the mouse or a finger. Paste a picture (Ctrl/Cmd+V), drop one on the page, or use
        Add picture. Keys: B brush, E eraser, [ ] size, Ctrl/Cmd+Z undo.
      </p>
    </div>
  );
}

type Areas = {
  kind: string;
  window: string;
  shape: string;
  areas: Record<string, [number, number]>;
};

/** How big the page is at each shape, in this window and layout (the biggest in bold); and what was measured. */
function ShapeNote({ a }: { a: Areas }) {
  const list = Object.entries(a.areas);
  const best = Math.max(...list.map(([, [w, h]]) => w * h));
  return (
    <div className="rounded-lg bg-secondary/60 p-2 font-medium text-ink-soft">
      <p>
        Page size here ({a.window},{" "}
        {a.kind === "row" || a.kind === "col"
          ? "cameras beside"
          : a.kind === "stack"
            ? "cameras stacked"
            : "phone"}
        ):
      </p>
      <p className="mt-0.5 flex flex-wrap gap-x-2.5 tabular-nums">
        {list.map(([k, [w, h]]) => (
          <span key={k} className={w * h === best ? "font-extrabold text-foreground" : ""}>
            {k} {w}×{h}
            {k === a.shape ? " (now)" : ""}
          </span>
        ))}
      </p>
      <p className="mt-0.5">{MEASURED}</p>
    </div>
  );
}

/** Measured with the panel hidden (see the round 2 report). */
const MEASURED =
  "Measured, biggest in each: beside + toolbar above/under: 1280×800 3:2 834×556, 1200×800 4:3 741×556 (so 4:3); beside + toolbar left: 1:1 at both (676 and 640 square); stacked: 1280×800 3:2 960×640 ≈ 4:3 901×676, 1200×800 4:3 880×660 (so 4:3); phone 390×844: 1:1 358×358, 4:3 358×269.";
