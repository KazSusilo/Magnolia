"use client";

/**
 * Stacked (#68, the screens #69): what its screens share, carried over from the owner's mockup
 * (exp/cube-count-mockups, draw.tsx) with only the looks the owner locked in: the pile on its dotted 5 × 5 floor, the
 * number you count with (it bounces in), the padlock that clicks shut, and the reveal's sum card. Their CSS is the
 * mockup's cc-* rules, in globals.css.
 */
import {
  COLOURS,
  STACKED_FLOOR,
  STACKED_HOLD_DELAY_MS,
  STACKED_HOLD_EVERY_MS,
  STACKED_PENALTY_MS,
  stackedSeconds,
  type StackedPile,
} from "@magnolia/shared";
import { Lock, LockOpen } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { Palette } from "@/features/call/CallTiles";

/** The balls' orange (the mockup's: Magnolia's Orange). */
const BALL = COLOURS.find((c) => c.id === "orange")!.colour;
const BALL_R = 0.36;
/** How high a ball bounces, in cubes (matches cc-bounce's top). */
const BOUNCE = 1.25;
/** P6: 5 s for every cube off, as the sum card shows it. */
export const PENALTY_S = STACKED_PENALTY_MS / 1000;

/**
 * P13, the reveal's sum (the mockup's Tally): each step a beat after the last, from when the sum card comes in. The
 * card itself comes in this long after the reveal (`start`), so: "Perfect" / "+2" at 0.8 s, the time at 1.2 s, "+ 5 s"
 * at 1.55 s, "× 2" at 1.95 s, "= 10 s" at 2.35 s, the total at 2.85 s (1.6 s with nothing off), the glow at 3.65 s
 * (1.9 s).
 */
export const SUM_START_MS = 500;
export const SUM_OFF_MS = 300;
export const SUM_TIME_MS = 700;
export const SUM_PENALTY_MS = 1050;
export const SUM_TIMES_MS = 1450;
export const SUM_EQUALS_MS = 1850;
/** The total: after the penalty (2.35 s) or straight after the time (1.1 s). */
export const SUM_TOTAL_MS = { off: 2350, perfect: 1100 } as const;
/** The total counts up over 0.7 s (with nothing to add, it just shows). */
export const SUM_COUNT_UP_MS = 700;
/** The quicker's glow: a beat after the total (0.8 s, or 0.3 s with nothing off). */
export const SUM_GLOW_AFTER_MS = { off: 800, perfect: 300 } as const;

const W = Math.cos(Math.PI / 6);
const H = 0.5;
type P2 = [number, number];
const P = (x: number, y: number, z: number): P2 => [(x - y) * W, (x + y) * H - z];
const poly = (pts: P2[]) => pts.map(([a, b]) => `${a.toFixed(3)},${b.toFixed(3)}`).join(" ");

/** The mockup's random numbers (piles.ts's rng): only for each ball's own bounce, so no two are ever in step. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** P11: each ball's bounce: 0.72-0.98 s, starting somewhere in its first 0.7 s (never in step). */
export function ballTiming(i: number, x: number, y: number): { d: number; delay: number } {
  const r = rng(i * 97 + x * 13 + y * 7);
  return { d: Math.round(720 + r() * 260), delay: -Math.round(r() * 700) };
}

/**
 * A pile on the dotted 5 × 5 floor, drawn back to front so nearer cubes cover the ones behind. `height`: the tallest it
 * can be all game, so a cube is always the same size (the owner, round 4: locked).
 */
export function CubePile({
  pile,
  still = false,
  height,
}: {
  pile: StackedPile;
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
      const h = pile.heights[y]?.[x] ?? 0;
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
          <g key={`${x},${y},${z}`} data-cube="">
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
        const t = ballTiming(ball.i, x, y);
        const vars = { "--d": `${t.d}ms`, "--delay": `${t.delay}ms` } as CSSProperties;
        items.push(
          <g
            key={`ball${ball.i}`}
            data-ball=""
            transform={`translate(${cx.toFixed(3)} ${cy.toFixed(3)})`}
          >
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
  const N = STACKED_FLOOR;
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
    <svg
      viewBox={vb.join(" ")}
      data-testid="cube-pile"
      className="size-full overflow-visible"
      aria-hidden
    >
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
        data-testid="floor"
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

/** How far off (the owner, round 5): "Perfect", or "+2" over, "−1" short. */
export const off = (a: number, count: number) =>
  a === count ? "Perfect" : a > count ? `+${a - count}` : `−${count - a}`;

/** P5: hold to keep counting: one step at once, then after 0.38 s every 0.085 s. */
export function useHold(step: () => void, enabled: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);
  // (Stops when counting does: locked in, or the 60 s up, mid-hold.)
  useEffect(() => {
    if (!enabled) stop();
  }, [enabled, stop]);
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (!enabled) return;
      e.preventDefault();
      stop();
      stepRef.current();
      const again = (ms: number) =>
        (timer.current = setTimeout(() => (stepRef.current(), again(STACKED_HOLD_EVERY_MS)), ms));
      again(STACKED_HOLD_DELAY_MS);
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

/**
 * The number you count with (the owner, round 6: "bounce"): the new number slides in and overshoots a touch, up from
 * below when you go up, down from above when you go down.
 */
export function CountNumber({ value, className = "" }: { value: number; className?: string }) {
  const [st, setSt] = useState({ cur: value, dir: 1, id: 0 });
  // (A new number: which way it went, set during render as React suggests.)
  if (st.cur !== value) setSt({ cur: value, dir: Math.sign(value - st.cur) || 1, id: st.id + 1 });
  const inClass = st.id === 0 ? "" : st.dir > 0 ? "cc-bounce-up" : "cc-bounce-down";
  return (
    <span className={`relative inline-grid overflow-hidden ${className}`}>
      <span key={`c${st.id}`} data-testid="count-number" className={`block ${inClass}`}>
        {st.cur}
      </span>
    </span>
  );
}

/**
 * "Locked in" (the owner, round 5): a small padlock in your colour that clicks shut, never over anything else.
 */
export function LockedMark({
  colour,
  small = false,
  tiny = false,
  className = "absolute top-2.5 right-2.5",
}: {
  colour: Palette;
  small?: boolean;
  /** For inside a chip. */
  tiny?: boolean;
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label="Locked in"
      className={`cc-pop grid place-items-center rounded-full text-white ${tiny ? "" : "shadow-[0_0_0_2.5px_var(--card),0_2px_8px_rgb(0_0_0/0.2)]"} ${tiny ? "size-6" : small ? "size-7" : "size-9"} ${className}`}
      style={{ background: colour.colour }}
    >
      <span className={`relative grid ${tiny ? "size-3" : small ? "size-3.5" : "size-[18px]"}`}>
        <LockOpen
          data-testid="lock-open"
          className="cc-open-go absolute inset-0 size-full"
          strokeWidth={3}
        />
        <Lock
          data-testid="lock-shut"
          className="cc-shut absolute inset-0 size-full"
          strokeWidth={3}
        />
      </span>
    </span>
  );
}

/** P14: the browser's "less motion" setting, read on every render. */
export function useMotion(): boolean {
  const subscribe = useCallback((changed: () => void) => {
    const q = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    q?.addEventListener?.("change", changed);
    return () => q?.removeEventListener?.("change", changed);
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    () => false,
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

/**
 * A person's sum for a round, under their camera at the reveal (the mockup's Tally, the owner's "fixed" look): their
 * number, then it adds up as you watch: ± off, their time, + 5 s × off, = the penalty, then the total; the round's
 * quicker glows (no words). `ms`: the time the room kept; `total`: the round's total (ms).
 */
export function Tally({
  who,
  colour,
  value,
  count,
  ms,
  total: totalMs,
  won,
  start = SUM_START_MS,
}: {
  who: string;
  colour: Palette;
  value: number;
  count: number;
  ms: number;
  total: number;
  won: boolean;
  start?: number;
}) {
  const moving = useMotion();
  const miss = Math.abs(value - count);
  const time = stackedSeconds(ms);
  const at = (k: number) => ({ animationDelay: `${start + k}ms` });
  const totalAt = miss ? SUM_TOTAL_MS.off : SUM_TOTAL_MS.perfect;
  const doneAt = totalAt + (miss ? SUM_GLOW_AFTER_MS.off : SUM_GLOW_AFTER_MS.perfect);
  const end = stackedSeconds(totalMs);
  const counted = useCountUp(time, end, start + totalAt, miss ? SUM_COUNT_UP_MS : 1);
  // (Less motion: the total just shows, at its moment.)
  const total = moving ? counted : end;
  return (
    <div
      data-testid="tally"
      className="relative flex flex-col items-center gap-1 rounded-[22px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
    >
      {won && (
        <span
          data-testid="glow"
          className="cc-glow-in pointer-events-none absolute inset-0 rounded-[22px]"
          style={{ ...at(doneAt), ["--g" as string]: colour.colour }}
        />
      )}
      <span className="text-sm font-bold" style={{ color: colour.ink }}>
        {who}
      </span>
      <span>
        <CountNumber value={value} className="text-5xl leading-none font-black tabular-nums" />
      </span>
      <div className="grid w-full grid-rows-[1fr]">
        <div className="flex min-h-0 flex-col items-center gap-1 overflow-hidden">
          <span>
            <span
              data-testid="off"
              className={`cc-pop inline-block rounded-full px-2 text-base font-black tabular-nums ${miss ? "bg-pink-tint text-pink-ink" : "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"}`}
              style={at(SUM_OFF_MS)}
            >
              {off(value, count)}
            </span>
          </span>
          <div className="mt-0.5 flex h-5 flex-nowrap items-center justify-center gap-1 text-sm font-bold whitespace-nowrap tabular-nums">
            <span data-testid="time" className="cc-pop text-ink-soft" style={at(SUM_TIME_MS)}>
              {time.toFixed(1)} s
            </span>
            {miss > 0 && (
              <>
                <span className="cc-pop text-ink-soft" style={at(SUM_PENALTY_MS)}>
                  +
                </span>
                <span
                  data-testid="penalty"
                  className="cc-pop rounded-full bg-pink-tint px-1.5 text-pink-ink"
                  style={at(SUM_PENALTY_MS)}
                >
                  {PENALTY_S} s
                </span>
                <span data-testid="times" className="cc-pop text-pink-ink" style={at(SUM_TIMES_MS)}>
                  × {miss}
                </span>
                <span
                  data-testid="equals"
                  className="cc-pop font-black text-pink-ink"
                  style={at(SUM_EQUALS_MS)}
                >
                  = {miss * PENALTY_S} s
                </span>
              </>
            )}
          </div>
          <span className="mt-0.5 w-full border-t-2 border-dashed border-ink-soft/20 pt-1 text-center text-2xl font-black tabular-nums">
            <span data-testid="total" className="cc-pop inline-block" style={at(totalAt)}>
              {total.toFixed(1)} s
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
