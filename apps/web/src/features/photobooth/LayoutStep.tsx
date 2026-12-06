"use client";

import {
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
export const STEP_LABEL: Record<Step, (typeof STEPS)[number]> = {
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
            className={`rounded-full border ${
              now
                ? "border-ink bg-ink px-3 py-1 font-semibold text-paper"
                : "border-ink/20 text-ink-soft"
            } ${!now && !(onBack && step === previous) ? "px-3 py-1" : ""}`}
          >
            {onBack && step === previous ? (
              <button
                type="button"
                aria-label={`Back to ${step}`}
                onClick={onBack}
                className="rounded-full px-3 py-1 underline-offset-2 hover:bg-ink/5 hover:underline"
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
 * A tiny drawing of a layout, to scale: strips 2×6 in, upright cards 4×6, the sideways Grid 6×4, a Polaroid its
 * own shape (a square photo over a thick border). Each box is one photo of both of you, in its real shape.
 */
function LayoutSketch({ id }: { id: LayoutId }) {
  const layout = LAYOUTS.find((l) => l.id === id)!;
  const size = {
    strip: "h-8 w-[0.6875rem] min-[1440px]:h-12 min-[1440px]:w-4",
    upright: "h-8 w-[1.375rem] min-[1440px]:h-12 min-[1440px]:w-8",
    sideways: "h-[1.375rem] w-8 min-[1440px]:h-8 min-[1440px]:w-12",
    polaroid: "h-[1.6rem] w-[1.375rem] min-[1440px]:h-[2.4rem] min-[1440px]:w-8",
  }[layout.format === "strip" ? "strip" : layout.orientation];
  const twoColumns = id === "grid";
  return (
    <span
      aria-hidden
      className={`grid gap-px rounded-[2px] border border-ink/40 bg-paper p-0.5 min-[1440px]:gap-0.5 min-[1440px]:p-1 ${size} ${twoColumns ? "grid-cols-2" : "grid-cols-1"} ${layout.orientation === "polaroid" ? "content-start pb-1.5 min-[1440px]:pb-2.5" : "content-evenly"}`}
    >
      {Array.from({ length: layout.shots }, (_, i) => (
        <span
          key={i}
          className="block rounded-[1px] bg-ink/25"
          style={{ aspectRatio: String(layout.photoAspect) }}
        />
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
    <div ref={group} role="radiogroup" aria-label="Layout" className="grid grid-cols-2 gap-1.5">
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
            className={`flex items-center gap-2 rounded-md border-2 bg-paper px-2 py-0.5 text-left text-sm min-[1440px]:px-3 min-[1440px]:py-1.5 min-[1440px]:text-base ${
              checked ? "border-ink font-semibold" : "border-ink/15 hover:border-ink/40"
            }`}
          >
            {/* A slim row, so the whole panel lines up with the videos next to it. */}
            <span className="flex w-8 shrink-0 justify-center min-[1440px]:w-12">
              <LayoutSketch id={l.id} />
            </span>
            {/* The text wraps rather than spilling out of the option. */}
            <span className="flex min-w-0 flex-col leading-tight">
              {l.name}
              <span className="text-xs font-normal text-ink-soft">
                {l.shots} {l.shots === 1 ? "photo" : "photos"}
              </span>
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
  what: "layout" | "sides" | "ready" | "step" | null,
  you: Role,
  partnerName: string,
): string {
  if (!by || !what || what === "ready") return ""; // (Ready shows, and is announced, in the Ready box)
  const who = by === you ? "You" : partnerName || "Your partner";
  if (what === "step") return booth.step === "layout" ? `${who} went back` : "You're both ready!";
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
