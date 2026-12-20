"use client";

// MOCKUP (exp/cube-count-mockups), round 2: count the cubes. A pile on a floor grid shows for a moment (it appears
// then goes, or flies right across a window), then you set your count with −1 / +1 (F / J) and lock it in (Space).
// Once you're both locked, the round's reveal: the pile again, the real count, and how far off each of you was. 10
// rounds in Easy, Normal or Hard. Scored at the end: more right answers wins; the same, the faster in total.
// Bouncing balls are a distraction: they don't count. Played here against a pretend partner.
import { COLOURS } from "@magnolia/shared";
import { Check, Lock, Minus, Play, Plus, Shuffle } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { panel } from "@/components/ui/styles";
import { ThemeToggle } from "@/features/theme/theme";
import {
  hiddenCount,
  LEVELS,
  makePile,
  rng,
  type Difficulty,
  type Pile,
  type Round,
} from "./piles";

type Paint = "stone" | "sky" | "butter";
const BLUE = COLOURS.find((c) => c.id === "blue")!.colour;
const PINK = COLOURS.find((c) => c.id === "pink")!.colour;
const BALL = COLOURS.find((c) => c.id === "orange")!.colour;
const BALL_R = 0.36;
/** How high a ball bounces, in cubes (matches cc-bounce's top). */
const BOUNCE = 1.25;

const W = Math.cos(Math.PI / 6);
const H = 0.5;
type P2 = [number, number];
const P = (x: number, y: number, z: number): P2 => [(x - y) * W, (x + y) * H - z];
const poly = (pts: P2[]) => pts.map(([a, b]) => `${a.toFixed(3)},${b.toFixed(3)}`).join(" ");

export const STYLE = `
.cc-stone { --cc-top: #f7f6f2; --cc-l: #dedbd3; --cc-r: #bfbbb1; --cc-line: #6f6a60; }
.dark .cc-stone { --cc-top: #dcd9ea; --cc-l: #ada8c4; --cc-r: #8b86a6; --cc-line: #2a2545; }
.cc-sky { --cc-top: #d9eafc; --cc-l: #acd0f4; --cc-r: #87b5e7; --cc-line: #2f5f99; }
.dark .cc-sky { --cc-top: #9cc6f3; --cc-l: #6c9edb; --cc-r: #4d7fc0; --cc-line: #12284a; }
.cc-butter { --cc-top: #fff2bf; --cc-l: #fbda6a; --cc-r: #e8bf3d; --cc-line: #8a6a10; }
.dark .cc-butter { --cc-top: #ffe58a; --cc-l: #e9c048; --cc-r: #c89e26; --cc-line: #3a2c06; }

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
@media (prefers-reduced-motion: reduce) { .cc-ball, .cc-shade { animation: none } }

/* Flying: from fully off the left of the window to fully off the right (the pile is 42% of the window wide). */
@keyframes cc-fly-v { from { transform: translateX(-100%) } to { transform: translateX(var(--cc-to)) } }
@keyframes cc-fly { from { transform: translateX(-100%) } to { transform: translateX(238.1%) } }
@keyframes cc-flash { 0% { opacity: 0 } 8% { opacity: 1 } 92% { opacity: 1 } 100% { opacity: 0 } }
@keyframes cc-pop { 0% { transform: scale(.4); opacity: 0 } 60% { transform: scale(1.18); opacity: 1 } 100% { transform: scale(1) } }
.cc-pop { animation: cc-pop 380ms cubic-bezier(.3,.8,.4,1.2) both; }
@keyframes cc-dots { 0%, 80%, 100% { opacity: .25 } 40% { opacity: 1 } }
.cc-dot { animation: cc-dots 1.1s infinite; }
@keyframes cc-bar { from { transform: scaleX(1) } to { transform: scaleX(0) } }
`;

/** A pile, drawn back to front so nearer cubes cover the ones behind, on its floor grid. */
export function CubePile({
  pile,
  still = false,
  frame,
}: {
  pile: Pile;
  still?: boolean;
  /** Draw at one scale for the whole game (the biggest floor and tallest stack it can have), the pile centred in it,
   * so a cube is the same size every round. Without it, the pile fills the picture. */
  frame?: { size: number; height: number };
}) {
  const gid = useId().replace(/:/g, "");
  const n = pile.heights.length;
  const maxZ = Math.max(...pile.heights.flat(), 1);
  const ballAt = new Map(pile.balls.map((b, i) => [`${b.x},${b.y}`, { ...b, i }]));
  const items: React.ReactNode[] = [];
  for (let s = 0; s <= 2 * (n - 1); s++)
    for (let y = 0; y < n; y++) {
      const x = s - y;
      if (x < 0 || x >= n) continue;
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
              [P(x, y, z + 1), P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1)],
              "var(--cc-top)",
            )}
            {face(
              [P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x + 1, y + 1, z), P(x + 1, y, z)],
              "var(--cc-r)",
            )}
            {face(
              [P(x, y + 1, z + 1), P(x + 1, y + 1, z + 1), P(x + 1, y + 1, z), P(x, y + 1, z)],
              "var(--cc-l)",
            )}
          </g>,
        );
      }
      const ball = ballAt.get(`${x},${y}`);
      if (ball) {
        const [cx, cy] = P(x + 0.5, y + 0.5, ball.z);
        const r = rng(ball.i * 97 + x * 13 + y * 7);
        const vars = {
          "--d": `${Math.round(720 + r() * 260)}ms`,
          "--delay": `${-Math.round(r() * 700)}ms`,
        } as React.CSSProperties;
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
  // Room above for the balls' bounce (only as much as the highest one needs).
  const top = Math.max(maxZ, ...pile.balls.map((b) => b.z + 2 * BALL_R + BOUNCE + 0.1)) + pad;
  let vb = [-n * W - pad, -top, 2 * n * W + 2 * pad, top + 2 * n * H + pad];
  let shift = 0;
  if (frame) {
    const N = frame.size;
    const T = frame.height + 2 * BALL_R + BOUNCE + 0.1 + pad;
    vb = [-N * W - pad, -T, 2 * N * W + 2 * pad, T + 2 * N * H + pad];
    // (The pile's middle on the frame's middle.)
    shift = vb[1]! + vb[3]! / 2 - (-top + (top + 2 * n * H + pad) / 2);
  }
  const grid: React.ReactNode[] = [];
  for (let i = 0; i <= n; i++) {
    const [a, b] = [P(i, 0, 0), P(i, n, 0)];
    const [c, d] = [P(0, i, 0), P(n, i, 0)];
    grid.push(
      <line key={`gx${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />,
      <line key={`gy${i}`} x1={c[0]} y1={c[1]} x2={d[0]} y2={d[1]} />,
    );
  }
  return (
    <svg viewBox={vb.join(" ")} className="size-full" aria-hidden>
      <defs>
        <radialGradient id={gid} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor={`color-mix(in oklch, ${BALL} 30%, white)`} />
          <stop offset="0.45" stopColor={BALL} />
          <stop offset="1" stopColor={`color-mix(in oklch, ${BALL} 70%, black)`} />
        </radialGradient>
      </defs>
      <g transform={`translate(0 ${shift.toFixed(3)})`}>
        <polygon
          points={poly([P(0, 0, 0), P(n, 0, 0), P(n, n, 0), P(0, n, 0)])}
          fill="color-mix(in oklch, var(--foreground) 6%, transparent)"
        />
        <g
          stroke="color-mix(in oklch, var(--foreground) 40%, transparent)"
          strokeWidth={0.03}
          strokeLinecap="round"
        >
          {grid}
        </g>
        {items}
      </g>
    </svg>
  );
}

export interface Answer {
  value: number;
  ms: number;
}
type Phase = "ready" | "show" | "answer" | "reveal" | "end";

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

export function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded-md bg-secondary px-1.5 font-mono text-[11px] font-bold text-ink-soft shadow-[0_2px_0_var(--edge)]">
      {children}
    </kbd>
  );
}

function Chip({
  who,
  colour,
  locked,
  waiting,
}: {
  who: string;
  colour: string;
  locked: boolean;
  waiting: boolean;
}) {
  return (
    <span
      className="flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold"
      style={{ background: `color-mix(in oklch, ${colour} ${locked ? 22 : 10}%, var(--card))` }}
    >
      <span style={{ color: colour }}>{who}</span>
      {locked ? (
        <span className="cc-pop flex items-center gap-1">
          <Lock className="size-3.5" strokeWidth={3} /> Locked in
        </span>
      ) : waiting ? (
        <span className="text-ink-soft">
          thinking
          <span className="cc-dot">.</span>
          <span className="cc-dot [animation-delay:.15s]">.</span>
          <span className="cc-dot [animation-delay:.3s]">.</span>
        </span>
      ) : (
        <span className="text-ink-soft">watching</span>
      )}
    </span>
  );
}

const REVEAL_MS = 4000;

function Game({ rounds, base }: { rounds: Round[]; base: number }) {
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [value, setValue] = useState(0);
  const [mine, setMine] = useState<Answer[]>([]);
  const [partnerIn, setPartnerIn] = useState(false);
  const cue = useRef(0);
  const round = rounds[i]!;
  const pile = useMemo(() => makePile(base + i, round), [base, i, round]);
  const partner = useMemo(() => partnerAnswer(base + i, pile.count, i), [base, i, pile.count]);
  const youIn = mine.length > i;
  const canCount = phase === "answer" && !youIn;

  const gone = useCallback(() => {
    cue.current = performance.now();
    setPhase((p) => (p === "show" ? "answer" : p));
  }, []);
  const next = useCallback(() => {
    if (i + 1 >= rounds.length) return setPhase("end");
    setI(i + 1);
    setValue(0);
    setPartnerIn(false);
    setPhase("ready");
  }, [i, rounds.length]);

  useEffect(() => {
    if (phase === "ready") {
      const id = setTimeout(() => setPhase("show"), 1400);
      return () => clearTimeout(id);
    }
    // Appear: gone after its time. Fly: gone once it's fully out of the window (its animation's end; this is the
    // backstop).
    if (phase === "show") {
      const id = setTimeout(gone, round.ms + (round.show === "fly" ? 250 : 0));
      return () => clearTimeout(id);
    }
    if (phase === "answer") {
      if (!partnerIn) {
        // (From the cue, however often this re-runs.)
        const id = setTimeout(
          () => setPartnerIn(true),
          Math.max(0, partner.ms - (performance.now() - cue.current)),
        );
        return () => clearTimeout(id);
      }
      if (youIn) {
        const id = setTimeout(() => setPhase("reveal"), 700);
        return () => clearTimeout(id);
      }
    }
    if (phase === "reveal") {
      const id = setTimeout(next, REVEAL_MS);
      return () => clearTimeout(id);
    }
  }, [phase, round, gone, partnerIn, partner.ms, youIn, next]);

  const step = useCallback((d: number) => setValue((v) => Math.max(0, Math.min(99, v + d))), []);
  const lock = useCallback(() => {
    if (!canCount) return;
    setMine((m) => [...m, { value, ms: Math.round(performance.now() - cue.current) }]);
  }, [canCount, value]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === " ") e.preventDefault(); // (not also pressing a focused button)
      if (phase === "reveal" && k === " ") return next();
      if (!canCount) return;
      if (k === "f") step(-1);
      else if (k === "j") step(1);
      else if (k === " ") lock();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, canCount, step, lock, next]);
  const minus = useHold(() => step(-1), canCount);
  const plus = useHold(() => step(1), canCount);

  if (phase === "end") return <End rounds={rounds} base={base} mine={mine} />;
  const you = mine[i];
  const showing = phase === "show";
  const result = (who: string, colour: string, a: Answer) => (
    <div
      className="cc-pop flex flex-1 flex-col items-center rounded-[18px] p-3"
      style={{ background: `color-mix(in oklch, ${colour} 12%, var(--card))` }}
    >
      <span className="text-sm font-bold" style={{ color: colour }}>
        {who}
      </span>
      <span className="font-mono text-3xl font-black tabular-nums">{a.value}</span>
      <span
        className={`flex items-center gap-1 text-sm font-black ${a.value === pile.count ? "text-green-600 dark:text-green-400" : "text-ink-soft"}`}
      >
        {a.value === pile.count && <Check className="size-4" strokeWidth={3} />}
        {off(a.value, pile.count)}
      </span>
      <span className="font-mono text-xs text-ink-soft">{(a.ms / 1000).toFixed(1)} s</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between text-sm font-bold">
        <span>
          Round {i + 1} of {rounds.length}
        </span>
        <span className="text-ink-soft">
          {round.pattern ? "a flash" : round.show === "fly" ? "flies past" : "then it's gone"} ·{" "}
          {(round.ms / 1000).toFixed(1)} s
        </span>
      </div>
      {/* The window: the same size all game; the pile shows only inside it. */}
      <div className="relative mx-auto aspect-[2/1] w-full max-w-xl overflow-hidden rounded-[22px] bg-[color-mix(in_oklch,var(--primary)_10%,var(--card))] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]">
        {phase === "ready" && (
          <div className="absolute inset-0 grid place-items-center text-2xl font-black">
            Get ready…
          </div>
        )}
        {showing && (
          <div
            key={i}
            className={`absolute ${round.show === "fly" ? "inset-y-[6%] left-0 w-[42%]" : "inset-[5%]"}`}
            style={{
              animation: `${round.show === "fly" ? "cc-fly" : "cc-flash"} ${round.ms}ms linear both`,
            }}
            onAnimationEnd={gone}
          >
            <CubePile pile={pile} />
          </div>
        )}
        {phase === "answer" && (
          <div className="absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">
            {youIn
              ? partnerIn
                ? "Both locked in!"
                : "Waiting for your partner…"
              : "How many cubes?"}
          </div>
        )}
        {phase === "reveal" && (
          <>
            <div className="absolute inset-[5%]">
              <CubePile pile={pile} />
            </div>
            <span className="cc-pop absolute right-4 top-4 rounded-full bg-primary px-4 py-1 font-mono text-2xl font-black text-primary-foreground shadow-[0_3px_0_var(--edge)]">
              {pile.count}
            </span>
          </>
        )}
      </div>
      <div className="flex justify-center gap-2">
        <Chip who="You" colour={BLUE} locked={youIn} waiting={phase === "answer"} />
        <Chip who="Partner" colour={PINK} locked={partnerIn} waiting={phase === "answer"} />
      </div>
      {phase === "reveal" ? (
        <div className="mx-auto flex w-full max-w-md flex-col gap-3">
          <div className="flex gap-3">
            {result("You", BLUE, you!)}
            {result("Partner", PINK, partner)}
          </div>
          <button
            type="button"
            onClick={next}
            className="relative overflow-hidden rounded-full bg-secondary py-2 text-sm font-black shadow-[0_3px_0_var(--edge)]"
          >
            <span
              className="absolute inset-0 origin-left bg-[color-mix(in_oklch,var(--primary)_45%,transparent)]"
              style={{ animation: `cc-bar ${REVEAL_MS}ms linear both` }}
            />
            <span className="relative">
              {i + 1 >= rounds.length ? "See who won" : "Next round"} <Kbd>Space</Kbd>
            </span>
          </button>
        </div>
      ) : (
        <div
          className={`mx-auto flex w-full max-w-md flex-col items-center gap-3 ${canCount ? "" : "opacity-45"}`}
        >
          <div className="flex w-full items-center justify-center gap-4">
            <button
              type="button"
              aria-label="One fewer"
              disabled={!canCount}
              {...minus}
              className="flex h-16 w-20 touch-none select-none flex-col items-center justify-center rounded-[18px] bg-card shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)] active:translate-y-0.5"
            >
              <Minus className="size-6" strokeWidth={3} />
              <Kbd>F</Kbd>
            </button>
            <span className="relative min-w-28 rounded-[18px] bg-secondary px-4 py-2 text-center font-mono text-5xl font-black tabular-nums">
              {you ? you.value : value}
              {youIn && (
                <Lock
                  className="cc-pop absolute -right-2 -top-2 size-7 rounded-full bg-primary p-1.5 text-primary-foreground"
                  strokeWidth={3}
                />
              )}
            </span>
            <button
              type="button"
              aria-label="One more"
              disabled={!canCount}
              {...plus}
              className="flex h-16 w-20 touch-none select-none flex-col items-center justify-center rounded-[18px] bg-card shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)] active:translate-y-0.5"
            >
              <Plus className="size-6" strokeWidth={3} />
              <Kbd>J</Kbd>
            </button>
          </div>
          <button
            type="button"
            disabled={!canCount}
            onClick={lock}
            className="flex w-full max-w-xs items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-base font-black text-primary-foreground shadow-[0_4px_0_var(--edge)]"
          >
            <Lock className="size-4" strokeWidth={3} /> {youIn ? "Locked in" : "Lock in"}{" "}
            <Kbd>Space</Kbd>
          </button>
          <p className="text-center text-xs text-ink-soft">
            {showing
              ? "Watch: you can count once it's gone."
              : "Your time runs from when it's gone. Hold a button to count quickly."}
          </p>
        </div>
      )}
    </div>
  );
}

function End({ rounds, base, mine }: { rounds: Round[]; base: number; mine: Answer[] }) {
  const rows = rounds.map((round, i) => {
    const pile = makePile(base + i, round);
    return { pile, you: mine[i]!, partner: partnerAnswer(base + i, pile.count, i) };
  });
  const tally = (who: "you" | "partner") => ({
    right: rows.filter((r) => r[who].value === r.pile.count).length,
    ms: rows.reduce((a, r) => a + r[who].ms, 0),
  });
  const you = tally("you");
  const partner = tally("partner");
  const youWin = you.right > partner.right || (you.right === partner.right && you.ms < partner.ms);
  const card = (label: string, t: { right: number; ms: number }, colour: string, won: boolean) => (
    <div
      className={`flex flex-1 flex-col items-center gap-1 rounded-[20px] p-4 ${won ? "shadow-[0_0_0_3px_var(--primary)]" : ""}`}
      style={{ background: `color-mix(in oklch, ${colour} 12%, var(--card))` }}
    >
      <span className="text-sm font-bold" style={{ color: colour }}>
        {label} {won && "🏆"}
      </span>
      <span className="text-4xl font-black tabular-nums">
        {t.right}
        <span className="text-xl text-ink-soft">/{rounds.length}</span>
      </span>
      <span className="font-mono text-sm font-bold text-ink-soft">
        {(t.ms / 1000).toFixed(1)} s in all
      </span>
    </div>
  );
  const answer = (a: Answer, count: number, colour: string) => (
    <span className="flex flex-col items-center leading-tight">
      <span
        className={`font-mono text-base font-black ${a.value === count ? "" : "line-through opacity-60"}`}
        style={{ color: colour }}
      >
        {a.value}
      </span>
      <span className="text-[10px] text-ink-soft">{(a.ms / 1000).toFixed(1)} s</span>
    </span>
  );
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-center text-2xl font-black">
        {youWin ? "You win!" : "Your partner wins"}
      </h2>
      <p className="text-center text-xs text-ink-soft">
        More right answers wins; the same number, the faster in total.
      </p>
      <div className="flex gap-3">
        {card("You", you, BLUE, youWin)}
        {card("Your partner", partner, PINK, !youWin)}
      </div>
      <div className="grid grid-cols-5 gap-2">
        {rows.map((r, i) => (
          <div
            key={i}
            className="flex flex-col items-center gap-1 rounded-[14px] bg-card p-1.5 shadow-[0_0_0_2px_var(--border)]"
          >
            <span className="text-[10px] font-bold text-ink-soft">Round {i + 1}</span>
            <div className="aspect-square w-full">
              <CubePile pile={r.pile} still />
            </div>
            <span className="rounded-full bg-primary px-2 font-mono text-sm font-black text-primary-foreground">
              {r.pile.count}
            </span>
            <div className="flex w-full justify-around">
              {answer(r.you, r.pile.count, BLUE)}
              {answer(r.partner, r.pile.count, PINK)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Gallery({ rounds, base }: { rounds: Round[]; base: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      {rounds.map((round, i) => {
        const pile = makePile(base + i, round);
        return (
          <div
            key={i}
            className="flex flex-col items-center gap-1 rounded-[16px] bg-card p-2 shadow-[0_0_0_2px_var(--border)]"
          >
            <span className="text-xs font-black">Round {i + 1}</span>
            <div className="aspect-square w-full">
              <CubePile pile={pile} />
            </div>
            <span className="rounded-full bg-primary px-2.5 font-mono text-sm font-black text-primary-foreground">
              {pile.count} cubes
            </span>
            <span className="text-center text-[10px] leading-tight text-ink-soft">
              {round.pattern
                ? `pattern: ${round.size}×${round.size}${round.pattern.layers > 1 ? `×${round.pattern.layers}` : ""} less ${round.pattern.gaps}`
                : `${hiddenCount(pile)} out of sight`}{" "}
              · {round.pattern ? "flash" : round.show === "fly" ? "flies" : "appears"}{" "}
              {(round.ms / 1000).toFixed(1)} s
              {pile.balls.length > 0 &&
                ` · ${pile.balls.length} ball${pile.balls.length > 1 ? "s" : ""}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function CubeCount() {
  const [level, setLevel] = useState<Difficulty>("normal");
  const [paint, setPaint] = useState<Paint>("stone");
  const [view, setView] = useState<"gallery" | "play">("gallery");
  const [base, setBase] = useState(4242);
  const [game, setGame] = useState(0);
  const rounds = LEVELS[level];
  const choice = <T extends string>(
    label: string,
    value: T,
    set: (v: T) => void,
    options: Array<[T, string]>,
  ) => (
    <div className="flex items-center gap-2">
      <span className="text-xs font-bold text-ink-soft">{label}</span>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => set(v)}
          className={`rounded-full px-3 py-1 text-sm font-bold ${v === value ? "bg-primary text-primary-foreground shadow-[0_3px_0_var(--edge)]" : "bg-secondary"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
  return (
    <div className={`cc-${paint} mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 px-5 py-6`}>
      <style>{STYLE}</style>
      <header className="relative">
        <div className="absolute top-0 right-0">
          <ThemeToggle />
        </div>
        <p className="text-xs font-bold text-ink-soft">
          MOCKUP · the difficulty, every round at once · round 3
        </p>
        <h1 className="text-4xl font-black tracking-tight">Count the cubes</h1>
        <p className={`mt-2 max-w-2xl text-ink-soft ${view === "play" ? "hidden" : ""}`}>
          Every pile is made from random numbers, on a floor grid. Each cube stands on the floor or
          on another cube, so the ones you can&apos;t see still count. The bouncing balls
          don&apos;t. 10 rounds, each harder. More right answers wins; the same, the faster.
        </p>
      </header>
      <div className={`${panel} flex flex-wrap items-center gap-x-6 gap-y-3 p-4`}>
        {choice("Difficulty", level, (v) => (setLevel(v), setView("gallery")), [
          ["easy", "Easy"],
          ["normal", "Normal"],
          ["hard", "Hard"],
        ])}
        {choice("Cubes", paint, setPaint, [
          ["stone", "Stone"],
          ["sky", "Sky"],
          ["butter", "Butter"],
        ])}
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={() => setBase(Math.floor(Math.random() * 1e6))}
            className="flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-sm font-bold shadow-[0_3px_0_var(--edge)]"
          >
            <Shuffle className="size-4" /> New piles
          </button>
          <button
            type="button"
            onClick={() => (setView("play"), setGame((g) => g + 1))}
            className="flex items-center gap-1.5 rounded-full bg-primary px-4 py-1 text-sm font-black text-primary-foreground shadow-[0_3px_0_var(--edge)]"
          >
            <Play className="size-4" /> Play 10 rounds
          </button>
          {view === "play" && (
            <button
              type="button"
              onClick={() => setView("gallery")}
              className="rounded-full bg-secondary px-3 py-1 text-sm font-bold"
            >
              Back to the gallery
            </button>
          )}
        </div>
      </div>
      <div className={`${panel} p-5`}>
        {view === "gallery" ? (
          <Gallery rounds={rounds} base={base} />
        ) : (
          <Game key={`${game}-${base}-${level}`} rounds={rounds} base={base} />
        )}
      </div>
    </div>
  );
}
