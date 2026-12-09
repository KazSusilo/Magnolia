"use client";

import {
  FRAME_NAMES,
  LAYOUTS,
  layoutName,
  type BoothState,
  type LayoutId,
  type Role,
  type Step,
} from "@magnolia/shared";
import { ArrowLeftRight } from "lucide-react";
import { useRef, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { button } from "@/components/ui/styles";

const STEPS = ["Layout", "Shoot", "Pick", "Style", "Done"] as const;

/** Each step's name in the steps bar. */
export const STEP_LABEL: Record<Exclude<Step, "lobby">, (typeof STEPS)[number]> = {
  layout: "Layout",
  shoot: "Shoot",
  pick: "Pick",
  style: "Style",
  done: "Done",
};

/** Where you are in the photobooth. Only Layout exists so far; the rest arrive with their PRs. */
export function StepsBar({
  current,
  onBack,
}: {
  current: (typeof STEPS)[number];
  /** Going back is allowed: the step before this one is clickable (later steps never are; #17 P9). */
  onBack?: () => void;
}) {
  const previous = STEPS[STEPS.indexOf(current) - 1];
  return (
    <ol aria-label="Photobooth steps" className="flex flex-wrap justify-center gap-2 text-sm">
      {STEPS.map((step, i) => {
        const now = step === current;
        const label = (
          <>
            <span aria-hidden className="mr-1 opacity-60">
              {i + 1}
            </span>
            <span>{step}</span>
          </>
        );
        return (
          <li
            key={step}
            aria-current={now ? "step" : undefined}
            className={`rounded-full ${
              now
                ? "bg-foreground px-3 py-1 font-extrabold text-background"
                : "bg-secondary text-muted-foreground"
            } ${!now && !(onBack && step === previous) ? "px-3 py-1" : ""}`}
          >
            {onBack && step === previous ? (
              <button
                type="button"
                aria-label={`Back to ${step}`}
                onClick={onBack}
                className="rounded-full px-3 py-1 font-bold text-foreground underline-offset-2 hover:underline"
              >
                {label}
              </button>
            ) : (
              label
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Each layout's traditional shape (the user's reference), in rem at "1×": the frame and its photo grid. */
const SHAPES: Record<LayoutId, { w: number; h: number; cols: number; rows: number; band: number }> =
  {
    "4-cut": { w: 0.95, h: 2.85, cols: 1, rows: 4, band: 0.06 },
    grid: { w: 2.6, h: 1.6, cols: 2, rows: 2, band: 0.1 },
    "2-cut": { w: 1.6, h: 2.15, cols: 1, rows: 2, band: 0.08 },
    polaroid: { w: 1.55, h: 1.85, cols: 1, rows: 1, band: 0.22 },
  };

/**
 * A drawing of a layout (#30 P24): neutral (an ink outline, light grey photo slots), fitted inside a square of
 * `box` rem so every drawing in a list is the same size. Big ones (the preview) get the band's "Magnolia" and a
 * date, like the real card.
 */
export function LayoutSketch({
  id,
  box,
  big = false,
}: {
  id: LayoutId;
  box: number;
  big?: boolean;
}) {
  const s = SHAPES[id];
  const k = box / Math.max(s.w, s.h);
  const w = s.w * k;
  const h = s.h * k;
  const pad = big ? 0.045 * w : 0.06 * w;
  return (
    <span
      aria-hidden
      className="grid place-items-center"
      style={{ width: `${box}rem`, height: `${box}rem` }}
    >
      <span
        className={`flex flex-col bg-white ${big ? "shadow-[0_0_0_2px_var(--border),0_24px_40px_-24px_rgb(0_0_0/0.45)]" : "rounded-[2px] ring-[1.5px] ring-foreground/70"}`}
        style={{ width: `${w}rem`, height: `${h}rem`, padding: `${pad}rem ${pad}rem 0` }}
      >
        <span
          className="grid min-h-0 flex-1"
          style={{
            gridTemplateColumns: `repeat(${s.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${s.rows}, minmax(0, 1fr))`,
            gap: `${pad}rem`,
          }}
        >
          {Array.from({ length: s.cols * s.rows }, (_, i) => (
            <span key={i} className="block rounded-[1px] bg-neutral-300" />
          ))}
        </span>
        <span
          className="flex items-center justify-between text-neutral-800"
          style={{
            height: `${Math.max(pad * 1.6, s.band * h)}rem`,
            fontSize: `${Math.max(0.5, w * 0.075)}rem`,
          }}
        >
          {big && (
            <>
              <span className="font-hand font-bold">Magnolia</span>
              {w >= 6 && <span className="font-date opacity-80">2026.12.08</span>}
            </>
          )}
        </span>
      </span>
    </span>
  );
}

/**
 * Layout (#30 P24), like the lobby: the layouts in a list on the left (a small drawing, the name and its line),
 * and on the right a panel with a big preview of the chosen one and Select. Chosen together: whatever the room says
 * is what's shown as chosen.
 */
export function LayoutChooser({
  booth,
  onChoose,
  ready,
  headingRef,
  changes,
}: {
  booth: BoothState;
  onChoose: (layout: LayoutId) => void;
  /** Select / Deselect and its status. */
  ready: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  changes?: ReactNode;
}) {
  const group = useRef<HTMLDivElement>(null);
  // Arrows move between the options (and wrap); they don't choose, since each choice changes both screens.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const radios = group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    radios?.[(index + step + LAYOUTS.length) % LAYOUTS.length]?.focus();
  };
  const chosen = LAYOUTS.find((l) => l.id === booth.layout)!;
  return (
    <section aria-labelledby="choose-layout" className="mt-6 w-full">
      <h2 id="choose-layout" ref={headingRef} tabIndex={-1} className="sr-only">
        Choose layout
      </h2>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] sm:gap-6">
        <div
          data-testid="layout-list"
          className="rounded-[24px] bg-muted p-3 shadow-[inset_0_2px_6px_rgb(0_0_0/0.06)]"
        >
          <div
            ref={group}
            role="radiogroup"
            aria-label="Layout"
            className="grid grid-cols-2 gap-2 sm:grid-cols-1"
          >
            {LAYOUTS.map((l, index) => {
              const checked = booth.layout === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  onKeyDown={(event) => onKeyDown(event, index)}
                  onClick={() => onChoose(l.id)}
                  className={`press flex items-center gap-3 rounded-2xl px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    checked ? "press-primary bg-primary text-primary-foreground" : "bg-card"
                  }`}
                >
                  <LayoutSketch id={l.id} box={2.5} />
                  <span className="min-w-0">
                    <span className="block text-sm leading-tight font-extrabold">{l.name}</span>
                    <span className={`block text-xs ${checked ? "" : "text-muted-foreground"}`}>
                      {l.line}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div
          data-testid="layout-panel"
          className="flex flex-col items-center gap-3 rounded-[28px] bg-card p-5 shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] sm:flex-row sm:items-center sm:gap-8"
        >
          <span data-testid="layout-preview" data-layout={chosen.id} className="shrink-0">
            <LayoutSketch id={chosen.id} box={13} big />
          </span>
          <div className="flex flex-1 flex-col items-center gap-3 sm:items-start">
            <p className="text-2xl font-black">{chosen.name}</p>
            <p className="text-muted-foreground">{chosen.line}</p>
            {changes}
            {ready}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Shown once you're both here (there's nobody to swap with before). */
export function SwapSidesButton({
  onSwap,
  disabled = false,
}: {
  onSwap: () => void;
  /** In the last second before a photo (the room would refuse it anyway; #17 P18). */
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      // The same height as the Ready / Stop button next to it.
      className={`${button.secondary} h-11`}
      onClick={onSwap}
      disabled={disabled}
    >
      <ArrowLeftRight className="size-4" /> Swap sides
    </button>
  );
}

/** "Sam chose the Grid" / "You swapped sides": so a group decision never changes silently. */
export function boothChangeText(
  booth: BoothState,
  by: Role | null,
  what: "layout" | "sides" | "ready" | "step" | "back" | "frame" | null,
  you: Role,
  partnerName: string,
): string {
  if (!by || !what || what === "ready") return ""; // (Ready shows, and is announced, in the Ready box)
  const who = by === you ? "You" : partnerName || "Your partner";
  if (what === "back") return `${who} went back`;
  if (what === "step") return "You're both ready!";
  if (what === "frame") return `${who} chose ${FRAME_NAMES[booth.frame]}`;
  return what === "layout"
    ? `${who} chose the ${layoutName(booth.layout)}`
    : `${who} swapped sides`;
}

/** Ready: you both press it to move on together. */
export function ReadyBox({
  you,
  ready,
  partnerName,
  onReady,
  label = "Ready",
  pressedLabel = "Not ready",
  disabled = false,
}: {
  you: Role;
  ready: BoothState["ready"];
  partnerName: string;
  onReady: (ready: boolean) => void;
  /** The button's name ("Ready", "I'm ready", "Take photo", "Continue"); pressed, it's "Not ready". */
  label?: string;
  /** Its name once pressed (press again to take it back). */
  pressedLabel?: string;
  disabled?: boolean;
}) {
  const partner = you === "host" ? "guest" : "host";
  const who = partnerName || "Your partner";
  const mine = ready[you];
  return (
    <div className="flex flex-col items-center gap-1">
      {/* The same size either way ("Ready" / "Not ready"), so it doesn't move when pressed. */}
      <button
        type="button"
        className={`${mine ? button.secondary : button.primary} h-11 min-w-32 justify-center`}
        disabled={disabled && !mine}
        onClick={() => onReady(!mine)}
      >
        {mine ? pressedLabel : label}
      </button>
      <p role="status" aria-label="Ready" className="min-h-5 text-sm text-ink-soft">
        {mine && !ready[partner] ? `Waiting for ${who}…` : ""}
        {!mine && ready[partner] ? `${who} is ready` : ""}
      </p>
    </div>
  );
}
