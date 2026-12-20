"use client";

// MOCKUP (exp/cube-count-mockups), round 4: Stacked's own page, as Dialed In's: the name, its line, Create / Join, and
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
  CountNumber,
  CubePile,
  LockedMark,
  lockedFrame,
  PINK,
  STYLE,
  type Colour,
  type LockLook,
  type TickLook,
} from "./draw";
import { NAME, useLine, useMockup, usePaint, useWindowPaint } from "./panel";
import { LEVELS, makePile } from "./piles";

/** The picture: a round on a loop. The pile shows, it's gone, you both count up, you both lock in, the reveal. */
function CubesPicture() {
  const lock = useMockup("lock") as LockLook;
  const tick = useMockup("tick") as TickLook;
  const paint = usePaint();
  const win = useWindowPaint();
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((x) => x + 1), 100);
    return () => clearInterval(id);
  }, []);
  const LOOP = 100; // 10 s
  const k = t % LOOP;
  const loop = Math.floor(t / LOOP);
  const pile = makePile(7 + (loop % 5), LEVELS.normal[3 + (loop % 2)]!);
  const phase = k < 22 ? "show" : k < 62 ? "count" : "reveal";
  // Each counts up one at a time (as you'd press J), Alex a little slower, stopping one short.
  const youCount =
    phase === "show" ? 0 : Math.min(pile.count, Math.floor(Math.max(0, k - 24) / 2.2));
  const alexCount =
    phase === "show" ? 0 : Math.min(pile.count - 1, Math.floor(Math.max(0, k - 27) / 2.6));
  const youIn = phase !== "show" && youCount === pile.count && k >= 24 + pile.count * 2.2 + 4;
  const alexIn = phase === "reveal" || (phase === "count" && k >= 58);
  const person = (who: string, c: Colour, v: number, locked: boolean) => {
    const frame = lockedFrame(lock, locked, c);
    return (
      <div
        className={`relative flex flex-1 flex-col items-center rounded-[18px] p-2 ${frame.className}`}
        style={{ background: `color-mix(in oklch, ${c.colour} 12%, var(--card))`, ...frame.style }}
      >
        <span className="text-xs font-bold" style={{ color: c.ink }}>
          {who}
        </span>
        <CountNumber value={v} look={tick} className="text-3xl font-black tabular-nums" />
        {phase === "reveal" ? (
          <span className="text-xs font-black text-ink-soft">
            {v === pile.count ? "Spot on" : `${pile.count - v} short · +${(pile.count - v) * 5} s`}
          </span>
        ) : (
          <span className="text-xs text-transparent">.</span>
        )}
        {locked && phase !== "reveal" && <LockedMark look={lock} colour={c} small />}
      </div>
    );
  };
  return (
    <div
      className={`${paint} flex flex-col gap-3 rounded-[28px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_6px_0_var(--edge)]`}
    >
      <style>{STYLE}</style>
      <div className="flex h-9 items-center justify-center">
        {phase === "reveal" && (
          <p className="cc-pop flex items-baseline gap-1.5">
            <span className="text-3xl font-black tabular-nums">{pile.count}</span>
            <span className="font-bold text-ink-soft">cubes</span>
          </p>
        )}
      </div>
      <div className={`${win} relative aspect-[4/3] overflow-hidden rounded-[20px]`}>
        {phase !== "count" ? (
          <div
            key={`${loop}-${phase}`}
            className={`absolute inset-[5%] ${phase === "show" ? "cc-flash-p" : ""}`}
          >
            <CubePile pile={pile} height={3} />
          </div>
        ) : (
          <div className="absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">
            How many cubes?
          </div>
        )}
      </div>
      <div className="flex gap-3">
        {person("You", BLUE, youCount, youIn || phase === "reveal")}
        {person("Alex", PINK, phase === "reveal" ? pile.count - 1 : alexCount, alexIn)}
      </div>
      <style>{`.cc-flash-p { animation: cc-flash 2200ms linear both }`}</style>
    </div>
  );
}

export function CubesLobby() {
  const tagline = useLine("tagline");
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
