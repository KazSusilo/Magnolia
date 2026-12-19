"use client";

// #66 P18: Dialed In's page picture, carried over from the mockup (exp/perfect-pitch-mockups, PerfectPitchLobby.tsx,
// SteadyPicture "steady": the owner's A2, round 9-11). One fixed-size frame for the whole round: the wave's box, a
// line, the dial, a strip at the bottom, each the same size throughout; only what's inside fades out and in (0.3 s)
// as the round moves on. Two rounds in 28 s, you closer in the first, your partner in the second. Silent.
import { COLOURS, dialToHz, pitchScore } from "@magnolia/shared";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { panel } from "@/components/ui/styles";
import { DialFace } from "./PitchDial";
import { SoundPicture, type WaveStyle } from "./SoundPicture";

// (The cameras' Blue and Pink, as in the mockup.)
const YOU = COLOURS.find((c) => c.id === "blue")!.colour;
const PARTNER = COLOURS.find((c) => c.id === "pink")!.colour;
/** The loop: two rounds of 14 s (the note to 3 s, your dial to 7.5 s, the reveal to 14 s). */
const LOOP_S = 28;
const ROUND_S = 14;
const LISTEN_ENDS = 3;
const MATCH_ENDS = 7.5;
/** With less motion: round 2's reveal, still, the scores counted and the +1 shown. */
const STILL_AT = ROUND_S + 11;

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const hzAt = (p: number) => Math.round(dialToHz(p));
const LABELS: Array<[number, string]> = Array.from({ length: 7 }, (_, k) => [
  k / 6,
  String(Math.round((150 * Math.pow(8, k / 6)) / 10) * 10),
]);

/**
 * Where the loop is, in seconds: it runs while on screen (off screen it stops drawing, and carries on from where it
 * was); with less motion, the still reveal.
 */
function useLoop(el: React.RefObject<HTMLElement | null>): { t: number; moving: boolean } {
  const [t, setT] = useState(0);
  const [still, setStill] = useState(false);
  const [shown, setShown] = useState(true);
  const done = useRef(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStill(true);
      return;
    }
    if (typeof IntersectionObserver === "undefined" || !el.current) return;
    const watch = new IntersectionObserver((entries) =>
      setShown(entries.some((x) => x.isIntersecting)),
    );
    watch.observe(el.current);
    return () => watch.disconnect();
  }, [el]);
  useEffect(() => {
    if (still || !shown) return;
    let f = 0;
    const start = performance.now() - done.current * 1000;
    const loop = () => {
      done.current = (performance.now() - start) / 1000;
      setT(done.current % LOOP_S);
      f = requestAnimationFrame(loop);
    };
    f = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(f);
  }, [still, shown]);
  return still ? { t: STILL_AT, moving: false } : { t, moving: shown };
}

/** A round, played through on a loop (no names: "You" and "Partner"; the colours are the cameras'). */
export function DialedInPicture() {
  const el = useRef<HTMLDivElement>(null);
  const { t: full, moving } = useLoop(el);
  const second = full >= ROUND_S;
  const t = full % ROUND_S;
  const phase = t < LISTEN_ENDS ? "listen" : t < MATCH_ENDS ? "match" : "reveal";
  const target = second ? 0.34 : 0.62;
  const youEnd = second ? 0.56 : 0.67;
  // (The dial waits where the last round left it, on its note, and you turn it from there: round 11.)
  const rest = second ? 0.62 : 0.34;
  const you = rest + (youEnd - rest) * ease((t - 3.2) / 3.4);
  const partner = second ? 0.37 : 0.4;
  // (Scored as the game scores: the whole Hz shown, #65.)
  const scores = {
    you: pitchScore(hzAt(target), hzAt(youEnd)),
    partner: pitchScore(hzAt(target), hzAt(partner)),
  };
  const counted = ease((t - 8) / 0.7);
  const plusOne = t > 8.8;
  const youWon = scores.you >= scores.partner;

  // (Fades: out over the 0.3 s before each change, in over the 0.3 s after.)
  const edge = Math.min(Math.abs(t - LISTEN_ENDS), Math.abs(t - MATCH_ENDS), t, ROUND_S - t);
  // (As Suit Yourself's cs-fade: each part rises a little as it fades in.)
  const k = Math.min(1, edge / 0.4);
  const fade: CSSProperties = {
    opacity: k,
    transform: `translateY(${((1 - k) * 6).toFixed(1)}px)`,
  };
  // (Off screen or with less motion, the waves stand still too: `moving`.)
  const box =
    "relative aspect-[3/1] w-full overflow-hidden rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]";
  const wave = (pos: number, colour: string, blur = false, style: WaveStyle = "strings") => (
    <div className={`absolute inset-0 ${blur ? "[&_svg]:blur-[8px]" : ""}`}>
      <SoundPicture
        style={style}
        pos={pos}
        playing={moving}
        held
        colour={colour}
        label=""
        className="size-full !rounded-none !shadow-none"
      />
    </div>
  );
  const num = (sc: number, colour: string, won: boolean) => (
    <span
      className="flex items-center gap-1 text-lg font-black tabular-nums"
      style={{ color: colour }}
    >
      {(sc * counted).toFixed(1)}
      {won && plusOne && (
        <span className="cm-pop rounded-full bg-primary px-1.5 text-[11px] leading-5 text-primary-foreground">
          +1
        </span>
      )}
    </span>
  );
  const guess = (
    who: string,
    label: string,
    pos: number,
    colour: string,
    sc: number,
    won: boolean,
  ) => (
    <div
      data-testid="picture-guess"
      data-who={who}
      className="flex h-full items-center gap-2 rounded-[14px] px-2.5"
      style={{ background: `color-mix(in oklch, ${colour} 12%, var(--card))` }}
    >
      <div className="h-7 w-14 shrink-0">
        <SoundPicture
          bare
          style="strings"
          pos={pos}
          playing={moving}
          held
          colour={colour}
          label=""
        />
      </div>
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="text-[10px] font-bold" style={{ color: colour }}>
          {label}
        </span>
        <span className="font-mono text-xs font-black">{hzAt(pos)} Hz</span>
      </span>
      {num(sc, colour, won)}
    </div>
  );
  return (
    <div
      ref={el}
      aria-hidden
      data-testid="dialed-picture"
      data-phase={phase}
      data-round={second ? "2" : "1"}
      className={`${panel} flex flex-col gap-3 p-6`}
    >
      <div
        className={box}
        style={{ background: "color-mix(in oklch, var(--primary) 8%, var(--card))" }}
      >
        <div className="absolute inset-0" style={fade}>
          {phase === "listen" && wave(0.45, "var(--primary)", true, "bars")}
          {phase === "match" && wave(you, YOU)}
          {phase === "reveal" && wave(target, "var(--primary)")}
        </div>
      </div>
      {/* A line, always the same height: the 3-2-1, the Hz you're on, or the note's. */}
      <div data-testid="picture-line" className="flex h-9 items-center justify-center" style={fade}>
        {phase === "listen" && (
          <span className="text-2xl font-black tabular-nums">{3 - Math.floor(t)}</span>
        )}
        {phase === "match" && <span className="font-mono text-xl font-black">{hzAt(you)} Hz</span>}
        {phase === "reveal" && (
          <span className="rounded-full bg-primary px-3 py-0.5 font-mono text-xl font-black text-primary-foreground">
            {hzAt(target)} Hz
          </span>
        )}
      </div>
      {/* The dial: greyed while the note plays and at the reveal (where everyone landed stands out), live as you tune. */}
      <div className="mx-auto w-[52%]">
        <DialFace
          dim={phase !== "match"}
          // (Turned every frame as you tune: no glide, or it lags behind your arrow; it glides to the note.)
          glide={phase !== "match"}
          pos={phase === "match" ? you : phase === "reveal" ? target : rest}
          labels={LABELS}
          marks={
            phase === "match"
              ? [{ pos: you, colour: YOU }]
              : phase === "reveal"
                ? [
                    { pos: partner, colour: PARTNER },
                    { pos: youEnd, colour: YOU },
                    { pos: target, colour: "var(--primary)", note: true },
                  ]
                : []
          }
        />
      </div>
      {/* The strip: the time to answer while you tune; both guesses at the reveal. */}
      <div className="flex h-14 items-center" style={fade}>
        {phase === "match" && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full origin-left bg-primary"
              style={{ transform: `scaleX(${1 - (t - LISTEN_ENDS) / (MATCH_ENDS - LISTEN_ENDS)})` }}
            />
          </div>
        )}
        {phase === "reveal" && (
          <div className="grid h-full w-full grid-cols-2 gap-2">
            {guess("you", "You", youEnd, YOU, scores.you, youWon)}
            {guess("partner", "Partner", partner, PARTNER, scores.partner, !youWon)}
          </div>
        )}
      </div>
    </div>
  );
}
