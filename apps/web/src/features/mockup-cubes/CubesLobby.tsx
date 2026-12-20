"use client";

// MOCKUP (exp/cube-count-mockups), round 6: Stacked's own page, as Dialed In's: the name, its line, Create / Join, and
// a picture of a round playing (the same counting and locked-in looks as the game). Create and Join go to the game
// mockup here (no real room).
import { ArrowLeft, Boxes, Ticket } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChoiceCard } from "@/features/photobooth/PhotoboothLobby";
import { ThemeToggle } from "@/features/theme/theme";
import {
  BLUE,
  CubePile,
  PINK,
  STYLE,
  Tally,
  type Colour,
  type LockLook,
  type SumLook,
} from "./draw";
import { NAME, TAGLINE, useMockup, usePaint, useWindowPaint } from "./panel";
import { LEVELS, makePile } from "./piles";

/**
 * The picture: a round on a loop (small piles, people by their colour, the winner takes turns). 3, 2, 1, the pile
 * shows, it's gone, you both count up and lock in, then each card adds up the round (round 6: the same cards all round,
 * so nothing resizes).
 */
function CubesPicture() {
  const lock = useMockup("lock") as LockLook;
  const sum = useMockup("sum") as SumLook;
  const paint = usePaint();
  const win = useWindowPaint();
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((x) => x + 1), 100);
    return () => clearInterval(id);
  }, []);
  const LOOP = 150; // 15 s
  const k = t % LOOP;
  const loop = Math.floor(t / LOOP);
  const pile = makePile(7 + (loop % 5), LEVELS.easy[1]!);
  const c = pile.count;
  const GO = 21; // after 3, 2, 1
  const GONE = GO + 22;
  const phase = k < GO ? "ready" : k < GONE ? "show" : k < 81 ? "count" : "reveal";
  // Even loops you're perfect and your partner's one short; odd loops you go two over and they're perfect.
  const youWin = loop % 2 === 0;
  const plan = (target: number, from: number, rate: number) => {
    const lockAt = Math.ceil(from + target * rate + 3);
    return {
      v: k < GONE ? 0 : Math.min(target, Math.floor(Math.max(0, k - from) / rate)),
      locked: k >= lockAt,
      ms: (lockAt - GONE) * 100,
      target,
    };
  };
  const you = youWin ? plan(c, GONE + 3, 2) : plan(c + 2, GONE + 3, 1.8);
  const them = youWin ? plan(c - 1, GONE + 5, 2.4) : plan(c, GONE + 5, 2.6);
  const total = (p: typeof you) => p.ms / 1000 + 5 * Math.abs(p.target - c);
  const revealed = phase === "reveal";
  const card = (who: string, col: Colour, p: typeof you, won: boolean) => (
    <Tally
      key={`${who}-${loop}`}
      compact
      who={who}
      colour={col}
      value={p.v}
      ms={p.ms}
      count={c}
      revealed={revealed}
      won={won}
      locked={p.locked}
      lock={lock}
      sum={sum}
      tick="bounce"
      start={300}
    />
  );
  return (
    <div
      className={`${paint} flex flex-col gap-3 rounded-[28px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_6px_0_var(--edge)]`}
    >
      <style>{STYLE}</style>
      <div className="flex h-9 items-center justify-center">
        {revealed && (
          <p className="cc-pop flex items-baseline gap-1.5">
            <span className="text-3xl font-black tabular-nums">{c}</span>
            <span className="font-bold text-ink-soft">cubes</span>
          </p>
        )}
      </div>
      <div className={`${win} relative aspect-[4/3] overflow-hidden rounded-[20px]`}>
        {phase === "ready" ? (
          <div className="absolute inset-0 grid place-items-center">
            <span
              key={Math.floor(k / 7)}
              className="cs-pop text-8xl leading-none font-black tabular-nums"
            >
              {3 - Math.floor(k / 7)}
            </span>
          </div>
        ) : phase !== "count" ? (
          <div
            key={`${loop}-${phase}`}
            className={`absolute inset-[5%] ${phase === "show" ? "cc-flash-p" : "cc-enter"}`}
          >
            <CubePile pile={pile} height={3} />
          </div>
        ) : (
          <div className="cc-enter absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">
            How many cubes?
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {card("You", BLUE, you, total(you) <= total(them))}
        {card("Partner", PINK, them, total(them) < total(you))}
      </div>
      <style>{`.cc-flash-p { animation: cc-flash 2200ms linear both }`}</style>
    </div>
  );
}

export function CubesLobby() {
  const tagline = TAGLINE;
  const router = useRouter();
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
            <h1 className="text-5xl font-black tracking-tight sm:text-6xl">{NAME}</h1>
            <p className="mt-3 text-ink-soft">{tagline}</p>
          </header>
          <div className="mx-auto grid max-w-md gap-5 md:mx-0">
            <ChoiceCard
              accent="blue"
              icon={<Boxes className="size-6" />}
              title="Create"
              description="Get a code and share with your partner"
              onClick={() => router.push("/mockup/cubes/lobby")}
            />
            <ChoiceCard
              accent="pink"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Enter your code and be with your person"
              onClick={() => router.push("/mockup/cubes/lobby")}
            />
          </div>
        </div>
        <CubesPicture />
      </div>
    </div>
  );
}
