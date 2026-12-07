"use client";

import { COLOURS, type ColourId } from "@magnolia/shared";
import { Check, Paintbrush, X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";

export interface ColourPickerProps {
  /** Your colour as shown (what you just clicked, or the room's). */
  current: ColourId;
  /** Your partner's colour: crossed out, not clickable (#20 P14). */
  partner: ColourId | null;
  partnerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (colour: ColourId) => void;
}

const ICON_BUTTON =
  "grid h-6 w-6 shrink-0 place-items-center rounded-sm border border-[var(--person-color)] bg-paper text-ink hover:bg-ink/5";

/**
 * The brush on your own video (#20 P11) and its panel (P12): just above it, over the bottom-right corner of your
 * own video. The 8 colours in 2 rows of 4; yours ticked, your partner's crossed out. It stays open while you try
 * them; Esc, ✕, the brush again or a click outside closes it (focus back on the brush, except for a click outside).
 */
export function ColourBrush({
  current,
  partner,
  partnerName,
  open,
  onOpenChange,
  onChoose,
}: ColourPickerProps) {
  const brush = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = (refocus: boolean) => {
    onOpenChange(false);
    if (refocus) brush.current?.focus();
  };

  // Opening it puts focus on your colour; a click anywhere outside closes it.
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !brush.current?.contains(t)) onOpenChange(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
    // (Only when it opens: focus shouldn't jump back to your colour on every click.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close(true);
    }
  };
  const who = partnerName || "Your partner";

  return (
    <>
      <button
        ref={brush}
        type="button"
        aria-label="Change your colour"
        title="Change your colour"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={ICON_BUTTON}
      >
        <Paintbrush aria-hidden className="size-3.5" />
      </button>
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Your colour"
          onKeyDown={onKeyDown}
          // Tab out of it (focus leaving for anything that isn't the panel or the brush) closes it.
          onBlur={(e) => {
            const to = e.relatedTarget as Node | null;
            if (to && !panel.current?.contains(to) && !brush.current?.contains(to)) {
              onOpenChange(false);
            }
          }}
          className="absolute right-0 bottom-8 z-20 w-max rounded-md border-[1.5px] border-ink bg-paper p-2 shadow-[3px_3px_0_0_var(--color-ink)]"
        >
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <span className="text-xs font-semibold">Your colour</span>
            <button
              type="button"
              aria-label="Close"
              onClick={() => close(true)}
              className="grid size-6 place-items-center rounded-sm hover:bg-ink/10"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {COLOURS.map((c) => {
              const mine = c.id === current;
              const theirs = c.id === partner;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-label={theirs ? `${c.name}, ${who}'s colour` : c.name}
                  title={theirs ? `${who}'s colour` : c.name}
                  aria-pressed={mine}
                  // Not clickable, but reachable with Tab so it's heard as "Sam's colour".
                  aria-disabled={theirs || undefined}
                  onClick={() => !theirs && onChoose(c.id)}
                  style={{ background: c.colour }}
                  className={`relative grid size-7 place-items-center rounded-full border-[1.5px] border-ink focus-visible:outline-2 focus-visible:outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${mine ? "ring-2 ring-ink ring-offset-1" : ""}`}
                >
                  {mine && <Check aria-hidden className="size-4 text-white drop-shadow" />}
                  {theirs && (
                    // Crossed out: a line through it.
                    <span aria-hidden className="absolute h-[2px] w-8 rotate-45 rounded bg-ink" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
