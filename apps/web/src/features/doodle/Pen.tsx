"use client";

// #80 P6: your partner's pen, carried over from the mockup's PartnerPen (exp/doodle-mockups 38525f7): a dot in their
// brush's colour, ringed in their own colour, their name beside it. It shows while their pointer is over the page,
// dims after 3 s still, and stays the same size when you zoom (the page's `--inv`, 1 ÷ the zoom).
import { Brush } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import type { PartnerPointer } from "./types";

/** The pointer dims this long after it last moved (the mockup's 3 s). */
export const PEN_DIM_MS = 3000;
/** The tag flips to the dot's left past this far across, so it stays on the page (the mockup's). */
const FLIP_AT = 0.78;

export function Pen({
  pointer,
  name,
  ring,
  ink,
  now,
}: {
  pointer: PartnerPointer | null;
  /** "Partner", or their name from the room (never from the channel). */
  name: string;
  /** Their room colour (the ring round the dot). */
  ring: string;
  /** Their colour's ink (the tag). */
  ink: string;
  /** The clock `movedAt` is on. */
  now: () => number;
}) {
  // Where it was last: it fades out there when it leaves.
  const [last, setLast] = useState<PartnerPointer | null>(pointer);
  if (pointer && pointer !== last) setLast(pointer);
  const p = pointer ?? last;
  // Shown again when it's due to dim.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!pointer) return;
    const left = pointer.movedAt + PEN_DIM_MS - now();
    if (left <= 0) return;
    const t = setTimeout(() => setTick((n) => n + 1), left);
    return () => clearTimeout(t);
  }, [pointer, now]);
  const state = !pointer ? "hidden" : now() - pointer.movedAt >= PEN_DIM_MS ? "dim" : "on";
  return (
    <div
      aria-hidden
      data-testid="doodle-pen"
      className="doodle-pen pointer-events-none absolute z-20"
      data-state={state}
      data-flip={p && p.x > FLIP_AT ? "yes" : "no"}
      style={
        {
          left: `${(p?.x ?? 1.04) * 100}%`,
          top: `${(p?.y ?? 0.35) * 100}%`,
          "--pen": p?.colour ?? ring,
        } as CSSProperties
      }
    >
      <div className="origin-top-left" style={{ transform: "scale(var(--inv))" }}>
        <span
          data-pen-dot
          className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white"
          style={{
            background: "var(--pen)",
            boxShadow: `0 0 0 2px ${ring}, 0 2px 6px rgb(0 0 0 / 0.3)`,
          }}
        />
        <span
          className="doodle-tag absolute top-2 left-2.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-extrabold whitespace-nowrap text-white shadow-[0_2px_6px_rgb(0_0_0/0.25)]"
          style={{ background: ink }}
        >
          <Brush aria-hidden className="size-3" />
          {name}
        </span>
      </div>
    </div>
  );
}
