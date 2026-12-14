"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { track } from "@/lib/analytics";

/** Booths answered on this page load (in memory: #51 P2, nothing kept on the device). */
const answeredBooths = new Set<string>();

/**
 * #51 P6: "How was your date?" 👍 / 👎 at the very bottom of the Done column, once per date per person (one tap,
 * then thanks; another round in the same booth stays answered). Skipping it changes nothing.
 */
export function DateFeedback({ booth }: { booth: string | null }) {
  const key = booth ?? "";
  const [answered, setAnswered] = useState(() => answeredBooths.has(key));
  const thumb = (t: "up" | "down") => {
    if (answeredBooths.has(key)) return;
    answeredBooths.add(key);
    setAnswered(true);
    track("date_feedback", { booth, thumb: t });
  };
  return (
    <div
      data-testid="date-feedback"
      className="mt-6 flex flex-col items-center gap-2 border-t border-ink-soft/20 pt-4 not-italic"
    >
      {answered ? (
        <p role="status" className="font-bold text-ink-soft">
          Thanks! 💛
        </p>
      ) : (
        <>
          <p className="font-bold text-foreground">How was your date?</p>
          <div className="flex gap-3">
            {(["up", "down"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-label={t === "up" ? "It was good" : "It wasn't great"}
                onClick={() => thumb(t)}
                className="press inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground shadow-[0_4px_0_var(--edge)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t === "up" ? (
                  <ThumbsUp aria-hidden className="size-6 shrink-0" />
                ) : (
                  <ThumbsDown aria-hidden className="size-6 shrink-0" />
                )}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Tests only. */
export function resetDateFeedback(): void {
  answeredBooths.clear();
}
