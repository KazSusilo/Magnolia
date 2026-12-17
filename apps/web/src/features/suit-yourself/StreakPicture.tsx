"use client";

// #62 P18: Suit Yourself's page picture (carried over from the mockup's CardStreakLobby.tsx, exp/card-streak-mockups):
// real turns, misses included, each pick shown, then its card dealt, turned over and marked. You in blue, your partner
// in pink; the gold ring on the win. No names: the colours say whose turn.
import { useEffect, useRef, useState } from "react";
import { panel } from "@/components/ui/styles";
import type { Card } from "./cards";
import { CardBack, PlayingCard } from "./PlayingCard";

type Pick = { card: Card; pick: string; icon: string; ok: boolean };
const c = (rank: Card["rank"], suit: Card["suit"]): Card => ({ rank, suit });

/** You miss on the third, your partner on the second, then you go all four (the owner, round 2). */
const TURNS: { who: "you" | "partner"; picks: Pick[] }[] = [
  {
    who: "you",
    picks: [
      { card: c("5", "hearts"), pick: "Red", icon: "♥♦", ok: true },
      { card: c("J", "spades"), pick: "Higher", icon: "↑", ok: true },
      { card: c("Q", "diamonds"), pick: "In between", icon: "→←", ok: false },
    ],
  },
  {
    who: "partner",
    picks: [
      { card: c("8", "clubs"), pick: "Black", icon: "♣♠", ok: true },
      { card: c("K", "spades"), pick: "Lower", icon: "↓", ok: false },
    ],
  },
  {
    who: "you",
    picks: [
      { card: c("3", "diamonds"), pick: "Red", icon: "♥♦", ok: true },
      { card: c("10", "clubs"), pick: "Higher", icon: "↑", ok: true },
      { card: c("7", "spades"), pick: "In between", icon: "→←", ok: true },
      { card: c("9", "hearts"), pick: "Hearts", icon: "♥", ok: true },
    ],
  },
];

/** Every moment of the loop: a pick shows, its card is dealt, turns over, and is marked; a miss clears the run. */
type Frame = {
  turn: number;
  placed: number;
  up: boolean;
  marked: boolean;
  chip: boolean;
  pick?: boolean;
  clear?: boolean;
  win?: boolean;
  ms: number;
};
const FRAMES: Frame[] = TURNS.flatMap((t, ti) => {
  const out: Frame[] = [{ turn: ti, placed: 0, up: false, marked: false, chip: false, ms: 700 }];
  t.picks.forEach((_, i) => {
    // The pick and its card (face down) at once, then it turns over, then the mark.
    out.push({ turn: ti, placed: i + 1, up: false, marked: false, chip: true, ms: 550 });
    out.push({ turn: ti, placed: i + 1, up: true, marked: false, chip: true, ms: 500 });
    out.push({ turn: ti, placed: i + 1, up: true, marked: true, chip: true, ms: 700 });
  });
  const won = t.picks.length === 4 && t.picks.every((p) => p.ok);
  if (won)
    out.push({ turn: ti, placed: 4, up: true, marked: true, chip: true, win: true, ms: 2200 });
  out.push({
    turn: ti,
    placed: t.picks.length,
    up: true,
    marked: true,
    chip: true,
    clear: true,
    ms: 600,
  });
  return out;
});
/** With less motion: the win, still (a whole picture, not an empty table). */
const STILL = FRAMES.findIndex((f) => f.win);

/** Which moment shows: on a loop while it's on screen; with less motion, the win, still. */
function useFrame(el: React.RefObject<HTMLElement | null>): number {
  const [i, setI] = useState(0);
  const [still, setStill] = useState(false);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStill(true);
      return;
    }
    // (Off screen, it stops: nothing to draw.)
    if (typeof IntersectionObserver === "undefined" || !el.current) return;
    const watch = new IntersectionObserver((entries) =>
      setShown(entries.some((x) => x.isIntersecting)),
    );
    watch.observe(el.current);
    return () => watch.disconnect();
  }, [el]);
  useEffect(() => {
    if (still || !shown) return;
    const id = setTimeout(() => setI((n) => (n + 1) % FRAMES.length), FRAMES[i]!.ms);
    return () => clearTimeout(id);
  }, [i, still, shown]);
  return still ? STILL : i;
}

/** A streak's ups and downs, dealt on a loop (no names: the colours say whose turn). */
export function StreakPicture() {
  const el = useRef<HTMLDivElement>(null);
  const f = FRAMES[useFrame(el)]!;
  const turn = TURNS[f.turn]!;
  const yours = turn.who === "you";
  return (
    <div ref={el} data-testid="streak-picture" aria-hidden className={`relative p-6 ${panel}`}>
      <div className="mb-5 flex items-center justify-between">
        <div className="w-14">
          <div className="aspect-[5/7]">
            <CardBack />
          </div>
        </div>
        {/* Whose turn: their camera's colour, and their streak so far. */}
        <span
          key={f.turn}
          data-testid="streak-turn"
          data-who={turn.who}
          className={`cs-pop inline-flex items-center gap-2 rounded-full px-3 py-1.5 ${yours ? "bg-blue-tint" : "bg-pink-tint"}`}
        >
          {[0, 1, 2, 3].map((k) => {
            // Cards marked so far, how many were right in a row, and so the trial being tried (ringed).
            const marked = f.placed === 0 ? 0 : f.marked ? f.placed : f.placed - 1;
            const passedCount = turn.picks.slice(0, marked).filter((p) => p.ok).length;
            const passed = k < passedCount && !f.clear;
            const on = k === passedCount && !f.clear && !f.win;
            return (
              <span
                key={k}
                className={`rounded-full transition-all ${on ? "size-3" : "size-2.5"} ${yours ? "text-blue-ink" : "text-pink-ink"} ${
                  passed
                    ? "bg-current"
                    : on
                      ? "bg-white shadow-[inset_0_0_0_2.5px_currentColor]"
                      : "bg-white/60"
                }`}
              />
            );
          })}
        </span>
      </div>
      <div
        className={`grid grid-cols-4 gap-3 transition-opacity duration-500 ${f.clear ? "opacity-0" : ""}`}
      >
        {[0, 1, 2, 3].map((k) => {
          const p = turn.picks[k];
          const placed = !!p && k < f.placed;
          const up = placed && (k < f.placed - 1 || f.up);
          const marked = placed && (k < f.placed - 1 || f.marked);
          // The pick shows first (over the empty place), then stays over its card.
          const chipOn = !!p && (k < f.placed || (k === f.placed && !!f.pick));
          return (
            <div
              key={`${f.turn}-${k}`}
              data-testid="streak-place"
              className="flex flex-col items-center gap-2"
            >
              <span
                className={`flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-black whitespace-nowrap transition-all duration-300 ${
                  !p || !chipOn
                    ? "opacity-0"
                    : marked
                      ? p.ok
                        ? "bg-[var(--cs-right-bg)] text-[var(--cs-right-ink)]"
                        : "bg-pink-tint text-pink-ink"
                      : yours
                        ? "bg-blue-tint text-blue-ink"
                        : "bg-pink-tint text-pink-ink"
                }`}
              >
                {p && (
                  <>
                    <span>{p.icon}</span> {p.pick} {marked && (p.ok ? "✓" : "✗")}
                  </>
                )}
              </span>
              <div
                data-win={f.win ? "true" : undefined}
                className={`aspect-[5/7] w-full rounded-[10%/7%] ${placed ? "" : "border-2 border-dashed border-edge"} ${f.win ? "shadow-[0_0_0_3px_var(--primary)]" : ""}`}
              >
                {placed && (
                  <PlayingCard
                    card={p.card}
                    faceUp={up}
                    className={`cs-pop size-full ${marked && !p.ok ? "cs-shake" : ""}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
