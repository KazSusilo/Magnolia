"use client";

// MOCKUP (exp/perfect-pitch-mockups): Perfect Pitch's own page, like Colour Match's and Suit Yourself's: the name and
// line being chosen, Create / Join, and a silent picture on a loop (three to compare).
import { ArrowLeft, AudioWaveform, Ticket } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { panel } from "@/components/ui/styles";
import { ThemeToggle } from "@/features/theme/theme";
import { ChoiceCard } from "@/features/photobooth/PhotoboothLobby";
import { useMockup } from "@/features/mockup/mockup";

const YOU = "#2f62d6";
const ALEX = "#e8579c";

function useLoop(seconds: number): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setT(seconds * 0.8);
    let f = 0;
    const start = performance.now();
    const loop = () => {
      setT(((performance.now() - start) / 1000) % seconds);
      f = requestAnimationFrame(loop);
    };
    f = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(f);
  }, [seconds]);
  return t;
}
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

function wavePath(cycles: number, phase: number, amp: number, w = 400, h = 120) {
  const pts: string[] = [];
  for (let x = 0; x <= w; x += 4) {
    const edge = Math.sin((Math.PI * x) / w);
    const y = h / 2 + Math.sin((x / w) * cycles * 2 * Math.PI + phase) * amp * edge;
    pts.push(`${x === 0 ? "M" : "L"}${x},${y.toFixed(1)}`);
  }
  return pts.join(" ");
}

/**
 * A: a round (the owner, round 2): 3-2-1, the note plays (its countdown), then you both slide (your waves, the
 * yellow time-to-answer bar draining), then the reveal: the note's own wave, its star between your guesses, +1.
 */
function RoundPicture() {
  const t = useLoop(12);
  const phase = t < 2.4 ? "ready" : t < 5.4 ? "listen" : t < 9 ? "match" : "reveal";
  const target = 0.62;
  const you = 0.22 + (target - 0.22 + 0.04) * ease((t - 5.6) / 2.8);
  const alex = 0.86 - (0.86 - target + 0.13) * ease((t - 5.9) / 2.6);
  const count = phase === "ready" ? 3 - Math.floor(t / 0.8) : phase === "listen" ? 3 - Math.floor((t - 2.4) / 1) : 0;
  const card = "grid place-items-center rounded-[18px] bg-secondary";
  const wave = (pos: number, col: string, h: string, amp = 36) => (
    <div className={`${card} ${h}`}>
      <svg viewBox="0 0 400 120" className="w-[88%]">
        <path d={wavePath(2 + pos * 9, -t * 8, amp)} fill="none" stroke={col} strokeWidth="6" strokeLinecap="round" />
      </svg>
    </div>
  );
  return (
    <div className={`${panel} flex flex-col gap-4 p-6`}>
      {phase === "ready" && (
        <div className={`${card} aspect-[2/1]`}>
          <span key={count} className="cs-pop text-7xl font-black tabular-nums">
            {count}
          </span>
        </div>
      )}
      {phase === "listen" && (
        <div className="relative">
          {wave(0.45, "var(--foreground)", "aspect-[2/1]", 44)}
          <span className="absolute right-4 bottom-3 text-2xl font-black tabular-nums">{count}</span>
        </div>
      )}
      {phase === "match" && (
        <div className="grid aspect-[2/1] grid-rows-2 gap-2">
          {wave(you, YOU, "")}
          {wave(alex, ALEX, "")}
        </div>
      )}
      {phase === "reveal" && wave(target, "var(--foreground)", "aspect-[2/1]", 44)}
      <div className="relative h-9 rounded-full" style={{ background: "linear-gradient(to right, #c9d8fb, #ffd43b 50%, #ffc0dc)" }}>
        {(phase === "match" || phase === "reveal") && (
          <>
            <span className="absolute top-1/2 size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white shadow" style={{ left: `${you * 100}%`, background: YOU }} />
            <span className="absolute top-1/2 size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white shadow" style={{ left: `${alex * 100}%`, background: ALEX }} />
          </>
        )}
        {phase === "reveal" && (
          <span className="cs-pop absolute -top-7 flex -translate-x-1/2 flex-col items-center" style={{ left: `${target * 100}%` }}>
            <span className="rounded-full bg-foreground px-2 py-0.5 text-[10px] font-black whitespace-nowrap text-background">The note</span>
            <span className="h-9 w-1 rounded-full bg-foreground" />
          </span>
        )}
      </div>
      {/* The time to answer: the yellow bar draining, as in Colour Match's picture. */}
      <div className="flex h-8 items-center justify-center">
        {phase === "match" && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div className="h-full origin-left bg-primary" style={{ transform: `scaleX(${1 - (t - 5.4) / 3.6})` }} />
          </div>
        )}
        {phase === "reveal" && (
          <span className="cs-pop rounded-full px-4 py-1 text-sm font-black" style={{ background: "color-mix(in oklch, #2f62d6 18%, var(--card))", color: YOU }}>
            +1
          </span>
        )}
      </div>
    </div>
  );
}

/** B: two waves, yours and your partner's, tightening until they match the note's. */
function WavesPicture() {
  const t = useLoop(7);
  const target = 6;
  const you = 2.5 + (target - 2.5) * ease((t - 0.6) / 3.8);
  const alex = 10 - (10 - target - 0.8) * ease((t - 0.9) / 3.5);
  const matched = t > 4.6;
  return (
    <div className={`${panel} flex flex-col gap-2 p-6`}>
      {(
        [
          [target, "var(--foreground)", 1],
          [you, YOU, matched ? 1 : 0.85],
          [alex, ALEX, 0.85],
        ] as const
      ).map(([c, col, o], i) => (
        <div key={i} className="grid h-24 place-items-center rounded-[18px] bg-secondary" style={{ opacity: o }}>
          <svg viewBox="0 0 400 120" className="w-[88%]">
            <path d={wavePath(c, -t * 6, 36)} fill="none" stroke={col} strokeWidth="6" strokeLinecap="round" />
          </svg>
        </div>
      ))}
    </div>
  );
}

/** C: a dial: the note marked on its rim; two needles turning to find it. */
function DialPicture() {
  const t = useLoop(8);
  const target = 40;
  const you = -110 + (target + 6 + 110) * ease((t - 0.8) / 3.2);
  const alex = 120 - (120 - target + 28) * ease((t - 1.1) / 3);
  const needle = (deg: number, col: string) => (
    <line x1="100" y1="100" x2={100 + 70 * Math.sin((deg * Math.PI) / 180)} y2={100 - 70 * Math.cos((deg * Math.PI) / 180)} stroke={col} strokeWidth="7" strokeLinecap="round" />
  );
  return (
    <div className={`${panel} grid place-items-center p-6`}>
      <svg viewBox="0 0 200 200" className="w-[80%]">
        <circle cx="100" cy="100" r="84" fill="var(--secondary)" />
        {Array.from({ length: 25 }, (_, i) => {
          const d = -120 + i * 10;
          return (
            <line key={i} x1={100 + 78 * Math.sin((d * Math.PI) / 180)} y1={100 - 78 * Math.cos((d * Math.PI) / 180)} x2={100 + 70 * Math.sin((d * Math.PI) / 180)} y2={100 - 70 * Math.cos((d * Math.PI) / 180)} stroke="var(--border)" strokeWidth="3" />
          );
        })}
        <text x={100 + 92 * Math.sin((target * Math.PI) / 180)} y={106 - 92 * Math.cos((target * Math.PI) / 180)} textAnchor="middle" fontSize="18" fill="var(--foreground)">
          ★
        </text>
        {needle(alex, ALEX)}
        {needle(you, YOU)}
        <circle cx="100" cy="100" r="10" fill="var(--foreground)" />
      </svg>
    </div>
  );
}

export function PerfectPitchLobby() {
  const name = useMockup("name");
  const tagline = useMockup("tagline");
  const picture = useMockup("picture");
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
              icon={<AudioWaveform className="size-6" />}
              title="Create"
              description="Get a code and share with your partner"
              onClick={() => (location.href = "/mockup/perfect-pitch")}
            />
            <ChoiceCard
              accent="pink"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Enter your code and be with your person"
              onClick={() => (location.href = "/mockup/perfect-pitch")}
            />
          </div>
        </div>
        <div aria-hidden>
          {picture === "waves" ? <WavesPicture /> : picture === "dial" ? <DialPicture /> : <RoundPicture />}
        </div>
      </div>
    </div>
  );
}
