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
import { useRef, type KeyboardEvent } from "react";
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

/**
 * A drawing of a layout in its traditional shape (the user's reference): a pink-to-blue frame with white photo
 * boxes. The general look to expect, not the exact print (the real photos are 16:9).
 */
function LayoutSketch({ id }: { id: LayoutId }) {
  // Each: the frame's size, the photo grid, and the photos' shape (width ÷ height), in rem.
  const shape = {
    "4-cut": { w: 0.95, h: 2.85, cols: 1, rows: 4, pad: "p-[2px]" },
    grid: { w: 2.6, h: 1.6, cols: 2, rows: 2, pad: "p-[2px]" },
    "2-cut": { w: 1.6, h: 2.15, cols: 1, rows: 2, pad: "p-[2px]" },
    polaroid: { w: 1.55, h: 1.85, cols: 1, rows: 1, pad: "p-[2px] pb-[0.45rem]" },
  }[id];
  return (
    <span
      aria-hidden
      style={{
        // ×1.6 from 1440px wide (#15 P9: bigger layout cards on big screens).
        width: `calc(${shape.w}rem * var(--sketch-scale))`,
        height: `calc(${shape.h}rem * var(--sketch-scale))`,
        gridTemplateColumns: `repeat(${shape.cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${shape.rows}, minmax(0, 1fr))`,
        backgroundImage: "linear-gradient(160deg, var(--color-pink), var(--color-blue))",
      }}
      className={`grid gap-[2px] rounded-[2px] [--sketch-scale:1] min-[1440px]:[--sketch-scale:1.6] ${shape.pad}`}
    >
      {Array.from({ length: shape.cols * shape.rows }, (_, i) => (
        <span key={i} className="block bg-paper" />
      ))}
    </span>
  );
}

/** The layout, chosen together: whatever the room says is what's shown as chosen. */
export function LayoutPicker({
  booth,
  onChoose,
}: {
  booth: BoothState;
  onChoose: (layout: LayoutId) => void;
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
  return (
    <div ref={group} role="radiogroup" aria-label="Layout" className="grid grid-cols-4 gap-1.5">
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
            // A tile, as in the user's reference: the drawing, the name in bold, a line under it. The words wrap,
            // never cut off.
            className={`press flex min-w-0 flex-col items-center justify-start gap-1 rounded-2xl px-1.5 pt-2 pb-1.5 text-center text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring min-[1440px]:text-base ${
              checked
                ? "press-primary bg-primary text-primary-foreground"
                : "bg-card hover:bg-secondary"
            }`}
          >
            <span className="flex h-[3rem] items-center justify-center min-[1440px]:h-[4.75rem]">
              <LayoutSketch id={l.id} />
            </span>
            <span className="leading-tight font-bold break-words">{l.name}</span>
            <span className="text-xs leading-tight break-words text-ink-soft min-[1440px]:text-sm">
              {l.line}
            </span>
          </button>
        );
      })}
    </div>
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
