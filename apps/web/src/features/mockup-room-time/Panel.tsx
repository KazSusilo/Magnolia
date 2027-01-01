"use client";

/**
 * MOCKUP ONLY (exp/room-time-warning-mockups, never merged): a floating panel in the real room, bottom left, that
 * triggers the room-time warning's options by hand (nothing from the server; the real limits are untouched). Only
 * this browser: your partner's window has its own panel.
 */
import { ChevronDown, FlaskConical } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { setRoomTime, useRoomTimeMock, type RoomTimeState } from "./RoomTime";

const OPEN_KEY = "magnolia:mock:roomtime:panel";

function useOpen(): [boolean, (v: boolean) => void] {
  const stored = useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      return () => window.removeEventListener("storage", cb);
    },
    () => localStorage.getItem(OPEN_KEY) === "1",
    () => false,
  );
  const [, force] = useState(0);
  return [
    stored,
    (v) => {
      localStorage.setItem(OPEN_KEY, v ? "1" : "0");
      force((n) => n + 1);
    },
  ];
}

export function RoomTimePanel() {
  const view = useRoomTimeMock();
  const [open, setOpen] = useOpen();
  const s = view.state;
  const actions: Array<{ label: string; on: boolean; next: (now: number) => RoomTimeState }> = [
    { label: "5 min note (A)", on: !!s.a && !s.comboAt, next: () => ({ a: true }) },
    {
      label: view.pillLeft !== null && s.pillAt !== undefined ? `Pill (B): restart` : "Pill (B)",
      on: s.pillAt !== undefined,
      next: (now) => ({ pillAt: now }),
    },
    { label: "5 min pop-up (C)", on: s.toast === "5", next: () => ({ toast: "5" }) },
    { label: "1 min pop-up (C)", on: s.toast === "1", next: () => ({ toast: "1" }) },
    {
      label: "A + 1-min pop-up (recommended)",
      on: s.comboAt !== undefined || (!!s.a && view.toast === "1"),
      next: (now) => ({ a: true, comboAt: now }),
    },
    { label: "End screen", on: view.end, next: () => ({ end: true }) },
  ];
  const small =
    "press inline-flex w-full items-center justify-start rounded-full px-3 py-1.5 text-left text-xs font-extrabold";
  return (
    <div
      data-testid="mockup-controls"
      className="fixed bottom-3 left-3 z-[60] text-card-foreground"
      aria-label="Mockup controls"
      role="region"
    >
      {open ? (
        <div className="w-60 rounded-[20px] border-2 border-dashed border-[var(--ring)] bg-card p-2.5 shadow-[0_5px_0_var(--edge),0_12px_32px_rgba(0,0,0,0.18)]">
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-expanded
            className="mb-1 flex w-full items-center justify-between gap-2 px-1 text-xs font-black tracking-wide uppercase"
          >
            <span className="inline-flex items-center gap-1.5">
              <FlaskConical aria-hidden className="size-3.5" /> Mockup controls
            </span>
            <ChevronDown aria-hidden className="size-4" />
          </button>
          <p className="mb-2 px-1 text-[11px] leading-snug font-semibold text-muted-foreground">
            Room time warning. This window only; nothing is sent or limited.
          </p>
          <div className="flex flex-col gap-1.5">
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                aria-pressed={a.on}
                onClick={() => setRoomTime(a.next(Date.now()))}
                className={`${small} ${a.on ? "bg-primary text-primary-foreground shadow-[0_3px_0_var(--primary-edge)]" : "bg-secondary text-secondary-foreground shadow-[0_3px_0_var(--edge)]"}`}
              >
                {a.label}
                {a.on &&
                s.pillAt !== undefined &&
                a.label.startsWith("Pill") &&
                view.pillLeft !== null
                  ? ` (${Math.floor(view.pillLeft / 60)}:${String(view.pillLeft % 60).padStart(2, "0")})`
                  : ""}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setRoomTime({})}
              className={`${small} mt-1 justify-center bg-transparent text-muted-foreground underline`}
            >
              Hide all
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className="press inline-flex items-center gap-1.5 rounded-full border-2 border-dashed border-[var(--ring)] bg-card px-3 py-1.5 text-xs font-black shadow-[0_3px_0_var(--edge)]"
        >
          <FlaskConical aria-hidden className="size-3.5" /> Mockup controls
        </button>
      )}
    </div>
  );
}
