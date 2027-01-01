"use client";

/**
 * MOCKUP ONLY (exp/room-time-warning-mockups, never merged), round 2 (the owner's picks): about 5 minutes before the
 * room's time runs out, a pop-up (Got it); once it's closed (or after a few seconds) a small timer in the top bar counts
 * down, a gentle red pulse in the last minute (steady red with reduced motion); at 0:00, "This room has closed".
 * Switched on per browser with localStorage "magnolia:mock:roomtime" (the Mockup controls panel sets it). Nothing here
 * talks to the server: the times are the panel's.
 */
import { Clock } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { button } from "@/components/ui/styles";

/**
 * What's switched on. `pillAt`: when the 5-minute warning started (the timer counts down from 4:59 from then);
 * `toast`: the pop-up is up (until Got it, or `TOAST_MS`). The screenshot script's one-word values still work, frozen:
 * C (the pop-up), B (the timer at 4:59), B1 (at 0:59, red), end.
 */
export interface RoomTimeState {
  pillAt?: number;
  /** A frozen timer (the screenshots'): seconds left. */
  pillFixed?: number;
  toast?: boolean;
  end?: boolean;
}
export const ROOM_TIME_KEY = "magnolia:mock:roomtime";
/** The timer starts at this (4:59). */
export const PILL_S = 299;
/** The pop-up goes by itself after this (Got it closes it sooner); then the timer shows. */
const TOAST_MS = 8_000;

function parse(raw: string): RoomTimeState {
  switch (raw) {
    case "":
      return {};
    case "C":
      return { toast: true };
    case "B":
      return { pillFixed: PILL_S };
    case "B1":
      return { pillFixed: 59 };
    case "end":
      return { end: true };
    default:
      try {
        return JSON.parse(raw) as RoomTimeState;
      } catch {
        return {};
      }
  }
}

export function setRoomTime(next: RoomTimeState) {
  const empty = Object.values(next).every((v) => v === undefined || v === false);
  if (empty) localStorage.removeItem(ROOM_TIME_KEY);
  else localStorage.setItem(ROOM_TIME_KEY, JSON.stringify(next));
  window.dispatchEvent(new StorageEvent("storage"));
}

export function readRoomTime(): RoomTimeState {
  return parse(localStorage.getItem(ROOM_TIME_KEY) ?? "");
}

/** Got it: the pop-up goes; the timer stays. */
export function dismissToast() {
  setRoomTime({ ...readRoomTime(), toast: undefined });
}

function useRaw(): string {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      return () => window.removeEventListener("storage", cb);
    },
    () => localStorage.getItem(ROOM_TIME_KEY) ?? "",
    () => "",
  );
}

/** What to show now: the pop-up, the timer's seconds left (null: none), the end screen. Ticks while timed. */
export interface RoomTimeView {
  toast: boolean;
  pillLeft: number | null;
  end: boolean;
  state: RoomTimeState;
}

export function useRoomTimeMock(): RoomTimeView {
  const raw = useRaw();
  const state = useMemo(() => parse(raw), [raw]);
  const timed = state.pillAt !== undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!timed) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [timed]);
  const since = state.pillAt !== undefined ? Math.max(0, now - state.pillAt) : 0;
  const left =
    state.pillAt !== undefined
      ? Math.max(0, PILL_S - Math.floor(since / 1000))
      : (state.pillFixed ?? null);
  // The pop-up: until Got it, or TOAST_MS after the warning started.
  const toast = !!state.toast && (state.pillAt === undefined || since < TOAST_MS);
  // The timer: once the pop-up has gone.
  const pillLeft = toast ? null : left;
  // 0:00: the room's time is up (as the server would close it).
  const end = !!state.end || (state.pillAt !== undefined && left === 0);
  return { toast, pillLeft, end, state };
}

const PULSE_CSS = `
@keyframes rt-pulse {
  0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--destructive) 55%, transparent); opacity: 1; }
  50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--destructive) 0%, transparent); opacity: 0.82; }
}
.rt-pulse { animation: rt-pulse 1.6s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .rt-pulse { animation: none; } }
`;

/**
 * The timer in the top bar: just the time ("4:59") and a small clock; a gentle red pulse in the last minute (steady red
 * with reduced motion). On a phone it hangs from the bar's bottom right (over the page, so nothing moves).
 */
export function Pill({ left, phone }: { left: number; phone?: boolean }) {
  const last = left < 60;
  const colours = last
    ? "bg-destructive text-background rt-pulse"
    : phone
      ? "bg-card text-foreground shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
      : "bg-secondary text-secondary-foreground";
  const mins = Math.max(1, Math.ceil(left / 60));
  return (
    <span
      role="timer"
      data-testid="room-time"
      data-last={last ? "" : undefined}
      aria-label={`About ${mins} minute${mins === 1 ? "" : "s"} left in this room`}
      className={`inline-flex items-center gap-1.5 rounded-full font-bold whitespace-nowrap tabular-nums ${colours} ${
        phone ? "h-8 px-3 text-sm" : "h-10 px-3.5 text-[15px]"
      }`}
    >
      {last && <style>{PULSE_CSS}</style>}
      <Clock aria-hidden className="size-4" />
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
    </span>
  );
}

/** The timer's spot on a phone: hanging from the bar's bottom right. */
export function PillPhone({ left }: { left: number }) {
  return (
    <div className="pointer-events-none absolute top-[calc(100%-0.3rem)] right-5 z-30 sm:hidden">
      <Pill left={left} phone />
    </div>
  );
}

/** The 5-minute pop-up: top right on a laptop, at the bottom on a phone; Got it closes it. */
export function Toast({ onClose }: { onClose?: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-16 z-50 flex justify-center px-4 lg:inset-x-auto lg:top-[5.9rem] lg:right-8 lg:bottom-auto lg:px-0">
      <div
        role="status"
        className="dd-pop pointer-events-auto flex max-w-md items-center gap-3 rounded-[22px] bg-card py-2.5 pr-2.5 pl-4 text-sm font-bold text-card-foreground shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge),0_12px_32px_rgba(0,0,0,0.18)]"
      >
        <Clock aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="flex flex-col">
          <span>About 5 minutes left in this room</span>
          <span className="text-xs font-semibold text-muted-foreground">
            A good moment to start finishing up.
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          className="press inline-flex h-9 items-center gap-1 rounded-full bg-secondary px-3 text-xs font-extrabold text-secondary-foreground"
        >
          Got it
        </button>
      </div>
    </div>
  );
}

/**
 * When the time runs out: the room has closed for you both (the server retires its code). One way out, as the room's
 * other "ended" screen: Back, to the home page (the room's lobby is gone with it).
 */
export function TimeUp() {
  return (
    <main className="mx-auto flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-secondary text-secondary-foreground shadow-[0_4px_0_var(--edge)]">
        <Clock aria-hidden className="size-8" />
      </span>
      <h1 className="text-4xl font-black tracking-tight sm:text-5xl">This room has closed</h1>
      <p role="alert" className="max-w-md text-ink-soft">
        It reached its time limit. Create a new room to keep playing together.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/" className={button.primary}>
          Back
        </Link>
      </div>
    </main>
  );
}
