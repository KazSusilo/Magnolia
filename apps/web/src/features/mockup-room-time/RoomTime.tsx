"use client";

/**
 * MOCKUP ONLY (exp/room-time-warning-mockups, never merged), round 3 (the owner's picks): about 5 minutes before the
 * room's time runs out, a note centred under the top bar ("5 minutes remaining in this room"); after 6 s it turns into
 * a small timer in the top bar, by one of five transitions the owner is choosing between (transitions.ts; a plain fade
 * with reduced motion). A gentle red pulse in the last minute; at 0:00, the end page. Switched on per browser with
 * localStorage "magnolia:mock:roomtime" (the Mockup controls panel sets it). Nothing here talks to the server.
 */
import { Clock } from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { button } from "@/components/ui/styles";
import { Chip } from "@/features/doodle/parts";
import { runTransition, TRANSITION_MS, TRANSITIONS, type TransitionId } from "./transitions";

/**
 * What's switched on. `pillAt`: when the 5-minute warning started (the timer counts down from 4:59 from then; the note
 * shows for `NOTE_MS` first). The screenshot script's one-word values still work, frozen: A (the note), B (the timer
 * at 4:59), B1 (at 0:59, red), end, and "M:<transition>:<ms>" (a transition held at that moment).
 */
export interface RoomTimeState {
  pillAt?: number;
  /** A frozen timer (the screenshots'): seconds left. */
  pillFixed?: number;
  /** The note, held (the screenshots'). */
  noteFixed?: boolean;
  /** A transition, held this many ms in (the screenshots'). */
  morphFixed?: number;
  /** (The screenshots': which transition; otherwise the panel's choice.) */
  anim?: TransitionId;
  end?: boolean;
}
export const ROOM_TIME_KEY = "magnolia:mock:roomtime";
const ANIM_KEY = "magnolia:mock:roomtime:anim";
/** The timer starts at this (4:59). */
export const PILL_S = 299;
/** The note shows this long, then turns into the timer (within `TRANSITION_MS`). */
export const NOTE_MS = 6_000;
/** Replay: the note shows this long first. */
export const REPLAY_NOTE_MS = 700;
const MORPH_MS = TRANSITION_MS;

function parse(raw: string): RoomTimeState {
  switch (raw) {
    case "":
      return {};
    case "A":
      return { noteFixed: true };
    case "B":
      return { pillFixed: PILL_S };
    case "B1":
      return { pillFixed: 59 };
    case "end":
      return { end: true };
    default: {
      const m = /^M:(\w+):(\d+)$/.exec(raw);
      if (m) return { anim: m[1] as TransitionId, morphFixed: Number(m[2]) };
      try {
        return JSON.parse(raw) as RoomTimeState;
      } catch {
        return {};
      }
    }
  }
}

function notify() {
  window.dispatchEvent(new StorageEvent("storage"));
}

export function setRoomTime(next: RoomTimeState) {
  const empty = Object.values(next).every((v) => v === undefined || v === false);
  if (empty) localStorage.removeItem(ROOM_TIME_KEY);
  else localStorage.setItem(ROOM_TIME_KEY, JSON.stringify(next));
  notify();
}

export function setTransition(id: TransitionId) {
  localStorage.setItem(ANIM_KEY, id);
  notify();
}

function useStored(key: string): string {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      return () => window.removeEventListener("storage", cb);
    },
    () => localStorage.getItem(key) ?? "",
    () => "",
  );
}

export function useTransition(): TransitionId {
  const v = useStored(ANIM_KEY);
  return TRANSITIONS.some((t) => t.id === v) ? (v as TransitionId) : "drip";
}

/**
 * What to show now. `phase`: the note, the morph (note → timer), or the timer (with `pillLeft` seconds); null: nothing.
 * Ticks while timed, and wakes exactly when the note's time is up and when the morph ends.
 */
export interface RoomTimeView {
  phase: "note" | "morph" | "pill" | null;
  pillLeft: number | null;
  /** (Held, for the screenshots.) */
  morphFixed: number | null;
  /** The transition to play. */
  anim: TransitionId;
  end: boolean;
  state: RoomTimeState;
}

export function useRoomTimeMock(): RoomTimeView {
  const raw = useStored(ROOM_TIME_KEY);
  const chosen = useTransition();
  const state = useMemo(() => parse(raw), [raw]);
  const at = state.pillAt;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (at === undefined) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    const wake = [at + NOTE_MS, at + NOTE_MS + MORPH_MS]
      .map((t) => t - Date.now())
      .filter((ms) => ms > 0)
      .map((ms) => setTimeout(() => setNow(Date.now()), ms));
    return () => {
      clearInterval(tick);
      wake.forEach(clearTimeout);
    };
  }, [at]);
  const since = at !== undefined ? Math.max(0, now - at) : 0;
  const left =
    at !== undefined ? Math.max(0, PILL_S - Math.floor(since / 1000)) : (state.pillFixed ?? null);
  const phase: RoomTimeView["phase"] = state.noteFixed
    ? "note"
    : state.morphFixed !== undefined
      ? "morph"
      : at !== undefined
        ? since < NOTE_MS
          ? "note"
          : since < NOTE_MS + MORPH_MS
            ? "morph"
            : "pill"
        : left !== null
          ? "pill"
          : null;
  // 0:00: the room's time is up (as the server would close it).
  const end = !!state.end || (at !== undefined && left === 0);
  return {
    phase,
    pillLeft: state.morphFixed !== undefined ? PILL_S - 6 : left,
    morphFixed: state.morphFixed ?? null,
    anim: state.anim ?? chosen,
    end,
    state,
  };
}

/**
 * The note → timer transition, when the morph starts: measured once, played (or, for the screenshots, held). `pills`:
 * the laptop's and the phone's timer (whichever is on screen).
 */
export function useMorph(
  view: RoomTimeView,
  note: RefObject<HTMLElement | null>,
  pills: Array<RefObject<HTMLElement | null>>,
) {
  const morphing = view.phase === "morph";
  const held = view.morphFixed;
  const anim = view.anim;
  const started = view.state.pillAt;
  useLayoutEffect(() => {
    if (!morphing) return;
    const n = note.current;
    const p = pills.map((r) => r.current).find((el) => el && el.getClientRects().length > 0);
    if (!n || !p) return;
    const run = runTransition(anim, n, p);
    if (held !== null) {
      for (const a of run.animations) {
        a.pause();
        a.currentTime = held;
      }
    }
    return () => {
      run.animations.forEach((a) => a.cancel());
      run.cleanup();
    };
    // (Measured once, when the morph starts.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [morphing, held, anim, started]);
}

/** The note, centred under the top bar (over the page, so nothing moves). */
export function Note({ innerRef }: { innerRef: RefObject<HTMLSpanElement | null> }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[calc(100%-0.3rem)] z-30 flex justify-center px-3 sm:top-[calc(100%-0.85rem)]">
      <span ref={innerRef} data-testid="room-time-note" className="inline-flex">
        <Chip>
          <Clock aria-hidden className="size-4 text-muted-foreground" />5 minutes remaining in this
          room
        </Chip>
      </span>
    </div>
  );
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
export function PillPhone({
  left,
  innerRef,
  hidden,
}: {
  left: number;
  innerRef?: RefObject<HTMLSpanElement | null>;
  hidden?: boolean;
}) {
  return (
    <div className="pointer-events-none absolute top-[calc(100%-0.3rem)] right-5 z-30 sm:hidden">
      <span ref={innerRef} className={`inline-flex ${hidden ? "invisible" : ""}`}>
        <Pill left={left} phone />
      </span>
    </div>
  );
}

/**
 * When the time runs out: the room has closed for you both (the server retires its code). One way out, to the home
 * page (the room's lobby is gone with it).
 */
export function TimeUp() {
  return (
    <main className="mx-auto flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-secondary text-secondary-foreground shadow-[0_4px_0_var(--edge)]">
        <Clock aria-hidden className="size-8" />
      </span>
      <h1 className="max-w-3xl text-4xl font-black tracking-tight text-balance sm:text-5xl">
        This room has reached its time limit
      </h1>
      <p role="alert" className="max-w-md text-ink-soft">
        Create a new room to continue
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/" className={button.primary}>
          Return
        </Link>
      </div>
    </main>
  );
}
