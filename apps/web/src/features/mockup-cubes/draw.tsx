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

@media (prefers-reduced-motion: reduce) {
  .cc-ball, .cc-shade, .cc-glow, .cc-float, .cc-flip, .cc-roll-up, .cc-roll-down, .cc-stamp, .cc-thud { animation: none }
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

export const off = (a: number, count: number) =>
  a === count ? "Spot on" : `${Math.abs(a - count)} ${a < count ? "short" : "over"}`;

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

export type TickLook = "float" | "flip" | "roll";

/** The number you count with, and how it moves as it goes up or down (three looks to compare). */
export function CountNumber({
  value,
  look,
  className = "",
}: {
  value: number;
  look: TickLook;
  className?: string;
}) {
  const last = useRef(value);
  const [ticks, setTicks] = useState<Array<{ id: number; d: number }>>([]);
  const [dir, setDir] = useState(1);
  const n = useRef(0);
  useEffect(() => {
    const d = value - last.current;
    last.current = value;
    if (!d) return;
    setDir(Math.sign(d));
    if (look !== "float") return;
    const id = ++n.current;
    setTicks((t) => [...t.slice(-3), { id, d }]);
    const t = setTimeout(() => setTicks((x) => x.filter((k) => k.id !== id)), 700);
    return () => clearTimeout(t);
  }, [value, look]);
  if (look === "flip")
    return (
      <span className={`relative inline-grid overflow-hidden [perspective:300px] ${className}`}>
        <span key={value} className="cc-flip block">
          {value}
        </span>
        {/* The board's split. */}
        <span
          aria-hidden
          className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-[color-mix(in_oklch,var(--foreground)_14%,transparent)]"
        />
      </span>
    );
  if (look === "roll")
    return (
      <span className={`relative inline-grid overflow-hidden ${className}`}>
        <span key={value} className={`block ${dir > 0 ? "cc-roll-up" : "cc-roll-down"}`}>
          {value}
        </span>
      </span>
    );
  return (
    <span className={`relative inline-grid ${className}`}>
      <span key={value} className="cc-bump block">
        {value}
      </span>
      {ticks.map((t) => (
        <span
          key={t.id}
          aria-hidden
          className={`cc-float pointer-events-none absolute -top-1 left-1/2 text-lg font-black whitespace-nowrap ${t.d > 0 ? "text-green-600 dark:text-green-400" : "text-pink-ink"}`}
        >
          {t.d > 0 ? "+1" : "−1"}
        </span>
      ))}
    </span>
  );
}

export type LockLook = "glow" | "stamp" | "shackle";

/** The frame round something that's locked in (only the glow look changes the frame itself). */
export function lockedFrame(
  look: LockLook,
  locked: boolean,
  colour: Colour,
): { className: string; style: CSSProperties } {
  return locked && look === "glow"
    ? { className: "cc-glow", style: { ["--g" as string]: colour.colour } }
    : locked && look === "stamp"
      ? { className: "cc-thud", style: {} }
      : { className: "", style: {} };
}

/** "Locked in" on a camera or a card (three looks to compare); no emoji. */
export function LockedMark({
  look,
  colour,
  small = false,
}: {
  look: LockLook;
  colour: Colour;
  small?: boolean;
}) {
  if (look === "stamp")
    return (
      <span className="pointer-events-none absolute inset-0 grid place-items-center">
        <span
          className={`cc-stamp rounded-xl border-[3px] bg-card/80 font-black tracking-wider uppercase ${small ? "px-2 py-0.5 text-xs" : "px-4 py-1.5 text-xl"}`}
          style={{ borderColor: colour.ink, color: colour.ink }}
        >
          Locked in
        </span>
      </span>
    );
  if (look === "glow")
    return (
      <span
        className={`cc-pop absolute top-2 right-2 grid place-items-center rounded-full text-white shadow-[0_2px_8px_rgb(0_0_0/0.2)] ${small ? "size-6" : "size-9"}`}
        style={{ background: colour.colour }}
        aria-label="Locked in"
      >
        <Lock className={small ? "size-3.5" : "size-5"} strokeWidth={3} />
      </span>
    );
  return (
    <span
      className={`cc-pop absolute top-2 right-2 inline-flex items-center gap-1.5 rounded-full font-black text-white shadow-[0_2px_8px_rgb(0_0_0/0.2)] ${small ? "px-2 py-0.5 text-[11px]" : "px-3 py-1.5 text-sm"}`}
      style={{ background: colour.colour }}
    >
      <span className={`relative grid ${small ? "size-3.5" : "size-4"}`}>
        <LockOpen className="cc-open-go absolute inset-0 size-full" strokeWidth={3} />
        <Lock className="cc-shut absolute inset-0 size-full" strokeWidth={3} />
      </span>
      Locked in
    </span>
  );
}
