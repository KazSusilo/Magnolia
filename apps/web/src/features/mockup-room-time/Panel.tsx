"use client";

/**
 * MOCKUP ONLY (exp/room-time-warning-mockups, never merged): a floating panel in the real room, bottom left, that
 * triggers the room-time warning's options by hand (nothing from the server; the real limits are untouched). Only
 * this browser: your partner's window has its own panel.
 */
import { ChevronDown, FlaskConical } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import {
  NOTE_MS,
  PILL_S,
  REPLAY_NOTE_MS,
  setRoomTime,
  setTransition,
  useRoomTimeMock,
  useTransition,
  type RoomTimeState,
} from "./RoomTime";
import { TRANSITIONS } from "./transitions";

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
  const anim = useTransition();
  type Action = { label: string; on: boolean; next: (now: number) => RoomTimeState };
  const warning: Action[] = [
    {
      label: "5-min warning (note → timer)",
      on: s.pillAt !== undefined && !view.end && (view.pillLeft ?? PILL_S) >= 60,
      next: (now) => ({ pillAt: now }),
    },
    {
      label: "Replay animation",
      on: false,
      // (The note for a moment, then the transition.)
      next: (now) => ({ pillAt: now - (NOTE_MS - REPLAY_NOTE_MS) }),
    },
  ];
  const actions: Action[] = [
    {
      label: "Jump to last minute (red)",
      on: !view.end && view.pillLeft !== null && view.pillLeft < 60,
      // (Starts at 1:05, so the red shows within seconds.)
      next: (now) => ({ pillAt: now - (PILL_S - 65) * 1000 }),
    },
    { label: "End screen", on: view.end, next: () => ({ end: true }) },
  ];
  const small =
    "press inline-flex w-full items-center justify-start rounded-full px-3 py-1.5 text-left text-xs font-extrabold";
  const button = (a: Action) => (
    <button
      key={a.label}
      type="button"
      aria-pressed={a.on}
      onClick={() => setRoomTime(a.next(Date.now()))}
      className={`${small} ${a.on ? "bg-primary text-primary-foreground shadow-[0_3px_0_var(--primary-edge)]" : "bg-secondary text-secondary-foreground shadow-[0_3px_0_var(--edge)]"}`}
    >
      {a.label}
    </button>
  );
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
            Room time warning. This window only; nothing is sent or limited. Press in each window.
          </p>
          <div className="flex flex-col gap-1.5">
            {warning.map(button)}
            <div className="mt-0.5 px-1 text-[11px] font-black tracking-wide text-muted-foreground uppercase">
              Animation
            </div>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Animation">
              {TRANSITIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={anim === t.id}
                  onClick={() => setTransition(t.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${anim === t.id ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {actions.map(button)}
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
