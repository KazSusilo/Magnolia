"use client";

// MOCKUP (exp/perfect-pitch-mockups): what's on screen while a tone plays. Round 4 (the owner: "I like the Strings
// wave look… get rid of the other options and show more along this idea"): strings, and four more like it. `pos` is
// the pitch (0 low, 1 high): higher sounds draw tighter and faster.
import { useEffect, useId, useState } from "react";

export type WaveStyle = "strings" | "bars" | "three" | "harp" | "plucked" | "echo";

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
/** The wave's points: `cycles` across, fading flat at both ends (where a string is held). */
function points(cycles: number, phase: number, amp: number, mid = H / 2): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let x = 0; x <= W; x += 4) {
    const edge = Math.sin((Math.PI * x) / W);
    out.push([x, mid + Math.sin((x / W) * cycles * 2 * Math.PI + phase) * amp * edge]);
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
  bare = false,
}: {
  style: WaveStyle;
  pos: number;
  playing: boolean;
  /** Not playing, but showing its shape at full size (locked in, or at the reveal). */
  held?: boolean;
  colour: string;
  label: string;
  className?: string;
  /** Just the strings (no card behind): for the small recaps. */
  bare?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const moving = playing && !lessMotion();
  const live = useTime(moving);
  const t = moving ? live : 0.6;
  const cycles = 2 + pos * 9;
  const speed = 6 + pos * 14;
  const amp = playing || held ? 52 : 5;
  // (The note's gold stays gold: a lighter gold, not violet, which made it orange.)
  // (The note's yellow stays the buttons' yellow all along: round 6.)
  const second = colour.includes("primary")
    ? "var(--primary)"
    : `color-mix(in oklch, ${colour} 55%, #8b5cf6)`;
  const stroke = `url(#l${id})`;
  let body: React.ReactNode = null;
  if (style === "strings")
    body = [1, 0.78, 0.56, 0.36, 0.18].map((k, i) => (
      <path key={i} d={path(points(cycles, -t * speed + i * 0.35, amp * k))} fill="none" stroke={stroke} strokeOpacity={1 - i * 0.16} strokeWidth={4 - i * 0.6} strokeLinecap="round" />
    ));
  else if (style === "bars") {
    // Bars (round 7): their heights follow the wave across, so a higher note packs more peaks and bounces faster.
    const n = 26;
    body = Array.from({ length: n }, (_, i) => {
      const x = (i + 0.5) / n;
      const edge = Math.sin(Math.PI * x);
      const wave = Math.abs(Math.sin(x * cycles * Math.PI + (playing ? -t * speed * 0.5 : 0.6)));
      // (Rounded, so the server and the browser draw the same.)
      const h = Math.round((8 + (amp / 52) * 130 * wave * edge) * 10) / 10;
      return <rect key={i} x={i * (W / n) + 3} y={Math.round((H / 2 - h / 2) * 10) / 10} width={W / n - 6} height={h} rx={(W / n - 6) / 2} fill={stroke} />;
    });
  } else if (style === "three")
    // Three strings, clean: the note and two softer echoes of it.
    body = [1, 0.6, 0.3].map((k, i) => (
      <path key={i} d={path(points(cycles, -t * speed + i * 0.5, amp * k))} fill="none" stroke={stroke} strokeOpacity={1 - i * 0.3} strokeWidth={4.5 - i * 1.2} strokeLinecap="round" />
    ));
  else if (style === "harp")
    // Six strings side by side, each vibrating a little: a harp.
    body = Array.from({ length: 6 }, (_, i) => {
      const mid = 22 + i * 23;
      return (
        <path key={i} d={path(points(cycles, -t * speed + i * 0.9, (amp / 52) * 11, mid))} fill="none" stroke={stroke} strokeOpacity={0.55 + 0.45 * Math.sin(((i + 0.5) / 6) * Math.PI)} strokeWidth="2.6" strokeLinecap="round" />
      );
    });
  else if (style === "plucked") {
    // Plucked: each pluck rings out and fades, then the next (a guitar string, again and again).
    const ring = playing ? 0.35 + 0.65 * Math.exp(-((t * 1.4) % 1.6) * 2.2) : 1;
    body = [1, 0.7, 0.4].map((k, i) => (
      <path key={i} d={path(points(cycles, -t * speed + i * 0.3, amp * k * ring))} fill="none" stroke={stroke} strokeOpacity={1 - i * 0.25} strokeWidth={4 - i} strokeLinecap="round" />
    ));
  } else if (style === "echo")
    // Echoes: the string, and fainter copies trailing a moment behind it.
    body = [0, 1, 2, 3, 4].map((i) => (
      <path key={i} d={path(points(cycles, -(t - i * 0.06) * speed, amp * (1 - i * 0.08)))} fill="none" stroke={stroke} strokeOpacity={1 - i * 0.2} strokeWidth={i === 0 ? 4 : 2} strokeLinecap="round" />
    ));
  const svg = (
    <svg viewBox={`0 0 ${W} ${H}`} className={bare ? "size-full" : "max-h-[86%] w-[92%]"} preserveAspectRatio={bare ? "none" : undefined}>
      <defs>
        <filter id={`g${id}`} x="-20%" y="-60%" width="140%" height="220%">
          <feGaussianBlur stdDeviation="4" result="b" />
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
      </defs>
      <g filter={bare ? undefined : `url(#g${id})`}>{body}</g>
    </svg>
  );
  if (bare) return svg;
  return (
    <div
      role="img"
      aria-label={label}
      className={`relative grid place-items-center overflow-hidden rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] ${className}`}
      style={{ background: `color-mix(in oklch, ${colour} 9%, var(--card))` }}
    >
      {svg}
    </div>
  );
}
