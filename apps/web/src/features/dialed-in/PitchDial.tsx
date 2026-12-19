"use client";

// Dialed In's dial (#65 P13), carried over from the mockup (exp/perfect-pitch-mockups, PitchDial.tsx): the owner's
// dial B, round 5-6, "a solid dial where there's options around it with a lil arrow or indicator of where you're
// at": a solid knob with a raised pointer, the pitches marked round the outside, the Hz in the middle. The same dial
// shows where everyone landed at the reveal. (The mockup's three other dials, never picked, are left out.)
import { dialToHz, PITCH_HIGH_HZ, PITCH_LOW_HZ } from "@magnolia/shared";
import { useRef, useState } from "react";

export interface Mark {
  pos: number;
  colour: string;
  /** The note's (bigger, yellow); someone's guess otherwise. */
  note?: boolean;
}

const C = 120;
const rad = (d: number) => (d * Math.PI) / 180;
// (Rounded: the server and the browser work out sines a hair differently, which broke the page's hydration.)
const r2 = (v: number) => Math.round(v * 100) / 100;
const at = (r: number, deg: number): [number, number] => [
  r2(C + r * Math.sin(rad(deg))),
  r2(C - r * Math.cos(rad(deg))),
];
/** The scale's angle for a pitch: -135° low to 135° high. */
const scaleDeg = (p: number) => -135 + p * 270;

/** A small arrowhead pointing in at the dial, at `deg`, just outside radius `r`. */
function Arrow({
  deg,
  r,
  colour,
  big,
  scale = 1,
}: {
  deg: number;
  r: number;
  colour: string;
  big?: boolean;
  scale?: number;
}) {
  const s = (big ? 1.35 : 1) * scale;
  const [tx, ty] = at(r, deg);
  const [lx, ly] = at(r + 16 * s, deg - 6 * s);
  const [rx, ry] = at(r + 16 * s, deg + 6 * s);
  return (
    <path
      d={`M${tx},${ty} L${lx},${ly} L${rx},${ry} Z`}
      fill={colour}
      stroke="var(--card)"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />
  );
}

/**
 * The dial, drawn. `pos` is where it's turned to (yours while tuning; at the reveal, the note). `marks` are every
 * arrow to show (yours while tuning; the note, you and your partner at the reveal). `labels` are pitches to write
 * round it (as positions 0-1 with their text).
 */
export function DialFace({
  pos,
  marks,
  labels,
  centre,
  size = "w-full",
  dim = false,
  glide = true,
}: {
  dim?: boolean;
  /**
   * The knob glides to each new turn (450 ms). Off where the turn changes every frame (the page's picture): a glide
   * restarted every frame never gets anywhere, so the knob lagged behind its arrow (the owner, #66).
   */
  glide?: boolean;
  pos: number;
  marks: Mark[];
  labels: Array<[number, string]>;
  centre?: React.ReactNode;
  size?: string;
}) {
  const disc = "var(--card)";
  const rim = "var(--border)";
  const shade = "var(--edge)";
  return (
    <svg
      viewBox={labels.length ? "-28 -28 296 296" : "-20 -26 280 262"}
      className={`${size} select-none`}
      aria-hidden
    >
      {/* (Dimmed at the reveal: only where everyone landed stands out.) */}
      <g opacity={dim ? 0.4 : 1}>
        {labels.map(([p, text]) => {
          const [x, y] = at(136, scaleDeg(p));
          return (
            <text
              key={text}
              x={x}
              y={y + 5}
              textAnchor="middle"
              fontSize="15"
              fontWeight="800"
              fill="var(--muted-foreground)"
            >
              {text}
            </text>
          );
        })}
        {Array.from({ length: 28 }, (_, i) => {
          const d = scaleDeg(i / 27);
          const [x1, y1] = at(92, d);
          const [x2, y2] = at(99, d);
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={rim}
              strokeWidth={i % 3 === 0 ? 3 : 1.5}
              strokeLinecap="round"
            />
          );
        })}
        <circle cx={C} cy={C + 5} r="84" fill={shade} opacity="0.6" />
        <circle cx={C} cy={C} r="84" fill={disc} stroke={rim} strokeWidth="4" />
        {/* The knob's grip: little ridges round its edge, turning with it. */}
        <g
          data-testid="dial-grip"
          style={{
            transform: `rotate(${scaleDeg(pos)}deg)`,
            transformOrigin: `${C}px ${C}px`,
            transition: glide ? "transform 450ms cubic-bezier(.2,.7,.3,1)" : "none",
          }}
        >
          {Array.from({ length: 36 }, (_, i) => {
            const [x1, y1] = at(76, i * 10);
            const [x2, y2] = at(83, i * 10);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={rim} strokeWidth="2" />;
          })}
          <rect x={C - 4} y={C - 72} width="8" height="26" rx="4" fill="var(--foreground)" />
        </g>
      </g>
      {/* (The note's bigger arrow drawn first, behind: a guess on top of it still shows, framed by the note's yellow.) */}
      {[...marks]
        .sort((a, b) => Number(!!b.note) - Number(!!a.note))
        .map((m, i) => (
          <Arrow
            key={i}
            deg={scaleDeg(m.pos)}
            r={100}
            colour={m.colour}
            big={m.note}
            scale={labels.length ? 1 : 1.5}
          />
        ))}
      {centre !== undefined && (
        <foreignObject x="60" y="100" width="120" height="40">
          <div className="grid h-full place-items-center">{centre}</div>
        </foreignObject>
      )}
    </svg>
  );
}

/** The dial you tune with: drag it round, scroll on it, or use the keys. Turning right is higher. */
export function PitchDial({
  pos,
  onChange,
  disabled,
  colour,
  hzText,
  labels,
}: {
  pos: number;
  onChange: (p: number) => void;
  disabled: boolean;
  colour: string;
  hzText: string;
  labels: Array<[number, string]>;
}) {
  const el = useRef<HTMLDivElement>(null);
  // (While you drag, the knob follows your finger exactly: a glide restarted on every move lagged behind, #66.)
  const [dragging, setDragging] = useState(false);
  const angle = (e: React.PointerEvent) => {
    const r = el.current!.getBoundingClientRect();
    return (
      (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) *
        180) /
      Math.PI
    );
  };
  const clamp = (p: number) => Math.min(1, Math.max(0, p));
  // Turned to where you point.
  const move = (e: React.PointerEvent) =>
    onChange(clamp((Math.max(-135, Math.min(135, angle(e))) + 135) / 270));
  const step = (by: number) => onChange(clamp(pos + by));
  // #65: the arrows move exactly 1 Hz (from the whole Hz shown), so any Hz can be reached.
  const nudge = (dir: 1 | -1) => {
    const next = Math.min(PITCH_HIGH_HZ, Math.max(PITCH_LOW_HZ, Math.round(dialToHz(pos)) + dir));
    onChange(clamp(Math.log(next / PITCH_LOW_HZ) / Math.log(PITCH_HIGH_HZ / PITCH_LOW_HZ)));
  };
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
      className={`relative mx-auto aspect-square w-full max-w-[16rem] touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring ${disabled ? "" : "cursor-grab active:cursor-grabbing"}`}
      onPointerDown={(e) => {
        if (disabled) return;
        el.current!.setPointerCapture?.(e.pointerId);
        setDragging(true);
        move(e);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onLostPointerCapture={() => setDragging(false)}
      onPointerMove={(e) => {
        if (!disabled && el.current!.hasPointerCapture?.(e.pointerId)) move(e);
      }}
      onWheel={(e) => !disabled && step(e.deltaY > 0 ? -0.005 : 0.005)}
      onKeyDown={(e) => {
        if (disabled) return;
        const arrow =
          e.key === "ArrowRight" || e.key === "ArrowUp"
            ? 1
            : e.key === "ArrowLeft" || e.key === "ArrowDown"
              ? -1
              : 0;
        const by = e.key === "PageUp" ? 0.05 : e.key === "PageDown" ? -0.05 : 0;
        if (!arrow && !by) return;
        e.preventDefault();
        if (arrow) nudge(arrow);
        else step(by);
      }}
    >
      <DialFace
        pos={pos}
        glide={!dragging}
        marks={[{ pos, colour }]}
        labels={labels}
        centre={<span className="font-mono text-base font-black text-foreground">{hzText}</span>}
      />
    </div>
  );
}
