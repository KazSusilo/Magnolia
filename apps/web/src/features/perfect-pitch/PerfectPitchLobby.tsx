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
import { DialFace, type DialLook } from "./PitchDial";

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
 * A round, played through (the owner, round 4): the note plays (gold, its countdown); you turn your dial to your
 * guess (the yellow answer bar draining); then the reveal: the note's needle, where your partner landed, the point.
 */
function PlaythroughPicture() {
  const dialLook: DialLook = "knob";
  const t = useLoop(12);
  const phase = t < 3 ? "listen" : t < 7.5 ? "match" : "reveal";
  const target = 0.62;
  const you = 0.24 + (target + 0.05 - 0.24) * ease((t - 3.2) / 3.4);
  const alex = 0.4;
  const card = "relative grid place-items-center rounded-[18px] bg-secondary";
  const needles =
    phase === "reveal"
      ? [
          { pos: alex, colour: ALEX },
          { pos: you, colour: YOU },
          { pos: target, colour: "var(--primary)", note: true },
        ]
      : [{ pos: you, colour: YOU }];
  return (
    <div className={`${panel} flex flex-col gap-4 p-6`}>
      {/* (The note blurred while it plays, as in the game: round 6.) */}
      <div className={`${card} aspect-[3/1] ${phase === "listen" ? "[&_svg]:blur-[8px]" : ""}`}>
        <svg viewBox="0 0 400 120" className="w-[88%]">
          {[1, 0.7, 0.45, 0.25].map((k, i) => (
            <path
              key={i}
              d={wavePath(phase === "listen" ? 2 + (0.5 + 0.45 * Math.sin(t * 3.7)) * 9 : 2 + (phase === "reveal" ? target : you) * 9, -t * 8 + i * 0.35, 40 * k)}
              fill="none"
              stroke={phase === "match" ? YOU : "var(--primary)"}
              strokeOpacity={1 - i * 0.2}
              strokeWidth={4 - i * 0.7}
              strokeLinecap="round"
            />
          ))}
        </svg>
        {phase === "listen" && <span className="absolute right-4 bottom-2 text-2xl font-black tabular-nums">{3 - Math.floor(t)}</span>}
      </div>
      <div className="mx-auto w-[62%]">
        {phase === "listen" ? (
          <div className="grid aspect-square place-items-center">
            <span className="pp-breathe text-7xl font-black" style={{ color: "var(--primary)" }}>
              ?
            </span>
          </div>
        ) : (
          <DialFace
            look={dialLook}
            pos={phase === "reveal" ? target : you}
            marks={needles}
            labels={Array.from({ length: 7 }, (_, k) => [k / 6, String(Math.round((150 * Math.pow(8, k / 6)) / 10) * 10)] as [number, string])}
          />
        )}
      </div>
      <div className="flex h-8 items-center justify-center">
        {phase === "match" && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div className="h-full origin-left bg-primary" style={{ transform: `scaleX(${1 - (t - 3) / 4.5})` }} />
          </div>
        )}
        {phase === "reveal" && (
          <span className="cs-pop rounded-full px-4 py-1 text-sm font-black" style={{ background: "color-mix(in oklch, #2f62d6 18%, var(--card))", color: YOU }}>
            You +1
          </span>
        )}
      </div>
    </div>
  );
}

export function PerfectPitchLobby() {
  const name = useMockup("name");
  // Locked in (round 5).
  const tagline = "Catch the tone, dial it in, closest ear takes the win";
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
          <PlaythroughPicture />
        </div>
      </div>
    </div>
  );
}
