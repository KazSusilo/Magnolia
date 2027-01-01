"use client";

/**
 * MOCKUP ONLY (exp/room-time-warning-mockups, never merged): the room's "about 5 minutes left" warning, three ways,
 * and the screen when the room's time runs out. Switched on per browser with localStorage "magnolia:mock:roomtime"
 * (A, B, B1, C, C1 or end; see /mockups/room-time). Nothing here talks to the server: the words and times are fixed.
 */
import { Clock } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { button } from "@/components/ui/styles";
import { Chip } from "@/features/doodle/parts";

/**
 * What's switched on (kept on this browser, so it survives a reload). `pillAt`: when B's countdown started (from 4:59);
 * `comboAt`: when "A + 1-min pop-up" was pressed (the pop-up follows 10 s later, for the demo). The old one-word
 * values (A, B, B1, C, C1, end: the screenshot script's) still work, frozen.
 */
export interface RoomTimeState {
  a?: boolean;
  pillAt?: number;
  /** A frozen pill (the screenshots'): seconds left. */
  pillFixed?: number;
  toast?: "5" | "1";
  comboAt?: number;
  end?: boolean;
}
export const ROOM_TIME_KEY = "magnolia:mock:roomtime";
/** B counts down from this. */
const PILL_S = 299;
/** "A + 1-min pop-up": the pop-up this long after. */
const COMBO_MS = 10_000;

function parse(raw: string): RoomTimeState {
  switch (raw) {
    case "":
      return {};
    case "A":
      return { a: true };
    case "B":
      return { pillFixed: PILL_S };
    case "B1":
      return { pillFixed: 59 };
    case "C":
      return { toast: "5" };
    case "C1":
      return { toast: "1" };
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

/** What to show now: the note (A), the pill's seconds left (B), the pop-up (C), the end screen. Ticks while timed. */
export interface RoomTimeView {
  a: boolean;
  pillLeft: number | null;
  toast: "5" | "1" | null;
  end: boolean;
  state: RoomTimeState;
}

export function useRoomTimeMock(): RoomTimeView {
  const raw = useRaw();
  const state = useMemo(() => parse(raw), [raw]);
  const timed = state.pillAt !== undefined || state.comboAt !== undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!timed) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [timed]);
  const pillLeft =
    state.pillAt !== undefined
      ? Math.max(0, PILL_S - Math.floor((now - state.pillAt) / 1000))
      : (state.pillFixed ?? null);
  // The countdown reaching 0:00: the room's time is up (as the server would end it).
  const end = !!state.end || (state.pillAt !== undefined && pillLeft === 0);
  const toast =
    state.toast ?? (state.comboAt !== undefined && now - state.comboAt >= COMBO_MS ? "1" : null);
  return { a: !!state.a, pillLeft, toast, end, state };
}

/** A: a notice, as Doodle's (its Chip), in the spot under the top bar (over the page, so nothing moves). */
export function NoticeA() {
  return (
    <Chip>
      <Clock aria-hidden className="size-4 text-muted-foreground" />
      About 5 minutes left in this room
    </Chip>
  );
}

/** A floating spot for A on screens with no notice line of their own (the lobby, Stacked). */
export function NoticeASpot() {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[calc(100%-0.3rem)] z-30 sm:top-[calc(100%-0.85rem)] flex justify-center px-3">
      <NoticeA />
    </div>
  );
}

/**
 * B: a small pill by the room's code, counting down (yellow for the last minute). On a phone there's no room in the
 * bar, so it hangs from the bar's bottom right instead (over the page, so nothing moves).
 */
export function PillB({ left, phone }: { left: number; phone?: boolean }) {
  const last = left < 60;
  const colours = last
    ? "bg-primary text-primary-foreground"
    : phone
      ? "bg-card text-foreground"
      : "bg-secondary text-secondary-foreground";
  const mins = Math.ceil(left / 60);
  return (
    <span
      role="timer"
      aria-label={`About ${mins} minute${mins === 1 ? "" : "s"} left in this room`}
      className={`inline-flex items-center gap-1.5 rounded-full font-bold whitespace-nowrap tabular-nums ${colours} ${
        phone
          ? "h-8 px-3 text-sm shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
          : "h-10 px-3.5 text-[15px]"
      }`}
    >
      <Clock aria-hidden className="size-4" />
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} left
    </span>
  );
}

/** B's spot on a phone: hanging from the bar's bottom right. */
export function PillBPhone({ left }: { left: number }) {
  return (
    <div className="pointer-events-none absolute top-[calc(100%-0.3rem)] right-5 z-30 sm:hidden">
      <PillB left={left} phone />
    </div>
  );
}

/** C: a toast near the bottom, once at 5 minutes and once at 1 minute; Got it closes it. */
export function ToastC({ last, onClose }: { last?: boolean; onClose?: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-16 z-50 flex justify-center px-4 lg:inset-x-auto lg:top-[5.9rem] lg:right-8 lg:bottom-auto lg:px-0">
      <div
        role="status"
        className="dd-pop pointer-events-auto flex max-w-md items-center gap-3 rounded-[22px] bg-card py-2.5 pr-2.5 pl-4 text-sm font-bold text-card-foreground shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge),0_12px_32px_rgba(0,0,0,0.18)]"
      >
        <Clock aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="flex flex-col">
          <span>
            {last ? "About 1 minute left in this room" : "About 5 minutes left in this room"}
          </span>
          <span className="text-xs font-semibold text-muted-foreground">
            {last
              ? "A good moment to save anything you want to keep."
              : "A good moment to start finishing up."}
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

/** When the time runs out: the room has ended for you both (the server retires its code). */
export function TimeUp({ partnerName }: { partnerName: string }) {
  return (
    <main className="mx-auto flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-secondary text-secondary-foreground shadow-[0_4px_0_var(--edge)]">
        <Clock aria-hidden className="size-8" />
      </span>
      <h1 className="text-4xl font-black tracking-tight sm:text-5xl">
        That&apos;s all for this room
      </h1>
      <p role="alert" className="max-w-md text-ink-soft">
        You and {partnerName || "your partner"} have used all of this room&apos;s time. Start a new
        one to keep playing together.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/photobooth?action=create" className={button.primary}>
          Create a new room
        </Link>
        <Link href="/photobooth?action=join" className={button.secondary}>
          Enter a code
        </Link>
      </div>
    </main>
  );
}

/** Got it: the pop-up goes (and the combo's is spent); the rest stays. */
export function dismissToast() {
  const s = readRoomTime();
  setRoomTime({ ...s, toast: undefined, comboAt: undefined });
}
