"use client";

// MOCKUP (exp/doodle-mockups), rounds 1 to 6: the floating panel, as in the other games' mockups: the options to compare
// (kept in this browser and in the address, so a reload or a shared link keeps them) and the moments to jump to.
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  choose,
  jump,
  JUMPS,
  MOMENTS,
  OPTIONS,
  useOption,
  type Moment,
  type OptionKey,
} from "./options";

const noop = () => () => {};

export function MockupPanel() {
  const hiddenByUrl = useSyncExternalStore(
    noop,
    () => new URLSearchParams(location.search).get("panel") === "0",
    () => false,
  );
  const [open, setOpen] = useState(true);
  const [areas, setAreas] = useState<Areas | null>(null);
  const [fill, setFill] = useState<Fill | null>(null);
  useEffect(() => {
    const on = (e: Event) => setAreas((e as CustomEvent<Areas>).detail);
    const onFill = (e: Event) => setFill((e as CustomEvent<Fill>).detail);
    window.addEventListener("doodle-areas", on);
    window.addEventListener("doodle-fill", onFill);
    return () => {
      window.removeEventListener("doodle-areas", on);
      window.removeEventListener("doodle-fill", onFill);
    };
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
    <div
      data-mockup-panel
      className="fixed right-3 bottom-3 z-[60] flex max-h-[90dvh] w-[min(26rem,calc(100vw-1.5rem))] flex-col gap-1.5 overflow-auto rounded-2xl bg-card/95 p-3 text-xs font-bold shadow-[0_0_0_2px_var(--border),0_8px_24px_rgb(0_0_0/0.15)]"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-foreground px-2.5 py-1 text-background">
          MOCKUP · Doodle round 8
        </span>
        {/* Round 6: the mockup's own screens (Home with Doodle live, Doodle's page, the lobby, the drawing). */}
        {(
          [
            ["home", "Home"],
            ["page", "Doodle's page"],
            ["lobby", "Lobby"],
            ["start", "Drawing"],
          ] as const
        ).map(([m, name]) => (
          <button key={m} type="button" className={link} onClick={() => jump(m)}>
            {name}
          </button>
        ))}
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
          {JUMPS.map((v) => (
            <option key={v} value={v}>
              {MOMENTS.find(([m]) => m === v)![1]}
            </option>
          ))}
        </select>
      </label>
      {areas && (
        <p className="rounded-lg bg-secondary/60 p-2 font-medium text-ink-soft tabular-nums">
          Page 1600×1200 (4:3), shown at {areas.shown[0]}×{areas.shown[1]} on this screen (
          {areas.window}
          {areas.zoom > 1 ? `, zoomed ${Math.round(areas.zoom * 100)}%` : ""}). Saved pictures are
          always 1600×1200.
          {fill && (
            <>
              {" "}
              Last fill ({fill.who}): sent as {fill.runs.toLocaleString()} runs, about{" "}
              {(fill.bytes / 1024).toFixed(1)} KB
              {fill.ms ? `, worked out in ${fill.ms} ms` : ""}.
            </>
          )}
        </p>
      )}
      <p className="font-medium text-ink-soft">
        Draw with the mouse or a finger. Paste a picture (Ctrl/Cmd+V), drop one on the page, or use
        Add picture. Keys: B brush, E eraser, G bucket, I colour picker, W magic wand, S select,
        Enter places, Delete deletes, [ ] size, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z redo, Ctrl/Cmd
        +/−/0 zoom, Esc closes a pop-over.
      </p>
    </div>
  );
}

type Areas = { kind: string; window: string; shown: [number, number]; zoom: number };
type Fill = { who: string; runs: number; bytes: number; ms: number };
