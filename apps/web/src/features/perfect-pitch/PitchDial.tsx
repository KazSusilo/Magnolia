"use client";

// MOCKUP (exp/perfect-pitch-mockups), round 5 (the owner: "a solid dial where there's options around it with a lil
// arrow or indicator of where you're at… you can move the dial around and you can see the Hz you're at"). Four ideas,
// all solid dials you turn, the Hz in the middle; the same dial shows where everyone landed at the reveal.
//   A "safe"  : a combination-lock dial: the disc turns under a fixed arrow; Hz marked round the disc.
//   B "knob"  : a solid knob with a raised pointer; the Hz marked round the outside.
//   C "ring"  : a solid knob in a ring of lights; the lights fill up to where you are.
//   D "jog"   : a big wheel with a finger dip, turned round and round (3 turns, low to high) for fine tuning; a
//               little arrow on the scale outside shows where you are.
import { useRef } from "react";

export type DialLook = "safe" | "knob" | "ring" | "jog";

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
const at = (r: number, deg: number): [number, number] => [r2(C + r * Math.sin(rad(deg))), r2(C - r * Math.cos(rad(deg)))];
/** The fixed scale's angle for a pitch (B, C, D): -135° low to 135° high. */
const scaleDeg = (p: number) => -135 + p * 270;
/** How far the safe's disc turns from low to high, and the jog wheel's. */
const SAFE_TURN = 300;
const JOG_TURN = 1080;

/** A small arrowhead pointing in at the dial, at `deg`, just outside radius `r`. */
function Arrow({ deg, r, colour, big, scale = 1 }: { deg: number; r: number; colour: string; big?: boolean; scale?: number }) {
  const s = (big ? 1.35 : 1) * scale;
  const [tx, ty] = at(r, deg);
  const [lx, ly] = at(r + 16 * s, deg - 6 * s);
  const [rx, ry] = at(r + 16 * s, deg + 6 * s);
  return <path d={`M${tx},${ty} L${lx},${ly} L${rx},${ry} Z`} fill={colour} stroke="var(--card)" strokeWidth="2.5" strokeLinejoin="round" />;
}

/**
 * The dial, drawn. `pos` is where it's turned to (yours while tuning; at the reveal, the note). `marks` are every
 * indicator to show (yours while tuning; the note, you and your partner at the reveal). `labels` are pitches to write
 * round it (as positions 0–1 with their text).
 */
export function DialFace({
  look,
  pos,
  marks,
  labels,
  centre,
  size = "w-full",
  dim = false,
}: {
  dim?: boolean;
  look: DialLook;
  pos: number;
  marks: Mark[];
  labels: Array<[number, string]>;
  centre?: React.ReactNode;
  size?: string;
}) {
  const disc = "var(--card)";
  const rim = "var(--border)";
  const shade = "var(--edge)";
  const markers = (r: number, deg: (m: Mark) => number) =>
    // (The note's bigger arrow drawn first, behind: a guess on top of it still shows, framed by the note's yellow.)
    [...marks].sort((a, b) => Number(!!b.note) - Number(!!a.note)).map((m, i) => <Arrow key={i} deg={deg(m)} r={r} colour={m.colour} big={m.note} scale={labels.length ? 1 : 1.9} />);
  return (
    <svg viewBox={labels.length ? "-28 -28 296 296" : "-20 -20 280 280"} className={`${size} select-none`} aria-hidden>
      {look === "safe" && (
        <>
          <g style={{ transform: `rotate(${pos * SAFE_TURN}deg)`, transformOrigin: `${C}px ${C}px`, transition: "transform 60ms linear" }}>
            <circle cx={C} cy={C} r="100" fill={disc} stroke={rim} strokeWidth="4" />
            <circle cx={C} cy={C + 4} r="100" fill="none" stroke={shade} strokeWidth="4" opacity="0.5" />
            {Array.from({ length: 61 }, (_, i) => {
              const d = -(i / 60) * SAFE_TURN;
              const big = i % 5 === 0;
              const [x1, y1] = at(big ? 82 : 88, d);
              const [x2, y2] = at(96, d);
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={big ? "var(--foreground)" : rim} strokeWidth={big ? 2.5 : 1.5} strokeLinecap="round" />;
            })}
            {labels.map(([p, text]) => {
              const [x, y] = at(68, -p * SAFE_TURN);
              return (
                <text key={text} x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--muted-foreground)" transform={`rotate(${-p * SAFE_TURN} ${x} ${y})`}>
                  {text}
                </text>
              );
            })}
            <circle cx={C} cy={C} r="44" fill="var(--secondary)" />
          </g>
          {/* Where each lands, on the fixed rim: the note under the top arrow at the reveal. */}
          {markers(104, (m) => (pos - m.pos) * SAFE_TURN)}
        </>
      )}
      {(look === "knob" || look === "ring") && (
        <>
          {/* (Dimmed at the reveal: only where everyone landed stands out.) */}
          <g opacity={dim ? 0.4 : 1}>
          {look === "ring" &&
            Array.from({ length: 31 }, (_, i) => {
              const p = i / 30;
              const [x, y] = at(108, scaleDeg(p));
              const mine = marks.find((m) => !m.note);
              const lit = mine ? p <= mine.pos + 0.0001 : false;
              return <circle key={i} cx={x} cy={y} r="4.2" fill={lit ? (mine?.colour ?? "var(--primary)") : "var(--secondary)"} stroke={rim} strokeWidth="1" />;
            })}
          {look === "knob" &&
            labels.map(([p, text]) => {
              const [x, y] = at(136, scaleDeg(p));
              return (
                <text key={text} x={x} y={y + 5} textAnchor="middle" fontSize="15" fontWeight="800" fill="var(--muted-foreground)">
                  {text}
                </text>
              );
            })}
          {look === "knob" &&
            Array.from({ length: 28 }, (_, i) => {
              const d = scaleDeg(i / 27);
              const [x1, y1] = at(92, d);
              const [x2, y2] = at(99, d);
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={rim} strokeWidth={i % 3 === 0 ? 3 : 1.5} strokeLinecap="round" />;
            })}
          <circle cx={C} cy={C + 5} r="84" fill={shade} opacity="0.6" />
          <circle cx={C} cy={C} r="84" fill={disc} stroke={rim} strokeWidth="4" />
          {/* The knob's grip: little ridges round its edge, turning with it. */}
          <g style={{ transform: `rotate(${scaleDeg(pos)}deg)`, transformOrigin: `${C}px ${C}px`, transition: "transform 450ms cubic-bezier(.2,.7,.3,1)" }}>
            {Array.from({ length: 36 }, (_, i) => {
              const [x1, y1] = at(76, i * 10);
              const [x2, y2] = at(83, i * 10);
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={rim} strokeWidth="2" />;
            })}
            <rect x={C - 4} y={C - 72} width="8" height="26" rx="4" fill="var(--foreground)" />
          </g>
          </g>
          {look === "knob" && markers(100, (m) => scaleDeg(m.pos))}
          {look === "ring" && marks.filter((m) => m.note || marks.length > 1).length > 1 && markers(118, (m) => scaleDeg(m.pos))}
        </>
      )}
      {look === "jog" && (
        <>
          {/* The fixed scale outside, its arrows showing where each is. */}
          <path d={`M${at(110, -135).join(",")} A110,110 0 1 1 ${at(110, 135).join(",")}`} fill="none" stroke="var(--secondary)" strokeWidth="6" strokeLinecap="round" />
          {markers(112, (m) => scaleDeg(m.pos))}
          <circle cx={C} cy={C + 5} r="92" fill={shade} opacity="0.6" />
          <circle cx={C} cy={C} r="92" fill={disc} stroke={rim} strokeWidth="4" />
          <g style={{ transform: `rotate(${pos * JOG_TURN}deg)`, transformOrigin: `${C}px ${C}px` }}>
            {Array.from({ length: 48 }, (_, i) => {
              const [x1, y1] = at(84, i * 7.5);
              const [x2, y2] = at(90, i * 7.5);
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={rim} strokeWidth="2" />;
            })}
            {/* The finger dip. */}
            <circle cx={at(62, 0)[0]} cy={at(62, 0)[1]} r="13" fill="var(--secondary)" stroke={rim} strokeWidth="2.5" />
          </g>
        </>
      )}
      {centre !== undefined && (
        <foreignObject x="60" y="100" width="120" height="40">
          <div className="grid h-full place-items-center">{centre}</div>
        </foreignObject>
      )}
    </svg>
  );
}

/** The dial you tune with: drag it round, scroll on it, or use the arrow keys. Turning right is higher. */
export function PitchDial({
  pos,
  onChange,
  onDrag,
  disabled,
  colour,
  look,
  hzText,
  labels,
}: {
  pos: number;
  onChange: (p: number) => void;
  onDrag: (d: boolean) => void;
  disabled: boolean;
  colour: string;
  look: DialLook;
  hzText: string;
  labels: Array<[number, string]>;
}) {
  const el = useRef<HTMLDivElement>(null);
  const last = useRef<number | null>(null);
  const angle = (e: React.PointerEvent) => {
    const r = el.current!.getBoundingClientRect();
    return (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI;
  };
  const clamp = (p: number) => Math.min(1, Math.max(0, p));
  const move = (e: React.PointerEvent, first: boolean) => {
    const a = angle(e);
    if (look === "safe" || look === "jog") {
      // Turned by how far you drag round it (the disc follows your finger).
      if (!first && last.current !== null) {
        let d = a - last.current;
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        onChange(clamp(pos + d / (look === "safe" ? SAFE_TURN : JOG_TURN)));
      }
      last.current = a;
    } else {
      // Turned to where you point.
      onChange(clamp((Math.max(-135, Math.min(135, a)) + 135) / 270));
    }
  };
  const step = (by: number) => onChange(clamp(pos + by));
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
        el.current!.setPointerCapture(e.pointerId);
        onDrag(true);
        last.current = null;
        move(e, true);
      }}
      onPointerMove={(e) => {
        if (!disabled && el.current!.hasPointerCapture(e.pointerId)) move(e, false);
      }}
      onPointerUp={() => {
        last.current = null;
        onDrag(false);
      }}
      onPointerCancel={() => onDrag(false)}
      onWheel={(e) => !disabled && step(e.deltaY > 0 ? -0.005 : 0.005)}
      onKeyDown={(e) => {
        if (disabled) return;
        const by = e.key === "PageUp" ? 0.05 : e.key === "PageDown" ? -0.05 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.004 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.004 : 0;
        if (!by) return;
        e.preventDefault();
        step(by);
      }}
    >
      <DialFace
        look={look}
        pos={pos}
        marks={[{ pos, colour }]}
        labels={labels}
        centre={<span className="font-mono text-base font-black text-foreground">{hzText}</span>}
      />
    </div>
  );
}
