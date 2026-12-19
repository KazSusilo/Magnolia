"use client";

// MOCKUP (exp/cube-count-mockups): count the cubes. A pile shows for a moment (it appears then goes, or flies across
// a window), you type how many cubes, hidden ones included. 10 rounds, each harder (bigger, taller, a shorter look,
// cubes hopping on top and on the floor). Scored at the end: more right answers wins; the same, the faster in total.
// Played here against a pretend partner.
import { COLOURS } from "@magnolia/shared";
import { Delete, Play, Shuffle } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { panel } from "@/components/ui/styles";
import { hiddenCount, makePile, ROUNDS, rng, type Pile } from "./piles";

type Show = "flash" | "fly";
type Look = "sugar" | "pastel";
const BLUE = COLOURS.find((c) => c.id === "blue")!.colour;
const PINK = COLOURS.find((c) => c.id === "pink")!.colour;
const PASTELS = ["var(--primary)", BLUE, PINK, COLOURS.find((c) => c.id === "violet")!.colour, COLOURS.find((c) => c.id === "baby-blue")!.colour];

const W = Math.cos(Math.PI / 6);
const H = 0.5;
type P2 = [number, number];
const P = (x: number, y: number, z: number): P2 => [(x - y) * W, (x + y) * H - z];
const poly = (pts: P2[]) => pts.map(([a, b]) => `${a.toFixed(3)},${b.toFixed(3)}`).join(" ");

const STYLE = `
@keyframes cc-hop { 0%, 100% { transform: translateY(0) } 45% { transform: translateY(-0.55px) } 55% { transform: translateY(-0.55px) } }
.cc-hop { animation: cc-hop 620ms cubic-bezier(.3,.7,.4,1) infinite; }
.cc-hop-slow { animation-duration: 800ms; animation-delay: 150ms; }
@media (prefers-reduced-motion: reduce) { .cc-hop { animation: none } }
@keyframes cc-fly { from { transform: translateX(-110%) } to { transform: translateX(110%) } }
@keyframes cc-flash { 0% { opacity: 0; transform: scale(.96) } 12% { opacity: 1; transform: scale(1) } 85% { opacity: 1 } 100% { opacity: 0 } }
`;

/** A pile, drawn back to front so nearer cubes cover the ones behind. */
export function CubePile({ pile, look, still = false }: { pile: Pile; look: Look; still?: boolean }) {
  const n = pile.heights.length;
  const maxZ = Math.max(...pile.heights.flat(), 1);
  const hop = new Set(pile.topHoppers.map(([x, y]) => `${x},${y}`));
  const floorHop = new Set(pile.floorHoppers.map(([x, y]) => `${x},${y}`));
  const cubes: Array<{ x: number; y: number; z: number; hops: "" | "top" | "floor" }> = [];
  for (let s = 0; s <= 2 * (n - 1); s++)
    for (let y = 0; y < n; y++) {
      const x = s - y;
      if (x < 0 || x >= n) continue;
      const h = pile.heights[y]![x]!;
      for (let z = 0; z < h; z++) {
        const key = `${x},${y}`;
        cubes.push({ x, y, z, hops: floorHop.has(key) ? "floor" : hop.has(key) && z === h - 1 ? "top" : "" });
      }
    }
  const pad = 0.3;
  const vb = [-n * W - pad, -maxZ - pad, 2 * n * W + 2 * pad, maxZ + 2 * n * H + 2 * pad];
  const colour = (x: number, y: number, z: number) =>
    look === "sugar" ? "var(--card)" : PASTELS[Math.floor(rng(x * 131 + y * 17 + z * 7 + 3)() * PASTELS.length)]!;
  return (
    <svg viewBox={vb.join(" ")} className="size-full" aria-hidden>
      {cubes.map(({ x, y, z, hops }) => {
        const c = colour(x, y, z);
        const line = look === "sugar" ? "color-mix(in oklch, var(--muted-foreground) 70%, var(--card))" : `color-mix(in oklch, ${c} 60%, black)`;
        const face = (pts: P2[], dark: number) => (
          <polygon
            points={poly(pts)}
            fill={dark ? `color-mix(in oklch, ${c} ${100 - dark}%, ${look === "sugar" ? "var(--muted-foreground)" : "black"})` : c}
            stroke={line}
            strokeWidth={0.035}
            strokeLinejoin="round"
          />
        );
        return (
          <g key={`${x},${y},${z}`} className={hops && !still ? `cc-hop ${hops === "floor" ? "cc-hop-slow" : ""}` : ""}>
            {face([P(x, y, z + 1), P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1)], 0)}
            {face([P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x + 1, y + 1, z), P(x + 1, y, z)], look === "sugar" ? 45 : 30)}
            {face([P(x, y + 1, z + 1), P(x + 1, y + 1, z + 1), P(x + 1, y + 1, z), P(x, y + 1, z)], look === "sugar" ? 22 : 16)}
          </g>
        );
      })}
    </svg>
  );
}

interface Answer {
  value: number | null;
  ms: number;
}
type Phase = "ready" | "show" | "answer" | "between" | "end";

function partnerAnswer(seed: number, count: number, round: number): Answer {
  const r = rng(seed * 7 + 11);
  const miss = r() < 0.25 + round * 0.05 ? (r() < 0.5 ? -1 : 1) * (1 + Math.floor(r() * 2)) : 0;
  return { value: Math.max(0, count + miss), ms: Math.round(2200 + r() * 3500 + round * 150) };
}

function Pad({ value, onChange, onLock }: { value: string; onChange: (v: string) => void; onLock: () => void }) {
  const key = (k: string) => (
    <button
      key={k}
      type="button"
      onClick={() => onChange((value + k).replace(/^0+(?=\d)/, "").slice(0, 3))}
      className="h-12 rounded-[16px] bg-card text-xl font-black shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)] active:translate-y-0.5"
    >
      {k}
    </button>
  );
  return (
    <div className="mx-auto grid w-full max-w-xs grid-cols-3 gap-2.5">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(key)}
      <button
        type="button"
        aria-label="Delete"
        onClick={() => onChange(value.slice(0, -1))}
        className="grid h-12 place-items-center rounded-[16px] bg-secondary shadow-[0_4px_0_var(--edge)]"
      >
        <Delete className="size-5" />
      </button>
      {key("0")}
      <button
        type="button"
        disabled={!value}
        onClick={onLock}
        className="h-12 rounded-[16px] bg-primary text-base font-black text-primary-foreground shadow-[0_4px_0_var(--edge)] disabled:opacity-40"
      >
        Lock in
      </button>
    </div>
  );
}

function Game({ show, look, base }: { show: Show; look: Look; base: number }) {
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [typed, setTyped] = useState("");
  const [mine, setMine] = useState<Answer[]>([]);
  const started = useRef(0);
  const round = ROUNDS[i]!;
  const pile = useMemo(() => makePile(base + i, round), [base, i, round]);

  useEffect(() => {
    if (phase === "ready") {
      const id = setTimeout(() => {
        started.current = performance.now();
        setPhase("show");
      }, 1400);
      return () => clearTimeout(id);
    }
    if (phase === "show") {
      const id = setTimeout(() => setPhase("answer"), round.showMs);
      return () => clearTimeout(id);
    }
    if (phase === "between") {
      const id = setTimeout(() => {
        if (i + 1 >= ROUNDS.length) return setPhase("end");
        setI(i + 1);
        setTyped("");
        setPhase("ready");
      }, 900);
      return () => clearTimeout(id);
    }
  }, [phase, i, round.showMs]);

  const lock = useCallback(() => {
    if (!typed) return;
    setMine((m) => [...m, { value: Number(typed), ms: Math.round(performance.now() - started.current) }]);
    setPhase("between");
  }, [typed]);
  useEffect(() => {
    if (phase !== "answer" && phase !== "show") return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) setTyped((v) => (v + e.key).replace(/^0+(?=\d)/, "").slice(0, 3));
      else if (e.key === "Backspace") setTyped((v) => v.slice(0, -1));
      else if (e.key === "Enter") {
        // (Not also pressing whichever button has focus, e.g. Play.)
        e.preventDefault();
        lock();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, lock]);

  if (phase === "end") return <End base={base} look={look} mine={mine} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between text-sm font-bold">
        <span>
          Round {i + 1} of {ROUNDS.length}
        </span>
        <span className="text-ink-soft">
          {(round.showMs / 1000).toFixed(1)} s look · {show === "fly" ? "flies past" : "then it's gone"}
        </span>
      </div>
      {/* The window: the same size all game; the pile shows only inside it. */}
      <div className="relative mx-auto aspect-[2/1] w-full max-w-2xl overflow-hidden rounded-[22px] bg-[color-mix(in_oklch,var(--primary)_10%,var(--card))] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]">
        {phase === "ready" && (
          <div className="absolute inset-0 grid place-items-center text-2xl font-black">Get ready…</div>
        )}
        {phase === "show" && (
          <div
            key={i}
            className={`absolute ${show === "fly" ? "inset-y-[8%] left-[32%] right-[32%]" : "inset-[6%]"}`}
            style={{
              animation: `${show === "fly" ? "cc-fly" : "cc-flash"} ${round.showMs}ms ${show === "fly" ? "linear" : "ease"} both`,
            }}
          >
            <CubePile pile={pile} look={look} />
          </div>
        )}
        {phase === "answer" && (
          <div className="absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">How many cubes?</div>
        )}
        {phase === "between" && (
          <div className="absolute inset-0 grid place-items-center text-2xl font-black">Locked in ✓</div>
        )}
      </div>
      <div className="flex h-12 items-center justify-center">
        <span className="min-w-24 rounded-full bg-secondary px-5 py-1.5 text-center font-mono text-3xl font-black tabular-nums">
          {typed || "–"}
        </span>
      </div>
      <Pad value={typed} onChange={setTyped} onLock={lock} />
      <p className="text-center text-xs text-ink-soft">You can type while it shows; your time runs from when it appears.</p>
    </div>
  );
}

function End({ base, look, mine }: { base: number; look: Look; mine: Answer[] }) {
  const rows = ROUNDS.map((round, i) => {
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
        <span className="text-xl text-ink-soft">/10</span>
      </span>
      <span className="font-mono text-sm font-bold text-ink-soft">{(t.ms / 1000).toFixed(1)} s in all</span>
    </div>
  );
  const answer = (a: Answer, count: number, colour: string) => (
    <span className="flex flex-col items-center leading-tight">
      <span className={`font-mono text-base font-black ${a.value === count ? "" : "line-through opacity-60"}`} style={{ color: colour }}>
        {a.value}
      </span>
      <span className="text-[10px] text-ink-soft">{(a.ms / 1000).toFixed(1)} s</span>
    </span>
  );
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-center text-2xl font-black">{youWin ? "You win!" : "Your partner wins"}</h2>
      <p className="text-center text-xs text-ink-soft">More right answers wins; the same number, the faster in total.</p>
      <div className="flex gap-3">
        {card("You", you, BLUE, youWin)}
        {card("Your partner", partner, PINK, !youWin)}
      </div>
      <div className="grid grid-cols-5 gap-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-col items-center gap-1 rounded-[14px] bg-card p-1.5 shadow-[0_0_0_2px_var(--border)]">
            <span className="text-[10px] font-bold text-ink-soft">Round {i + 1}</span>
            <div className="aspect-square w-full">
              <CubePile pile={r.pile} look={look} still />
            </div>
            <span className="rounded-full bg-primary px-2 font-mono text-sm font-black text-primary-foreground">{r.pile.count}</span>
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

function Gallery({ look, base }: { look: Look; base: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      {ROUNDS.map((round, i) => {
        const pile = makePile(base + i, round);
        return (
          <div key={i} className="flex flex-col items-center gap-1 rounded-[16px] bg-card p-2 shadow-[0_0_0_2px_var(--border)]">
            <span className="text-xs font-black">Round {i + 1}</span>
            <div className="aspect-square w-full">
              <CubePile pile={pile} look={look} />
            </div>
            <span className="rounded-full bg-primary px-2.5 font-mono text-sm font-black text-primary-foreground">
              {pile.count} cubes
            </span>
            <span className="text-center text-[10px] leading-tight text-ink-soft">
              {hiddenCount(pile)} hidden · {(round.showMs / 1000).toFixed(1)} s
              {pile.topHoppers.length + pile.floorHoppers.length > 0 &&
                ` · ${pile.topHoppers.length + pile.floorHoppers.length} hopping`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function CubeCount() {
  const [show, setShow] = useState<Show>("flash");
  const [look, setLook] = useState<Look>("pastel");
  const [view, setView] = useState<"gallery" | "play">("gallery");
  const [base, setBase] = useState(4242);
  const [game, setGame] = useState(0);
  const choice = <T extends string>(label: string, value: T, set: (v: T) => void, options: Array<[T, string]>) => (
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
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-5 px-5 py-10">
      <style>{STYLE}</style>
      <header>
        <p className="text-xs font-bold text-ink-soft">MOCKUP · not a real page</p>
        <h1 className="text-4xl font-black tracking-tight">Count the cubes</h1>
        <p className="mt-2 max-w-2xl text-ink-soft">
          Every pile is made from random numbers. Each cube stands on the floor or on another cube, so the ones you
          can&apos;t see still count. 10 rounds, each harder. More right answers wins; the same, the faster.
        </p>
      </header>
      <div className={`${panel} flex flex-wrap items-center gap-x-6 gap-y-3 p-4`}>
        {choice("Show it", show, setShow, [
          ["flash", "Appear, then gone"],
          ["fly", "Fly across"],
        ])}
        {choice("Cubes", look, setLook, [
          ["pastel", "Pastels"],
          ["sugar", "Sugar cubes"],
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
            <button type="button" onClick={() => setView("gallery")} className="rounded-full bg-secondary px-3 py-1 text-sm font-bold">
              Back to the gallery
            </button>
          )}
        </div>
      </div>
      <div className={`${panel} p-5`}>
        {view === "gallery" ? <Gallery look={look} base={base} /> : <Game key={`${game}-${base}`} show={show} look={look} base={base} />}
      </div>
    </div>
  );
}
