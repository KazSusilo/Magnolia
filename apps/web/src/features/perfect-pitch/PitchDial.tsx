"use client";

// MOCKUP (exp/perfect-pitch-mockups), round 4 (the owner: "instead of using just a regular slider, I want us to use a
// dial, as if we're tuning into the specific frequency"): turn it to tune, low at the left end, high at the right.
// Drag round it, scroll on it, or use the arrow keys. Two looks: a radio's tuning dial, or a knob.
import { useRef } from "react";

const START = -135;
const SWEEP = 270;
const rad = (d: number) => (d * Math.PI) / 180;
const onCircle = (r: number, deg: number, c = 120): [number, number] => [
  c + r * Math.sin(rad(deg)),
  c - r * Math.cos(rad(deg)),
];
const arc = (r: number, from: number, to: number) => {
  const [x1, y1] = onCircle(r, from);
  const [x2, y2] = onCircle(r, to);
  return `M${x1},${y1} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2},${y2}`;
};

export interface Needle {
  pos: number;
  colour: string;
  /** The note's (gold, longer); a guess's otherwise. */
  note?: boolean;
}

/** The dial itself, drawn: its scale, and any needles (one while you tune; three at the reveal). */
export function DialFace({
  needles,
  look,
  centre,
  size = "w-full",
}: {
  needles: Needle[];
  look: "radio" | "knob";
  centre?: React.ReactNode;
  size?: string;
}) {
  const id = "pp-dial-grad";
  return (
    <svg viewBox="0 0 240 240" className={`${size} select-none`} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#c9d8fb" />
          <stop offset="0.5" stopColor="#ffd43b" />
          <stop offset="1" stopColor="#ffc0dc" />
        </linearGradient>
      </defs>
      {/* The scale: a coloured arc, low to high, with ticks. */}
      <path d={arc(100, START, START + SWEEP)} fill="none" stroke={`url(#${id})`} strokeWidth="14" strokeLinecap="round" />
      {Array.from({ length: 28 }, (_, i) => {
        const d = START + (i / 27) * SWEEP;
        const big = i % 3 === 0;
        const [x1, y1] = onCircle(big ? 82 : 86, d);
        const [x2, y2] = onCircle(90, d);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--border)" strokeWidth={big ? 3 : 2} strokeLinecap="round" />;
      })}
      {look === "knob" ? (
        <>
          <circle cx="120" cy="120" r="66" fill="var(--card)" stroke="var(--border)" strokeWidth="3" />
          <circle cx="120" cy="124" r="62" fill="none" stroke="var(--edge)" strokeWidth="3" opacity="0.6" />
          {needles.map((n, i) => {
            const d = START + n.pos * SWEEP;
            const [x1, y1] = onCircle(36, d);
            const [x2, y2] = onCircle(n.note ? 64 : 58, d);
            const [bx, by] = onCircle(100, d);
            return (
              <g key={i}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={n.colour} strokeWidth={n.note ? 7 : 6} strokeLinecap="round" />
                <circle cx={bx} cy={by} r={n.note ? 10 : 9} fill={n.colour} stroke="white" strokeWidth="3" />
              </g>
            );
          })}
        </>
      ) : (
        <>
          {needles.map((n, i) => {
            const d = START + n.pos * SWEEP;
            const [x2, y2] = onCircle(n.note ? 98 : 92, d);
            return (
              <g key={i}>
                <line x1="120" y1="120" x2={x2} y2={y2} stroke={n.colour} strokeWidth={n.note ? 6 : 5} strokeLinecap="round" />
                <circle cx={x2} cy={y2} r={n.note ? 9 : 8} fill={n.colour} stroke="white" strokeWidth="3" />
              </g>
            );
          })}
          <circle cx="120" cy="120" r="14" fill="var(--foreground)" />
        </>
      )}
      <text x="40" y="214" fontSize="13" fontWeight="800" fill="var(--muted-foreground)">
        Low
      </text>
      <text x="200" y="214" fontSize="13" fontWeight="800" textAnchor="end" fill="var(--muted-foreground)">
        High
      </text>
      {centre !== undefined && (
        <foreignObject x="60" y={look === "knob" ? 100 : 150} width="120" height="40">
          <div className="grid h-full place-items-center">{centre}</div>
        </foreignObject>
      )}
    </svg>
  );
}

/** The dial you tune with. */
export function PitchDial({
  pos,
  onChange,
  onDrag,
  disabled,
  colour,
  look,
  hzText,
}: {
  pos: number;
  onChange: (p: number) => void;
  onDrag: (d: boolean) => void;
  disabled: boolean;
  colour: string;
  look: "radio" | "knob";
  hzText: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const at = (e: React.PointerEvent) => {
    const r = el.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    // (In the gap at the bottom: the nearer end.)
    if (deg > 135) deg = 135;
    if (deg < -135) deg = -135;
    onChange(Math.min(1, Math.max(0, (deg - START) / SWEEP)));
  };
  const step = (by: number) => onChange(Math.min(1, Math.max(0, pos + by)));
  return (
    <div
      ref={el}
      role="slider"
      aria-label="Pitch"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pos * 100)}
      aria-valuetext={hzText}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      className={`relative mx-auto aspect-square w-full max-w-[17rem] touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring ${disabled ? "" : "cursor-grab active:cursor-grabbing"}`}
      onPointerDown={(e) => {
        if (disabled) return;
        el.current!.setPointerCapture(e.pointerId);
        onDrag(true);
        at(e);
      }}
      onPointerMove={(e) => {
        if (!disabled && el.current!.hasPointerCapture(e.pointerId)) at(e);
      }}
      onPointerUp={() => onDrag(false)}
      onPointerCancel={() => onDrag(false)}
      onWheel={(e) => !disabled && step(e.deltaY > 0 ? -0.006 : 0.006)}
      onKeyDown={(e) => {
        if (disabled) return;
        const by = e.key === "PageUp" ? 0.05 : e.key === "PageDown" ? -0.05 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.004 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.004 : 0;
        if (!by) return;
        e.preventDefault();
        onDrag(true);
        step(by);
      }}
      onKeyUp={() => onDrag(false)}
    >
      <DialFace
        needles={[{ pos, colour }]}
        look={look}
        centre={<span className="font-mono text-base font-black text-foreground">{hzText}</span>}
      />
    </div>
  );
}
