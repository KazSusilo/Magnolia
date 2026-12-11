"use client";

import { COLOURS, MAX_NAME_LENGTH, type ColourId } from "@magnolia/shared";
import { Check, Pencil, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** The pale colours, whose tick and cross are dark (white wouldn't show on them). */
const PALE = new Set<string>(["baby-blue", "lime"]);
export interface TagMenuProps {
  name: string;
  onRename: (name: string) => void;
  colour: ColourId;
  /** Your partner's colour: crossed out (never the same colour, #20 P14). */
  partnerColour: ColourId | null;
  partnerName: string;
  onColour: (colour: ColourId) => void;
  /** "Show my local time" (#30 P11). */
  showTime: boolean;
  onShowTime: (on: boolean) => void;
}

/**
 * Your tag menu (#30 P9, P10): your own tag is a button (it lifts on hover and its ✎ slides out; on touch screens
 * the ✎ always shows); it opens your name, your colour and "Show my local time", plus (on phones, where the video
 * has no buttons, P12) your mic and camera. Changes apply as you type or tap; Esc or a click outside closes it and
 * focus goes back to your tag (Radix).
 */
export function TagMenu({
  menu,
  label,
  muted = false,
  tagClass,
  tagStyle,
  children,
  phoneControls,
  open,
  onOpenChange,
  anchor,
}: {
  menu: TagMenuProps;
  /** What the tag shows ("You (Alex)"): its name for screen readers and voice control starts with it (#15 P5). */
  label: string;
  /** Your mic is off: said in the tag's name too (#15 P5). */
  muted?: boolean;
  tagClass: string;
  tagStyle?: React.CSSProperties;
  /** The tag's dot and label. */
  children: ReactNode;
  /** Mic and camera, shown in the menu on phones only. */
  phoneControls?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The video, so the menu sits by it (and press-and-hold on it opens it too). */
  anchor?: ReactNode;
}) {
  const colourName = COLOURS.find((c) => c.id === menu.colour)?.name ?? "";
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {anchor && <PopoverAnchor asChild>{anchor}</PopoverAnchor>}
      <PopoverTrigger asChild>
        <button
          type="button"
          // "You (Alex), muted, edit your name and colour (Pink)": it starts with what it shows (#15 P5).
          aria-label={`${label}${label === "You" ? "" : " (you)"}${muted ? ", muted" : ""}, edit your name and colour (${colourName})`}
          title="Edit your name and colour"
          data-state={open ? "open" : "closed"}
          className={`group tag-lift ${tagClass} cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring`}
          style={tagStyle}
        >
          {children}
          <span aria-hidden className="tag-pencil grid place-items-center overflow-hidden">
            <Pencil className="size-3.5" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-76 gap-0 rounded-2xl p-4">
        <MenuBody menu={menu} phoneControls={phoneControls} />
      </PopoverContent>
    </Popover>
  );
}

function MenuBody({ menu, phoneControls }: { menu: TagMenuProps; phoneControls?: ReactNode }) {
  // What you typed (raw: the room cleans it), so a space you're typing doesn't vanish under you.
  const [draft, setDraft] = useState(menu.name);
  const chosen = COLOURS.find((c) => c.id === menu.colour);
  const who = menu.partnerName || "Your partner";
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor="my-name" className="text-sm font-bold">
          Your name
        </label>
        <input
          id="my-name"
          value={draft}
          autoComplete="nickname"
          placeholder="Your name"
          onFocus={(e) => e.currentTarget.select()}
          // At most 24 characters, an emoji counting as one (the box's own maxLength would count emoji as two).
          onChange={(e) => {
            const next = Array.from(e.target.value).slice(0, MAX_NAME_LENGTH).join("");
            setDraft(next);
            if (next !== menu.name) menu.onRename(next);
          }}
          className="h-10 w-full rounded-xl border-2 border-input bg-card px-3 text-base outline-none focus-visible:border-ring"
        />
      </div>
      <div className="grid gap-2">
        <span id="my-colour" className="text-sm font-bold">
          Your colour <span className="font-normal text-muted-foreground">({chosen?.name})</span>
        </span>
        <div role="radiogroup" aria-labelledby="my-colour" className="grid grid-cols-8 gap-1.5">
          {COLOURS.map((c, index) => {
            const mine = c.id === menu.colour;
            const theirs = c.id === menu.partnerColour;
            const move = (step: number) => {
              for (let i = 1; i < COLOURS.length; i++) {
                const to = (index + step * i + COLOURS.length) % COLOURS.length;
                if (COLOURS[to]!.id !== menu.partnerColour) {
                  menu.onColour(COLOURS[to]!.id);
                  document.getElementById(`colour-${COLOURS[to]!.id}`)?.focus();
                  return;
                }
              }
            };
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                id={`colour-${c.id}`}
                aria-checked={mine}
                tabIndex={mine ? 0 : -1}
                onKeyDown={(e) => {
                  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
                  if (step === undefined) return;
                  e.preventDefault();
                  move(step);
                }}
                aria-label={theirs ? `${c.name}, ${who}'s colour` : c.name}
                title={theirs ? `${who}'s colour` : c.name}
                aria-disabled={theirs || undefined}
                onClick={() => !theirs && menu.onColour(c.id)}
                className={`swatch shrink grid size-7 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover ${theirs ? "cursor-not-allowed opacity-45" : ""}`}
                style={{ background: c.colour }}
              >
                {mine && (
                  <Check
                    aria-hidden
                    className={`size-4 ${PALE.has(c.id) ? "text-neutral-900" : "text-white"}`}
                  />
                )}
                {theirs && (
                  <X
                    aria-hidden
                    className={`size-4 ${PALE.has(c.id) ? "text-neutral-900" : "text-white"}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="border-t-2 border-border pt-4">
        <button
          type="button"
          role="switch"
          aria-checked={menu.showTime}
          onClick={() => menu.onShowTime(!menu.showTime)}
          className="toggle flex w-full items-center justify-between gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="text-sm font-bold">Show my local time</span>
          <span
            aria-hidden
            className={`toggle-track relative h-6 w-10 shrink-0 rounded-full ${menu.showTime ? "bg-foreground" : "bg-edge"}`}
          >
            <span
              className={`absolute top-0.5 size-5 rounded-full bg-background shadow transition-[left] ${menu.showTime ? "left-[18px]" : "left-0.5"}`}
            />
          </span>
        </button>
      </div>
      {phoneControls && (
        <div className="grid grid-cols-2 gap-2 border-t-2 border-border pt-4 sm:hidden">
          {phoneControls}
        </div>
      )}
    </div>
  );
}
