"use client";

/**
 * MOCKUP ONLY (exp/room-time-warning-mockups, never merged): the room's "about 5 minutes left" warning, three ways,
 * and the screen when the room's time runs out. Switched on per browser with localStorage "magnolia:mock:roomtime"
 * (A, B, B1, C, C1 or end; see /mockups/room-time). Nothing here talks to the server: the words and times are fixed.
 */
import { Clock } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { button } from "@/components/ui/styles";
import { Chip } from "@/features/doodle/parts";

export type RoomTimeMock = "" | "A" | "B" | "B1" | "C" | "C1" | "end";
export const ROOM_TIME_KEY = "magnolia:mock:roomtime";

export function useRoomTimeMock(): RoomTimeMock {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      return () => window.removeEventListener("storage", cb);
    },
    () => (localStorage.getItem(ROOM_TIME_KEY) ?? "") as RoomTimeMock,
    () => "",
  );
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
export function PillB({ last, phone }: { last?: boolean; phone?: boolean }) {
  const colours = last
    ? "bg-primary text-primary-foreground"
    : phone
      ? "bg-card text-foreground"
      : "bg-secondary text-secondary-foreground";
  return (
    <span
      role="status"
      aria-label={last ? "About 1 minute left in this room" : "About 5 minutes left in this room"}
      className={`inline-flex items-center gap-1.5 rounded-full font-bold whitespace-nowrap tabular-nums ${colours} ${
        phone
          ? "h-8 px-3 text-sm shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
          : "h-10 px-3.5 text-[15px]"
      }`}
    >
      <Clock aria-hidden className="size-4" />
      {last ? "0:59" : "4:59"} left
    </span>
  );
}

/** B's spot on a phone: hanging from the bar's bottom right. */
export function PillBPhone({ last }: { last?: boolean }) {
  return (
    <div className="pointer-events-none absolute top-[calc(100%-0.3rem)] right-5 z-30 sm:hidden">
      <PillB last={last} phone />
    </div>
  );
}

/** C: a toast near the bottom, once at 5 minutes and once at 1 minute; Got it closes it. */
export function ToastC({ last }: { last?: boolean }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 lg:inset-x-auto lg:top-[5.9rem] lg:right-8 lg:bottom-auto lg:px-0">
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
