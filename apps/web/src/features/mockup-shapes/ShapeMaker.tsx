"use client";

// MOCKUP (exp/shape-cut-mockups): can random shapes make a good game? A grid of shapes made from random numbers
// (easy, medium, hard: press New shapes for more, forever), and one to cut: drag one straight line across it, and
// the area on each side is counted. The perfect cut at the same angle is shown after.
import { COLOURS } from "@magnolia/shared";
import { RefreshCw, Scissors } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { panel } from "@/components/ui/styles";
import { drawShape, makeShape, mask, perfectCut, split, type Level, type Pt, type Shape } from "./shapes";

const BLUE = COLOURS.find((c) => c.id === "blue")!.colour;
const PINK = COLOURS.find((c) => c.id === "pink")!.colour;
const css = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "gray";
const LEVELS: Level[] = ["easy", "medium", "hard"];
const LABEL: Record<Level, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };
const newSeed = () => Math.floor(Math.random() * 2 ** 31);

function useCanvas(size: number, draw: (ctx: CanvasRenderingContext2D) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = c.height = size * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    draw(ctx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

/** Draws the shape in one colour, with the cards' edge under it. */
function paint(ctx: CanvasRenderingContext2D, s: Shape, size: number, colour: string) {
  const off = document.createElement("canvas");
  off.width = off.height = size;
  const o = off.getContext("2d")!;
  o.fillStyle = colour;
  drawShape(o, s, size);
  ctx.save();
  ctx.shadowColor = css("--edge");
  ctx.shadowOffsetY = 3;
  ctx.drawImage(off, 0, 0, size, size);
  ctx.restore();
}

function Tile({ seed, level, chosen, onPick }: { seed: number; level: Level; chosen: boolean; onPick: () => void }) {
  const shape = useMemo(() => makeShape(seed, level), [seed, level]);
  const ref = useCanvas(120, (ctx) => paint(ctx, shape, 120, css("--primary")), [shape]);
  return (
    <button
      type="button"
      onClick={onPick}
      className={`flex flex-col items-center gap-1 rounded-[18px] p-2 transition ${chosen ? "bg-primary/25 shadow-[0_0_0_2px_var(--primary)]" : "hover:bg-secondary"}`}
    >
      <canvas ref={ref} style={{ width: 120, height: 120 }} />
      <span className="text-[11px] font-bold text-ink-soft">{shape.kind}</span>
    </button>
  );
}

const SIZE = 420;
function CutBoard({ shape }: { shape: Shape }) {
  const m = useMemo(() => mask(shape, SIZE), [shape]);
  const [a, setA] = useState<Pt | null>(null);
  const [b, setB] = useState<Pt | null>(null);
  const [done, setDone] = useState(false);
  const [showBest, setShowBest] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => (setA(null), setB(null), setDone(false), setShowBest(false)), [shape]);
  const share = a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 4 ? split(m, SIZE, a, b) : null;
  const best = done && a && b ? perfectCut(m, SIZE, a, b) : null;

  const ref = useCanvas(
    SIZE,
    (ctx) => {
      const line = (p: Pt, q: Pt, colour: string, dash: number[] = []) => {
        const dx = q[0] - p[0];
        const dy = q[1] - p[1];
        const L = (SIZE * 2) / (Math.hypot(dx, dy) || 1);
        ctx.save();
        ctx.strokeStyle = colour;
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(p[0] - dx * L, p[1] - dy * L);
        ctx.lineTo(q[0] + dx * L, q[1] + dy * L);
        ctx.stroke();
        ctx.restore();
      };
      if (!done || !a || !b) {
        paint(ctx, shape, SIZE, css("--primary"));
        if (a && b) line(a, b, css("--foreground"), [8, 8]);
        return;
      }
      // Each side in its own colour.
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      const [ux, uy] = [dx / len, dy / len];
      const [nx, ny] = [-uy, ux];
      const L = SIZE * 3;
      for (const [sign, colour] of [
        [1, BLUE],
        [-1, PINK],
      ] as const) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(a[0] - ux * L, a[1] - uy * L);
        ctx.lineTo(a[0] + ux * L, a[1] + uy * L);
        ctx.lineTo(a[0] + ux * L + sign * nx * L, a[1] + uy * L + sign * ny * L);
        ctx.lineTo(a[0] - ux * L + sign * nx * L, a[1] - uy * L + sign * ny * L);
        ctx.closePath();
        ctx.clip();
        paint(ctx, shape, SIZE, colour);
        ctx.restore();
      }
      line(a, b, css("--foreground"));
      if (showBest && best) line(best[0], best[1], css("--primary"), [10, 8]);
    },
    [shape, a, b, done, showBest],
  );

  const at = (e: React.PointerEvent): Pt => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const left = share === null ? null : share * 100;
  const off = left === null ? null : Math.abs(left - 50);
  return (
    <div className="flex flex-col items-center gap-4">
      <canvas
        ref={ref}
        className={`touch-none rounded-[22px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] ${done ? "" : "cursor-crosshair"}`}
        style={{ width: SIZE, height: SIZE }}
        onPointerDown={(e) => {
          if (done) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setA(at(e));
          setB(at(e));
        }}
        onPointerMove={(e) => !done && a && e.currentTarget.hasPointerCapture(e.pointerId) && setB(at(e))}
        onPointerUp={() => {
          if (share === null) return setA(null);
          setDone(true);
        }}
      />
      <div className="flex h-16 items-center gap-6">
        {done && left !== null ? (
          <>
            <span className="text-3xl font-black tabular-nums" style={{ color: BLUE }}>
              {left.toFixed(1)}%
            </span>
            <span className="flex flex-col items-center">
              <span className="text-[11px] font-bold text-ink-soft">Off even by</span>
              <span className="rounded-full bg-primary px-3 py-0.5 font-mono text-lg font-black text-primary-foreground">
                {off!.toFixed(1)}
              </span>
            </span>
            <span className="text-3xl font-black tabular-nums" style={{ color: PINK }}>
              {(100 - left).toFixed(1)}%
            </span>
          </>
        ) : (
          <span className="flex items-center gap-2 text-sm font-bold text-ink-soft">
            <Scissors className="size-4" /> Drag one straight line across the shape: one cut, no take-backs
          </span>
        )}
      </div>
      {done && (
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => setShowBest((v) => !v)}
            className="rounded-full bg-secondary px-4 py-2 text-sm font-bold shadow-[0_3px_0_var(--edge)]"
          >
            {showBest ? "Hide" : "Show"} the perfect cut at this angle
          </button>
          <button
            type="button"
            onClick={() => (setA(null), setB(null), setDone(false), setShowBest(false))}
            className="rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground shadow-[0_3px_0_var(--edge)]"
          >
            Cut again
          </button>
        </div>
      )}
    </div>
  );
}

export function ShapeMaker() {
  const [level, setLevel] = useState<Level>("medium");
  const [seeds, setSeeds] = useState<number[]>(() => Array.from({ length: 12 }, (_, i) => 1000 + i * 7919));
  const [chosen, setChosen] = useState(0);
  const shape = useMemo(() => makeShape(seeds[chosen]!, level), [seeds, chosen, level]);
  // (Drawn in the browser only: the server has no canvas.)
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setReady(true), []);
  if (!ready) return null;
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-6 px-5 py-10">
      <header>
        <p className="text-xs font-bold text-ink-soft">MOCKUP · not a real page</p>
        <h1 className="text-4xl font-black tracking-tight">Random shapes, one cut</h1>
        <p className="mt-2 max-w-2xl text-ink-soft">
          Every shape here is made from random numbers (nothing drawn by hand, no AI). Press New shapes as often as you
          like. Pick one, then cut it: the area on each side is counted, pixel by pixel.
        </p>
      </header>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className={`${panel} flex flex-col gap-4 p-5`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex gap-2">
              {LEVELS.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLevel(l)}
                  aria-pressed={l === level}
                  className={`rounded-full px-4 py-1.5 text-sm font-bold ${l === level ? "bg-primary text-primary-foreground shadow-[0_3px_0_var(--edge)]" : "bg-secondary"}`}
                >
                  {LABEL[l]}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSeeds(Array.from({ length: 12 }, newSeed))}
              className="flex items-center gap-2 rounded-full bg-secondary px-4 py-1.5 text-sm font-bold shadow-[0_3px_0_var(--edge)]"
            >
              <RefreshCw className="size-4" /> New shapes
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {seeds.map((s, i) => (
              <Tile key={`${s}-${level}`} seed={s} level={level} chosen={i === chosen} onPick={() => setChosen(i)} />
            ))}
          </div>
          <p className="text-xs text-ink-soft">
            Seed {seeds[chosen]}: the room would send just this number, and both screens grow the same shape from it.
          </p>
        </div>
        <div className={`${panel} p-5`}>
          <CutBoard shape={shape} />
        </div>
      </div>
    </div>
  );
}
