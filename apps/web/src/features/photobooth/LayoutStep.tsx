"use client";

import { LAYOUTS, layoutName, type BoothState, type LayoutId, type Role } from "@magnolia/shared";
import { ArrowLeftRight } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { button } from "@/components/ui/styles";

const STEPS = ["Layout", "Shoot", "Pick", "Frame", "Done"] as const;

/** Where you are in the photobooth. Only Layout exists so far; the rest arrive with their PRs. */
export function StepsBar({ current }: { current: (typeof STEPS)[number] }) {
  return (
    <ol aria-label="Photobooth steps" className="flex flex-wrap justify-center gap-2 text-sm">
      {STEPS.map((step, i) => {
        const now = step === current;
        return (
          <li
            key={step}
            aria-current={now ? "step" : undefined}
            className={`rounded-full border px-3 py-1 ${
              now ? "border-ink bg-ink font-semibold text-paper" : "border-ink/20 text-ink-soft"
            }`}
          >
            <span aria-hidden className="mr-1 opacity-60">
              {i + 1}
            </span>
            <span>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** A tiny drawing of a layout: one box per photo (each photo is both of you, side by side). */
function LayoutSketch({ id }: { id: LayoutId }) {
  const shots = LAYOUTS.find((l) => l.id === id)!.shots;
  const grid = id === "grid-2x2";
  return (
    <span
      aria-hidden
      className={`grid gap-0.5 rounded-sm border border-ink/40 bg-paper p-1 ${grid ? "w-12 grid-cols-2" : "w-7"}`}
    >
      {Array.from({ length: shots }, (_, i) => (
        <span key={i} className="block aspect-[8/3] rounded-[1px] bg-ink/25" />
      ))}
    </span>
  );
}

/** The strip layout, chosen together: whatever the room says is what's shown as chosen. */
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
    <div
      ref={group}
      role="radiogroup"
      aria-label="Strip layout"
      className="flex flex-wrap justify-center gap-3"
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
            className={`flex w-28 flex-col items-center gap-2 rounded-md border-2 bg-paper p-3 text-sm ${
              checked ? "border-ink font-semibold" : "border-ink/15 hover:border-ink/40"
            }`}
          >
            <span className="flex h-16 items-center">
              <LayoutSketch id={l.id} />
            </span>
            {l.name}
            <span className="text-xs font-normal text-ink-soft">
              {l.shots} {l.shots === 1 ? "photo" : "photos"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function SwapSidesButton({ disabled, onSwap }: { disabled: boolean; onSwap: () => void }) {
  return (
    <button
      type="button"
      className={button.secondary}
      disabled={disabled}
      title={disabled ? "Waiting for your partner" : undefined}
      onClick={onSwap}
    >
      <ArrowLeftRight className="size-4" /> Swap sides
    </button>
  );
}

/** "Sam chose the Grid" / "You swapped sides": so a group decision never changes silently. */
export function boothChangeText(
  booth: BoothState,
  by: Role | null,
  what: "layout" | "sides" | null,
  you: Role,
  partnerName: string,
): string {
  if (!by || !what) return "";
  const who = by === you ? "You" : partnerName || "Your partner";
  return what === "layout"
    ? `${who} chose the ${layoutName(booth.layout)}`
    : `${who} swapped sides`;
}
