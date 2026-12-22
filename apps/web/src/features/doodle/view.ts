import type { Pt } from "@magnolia/shared";

/**
 * #80 P9: zoom and pan, your screen only (carried over from the mockup's Doodle.tsx: clampView, zoomAt, fit, the
 * pinch and Space-drag), as pure maths. A view is the page's scale `s` and its offset (tx, ty) in the page box's own
 * pixels (CSS `translate(tx, ty) scale(s)` from the top left), for a page shown at pw × ph.
 */
export interface View {
  s: number;
  tx: number;
  ty: number;
}

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
/** The − and + steps (and Ctrl/Cmd + − / =). */
export const ZOOM_OUT = 0.8;
export const ZOOM_IN = 1.25;
/** A new stroke point only once it's moved this much of the page (÷ the zoom). */
export const MIN_MOVE = 0.0012;

/** 100 %, not moved. */
export const FIT: View = { s: 1, tx: 0, ty: 0 };

const scale = (s: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s));

/** Holds the scale to 100–400 % and keeps the page covering its box (it can't be dragged away). */
export function clampView(v: View, pw: number, ph: number): View {
  const s = scale(v.s);
  return {
    s,
    tx: Math.min(0, Math.max(pw * (1 - s), v.tx)),
    ty: Math.min(0, Math.max(ph * (1 - s), v.ty)),
  };
}

/** Zooms by `f` round (cx, cy) in the box's pixels: the page point there stays put. */
export function zoomAt(v: View, f: number, cx: number, cy: number, pw: number, ph: number): View {
  const s = scale(v.s * f);
  return clampView(
    { s, tx: cx - ((cx - v.tx) * s) / v.s, ty: cy - ((cy - v.ty) * s) / v.s },
    pw,
    ph,
  );
}

/** Zooms by `f` round the middle (the buttons and keys: ×1.25, ×0.8). */
export const zoomBy = (v: View, f: number, pw: number, ph: number) =>
  zoomAt(v, f, pw / 2, ph / 2, pw, ph);

/** + is disabled at 400 %, − at 100 %. */
export const canZoomIn = (v: View) => v.s < ZOOM_MAX;
export const canZoomOut = (v: View) => v.s > ZOOM_MIN;

/** "{N}%". */
export const zoomPercent = (s: number) => Math.round(s * 100);

/** Ctrl/Cmd + the wheel: how much one wheel event zooms. */
export const wheelFactor = (deltaY: number) => Math.exp(-deltaY * 0.01);

/** Space-drag (and the wheel without Ctrl): the page moved by (dx, dy) from where the drag started. */
export const panView = (v0: View, dx: number, dy: number, pw: number, ph: number) =>
  clampView({ ...v0, tx: v0.tx + dx, ty: v0.ty + dy }, pw, ph);

export interface XY {
  x: number;
  y: number;
}
/** A pinch as it started: the fingers' distance, their middle (box pixels) and the view then. */
export interface Pinch {
  d0: number;
  m0: [number, number];
  v0: View;
}

/** Two fingers down (in the box's pixels). */
export function startPinch(a: XY, b: XY, v: View): Pinch {
  return { d0: Math.hypot(a.x - b.x, a.y - b.y), m0: [(a.x + b.x) / 2, (a.y + b.y) / 2], v0: v };
}

/** The fingers moved: scaled by how far apart they are now, and the page point under their middle follows it. */
export function pinchView(p: Pinch, a: XY, b: XY, pw: number, ph: number): View {
  const s = scale((p.v0.s * Math.hypot(a.x - b.x, a.y - b.y)) / p.d0);
  const m = [(a.x + b.x) / 2, (a.y + b.y) / 2] as const;
  const c = [(p.m0[0] - p.v0.tx) / p.v0.s, (p.m0[1] - p.v0.ty) / p.v0.s] as const;
  return clampView({ s, tx: m[0] - c[0] * s, ty: m[1] - c[1] * s }, pw, ph);
}

/** Where a point in the box's pixels is on the page, in page units (outside 0–1 when it's off the page). */
export function pagePoint(bx: number, by: number, v: View, pw: number, ph: number): Pt {
  return [(bx - v.tx) / (pw * v.s), (by - v.ty) / (ph * v.s)];
}

/** Whether the pointer has moved far enough from the stroke's last point to add a new one. */
export const farEnough = (last: Pt, p: Pt, s: number) =>
  Math.hypot(p[0] - last[0], p[1] - last[1]) > MIN_MOVE / s;
