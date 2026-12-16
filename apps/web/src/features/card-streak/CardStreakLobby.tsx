"use client";

// MOCKUP (exp/card-streak-mockups): Card Streak's own page, like Colour Match's: the name and tagline being chosen,
// Create / Join, and a wordless picture (a whole streak dealt on a loop).
import { ArrowLeft, Spade, Ticket } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/features/theme/theme";
import { ChoiceCard } from "@/features/photobooth/PhotoboothLobby";
import { useMockup } from "@/features/mockup/mockup";
import { panel } from "@/components/ui/styles";
import type { Card } from "./deck";
import { CardBack, PlayingCard, type Look } from "./PlayingCard";

type Pick = { card: Card; pick: string; icon: string; ok: boolean };
const c = (rank: Card["rank"], suit: Card["suit"]): Card => ({ rank, suit });

/**
 * The page's picture (the owner, round 2): real turns, misses included, each with its pick, so you can see why a
 * run carries on or stops. You (yellow) miss on the third, your partner (pink) on the second, then you go all four.
 */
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
type Frame = { turn: number; placed: number; up: boolean; marked: boolean; chip: boolean; pick?: boolean; clear?: boolean; win?: boolean; ms: number };
const FRAMES: Frame[] = TURNS.flatMap((t, ti) => {
  const out: Frame[] = [{ turn: ti, placed: 0, up: false, marked: false, chip: false, ms: 700 }];
  t.picks.forEach((_, i) => {
    out.push({ turn: ti, placed: i, up: true, marked: true, chip: true, pick: true, ms: 900 });
    out.push({ turn: ti, placed: i + 1, up: false, marked: false, chip: true, ms: 450 });
    out.push({ turn: ti, placed: i + 1, up: true, marked: false, chip: true, ms: 650 });
    out.push({ turn: ti, placed: i + 1, up: true, marked: true, chip: true, ms: 750 });
  });
  const won = t.picks.length === 4 && t.picks.every((p) => p.ok);
  if (won) out.push({ turn: ti, placed: 4, up: true, marked: true, chip: true, win: true, ms: 2200 });
  out.push({ turn: ti, placed: t.picks.length, up: true, marked: true, chip: true, clear: true, ms: 600 });
  return out;
});

/** A streak's ups and downs, dealt on a loop (no names: the colours say whose turn). */
function StreakPicture({ look }: { look: Look }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setI((n) => (n + 1) % FRAMES.length), FRAMES[i]!.ms);
    return () => clearTimeout(id);
  }, [i]);
  const f = FRAMES[i]!;
  const turn = TURNS[f.turn]!;
  const yours = turn.who === "you";
  const felt = look === "felt";
  return (
    <div
      aria-hidden
      className={`relative p-6 ${felt ? "rounded-[28px] text-white shadow-[0_0_0_2px_#0b4a2c,0_5px_0_#062e1b]" : panel}`}
      style={
        felt
          ? { background: "radial-gradient(120% 90% at 50% 30%, #1d7a4a 0%, #0f5a35 60%, #0b4a2c 100%)" }
          : undefined
      }
    >
      <div className="mb-5 flex items-center justify-between">
        <div className="w-14">
          <div className="aspect-[5/7]">
            <CardBack look={look} />
          </div>
        </div>
        {/* Whose turn: their camera's colour, and their streak so far. */}
        <span
          key={f.turn}
          className={`cs-pop inline-flex items-center gap-2 rounded-full px-3 py-1.5 ${yours ? "bg-primary shadow-[0_3px_0_var(--primary-edge)]" : "bg-pink-tint"}`}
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
                className={`rounded-full transition-all ${on ? "size-3" : "size-2.5"} ${yours ? "text-primary-edge" : "text-pink-ink"} ${
                  passed ? "bg-current" : on ? "bg-white shadow-[inset_0_0_0_2.5px_currentColor]" : "bg-white/60"
                }`}
              />
            );
          })}
        </span>
      </div>
      <div className={`grid grid-cols-4 gap-3 transition-opacity duration-500 ${f.clear ? "opacity-0" : ""}`}>
        {[0, 1, 2, 3].map((k) => {
          const p = turn.picks[k];
          const placed = !!p && k < f.placed;
          const up = placed && (k < f.placed - 1 || f.up);
          const marked = placed && (k < f.placed - 1 || f.marked);
          // The pick shows first (over the empty place), then stays over its card.
          const chipOn = !!p && (k < f.placed || (k === f.placed && !!f.pick));
          return (
            <div key={`${f.turn}-${k}`} className="flex flex-col items-center gap-2">
              <span
                className={`flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-black whitespace-nowrap transition-all duration-300 ${
                  !p || !chipOn
                    ? "opacity-0"
                    : marked
                      ? p.ok
                        ? "bg-[#d9f7e3] text-[#14653a]"
                        : "bg-pink-tint text-pink-ink"
                      : yours
                        ? "bg-primary text-primary-foreground"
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
                className={`aspect-[5/7] w-full rounded-[10%/7%] ${placed ? "" : felt ? "border-2 border-dashed border-white/30" : "border-2 border-dashed border-edge"} ${f.win ? "shadow-[0_0_0_3px_var(--primary)]" : ""}`}
              >
                {placed && (
                  <PlayingCard
                    card={p.card}
                    faceUp={up}
                    look={look}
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

export function CardStreakLobby() {
  const name = useMockup("name");
  const tagline = "Read the cards, trust your gut, four in a row before the cut";
  const look = "magnolia" as Look;
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-5 py-10 sm:py-14">
      <div className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-bold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" /> All activities
        </Link>
        <ThemeToggle />
      </div>

      <div className="mt-8 grid flex-1 items-center gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14">
        <div>
          <header className="mb-8 text-center md:text-left">
            <h1 className="text-5xl font-black tracking-tight sm:text-6xl">{name}</h1>
            <p className="mt-3 text-ink-soft">{tagline}</p>
          </header>
          <div className="mx-auto grid max-w-md gap-5 md:mx-0">
            <ChoiceCard
              accent="blue"
              icon={<Spade className="size-6" />}
              title="Create"
              description="Get a code and share with your partner"
              onClick={() => (location.href = "/mockup/card-streak")}
            />
            <ChoiceCard
              accent="pink"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Enter your code and be with your person"
              onClick={() => (location.href = "/mockup/card-streak")}
            />
          </div>
        </div>
        <StreakPicture look={look} />
      </div>
    </div>
  );
}
