"use client";

// MOCKUP (exp/cube-count-mockups), round 4: what the game, its page and the difficulty sheet share: the pile on its
// dotted 5 × 5 floor, the styles, the number you count with (and how it moves), and how "locked in" looks.
import { COLOURS } from "@magnolia/shared";
import { Lock, LockOpen } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { FLOOR, rng, type Pile } from "./piles";

export const BLUE = COLOURS.find((c) => c.id === "blue")!;
export const PINK = COLOURS.find((c) => c.id === "pink")!;
export type Colour = (typeof COLOURS)[number];
const BALL = COLOURS.find((c) => c.id === "orange")!.colour;
const BALL_R = 0.36;
/** How high a ball bounces, in cubes (matches cc-bounce's top). */
const BOUNCE = 1.25;
/** Each cube off costs this much time (the owner, round 4). */
export const PENALTY_S = 5;

const W = Math.cos(Math.PI / 6);
const H = 0.5;
type P2 = [number, number];
const P = (x: number, y: number, z: number): P2 => [(x - y) * W, (x + y) * H - z];
const poly = (pts: P2[]) => pts.map(([a, b]) => `${a.toFixed(3)},${b.toFixed(3)}`).join(" ");

export const STYLE = `
/* The cubes in light mode, to compare (dark mode is always the lilac stone). */
.cc-warm { --cc-top: #f7f6f2; --cc-l: #dedbd3; --cc-r: #bfbbb1; --cc-line: #6f6a60; }
.cc-lilac { --cc-top: #e9e6f6; --cc-l: #c4bfdc; --cc-r: #a29cc0; --cc-line: #4a4370; }
.cc-cool { --cc-top: #f5f6fa; --cc-l: #d9dce6; --cc-r: #b7bbc9; --cc-line: #5b6074; }
.dark .cc-warm, .dark .cc-lilac, .dark .cc-cool { --cc-top: #dcd9ea; --cc-l: #ada8c4; --cc-r: #8b86a6; --cc-line: #2a2545; }
/* The window behind the pile. */
.cc-win-lilac { background: color-mix(in oklch, var(--edge) 32%, var(--card)); }
.cc-win-plain { background: var(--card); }
.cc-win-yellow { background: color-mix(in oklch, var(--primary) 10%, var(--card)); }
.dark .cc-win-lilac { background: color-mix(in oklch, var(--secondary) 55%, var(--card)); }

/* A ball: squashed flat when it lands, stretched as it leaves and as it falls, round at the top. */
@keyframes cc-bounce {
  0%   { transform: translateY(0) scale(1.32, .68); animation-timing-function: cubic-bezier(.3,.6,.5,1); }
  7%   { transform: translateY(-.1px) scale(.86, 1.16); animation-timing-function: cubic-bezier(.25,.6,.45,1); }
  50%  { transform: translateY(-1.25px) scale(1, 1); animation-timing-function: cubic-bezier(.55,0,.75,.45); }
  93%  { transform: translateY(-.1px) scale(.88, 1.14); animation-timing-function: ease-in; }
  100% { transform: translateY(0) scale(1.32, .68); }
}
@keyframes cc-shadow {
  0%, 100% { transform: scale(1.15); opacity: .4; animation-timing-function: ease-out; }
  50% { transform: scale(.5); opacity: .14; animation-timing-function: ease-in; }
}
.cc-ball { transform-box: fill-box; transform-origin: 50% 100%; animation: cc-bounce var(--d) linear var(--delay) infinite both; }
.cc-shade { transform-box: fill-box; transform-origin: 50% 50%; animation: cc-shadow var(--d) linear var(--delay) infinite both; }

@keyframes cc-fly-v { from { transform: translateX(-100%) } to { transform: translateX(var(--cc-to)) } }
@keyframes cc-flash { 0% { opacity: 0 } 8% { opacity: 1 } 92% { opacity: 1 } 100% { opacity: 0 } }
@keyframes cc-pop { 0% { transform: scale(.4); opacity: 0 } 60% { transform: scale(1.18); opacity: 1 } 100% { transform: scale(1) } }
.cc-pop { animation: cc-pop 380ms cubic-bezier(.3,.8,.4,1.2) both; }
@keyframes cc-rise { from { transform: translateY(10px); opacity: 0 } to { transform: none; opacity: 1 } }
.cc-rise { animation: cc-rise 380ms cubic-bezier(.2,.8,.3,1) both; }

/* Locked in, look 1: a glow in your colour that breathes. */
@keyframes cc-glow { 0%, 100% { box-shadow: 0 0 0 4px var(--g), 0 0 18px 4px color-mix(in oklch, var(--g) 55%, transparent) } 50% { box-shadow: 0 0 0 4px var(--g), 0 0 34px 10px color-mix(in oklch, var(--g) 40%, transparent) } }
.cc-glow { animation: cc-glow 1.8s ease-in-out infinite; }
/* Look 2: a stamp that lands. */
@keyframes cc-stamp { 0% { transform: rotate(-12deg) scale(2.4); opacity: 0 } 55% { transform: rotate(-12deg) scale(.92); opacity: 1 } 75% { transform: rotate(-12deg) scale(1.05) } 100% { transform: rotate(-12deg) scale(1) } }
.cc-stamp { animation: cc-stamp 420ms cubic-bezier(.3,.7,.4,1) both; }
@keyframes cc-thud { 0%, 100% { transform: none } 40% { transform: translateY(3px) } 70% { transform: translateY(-1px) } }
.cc-thud { animation: cc-thud 300ms 200ms ease-out both; }
/* Look 3: the padlock clicks shut. */
@keyframes cc-open-go { 0% { opacity: 1; transform: none } 100% { opacity: 0; transform: translateY(-3px) } }
@keyframes cc-shut { 0% { opacity: 0; transform: translateY(-5px) } 60% { opacity: 1; transform: translateY(1.5px) } 100% { opacity: 1; transform: none } }
.cc-open-go { animation: cc-open-go 180ms ease-in both; }
.cc-shut { animation: cc-shut 260ms 160ms cubic-bezier(.3,.8,.4,1.3) both; }

/* Counting, look 1: a +1 floats away. */
@keyframes cc-float { 0% { opacity: 0; transform: translate(-50%, 0) scale(.7) } 20% { opacity: 1; transform: translate(-50%, -10px) scale(1) } 100% { opacity: 0; transform: translate(-50%, -38px) } }
.cc-float { animation: cc-float 650ms ease-out both; }
@keyframes cc-bump { 0% { transform: scale(1) } 35% { transform: scale(1.12) } 100% { transform: scale(1) } }
.cc-bump { animation: cc-bump 180ms ease-out; }
/* Look 2: the scoreboard's flap. */
@keyframes cc-flip { 0% { transform: rotateX(-88deg) } 100% { transform: rotateX(0) } }
.cc-flip { transform-origin: 50% 50%; animation: cc-flip 160ms cubic-bezier(.3,.6,.5,1) both; backface-visibility: hidden; }
/* Look 3: rolls up (or down) like a meter. */
@keyframes cc-roll-up { from { transform: translateY(70%); opacity: 0 } to { transform: none; opacity: 1 } }
@keyframes cc-roll-down { from { transform: translateY(-70%); opacity: 0 } to { transform: none; opacity: 1 } }
.cc-roll-up { animation: cc-roll-up 150ms ease-out both; }
.cc-roll-down { animation: cc-roll-down 150ms ease-out both; }

/* Counting, more like a meter (round 5). */
@keyframes cc-out-up { to { transform: translateY(-80%); opacity: 0 } }
@keyframes cc-out-down { to { transform: translateY(80%); opacity: 0 } }
.cc-out-up { animation: cc-out-up 150ms ease-in both; }
.cc-out-down { animation: cc-out-down 150ms ease-in both; }
@keyframes cc-bounce-up { 0% { transform: translateY(80%); opacity: 0 } 60% { transform: translateY(-14%); opacity: 1 } 100% { transform: none } }
@keyframes cc-bounce-down { 0% { transform: translateY(-80%); opacity: 0 } 60% { transform: translateY(14%); opacity: 1 } 100% { transform: none } }
.cc-bounce-up { animation: cc-bounce-up 220ms cubic-bezier(.3,.7,.4,1) both; }
.cc-bounce-down { animation: cc-bounce-down 220ms cubic-bezier(.3,.7,.4,1) both; }
@keyframes cc-reel-in-up { from { transform: rotateX(-85deg) translateY(45%); opacity: .2 } to { transform: none; opacity: 1 } }
@keyframes cc-reel-in-down { from { transform: rotateX(85deg) translateY(-45%); opacity: .2 } to { transform: none; opacity: 1 } }
@keyframes cc-reel-out-up { to { transform: rotateX(85deg) translateY(-45%); opacity: 0 } }
@keyframes cc-reel-out-down { to { transform: rotateX(-85deg) translateY(45%); opacity: 0 } }
.cc-reel-in-up { animation: cc-reel-in-up 180ms ease-out both; }
.cc-reel-in-down { animation: cc-reel-in-down 180ms ease-out both; }
.cc-reel-out-up { animation: cc-reel-out-up 180ms ease-in both; }
.cc-reel-out-down { animation: cc-reel-out-down 180ms ease-in both; }
/* The round's winner (round 5): their colour glows round their card. */
@keyframes cc-glow-in { from { box-shadow: 0 0 0 0 var(--g) } to { box-shadow: 0 0 0 3px var(--g), 0 0 22px 2px color-mix(in oklch, var(--g) 45%, transparent) } }
.cc-glow-in { animation: cc-glow-in 400ms ease-out both; }
/* Between rounds (round 5): what's going slides up and away; what's coming rises in. */
@keyframes cc-leave { to { transform: translateY(-14px) scale(.98); opacity: 0 } }
.cc-leave { animation: cc-leave 320ms cubic-bezier(.5,0,.75,.3) both; }
@keyframes cc-enter { from { transform: translateY(18px) scale(.98); opacity: 0 } to { transform: none; opacity: 1 } }
.cc-enter { animation: cc-enter 420ms cubic-bezier(.2,.8,.3,1) both; }
@keyframes cc-slide { from { transform: translateX(40px); opacity: 0 } to { transform: none; opacity: 1 } }
.cc-slide { animation: cc-slide 420ms cubic-bezier(.2,.8,.3,1) both; }

@media (prefers-reduced-motion: reduce) {
  .cc-ball, .cc-shade, .cc-glow, .cc-roll-up, .cc-roll-down, .cc-out-up, .cc-out-down, .cc-bounce-up, .cc-bounce-down, .cc-leave, .cc-enter, .cc-slide { animation: none }
}
`;

/**
 * A pile on the dotted 5 × 5 floor, drawn back to front so nearer cubes cover the ones behind. `height`: the
 * tallest it can be all game, so a cube is always the same size (the owner, round 4: locked).
 */
export function CubePile({
  pile,
  still = false,
  height,
}: {
  pile: Pile;
  still?: boolean;
  height?: number;
}) {
  const gid = useId().replace(/:/g, "");
  const n = pile.heights.length;
  const [ox, oy] = pile.at;
  const maxZ = Math.max(...pile.heights.flat(), 1);
  const ballAt = new Map(pile.balls.map((b, i) => [`${b.x},${b.y}`, { ...b, i }]));
  const items: ReactNode[] = [];
  for (let s = 0; s <= 2 * (n - 1); s++)
    for (let y = 0; y < n; y++) {
      const x = s - y;
      if (x < 0 || x >= n) continue;
      const [gx, gy] = [x + ox, y + oy];
      const h = pile.heights[y]![x]!;
      for (let z = 0; z < h; z++) {
        const face = (pts: P2[], fill: string) => (
          <polygon
            points={poly(pts)}
            fill={fill}
            stroke="var(--cc-line)"
            strokeWidth={0.035}
            strokeLinejoin="round"
          />
        );
        items.push(
          <g key={`${x},${y},${z}`}>
            {face(
              [
                P(gx, gy, z + 1),
                P(gx + 1, gy, z + 1),
                P(gx + 1, gy + 1, z + 1),
                P(gx, gy + 1, z + 1),
              ],
              "var(--cc-top)",
            )}
            {face(
              [
                P(gx + 1, gy, z + 1),
                P(gx + 1, gy + 1, z + 1),
                P(gx + 1, gy + 1, z),
                P(gx + 1, gy, z),
              ],
              "var(--cc-r)",
            )}
            {face(
              [
                P(gx, gy + 1, z + 1),
                P(gx + 1, gy + 1, z + 1),
                P(gx + 1, gy + 1, z),
                P(gx, gy + 1, z),
              ],
              "var(--cc-l)",
            )}
          </g>,
        );
      }
      const ball = ballAt.get(`${x},${y}`);
      if (ball) {
        const [cx, cy] = P(gx + 0.5, gy + 0.5, ball.z);
        const r = rng(ball.i * 97 + x * 13 + y * 7);
        const vars = {
          "--d": `${Math.round(720 + r() * 260)}ms`,
          "--delay": `${-Math.round(r() * 700)}ms`,
        } as CSSProperties;
        items.push(
          <g key={`ball${ball.i}`} transform={`translate(${cx.toFixed(3)} ${cy.toFixed(3)})`}>
            <ellipse
              className={still ? "" : "cc-shade"}
              style={vars}
              rx={0.38}
              ry={0.19}
              fill="black"
              opacity={0.3}
            />
            <g className={still ? "" : "cc-ball"} style={vars}>
              <circle
                cy={-BALL_R}
                r={BALL_R}
                fill={`url(#${gid})`}
                stroke={`color-mix(in oklch, ${BALL} 55%, black)`}
                strokeWidth={0.03}
              />
            </g>
          </g>,
        );
      }
    }
  const pad = 0.25;
  const headroom = 2 * BALL_R + BOUNCE + 0.1;
  // A game's frame keeps half a bounce of room; a ball can go past it (the window clips, not the picture).
  const top =
    (height !== undefined
      ? Math.max(maxZ, height + 0.6)
      : Math.max(maxZ, ...pile.balls.map((b) => b.z + headroom))) + pad;
  const N = FLOOR;
  const vb = [-N * W - pad, -top, 2 * N * W + 2 * pad, top + 2 * N * H + pad];
  const grid: ReactNode[] = [];
  for (let i = 0; i <= N; i++) {
    const [a, b] = [P(i, 0, 0), P(i, N, 0)];
    const [c, d] = [P(0, i, 0), P(N, i, 0)];
    grid.push(
      <line key={`gx${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />,
      <line key={`gy${i}`} x1={c[0]} y1={c[1]} x2={d[0]} y2={d[1]} />,
    );
  }
  return (
    <svg viewBox={vb.join(" ")} className="size-full overflow-visible" aria-hidden>
      <defs>
        <radialGradient id={gid} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor={`color-mix(in oklch, ${BALL} 30%, white)`} />
          <stop offset="0.45" stopColor={BALL} />
          <stop offset="1" stopColor={`color-mix(in oklch, ${BALL} 70%, black)`} />
        </radialGradient>
      </defs>
      <polygon
        points={poly([P(0, 0, 0), P(N, 0, 0), P(N, N, 0), P(0, N, 0)])}
        fill="color-mix(in oklch, var(--foreground) 5%, transparent)"
      />
      {/* The floor: dotted lines (the owner). */}
      <g
        stroke="color-mix(in oklch, var(--foreground) 45%, transparent)"
        strokeWidth={0.045}
        strokeLinecap="round"
        strokeDasharray="0.001 0.14"
      >
        {grid}
      </g>
      {items}
    </svg>
  );
}

export interface Answer {
  value: number;
  ms: number;
}

/** A round's time with its penalty: the seconds, plus 5 s for each cube off. */
export const roundSeconds = (a: Answer, count: number) =>
  a.ms / 1000 + PENALTY_S * Math.abs(a.value - count);

export function partnerAnswer(seed: number, count: number, round: number): Answer {
  const r = rng(seed * 7 + 11);
  const miss = r() < 0.2 + round * 0.05 ? (r() < 0.5 ? -1 : 1) * (1 + Math.floor(r() * 2)) : 0;
  return { value: Math.max(0, count + miss), ms: Math.round(1800 + r() * 3200 + round * 120) };
}

/** How far off (the owner, round 5): "Perfect", or "+2" over, "−1" short. */
export const off = (a: number, count: number) =>
  a === count ? "Perfect" : a > count ? `+${a - count}` : `−${count - a}`;

/** Hold to keep counting: one step at once, then quicker steps after a moment. */
export function useHold(step: () => void, enabled: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (!enabled) return;
      e.preventDefault();
      step();
      const again = (ms: number) => (timer.current = setTimeout(() => (step(), again(85)), ms));
      again(380);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
  };
}

export function Kbd({ children, big = false }: { children: string; big?: boolean }) {
  return (
    <kbd
      className={`pointer-coarse:hidden rounded-md bg-card font-mono font-bold text-ink-soft shadow-[0_0_0_1.5px_var(--border),0_2px_0_var(--edge)] ${big ? "min-w-8 px-2 py-0.5 text-sm" : "px-1.5 text-[11px]"}`}
    >
      {children}
    </kbd>
  );
}

export type TickLook = "roll" | "meter" | "bounce" | "reel";

/**
 * The number you count with, and how it moves (the owner, round 5: "rolls like a meter", and more like it): up a
 * notch when you go up, down when you go down.
 * - roll: the new number slides in.
 * - meter: the old one slides out as the new one slides in, like a meter's wheel.
 * - bounce: slides in and overshoots a touch.
 * - reel: turns over on a drum, like a slot reel.
 */
export function CountNumber({
  value,
  look,
  className = "",
}: {
  value: number;
  look: TickLook;
  className?: string;
}) {
  const [st, setSt] = useState({ cur: value, prev: null as number | null, dir: 1, id: 0 });
  // (A new number: keep the old one to roll out, set during render as React suggests.)
  if (st.cur !== value)
    setSt({ cur: value, prev: st.cur, dir: Math.sign(value - st.cur) || 1, id: st.id + 1 });
  const up = st.dir > 0;
  const inClass =
    st.id === 0
      ? ""
      : look === "reel"
        ? up
          ? "cc-reel-in-up"
          : "cc-reel-in-down"
        : look === "bounce"
          ? up
            ? "cc-bounce-up"
            : "cc-bounce-down"
          : up
            ? "cc-roll-up"
            : "cc-roll-down";
  const outClass =
    look === "reel"
      ? up
        ? "cc-reel-out-up"
        : "cc-reel-out-down"
      : up
        ? "cc-out-up"
        : "cc-out-down";
  return (
    <span
      className={`relative inline-grid overflow-hidden ${look === "reel" ? "[perspective:220px]" : ""} ${className}`}
    >
      {(look === "meter" || look === "reel") && st.prev !== null && (
        <span key={`p${st.id}`} aria-hidden className={`absolute inset-0 block ${outClass}`}>
          {st.prev}
        </span>
      )}
      <span key={`c${st.id}`} className={`block ${inClass}`}>
        {st.cur}
      </span>
    </span>
  );
}

export type LockLook = "click" | "glow";

/** The frame round something that's locked in: a breathing glow in your colour, if that look is picked. */
export function lockedFrame(
  look: LockLook,
  locked: boolean,
  colour: Colour,
): { className: string; style: CSSProperties } {
  return locked && look === "glow"
    ? { className: "cc-glow", style: { ["--g" as string]: colour.colour } }
    : { className: "", style: {} };
}

/**
 * "Locked in" (the owner, round 5): a small padlock in your colour in the top-right corner that clicks shut,
 * never over anything else.
 */
export function LockedMark({
  colour,
  small = false,
  className = "absolute top-2.5 right-2.5",
}: {
  colour: Colour;
  small?: boolean;
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label="Locked in"
      className={`cc-pop grid place-items-center rounded-full text-white shadow-[0_0_0_2.5px_var(--card),0_2px_8px_rgb(0_0_0/0.2)] ${small ? "size-7" : "size-9"} ${className}`}
      style={{ background: colour.colour }}
    >
      <span className={`relative grid ${small ? "size-3.5" : "size-[18px]"}`}>
        <LockOpen className="cc-open-go absolute inset-0 size-full" strokeWidth={3} />
        <Lock className="cc-shut absolute inset-0 size-full" strokeWidth={3} />
      </span>
    </span>
  );
}

/** Counts a number up from `from` to `to`, starting after `delay` ms (the reveal's sums). */
export function useCountUp(from: number, to: number, delay: number, ms = 600): number {
  const [v, setV] = useState(from);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms));
      setV(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [from, to, delay, ms]);
  return v;
}

export type SumLook = "fixed" | "ticker";

/**
 * A person's card for a round (round 6: one card, the same size all round). While counting: their number (rolling) and,
 * once they lock in, the corner padlock. At the reveal, the round adds up as you watch: ± off, their time, + 5 s × off,
 * then the total; the round's winner glows (no words). Two looks for the sum (the owner: "keep the card the same size"):
 * - fixed: the card is full size from the start, with room saved for the sum;
 * - ticker: the card stays small and the sum rolls by in one line, each step replacing the last.
 */
export function Tally({
  who,
  colour,
  value,
  count,
  revealed,
  ms = 0,
  won = false,
  locked = false,
  lock = "click",
  sum,
  tick,
  start = 0,
  compact = false,
}: {
  who: string;
  colour: Colour;
  value: number;
  count: number;
  revealed: boolean;
  ms?: number;
  won?: boolean;
  locked?: boolean;
  lock?: LockLook;
  sum: SumLook;
  tick: TickLook;
  start?: number;
  compact?: boolean;
}) {
  const miss = Math.abs(value - count);
  const time = ms / 1000;
  const at = (k: number) => ({ animationDelay: `${start + k}ms` });
  // Each step a beat after the last: ±, the time, + 5 s, × how far off, = the penalty, then the total.
  const totalAt = sum === "ticker" ? (miss ? 2400 : 1500) : miss ? 2350 : 1100;
  const doneAt = totalAt + (miss ? 800 : 300);
  const total = useCountUp(time, time + miss * PENALTY_S, start + totalAt, miss ? 700 : 1);
  const frame = lockedFrame(lock, locked && !revealed, colour);
  const show = revealed ? "" : "invisible";
  const chip = (
    <span
      className={`cc-pop rounded-full px-2 ${compact ? "text-sm" : "text-base"} font-black tabular-nums ${miss ? "bg-pink-tint text-pink-ink" : "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"}`}
      style={at(300)}
    >
      {off(value, count)}
    </span>
  );
  return (
    <div
      className={`relative flex flex-col items-center gap-1 rounded-[22px] bg-card ${compact ? "p-2.5" : "p-4"} shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] ${frame.className}`}
      style={frame.style}
    >
      {revealed && won && (
        <span
          className="cc-glow-in pointer-events-none absolute inset-0 rounded-[22px]"
          style={{ ...at(doneAt), ["--g" as string]: colour.colour }}
        />
      )}
      {locked && !revealed && (
        <LockedMark colour={colour} small className="absolute -top-2 -right-2" />
      )}
      <span
        className={`${compact ? "text-xs" : "text-sm"} font-bold`}
        style={{ color: colour.ink }}
      >
        {who}
      </span>
      {sum === "fixed" ? (
        <>
          <CountNumber
            value={value}
            look={tick}
            className={`${compact ? "text-3xl" : "text-5xl"} leading-none font-black tabular-nums`}
          />
          <span className={show}>
            {revealed ? chip : <span className="px-2 text-base">0</span>}
          </span>
          <div
            className={`${show} mt-0.5 flex h-5 flex-nowrap items-center justify-center gap-1 ${compact ? "text-xs" : "text-sm"} font-bold whitespace-nowrap tabular-nums`}
          >
            {revealed && (
              <>
                <span className="cc-pop text-ink-soft" style={at(700)}>
                  {time.toFixed(1)} s
                </span>
                {miss > 0 && (
                  <>
                    <span className="cc-pop text-ink-soft" style={at(1050)}>
                      +
                    </span>
                    <span
                      className="cc-pop rounded-full bg-pink-tint px-1.5 text-pink-ink"
                      style={at(1050)}
                    >
                      {PENALTY_S} s
                    </span>
                    <span className="cc-pop text-pink-ink" style={at(1450)}>
                      × {miss}
                    </span>
                    <span className="cc-pop font-black text-pink-ink" style={at(1850)}>
                      = {miss * PENALTY_S} s
                    </span>
                  </>
                )}
              </>
            )}
          </div>
          <span
            className={`${show} mt-0.5 w-full border-t-2 border-dashed border-ink-soft/20 pt-1 text-center ${compact ? "text-xl" : "text-2xl"} font-black tabular-nums`}
          >
            {revealed ? (
              <span className="cc-pop inline-block" style={at(totalAt)}>
                {total.toFixed(1)} s
              </span>
            ) : (
              "0"
            )}
          </span>
        </>
      ) : (
        <>
          {/* The ± sits beside the number (out of the flow), so the card never grows. */}
          <span className="relative">
            <CountNumber
              value={value}
              look={tick}
              className={`${compact ? "text-3xl" : "text-5xl"} leading-none font-black tabular-nums`}
            />
            {revealed && (
              <span className="absolute top-1/2 left-full ml-1.5 -translate-y-1/2">{chip}</span>
            )}
          </span>
          <Ticker
            on={revealed}
            start={start}
            compact={compact}
            steps={[
              [
                700,
                <span key="t" className="text-ink-soft">
                  {time.toFixed(1)} s
                </span>,
              ],
              ...(miss
                ? ([
                    [
                      1300,
                      <span key="p" className="text-pink-ink">
                        + {PENALTY_S} s × {miss}
                      </span>,
                    ],
                    [
                      1850,
                      <span key="e" className="text-pink-ink">
                        + {miss * PENALTY_S} s
                      </span>,
                    ],
                  ] as const)
                : []),
              [
                totalAt,
                <span key="s" className="font-black">
                  {total.toFixed(1)} s
                </span>,
              ],
            ]}
          />
        </>
      )}
    </div>
  );
}

/** One line that rolls from step to step (the ticker look), the same size whatever it says. */
function Ticker({
  on,
  start,
  steps,
  compact,
}: {
  on: boolean;
  start: number;
  steps: ReadonlyArray<readonly [number, ReactNode]>;
  compact: boolean;
}) {
  const [k, setK] = useState(-1);
  useEffect(() => {
    if (!on) return;
    const ids = steps.map(([ms], n) => setTimeout(() => setK(n), start + ms));
    return () => ids.forEach(clearTimeout);
    // (The steps' times, not their nodes: the total's node changes as it counts up.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, start, steps.map(([ms]) => ms).join()]);
  const step = on && k >= 0 ? steps[Math.min(k, steps.length - 1)]![1] : null;
  return (
    <span
      className={`relative grid h-7 w-full place-items-center overflow-hidden ${compact ? "text-base" : "text-lg"} font-bold whitespace-nowrap tabular-nums`}
    >
      {step && (
        <span key={on ? k : -1} className="cc-bounce-up block">
          {step}
        </span>
      )}
    </span>
  );
}
