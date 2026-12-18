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
import { SoundPicture, type WaveStyle } from "./SoundPicture";
import { score, toHz } from "./tone";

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
 * A round, played through (round 7, the owner: the reveal as the game's): the note plays, blurred (the other look
 * behind the blur, sweeping, never the note); you turn your dial (your wave, the yellow answer bar draining); then the
 * reveal: the note's wave, yours and your partner's, each with its Hz, the scores counting up, the +1 to the closer.
 */
function PlaythroughPicture() {
  const main: WaveStyle = "strings";
  const behind: WaveStyle = "bars";
  const style = useMockup("pageReveal");
  const dialLook: DialLook = "knob";
  const t = useLoop(14);
  const phase = t < 3 ? "listen" : t < 7.5 ? "match" : "reveal";
  const target = 0.62;
  const youEnd = 0.67;
  const you = 0.24 + (youEnd - 0.24) * ease((t - 3.2) / 3.4);
  const alex = 0.4;
  const hzAt = (p: number) => toHz(p, 150, 1200);
  const scores = { you: score(hzAt(youEnd), hzAt(target)), alex: score(hzAt(alex), hzAt(target)) };
  const counted = ease((t - 8) / 0.7);
  const plusOne = t > 8.8;
  const labels = Array.from({ length: 7 }, (_, k) => [k / 6, String(Math.round((150 * Math.pow(8, k / 6)) / 10) * 10)] as [number, string]);
  const row = (label: string, pos: number, colour: string, sc?: number, won?: boolean) => (
    <div className="cs-pop flex items-center gap-3 rounded-[16px] p-2 pr-3" style={{ background: `color-mix(in oklch, ${colour} 12%, var(--card))` }}>
      <SoundPicture style={main} pos={pos} playing held colour={colour} label="" className="aspect-[5/2] w-28 shrink-0 !rounded-[12px]" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-[11px] font-bold" style={{ color: colour === "var(--primary)" ? undefined : colour }}>
          {label}
        </span>
        <span className="font-mono text-base font-black">{Math.round(hzAt(pos))} Hz</span>
      </div>
      {sc !== undefined && (
        <span className="flex items-center gap-1.5 text-xl font-black tabular-nums" style={{ color: colour }}>
          {(sc * counted).toFixed(1)}
          {won && plusOne && <span className="cm-pop rounded-full bg-primary px-2 text-xs leading-5 text-primary-foreground">+1</span>}
        </span>
      )}
    </div>
  );
  const dial = (
    <DialFace
      dim
      look={dialLook}
      pos={target}
      labels={labels}
      marks={[
        { pos: alex, colour: ALEX },
        { pos: youEnd, colour: YOU },
        { pos: target, colour: "var(--primary)", note: true },
      ]}
    />
  );
  const counter = (sc: number, colour: string, won: boolean, big = false) => (
    <span className={`flex items-center gap-1.5 font-black tabular-nums ${big ? "text-2xl" : "text-xl"}`} style={{ color: colour }}>
      {(sc * counted).toFixed(1)}
      {won && plusOne && <span className="cm-pop rounded-full bg-primary px-2 text-xs leading-5 text-primary-foreground">+1</span>}
    </span>
  );
  // A guess under the dial: its wave, Hz and score (the game's guess card, small).
  const tile = (label: string, pos: number, colour: string, sc: number, won: boolean) => (
    <div className="cs-pop flex flex-col gap-1 rounded-[14px] p-2" style={{ background: `color-mix(in oklch, ${colour} 12%, var(--card))` }}>
      <SoundPicture style={main} pos={pos} playing held colour={colour} label="" className="aspect-[3/1] w-full !rounded-[10px]" />
      <div className="flex items-center justify-between px-1">
        <span className="font-mono text-sm font-black">{Math.round(hzAt(pos))} Hz</span>
        {counter(sc, colour, won)}
      </div>
    </div>
  );
  // Just the name, Hz and score.
  const pill = (label: string, pos: number, colour: string, sc: number, won: boolean) => (
    <div className="cs-pop flex items-center justify-between rounded-[14px] px-3 py-2" style={{ background: `color-mix(in oklch, ${colour} 12%, var(--card))` }}>
      <span className="flex flex-col">
        <span className="text-[11px] font-bold" style={{ color: colour }}>
          {label}
        </span>
        <span className="font-mono text-sm font-black">{Math.round(hzAt(pos))} Hz</span>
      </span>
      {counter(sc, colour, won)}
    </div>
  );
  return (
    <div className={`${panel} flex min-h-[29rem] flex-col gap-4 p-6`}>
      {phase === "reveal" ? (
        // The reveal, as in the game (round 8), three ways to compare (the panel's "Its page's reveal").
        style === "rows" ? (
          <div className="flex flex-1 flex-col justify-center gap-2">
            <div className="mx-auto w-[46%]">{dial}</div>
            {row("The note", target, "var(--primary)")}
            {row("You", youEnd, YOU, scores.you, scores.you >= scores.alex)}
            {row("Your partner", alex, ALEX, scores.alex, scores.alex > scores.you)}
          </div>
        ) : style === "dial" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3">
            <div className="flex flex-col items-center">
              <span className="text-[11px] font-bold text-ink-soft">The note</span>
              <span className="font-mono text-3xl font-black">{Math.round(hzAt(target))} Hz</span>
            </div>
            <div className="w-[62%]">{dial}</div>
            <div className="grid w-full grid-cols-2 gap-2">
              {pill("You", youEnd, YOU, scores.you, scores.you >= scores.alex)}
              {pill("Your partner", alex, ALEX, scores.alex, scores.alex > scores.you)}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3">
            <SoundPicture style={main} pos={target} playing held colour="var(--primary)" label="" className="aspect-[4/1] w-full" />
            <div className="flex flex-col items-center">
              <span className="text-[11px] font-bold text-ink-soft">The note</span>
              <span className="font-mono text-2xl font-black">{Math.round(hzAt(target))} Hz</span>
            </div>
            <div className="w-[46%]">{dial}</div>
            <div className="grid w-full grid-cols-2 gap-2">
              {tile("You", youEnd, YOU, scores.you, scores.you >= scores.alex)}
              {tile("Your partner", alex, ALEX, scores.alex, scores.alex > scores.you)}
            </div>
          </div>
        )
      ) : (
        <>
          <div className={`relative ${phase === "listen" ? "[&_svg]:blur-[8px]" : ""}`}>
            <SoundPicture
              style={phase === "listen" ? behind : main}
              pos={phase === "listen" ? 0.45 : you}
              playing
              colour={phase === "listen" ? "var(--primary)" : YOU}
              label=""
              className="aspect-[3/1] w-full"
            />
            {phase === "listen" && <span className="absolute right-4 bottom-2 text-2xl font-black tabular-nums">{3 - Math.floor(t)}</span>}
          </div>
          <div className="mx-auto w-[58%]">
            {/* (While the note plays the dial waits, greyed, as Colour Match's bars: round 8.) */}
            {phase === "listen" ? (
              <DialFace dim look={dialLook} pos={0.24} marks={[]} labels={labels} />
            ) : (
              <DialFace look={dialLook} pos={you} marks={[{ pos: you, colour: YOU }]} labels={labels} />
            )}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            {phase === "match" && <div className="h-full origin-left bg-primary" style={{ transform: `scaleX(${1 - (t - 3) / 4.5})` }} />}
          </div>
        </>
      )}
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
