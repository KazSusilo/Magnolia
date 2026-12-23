"use client";

// #82 (P18, P19): a picture or a selection being placed, carried over from the mockup's Doodle.tsx `Placed`
// (exp/doodle-mockups): drag it to move, a corner to resize (round its middle, its shape kept, at least 3 % wide),
// the round handle to turn it, with the angle showing while you turn (it clicks to square within 0.07 rad of 0°,
// 90°, 180° and 270°). Its geometry is in page units (x and w across, y and h down), as the mockup's.
import { INK } from "@magnolia/shared";
import { RotateCw } from "lucide-react";
import { useRef } from "react";

/** A selection's box at least this much of the page each way (P18). */
export const MIN_BOX = 0.01;
/** Resized, at least this wide (P18). */
export const MIN_WIDE = 0.03;
/** A press moves it only once the pointer has gone this far (CSS px): a click alone lifts nothing (the review). */
export const DRAG_PX = 3;
/** The turn snaps to square within this (about 4°). */
export const SNAP_RAD = 0.07;

export type Geom = { x: number; y: number; w: number; h: number; rot: number };

/** Whole degrees, 0–359 (the angle chip). */
export const deg = (rad: number) => ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360;

export function Placed({
  p,
  sel,
  src,
  passThrough,
  hint,
  colour,
  onStart,
  onChange,
  angle,
  onTurning,
  rect,
}: {
  p: Geom;
  /** A selection (not a picture). */
  sel: boolean;
  /** What it shows: the picture, or the lifted pixels (null: an unlifted selection's box). */
  src: string | null;
  /** (The bucket over a selection's box: clicks go through to the page, to fill it.) */
  passThrough: boolean;
  /** (A magic-wand selection: a tinted picture of the pixels it picked.) */
  hint?: string;
  /** Your room colour (the outline and the handles). */
  colour: string;
  onStart: () => void;
  onChange: (g: Partial<Geom>) => void;
  angle: boolean;
  onTurning: (on: boolean) => void;
  rect: () => DOMRect;
}) {
  const drag = useRef<{
    kind: "move" | "size" | "turn";
    x: number;
    y: number;
    g: Geom;
    /** It has really moved (and `onStart` has lifted it). */
    on: boolean;
  } | null>(null);
  const start = (kind: "move" | "size" | "turn", e: React.PointerEvent) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // (A pointer the browser no longer has.)
    }
    drag.current = {
      kind,
      x: e.clientX,
      y: e.clientY,
      g: { x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot },
      on: false,
    };
    if (kind === "turn") onTurning(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
      d.on = true;
      onStart();
    }
    const r = rect();
    const q = d.g;
    const cx = r.left + (q.x + q.w / 2) * r.width;
    const cy = r.top + (q.y + q.h / 2) * r.height;
    if (d.kind === "move")
      return onChange({
        x: q.x + (e.clientX - d.x) / r.width,
        y: q.y + (e.clientY - d.y) / r.height,
      });
    if (d.kind === "size") {
      const f =
        Math.hypot(e.clientX - cx, e.clientY - cy) / Math.max(1, Math.hypot(d.x - cx, d.y - cy));
      const w = Math.max(MIN_WIDE, q.w * f);
      const h = (q.h * w) / q.w;
      return onChange({ w, h, x: q.x + q.w / 2 - w / 2, y: q.y + q.h / 2 - h / 2 });
    }
    let a = Math.atan2(e.clientY - cy, e.clientX - cx) + Math.PI / 2;
    const square = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(a - square) < SNAP_RAD) a = square;
    onChange({ rot: a });
  };
  const end = () => {
    if (drag.current?.kind === "turn") onTurning(false);
    drag.current = null;
  };
  const on = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };
  const corner = (cls: string, cur: string, which: string) => (
    <span
      data-corner={which}
      onPointerDown={(e) => start("size", e)}
      {...on}
      className={`pointer-events-auto absolute size-4 rounded-[5px] border-2 bg-white ${cls}`}
      style={{ borderColor: colour, cursor: cur, transform: "scale(var(--inv))" }}
    />
  );
  return (
    <>
      <div
        data-placed
        className={`absolute z-10 touch-none ${passThrough ? "pointer-events-none" : ""}`}
        style={{
          left: `${p.x * 100}%`,
          top: `${p.y * 100}%`,
          width: `${p.w * 100}%`,
          height: `${p.h * 100}%`,
          transform: `rotate(${p.rot}rad)`,
        }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- (a picture made on this page, never fetched)
          <img
            src={src}
            alt={sel ? "What you selected" : "The picture you're adding"}
            draggable={false}
            onPointerDown={(e) => start("move", e)}
            {...on}
            className="size-full cursor-move select-none"
            style={{ outline: sel ? `2px dashed ${colour}` : `2.5px solid ${colour}` }}
          />
        ) : (
          <div
            onPointerDown={(e) => start("move", e)}
            {...on}
            className={`size-full border-2 border-dashed ${passThrough ? "" : "cursor-move"}`}
            style={{
              borderColor: colour,
              background: hint
                ? `url(${hint}) 0 0 / 100% 100%`
                : `color-mix(in srgb, ${colour} 5%, transparent)`,
            }}
          />
        )}
        {!passThrough && (
          <>
            {corner("-top-2 -left-2", "nwse-resize", "tl")}
            {corner("-top-2 -right-2", "nesw-resize", "tr")}
            {corner("-bottom-2 -left-2", "nesw-resize", "bl")}
            {corner("-right-2 -bottom-2", "nwse-resize", "br")}
            <span
              aria-hidden
              className="absolute -top-6 left-1/2 h-6 w-0.5 -translate-x-1/2"
              style={{ background: colour }}
            />
            <span
              role="button"
              aria-label={sel ? "Turn the selection" : "Turn the picture"}
              onPointerDown={(e) => start("turn", e)}
              {...on}
              className="absolute -top-11 left-1/2 grid size-7 -translate-x-1/2 cursor-grab place-items-center rounded-full border-2 bg-white"
              style={{ borderColor: colour, color: INK }}
            >
              <RotateCw aria-hidden className="size-4" />
            </span>
          </>
        )}
      </div>
      {angle && (
        <span
          data-angle
          className="pointer-events-none absolute z-20 rounded-full bg-foreground px-2.5 py-1 text-sm font-extrabold text-background tabular-nums shadow-[0_2px_8px_rgb(0_0_0/0.3)]"
          style={{
            left: `${(p.x + p.w / 2) * 100}%`,
            top: `${(p.y + p.h / 2) * 100}%`,
            transform: "translate(-50%, -50%) scale(var(--inv))",
          }}
        >
          {deg(p.rot)}°
        </span>
      )}
    </>
  );
}
