"use client";

// MOCKUP (exp/perfect-pitch-mockups): what's on screen while a tone plays (the owner: "I want the users to feel
// immersed"). Round 3: the flowing wave kept, and four richer looks (the owner: "the wave looks too simple, it
// doesn't really look cool"): a ribbon of many fine lines twisting, a glowing neon line, strings, and a filled wave.
// `pos` is the pitch on the slider (0 low, 1 high): higher sounds draw tighter and faster.
import { useEffect, useId, useState } from "react";

export type WaveStyle = "flow" | "ribbon" | "glow" | "strings" | "filled";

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

const W = 400;
const H = 160;
/** The wave's points: `cycles` across, fading flat at both ends so it sits inside its card. */
function points(cycles: number, phase: number, amp: number, step = 4): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let x = 0; x <= W; x += step) {
    const edge = Math.sin((Math.PI * x) / W);
    out.push([x, H / 2 + Math.sin((x / W) * cycles * 2 * Math.PI + phase) * amp * edge]);
  }
  return out;
}
const path = (pts: Array<[number, number]>) =>
  pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y.toFixed(1)}`).join(" ");

export function SoundPicture({
  style,
  pos,
  playing,
  held = false,
  colour,
  label,
  className = "",
}: {
  style: WaveStyle;
  pos: number;
  playing: boolean;
  /** Not playing, but showing its shape at full size (locked in, or at the reveal). */
  held?: boolean;
  /** The wave's colour (the person's, or the ink for the note itself). */
  colour: string;
  label: string;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const moving = playing && !lessMotion();
  const live = useTime(moving);
  const t = moving ? live : 0.6;
  const cycles = 2 + pos * 9;
  const speed = 6 + pos * 14;
  const amp = playing || held ? 52 : 5;
  const second = `color-mix(in oklch, ${colour} 55%, #8b5cf6)`;
  return (
    <div
      role="img"
      aria-label={label}
      className={`relative grid place-items-center overflow-hidden rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] ${className}`}
      style={{ background: `color-mix(in oklch, ${colour} 9%, var(--card))` }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="w-[92%] overflow-visible">
        <defs>
          <filter id={`g${id}`} x="-20%" y="-60%" width="140%" height="220%">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <linearGradient id={`l${id}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={colour} />
            <stop offset="0.5" stopColor={second} />
            <stop offset="1" stopColor={colour} />
          </linearGradient>
          <linearGradient id={`f${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={colour} stopOpacity="0.55" />
            <stop offset="0.5" stopColor={second} stopOpacity="0.15" />
            <stop offset="1" stopColor={colour} stopOpacity="0.55" />
          </linearGradient>
        </defs>
        {style === "flow" && (
          <>
            <path d={path(points(cycles, -t * (speed * 0.7), amp * 0.55))} fill="none" stroke={colour} strokeOpacity={0.35} strokeWidth="4" strokeLinecap="round" />
            <path d={path(points(cycles, -t * speed, amp))} fill="none" stroke={colour} strokeWidth="6" strokeLinecap="round" />
          </>
        )}
        {style === "ribbon" && (
          // Many fine lines, each the wave at a different turn of a twisting ribbon.
          <g filter={`url(#g${id})`}>
            {Array.from({ length: 18 }, (_, k) => {
              const turn = Math.cos(t * 1.6 + (k / 18) * Math.PI);
              return (
                <path
                  key={k}
                  d={path(points(cycles, -t * speed + k * 0.05, amp * turn))}
                  fill="none"
                  stroke={`url(#l${id})`}
                  strokeOpacity={0.25 + 0.75 * Math.abs(turn)}
                  strokeWidth="1.3"
                />
              );
            })}
          </g>
        )}
        {style === "glow" && (
          <g>
            <path d={path(points(cycles, -t * speed, amp))} fill="none" stroke={colour} strokeWidth="10" strokeLinecap="round" filter={`url(#g${id})`} opacity={0.7} />
            <path d={path(points(cycles, -t * speed, amp))} fill="none" stroke={`url(#l${id})`} strokeWidth="5" strokeLinecap="round" />
            <path d={path(points(cycles, -t * speed, amp))} fill="none" stroke="white" strokeOpacity={0.85} strokeWidth="1.6" strokeLinecap="round" />
          </g>
        )}
        {style === "strings" && (
          <g filter={`url(#g${id})`}>
            {[1, 0.78, 0.56, 0.36, 0.18].map((k, i) => (
              <path
                key={i}
                d={path(points(cycles, -t * speed + i * 0.35, amp * k))}
                fill="none"
                stroke={`url(#l${id})`}
                strokeOpacity={1 - i * 0.16}
                strokeWidth={4 - i * 0.6}
                strokeLinecap="round"
              />
            ))}
          </g>
        )}
        {style === "filled" &&
          (() => {
            const top = points(cycles, -t * speed, amp);
            const bottom = top.map(([x, y]) => [x, H - y] as [number, number]);
            const area = `${path(top)} ${bottom
              .slice()
              .reverse()
              .map(([x, y]) => `L${x},${y.toFixed(1)}`)
              .join(" ")} Z`;
            return (
              <g>
                <path d={area} fill={`url(#f${id})`} />
                <path d={path(top)} fill="none" stroke={`url(#l${id})`} strokeWidth="3.5" strokeLinecap="round" />
                <path d={path(bottom)} fill="none" stroke={`url(#l${id})`} strokeWidth="3.5" strokeLinecap="round" />
              </g>
            );
          })()}
      </svg>
    </div>
  );
}
