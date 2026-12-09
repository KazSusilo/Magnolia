"use client";

import { Check, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** How long the chip says "Link copied" (#30 P7). */
const COPIED_MS = 1600;

/**
 * The room code is the copy button (#30 P7): "Room ABC-DEF 🔗"; pressing it copies the room's link (which has the
 * code in it) and the whole chip turns yellow, "✓ Link copied", for 1.6 s. If the browser refuses, it says so and
 * shows the link to copy by hand.
 */
export function RoomChip({ code, link }: { code: string; link: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setState("copied");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setState("idle"), COPIED_MS);
    } catch {
      setState("failed");
    }
  };
  const copied = state === "copied";
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={copy}
        aria-label={`Room ${code}: copy the invite link`}
        title="Copy the invite link"
        className={`press inline-flex h-10 min-w-[7.5rem] items-center justify-center gap-2 rounded-full px-3 text-[15px] font-bold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-w-[11.5rem] sm:px-4 ${copied ? "press-primary bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}
      >
        {copied ? (
          <span className="inline-flex items-center gap-2">
            <Check aria-hidden data-testid="copied-tick" className="size-4" /> Link copied
          </span>
        ) : (
          <>
            <span className="hidden text-muted-foreground sm:inline">Room </span>
            <span data-testid="room-code" className="code-legible">
              {code}
            </span>
            <Link2 aria-hidden className="size-4 opacity-70" />
          </>
        )}
      </button>
      <span role="status" className="sr-only">
        {copied ? "Invite link copied" : ""}
      </span>
      {state === "failed" && (
        <span
          role="alert"
          className="absolute top-full right-0 z-50 mt-2 w-max max-w-[80vw] rounded-2xl bg-popover p-3 text-sm text-popover-foreground shadow-[0_0_0_2px_var(--border),0_10px_24px_-12px_rgb(0_0_0/0.35)]"
        >
          <span className="block font-bold">Couldn&apos;t copy</span>
          <span className="mt-1 block text-muted-foreground select-all">{link}</span>
        </span>
      )}
    </span>
  );
}
