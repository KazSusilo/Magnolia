"use client";

import {
  CARD_FRAME,
  FRAME_NAMES,
  LAYOUTS,
  cardPlan,
  photoCount,
  layoutName,
  type BoothState,
  type LayoutId,
  type Role,
  type Step,
} from "@magnolia/shared";
import { ArrowLeftRight, Camera, Heart } from "lucide-react";
import { useRef, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { button } from "@/components/ui/styles";

const STEPS = ["Layout", "Shoot", "Pick", "Style", "Done"] as const;

/** Each step's name in the steps bar. */
export const STEP_LABEL: Record<
  Exclude<Step, "lobby" | "colour-match" | "suit-yourself" | "dialed-in" | "stacked" | "draw">,
  (typeof STEPS)[number]
> = {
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

/** What each layout is called and says (#30 P33): the list shows the name; the panel says the rest. */
const COPY: Record<LayoutId, { name: string; about: string }> = {
  "4-cut": {
    name: "Classic",
    about: "Four photos in a tall strip, the tried and true",
  },
  grid: { name: "Grid", about: "Four photos in a 2x2 card, room for every pose" },
  "2-cut": { name: "2 cut", about: "Your two favourites, one above the other" },
  polaroid: { name: "Polaroid", about: "Instant photo, instant memories" },
};
export function layoutCopy(id: LayoutId) {
  return COPY[id];
}

/**
 * A layout drawn from the card's own measurements (#30 P34): the same borders and photo sizes as the download,
 * shrunk to fit a `box` rem square (so every drawing in a list is the same size); grey photo slots, no logo or date.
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
  const plan = cardPlan(id);
  const k = box / Math.max(plan.width, plan.height);
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
  return (
    <span
      aria-hidden
      className="grid place-items-center"
      style={{ width: `${box}rem`, height: `${box}rem` }}
    >
      <span
        data-card=""
        data-border-share={(plan.border / plan.width).toFixed(5)}
        data-real-border-share={(
          Math.floor(CARD_FRAME[id].border * plan.width) / plan.width
        ).toFixed(5)}
        // (#36 P8: white in dark mode too; the user tried dark ones and preferred white here.)
        data-layout-sketch=""
        className={`relative block bg-white ${big ? "shadow-[0_0_0_2px_var(--border),0_24px_40px_-24px_rgb(0_0_0/0.45)]" : "ring-[1.5px] ring-foreground/70"}`}
        style={{ width: `${plan.width * k}rem`, height: `${plan.height * k}rem` }}
      >
        {plan.photos.map((ph, i) => (
          <span
            key={i}
            className={`absolute bg-neutral-300 ${big ? "" : "box-border border border-white"}`}
            style={{
              left: pct(ph.x, plan.width),
              top: pct(ph.y, plan.height),
              width: pct(ph.w, plan.width),
              height: pct(ph.h, plan.height),
            }}
          />
        ))}
      </span>
    </span>
  );
}

function Dots({
  mine,
  theirs,
  me,
  them,
  size = "size-4",
}: {
  mine: boolean;
  theirs: boolean;
  me: string;
  them: string;
  size?: string;
}) {
  return (
    <span aria-hidden className="flex -space-x-1.5">
      {mine && (
        <span className={`${size} rounded-full ring-2 ring-card`} style={{ background: me }} />
      )}
      {theirs && (
        <span className={`${size} rounded-full ring-2 ring-card`} style={{ background: them }} />
      )}
    </span>
  );
}

/**
 * Layout (#30 P24, P33), like the lobby: the layouts in a list on the left (a small drawing, the name, your dot and
 * your partner's), and on the right a panel with a big preview of your pick, what it is, its numbers, and Select
 * when you both picked the same (else "Go to Sam's choice").
 */
export function LayoutChooser({
  booth,
  you,
  partnerName,
  together,
  myColour,
  partnerColour,
  onChoose,
  ready,
  headingRef,
  changes,
}: {
  booth: BoothState;
  you: Role;
  partnerName: string;
  /** Your partner is here (alone, there's nobody to agree with). */
  together: boolean;
  myColour: string;
  partnerColour: string;
  onChoose: (layout: LayoutId) => void;
  /** Select / Deselect and its status (shown when you agree). */
  ready: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  changes?: ReactNode;
}) {
  const group = useRef<HTMLDivElement>(null);
  const partner: Role = you === "host" ? "guest" : "host";
  const mine = booth.layouts?.[you] ?? booth.layout;
  const theirs = together ? (booth.layouts?.[partner] ?? booth.layout) : null;
  const agree = theirs === null || mine === theirs;
  const Who = partnerName || "Your partner";
  // Arrows move between the options (and wrap); they don't choose, since each choice changes both screens.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const radios = group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    radios?.[(index + step + LAYOUTS.length) % LAYOUTS.length]?.focus();
  };
  const chosen = LAYOUTS.find((l) => l.id === mine)!;
  const taken = photoCount(chosen.id);
  return (
    <section aria-labelledby="choose-layout" className="mt-6 w-full">
      <h2 id="choose-layout" ref={headingRef} tabIndex={-1} className="sr-only">
        Choose layout
      </h2>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] sm:gap-6">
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
              const isMine = mine === l.id;
              const isTheirs = theirs === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={isMine}
                  aria-label={`${COPY[l.id].name}${isTheirs && !isMine ? `, ${Who}'s pick` : ""}`}
                  tabIndex={isMine ? 0 : -1}
                  onKeyDown={(event) => onKeyDown(event, index)}
                  onClick={() => onChoose(l.id)}
                  data-mine={isMine || undefined}
                  data-theirs={isTheirs || undefined}
                  className="press shrink pick-pill flex items-center gap-3 rounded-2xl bg-card px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <LayoutSketch id={l.id} box={2.25} />
                  <span className="min-w-0 flex-1 text-sm leading-tight font-extrabold">
                    {COPY[l.id].name}
                  </span>
                  <Dots mine={isMine} theirs={isTheirs} me={myColour} them={partnerColour} />
                </button>
              );
            })}
          </div>
        </div>
        <div
          data-testid="layout-panel"
          className="flex flex-col items-center gap-4 rounded-[28px] bg-card p-5 shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] sm:flex-row sm:items-center sm:gap-8"
        >
          <span data-testid="layout-preview" data-layout={chosen.id} className="shrink-0">
            <LayoutSketch id={chosen.id} box={12} big />
          </span>
          <div className="flex flex-1 flex-col items-center gap-2 sm:items-start">
            <p className="flex items-center gap-2 text-xs font-extrabold text-muted-foreground">
              <Dots
                mine
                theirs={agree && theirs !== null}
                me={myColour}
                them={partnerColour}
                size="size-3.5"
              />
              {agree && theirs !== null ? "You both picked" : "You picked"}
            </p>
            <p className="text-2xl font-black">{COPY[chosen.id].name}</p>
            <p className="text-[15px] leading-snug text-muted-foreground">
              {COPY[chosen.id].about}
            </p>
            <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Camera aria-hidden className="size-4" /> {taken} taken
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Heart aria-hidden className="size-4" /> {chosen.shots} kept
              </span>
            </p>
            {changes}
            <div className="mt-2 flex w-full flex-col items-center sm:items-start sm:[&_.ready-box]:items-start">
              {ready}
            </div>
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

/**
 * Under Select while you two differ (#32 P12, P16, P29): "Sienna picked Classic" / "Sienna selected Classic", the
 * pick's name a shortcut to it; or, after you both selected different ones, "You both need to pick the same one".
 */
export function DifferNote({
  who,
  what,
  selected,
  clash,
  onGo,
}: {
  who: string;
  what: string;
  selected: boolean;
  clash: boolean;
  onGo: () => void;
}) {
  return (
    <>
      {clash && (
        <span className="block font-semibold text-pink-ink">
          You both need to pick the same one
        </span>
      )}
      {who} {selected ? "selected" : "is looking at"}{" "}
      <button
        type="button"
        onClick={onGo}
        className="underline underline-offset-2 transition-colors hover:text-foreground"
      >
        {what}
      </button>
    </>
  );
}

/** For the lobby, Layout and Style: the note while you differ, or nothing. */
export function differNote(o: {
  together: boolean;
  mine: string;
  theirs: string;
  theirName: string;
  partnerReady: boolean;
  clash: boolean;
  partnerName: string;
  onGo: () => void;
}): ReactNode {
  if (!o.together || (o.mine === o.theirs && !o.clash)) return undefined;
  return (
    <DifferNote
      who={o.partnerName || "Your partner"}
      what={o.theirName}
      selected={o.partnerReady}
      clash={o.clash}
      onGo={o.onGo}
    />
  );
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
  selected,
  note,
  gap = "gap-[11px]",
  buttonClass = "min-w-32",
}: {
  /** The button's width (Dialed In: the mockup's, as wide as its sound check; #65). */
  buttonClass?: string;
  you: Role;
  ready: BoothState["ready"];
  /** What your partner selected ("Grid"): "Sienna selected Grid" instead of "is ready" (#32 P15). */
  selected?: string;
  /** Shown under the button instead (e.g. the note while you differ). */
  note?: ReactNode;
  /** The gap under the button (its 5 px edge included). */
  gap?: string;
  partnerName: string;
  onReady: (ready: boolean) => void;
  /** The button's name ("Ready", "Select", "Snap", "Continue"); pressed, it's "Not ready". (Stacked's Next shows
   * its Space key too, #71.) */
  label?: ReactNode;
  /** Its name once pressed (press again to take it back). */
  pressedLabel?: string;
  disabled?: boolean;
}) {
  const partner = you === "host" ? "guest" : "host";
  const who = partnerName || "Your partner";
  const waitFor = partnerName || "your partner";
  const mine = ready[you];
  return (
    // (11 px: the button's 5 px lip plus the same 6 px gap as the lines above, #32 P11.)
    <div
      className={`ready-box flex flex-col items-center ${gap} ${buttonClass.includes("w-full") ? "w-full" : ""}`}
    >
      {/* The same size either way ("Ready" / "Not ready"), so it doesn't move when pressed. */}
      <button
        type="button"
        className={`${mine ? button.secondary : button.primary} h-11 ${buttonClass} justify-center`}
        disabled={disabled && !mine}
        onClick={() => onReady(!mine)}
      >
        {mine ? pressedLabel : label}
      </button>
      <p role="status" aria-label="Ready" className="min-h-5 text-sm text-ink-soft">
        {note}
        {!note && mine && !ready[partner] ? `Waiting for ${waitFor}` : ""}
        {!note && !mine && ready[partner]
          ? selected
            ? `${who} selected ${selected}`
            : `${who} is ready`
          : ""}
      </p>
    </div>
  );
}
