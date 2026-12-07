"use client";

import type { ActivityId } from "@magnolia/shared";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ACTIVITIES } from "./activities";

/**
 * The lobby's activities (#20 P2): the home page's list as cards in one row under the cameras. The chosen one is
 * ticked; "Coming soon" ones are shown but not clickable. Once there are more than fit, the row scrolls sideways,
 * with ‹ › buttons and a soft fade at the edge.
 */
export function ActivityRow({
  chosen,
  onChoose,
}: {
  chosen: ActivityId;
  onChoose: (id: ActivityId) => void;
}) {
  const row = useRef<HTMLUListElement>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const measure = () => {
      const more = el.scrollWidth - el.clientWidth;
      setOverflow({
        left: more > 1 && el.scrollLeft > 1,
        right: more > 1 && el.scrollLeft < more - 1,
      });
    };
    measure();
    window.addEventListener("resize", measure);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      window.removeEventListener("resize", measure);
      el.removeEventListener("scroll", measure);
    };
  }, []);

  const scroll = (dir: 1 | -1) =>
    row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.8, behavior: "smooth" });
  const fade = overflow.right
    ? "linear-gradient(to right, black calc(100% - 3rem), transparent)"
    : overflow.left
      ? "linear-gradient(to left, black calc(100% - 3rem), transparent)"
      : undefined;

  return (
    <div className="relative flex items-center gap-2">
      {overflow.left && (
        <button
          type="button"
          aria-label="Previous activities"
          onClick={() => scroll(-1)}
          className="grid size-8 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-paper"
        >
          <ChevronLeft aria-hidden className="size-4" />
        </button>
      )}
      <ul
        ref={row}
        aria-label="Activities"
        style={{ overflowX: "auto", maskImage: fade, WebkitMaskImage: fade }}
        className="flex flex-1 snap-x gap-3 px-1 py-3 [scrollbar-width:none]"
      >
        {ACTIVITIES.map((a) => {
          const soon = a.status === "coming-soon";
          const isChosen = a.id === chosen;
          const Icon = a.icon;
          return (
            <li key={a.id} className="w-44 shrink-0 snap-start">
              <button
                type="button"
                aria-pressed={soon ? undefined : isChosen}
                // Not clickable, but reachable with Tab (so it's heard as "Coming soon").
                aria-disabled={soon || undefined}
                onClick={() => !soon && !isChosen && onChoose(a.id as ActivityId)}
                className={`relative flex h-full w-full items-center gap-2 rounded-md border-[1.5px] p-3 text-left ${
                  soon
                    ? "border-dashed border-ink/40 bg-paper/70 opacity-75"
                    : isChosen
                      ? "border-ink bg-paper shadow-[3px_3px_0_0_var(--color-ink)]"
                      : "border-ink bg-paper"
                }`}
              >
                <Icon aria-hidden className="size-5 shrink-0" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold">{a.name}</span>
                  {soon && <span className="text-xs text-ink-soft">Coming soon</span>}
                </span>
                {isChosen && !soon && (
                  <Check aria-hidden className="ml-auto size-4 shrink-0 text-pink-ink" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {overflow.right && (
        <button
          type="button"
          aria-label="More activities"
          onClick={() => scroll(1)}
          className="grid size-8 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-paper"
        >
          <ChevronRight aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}
