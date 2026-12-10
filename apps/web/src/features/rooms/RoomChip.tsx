"use client";

import { Check, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** How long the chip says "Code copied" / "Link copied" (#30 P7). */
const COPIED_MS = 1600;

/**
 * The room chip (#30 P7, split in #32 round 4): "Room ABC-DEF | 🔗". Press the code to copy just the code ("✓ Code
 * copied"), or the link icon to copy the room's whole link ("✓ Link copied"); the chip turns yellow for 1.6 s. If
 * the browser refuses, it says so and shows what to copy by hand.
 */
export function RoomChip({ code, link }: { code: string; link: string }) {
  const [state, setState] = useState<
    { kind: "idle" } | { kind: "copied" | "failed"; what: "code" | "link" }
  >({ kind: "idle" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const copy = async (what: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(what === "code" ? code : link);
      setState({ kind: "copied", what });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setState({ kind: "idle" }), COPIED_MS);
    } catch {
      setState({ kind: "failed", what });
    }
  };
  const copied = state.kind === "copied" ? state.what : null;
  const part =
    "inline-flex h-full items-center gap-2 outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <span className="relative inline-flex">
      {/* Two buttons side by side, each sinking on its own when pressed (#32 round 4); one yellow pill when copied. */}
      <span className="inline-flex h-10 min-w-[7.5rem] items-stretch text-[15px] font-bold whitespace-nowrap sm:min-w-[11.5rem]">
        {copied ? (
          <span className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-3 text-primary-foreground shadow-[0_4px_0_var(--primary-edge)] sm:px-4">
            <Check aria-hidden data-testid="copied-tick" className="size-4" />
            {copied === "code" ? "Code copied" : "Link copied"}
          </span>
        ) : (
          <>
            <button
              type="button"
              onClick={() => copy("code")}
              aria-label={`Room ${code}: copy the code`}
              title="Copy the code"
              className={`${part} press flex-1 justify-center rounded-l-full bg-secondary pr-2 pl-3 text-secondary-foreground sm:pl-4`}
            >
              <span className="hidden text-muted-foreground sm:inline">Room </span>
              <span data-testid="room-code" className="code-legible">
                {code}
              </span>
            </button>
            <button
              type="button"
              onClick={() => copy("link")}
              aria-label="Copy the invite link"
              title="Copy the invite link"
              className={`${part} press rounded-r-full border-l border-black/10 bg-secondary pr-3 pl-2 text-secondary-foreground sm:pr-4 dark:border-white/10`}
            >
              <Link2 aria-hidden className="size-4 opacity-70" />
            </button>
          </>
        )}
      </span>
      <span role="status" className="sr-only">
        {copied === "code" ? "Room code copied" : copied === "link" ? "Invite link copied" : ""}
      </span>
      {state.kind === "failed" && (
        <span
          role="alert"
          className="absolute top-full right-0 z-50 mt-2 w-max max-w-[80vw] rounded-2xl bg-popover p-3 text-sm text-popover-foreground shadow-[0_0_0_2px_var(--border),0_10px_24px_-12px_rgb(0_0_0/0.35)]"
        >
          <span className="block font-bold">Couldn&apos;t copy</span>
          <span className="mt-1 block text-muted-foreground select-all">
            {state.what === "code" ? code : link}
          </span>
        </span>
      )}
    </span>
  );
}
