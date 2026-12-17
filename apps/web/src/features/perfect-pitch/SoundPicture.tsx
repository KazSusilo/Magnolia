"use client";

// MOCKUP (exp/perfect-pitch-mockups): what's on screen while a tone plays (the owner: "I want the users to feel
// immersed"). Five ways, picked in the panel. `pos` is the pitch on the slider (0 low, 1 high): higher sounds draw
// tighter or faster; no numbers (nothing to memorise).
import { useEffect, useRef, useState } from "react";

export type WaveStyle = "still" | "flow" | "bars" | "rings" | "scope";

const lessMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A clock in seconds while `on` (and motion is allowed); frozen otherwise. */
function useTime(on: boolean): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!on || lessMotion()) return;
    let f = 0;
    const start = performance.now();
    const loop = () => {
      setT((performance.now() - start) / 1000);
      f = requestAnimationFrame(loop);
    };
    f = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(f);
  }, [on]);
  return t;
}

function sinePath(cycles: number, phase: number, amp: number, w = 400, h = 160) {
  const pts: string[] = [];
  for (let x = 0; x <= w; x += 4) {
    // (Fading to flat at both ends, so the wave sits inside its card.)
    const edge = Math.sin((Math.PI * x) / w);
    const y = h / 2 + Math.sin((x / w) * cycles * 2 * Math.PI + phase) * amp * edge;
    pts.push(`${x === 0 ? "M" : "L"}${x},${y.toFixed(1)}`);
  }
  return pts.join(" ");
}

export function SoundPicture({
  style,
  pos,
  playing,
  colour,
  analyser,
  label,
  className = "",
}: {
  style: WaveStyle;
  pos: number;
  playing: boolean;
  /** The wave's colour (the person's, or the ink for the note itself). */
  colour: string;
  analyser?: AnalyserNode | null;
  label: string;
  className?: string;
}) {
  const t = useTime(playing && style !== "still");
  const cycles = 2 + pos * 9;
  const amp = playing ? 52 : 6;
  return (
    <div
      role="img"
      aria-label={label}
      className={`relative grid place-items-center overflow-hidden rounded-[22px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] ${className}`}
      style={{ background: `color-mix(in oklch, ${colour} 10%, var(--card))` }}
    >
      {style === "still" && (
        <svg viewBox="0 0 400 160" className="w-[88%]">
          <path d={sinePath(cycles, 0, 52)} fill="none" stroke={colour} strokeWidth="6" strokeLinecap="round" />
        </svg>
      )}
      {style === "flow" && (
        <svg viewBox="0 0 400 160" className="w-[88%]">
          <path
            d={sinePath(cycles, -t * (4 + pos * 10), amp * 0.55)}
            fill="none"
            stroke={colour}
            strokeOpacity={0.35}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d={sinePath(cycles, -t * (6 + pos * 14), amp)}
            fill="none"
            stroke={colour}
            strokeWidth="6"
            strokeLinecap="round"
          />
        </svg>
      )}
      {style === "bars" && (
        <div className="flex h-[60%] w-[80%] items-center justify-between">
          {Array.from({ length: 21 }, (_, i) => {
            const k = Math.abs(i - 10) / 10;
            const h = playing
              ? 18 + 70 * (0.5 + 0.5 * Math.sin(t * (5 + pos * 12) + i * (0.6 + pos))) * (1 - k * 0.6)
              : 8;
            return (
              <span
                key={i}
                className="w-[3.2%] rounded-full"
                style={{ height: `${h}%`, background: colour, transition: "height 60ms linear" }}
              />
            );
          })}
        </div>
      )}
      {style === "rings" && (
        <div className="relative aspect-square h-[78%]">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`absolute inset-0 rounded-full border-[5px] ${playing && !lessMotion() ? "pp-ring" : ""}`}
              style={{
                borderColor: colour,
                animationDuration: `${2.2 - pos * 1.4}s`,
                animationDelay: `${(i * (2.2 - pos * 1.4)) / 3}s`,
                opacity: playing ? undefined : 0.25,
                transform: playing ? undefined : `scale(${0.4 + i * 0.25})`,
              }}
            />
          ))}
          <span className="absolute inset-[38%] rounded-full" style={{ background: colour }} />
        </div>
      )}
      {style === "scope" && <Scope analyser={analyser ?? null} playing={playing} colour={colour} />}
    </div>
  );
}

/** The tone's real waveform, drawn as it plays (an oscilloscope). */
function Scope({ analyser, playing, colour }: { analyser: AnalyserNode | null; playing: boolean; colour: string }) {
  const el = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = el.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    const data = new Float32Array(2048);
    let f = 0;
    const draw = () => {
      const w = (c.width = c.clientWidth * 2);
      const h = (c.height = c.clientHeight * 2);
      g.clearRect(0, 0, w, h);
      g.lineWidth = 8;
      g.lineCap = "round";
      g.strokeStyle = getComputedStyle(c).color;
      g.beginPath();
      if (analyser && playing) analyser.getFloatTimeDomainData(data);
      else data.fill(0);
      // (Starts where the wave crosses upwards, so it stands still instead of jittering.)
      let s = 0;
      for (let i = 1; i < 1024; i++)
        if (data[i - 1]! < 0 && data[i]! >= 0) {
          s = i;
          break;
        }
      const n = 700;
      for (let i = 0; i < n; i++) {
        const x = (i / n) * w;
        const y = h / 2 - (data[s + i] ?? 0) * h * 1.6;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      f = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(f);
  }, [analyser, playing]);
  return <canvas ref={el} className="h-[70%] w-[88%]" style={{ color: colour }} />;
}
