"use client";

// MOCKUP (exp/cube-count-mockups), round 4: the difficulty sheet. Every round of a level at once, at one scale on the
// dotted 5 × 5 floor, with how many cubes are out of sight (each held up by one you can see), how it shows, and the
// balls. The game itself is at /mockup/cubes/game.
import { Play, Shuffle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { panel } from "@/components/ui/styles";
import { ThemeToggle } from "@/features/theme/theme";
import { CubePile, STYLE } from "./draw";
import { usePaint, useWindowPaint } from "./panel";
import { hiddenCount, LEVELS, makePile, type Difficulty } from "./piles";

export function CubeCount() {
  const [level, setLevel] = useState<Difficulty>("normal");
  const [base, setBase] = useState(4242);
  const paint = usePaint();
  const win = useWindowPaint();
  const rounds = LEVELS[level];
  const height = Math.max(...rounds.map((r) => r.maxHeight ?? r.pattern!.layers));
  return (
    <div className={`${paint} mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 px-5 py-6`}>
      <style>{STYLE}</style>
      <header className="relative">
        <div className="absolute top-0 right-0">
          <ThemeToggle />
        </div>
        <p className="text-xs font-bold text-ink-soft">
          MOCKUP · Stacked&apos;s difficulty, every round at once · round 4
        </p>
        <h1 className="text-4xl font-black tracking-tight">Stacked: the difficulty</h1>
        <p className="mt-2 max-w-2xl text-ink-soft">
          Every pile is made from random numbers and stands on the same 5 × 5 floor. A cube can be
          out of sight only if one you can see stands on it. The bouncing balls don&apos;t count.
        </p>
      </header>
      <div className={`${panel} flex flex-wrap items-center gap-x-6 gap-y-3 p-4`}>
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-ink-soft">Difficulty</span>
          {(["easy", "normal", "hard"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={v === level}
              onClick={() => setLevel(v)}
              className={`rounded-full px-3 py-1 text-sm font-bold capitalize ${v === level ? "bg-primary text-primary-foreground shadow-[0_3px_0_var(--edge)]" : "bg-secondary"}`}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={() => setBase(Math.floor(Math.random() * 1e6))}
            className="flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-sm font-bold shadow-[0_3px_0_var(--edge)]"
          >
            <Shuffle className="size-4" /> New piles
          </button>
          <Link
            href="/mockup/cubes/game"
            className="flex items-center gap-1.5 rounded-full bg-primary px-4 py-1 text-sm font-black text-primary-foreground shadow-[0_3px_0_var(--edge)]"
          >
            <Play className="size-4" /> Play it
          </Link>
        </div>
      </div>
      <div className={`${panel} grid grid-cols-2 gap-3 p-5 sm:grid-cols-5`}>
        {rounds.map((round, i) => {
          const pile = makePile(base + i, round);
          return (
            <div
              key={i}
              className="flex flex-col items-center gap-1 rounded-[16px] bg-card p-2 shadow-[0_0_0_2px_var(--border)]"
            >
              <span className="text-xs font-black">Round {i + 1}</span>
              <div className={`${win} aspect-square w-full rounded-[12px]`}>
                <CubePile pile={pile} height={height} />
              </div>
              <span className="rounded-full bg-primary px-2.5 text-sm font-black text-primary-foreground tabular-nums">
                {pile.count} cubes
              </span>
              <span className="text-center text-[10px] leading-tight text-ink-soft">
                {round.pattern
                  ? `pattern: ${round.size}×${round.size}${round.pattern.layers > 1 ? `×${round.pattern.layers}` : ""} less ${round.pattern.gaps}`
                  : `${hiddenCount(pile)} out of sight`}{" "}
                · {round.pattern ? "flash" : round.show === "fly" ? "flies" : "appears"}{" "}
                {(round.ms / 1000).toFixed(1)} s
                {pile.balls.length > 0 &&
                  ` · ${pile.balls.length} ball${pile.balls.length > 1 ? "s" : ""}`}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
