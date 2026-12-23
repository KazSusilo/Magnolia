import { describe, expect, it } from "vitest";
import {
  canZoomIn,
  canZoomOut,
  clampView,
  farEnough,
  FIT,
  panView,
  pagePoint,
  pinchView,
  startPinch,
  wheelFactor,
  zoomAt,
  zoomBy,
  zoomPercent,
  type View,
} from "./view";

/**
 * #80 P9: zoom and pan on your own screen, and where a pointer lands on the page (P3), as the mockup's Doodle.tsx
 * (clampView, zoomAt, fit, the pinch, Space-drag, the 0.0012 rule). Pure maths: a view is the page's scale `s` and its
 * offset (tx, ty) in the page box's pixels, for a page shown at pw × ph. Numbers are the spec's, written out.
 */

const PW = 800;
const PH = 600;

describe("#80 P9: zoom, 100 % to 400 %", () => {
  it("Fit is 100 %, not moved", () => {
    expect(FIT).toEqual({ s: 1, tx: 0, ty: 0 });
  });

  it("×1.25 round the middle", () => {
    expect(zoomBy(FIT, 1.25, PW, PH)).toEqual({ s: 1.25, tx: -100, ty: -75 });
  });

  it("×0.8 round the middle", () => {
    const v = zoomBy({ s: 2, tx: -400, ty: -300 }, 0.8, PW, PH);
    expect(v.s).toBeCloseTo(1.6, 12);
    expect(v.tx).toBeCloseTo(-240, 9);
    expect(v.ty).toBeCloseTo(-180, 9);
  });

  it("round a point: the point under the pointer stays put", () => {
    const v = zoomAt(FIT, 2, 200, 150, PW, PH);
    expect(v).toEqual({ s: 2, tx: -200, ty: -150 });
    // The page point that was at (200, 150) is still there.
    expect(pagePoint(200, 150, v, PW, PH)).toEqual([0.25, 0.25]);
  });

  it("100 %: one step out is refused (stays at 100 %), and − is disabled", () => {
    expect(canZoomOut(FIT)).toBe(false);
    expect(zoomBy(FIT, 0.8, PW, PH)).toEqual({ s: 1, tx: 0, ty: 0 });
    expect(canZoomOut({ s: 1.25, tx: -100, ty: -75 })).toBe(true);
  });

  it("400 %: one step in is refused (stays at 400 %), and + is disabled", () => {
    const max: View = { s: 4, tx: -1200, ty: -900 };
    expect(canZoomIn(max)).toBe(false);
    expect(zoomBy(max, 1.25, PW, PH)).toEqual(max);
    expect(canZoomIn({ s: 3.9, tx: 0, ty: 0 })).toBe(true);
  });

  it("seven ×1.25 steps from 100 % land exactly on 400 %, never past it", () => {
    let v = FIT;
    for (let i = 0; i < 6; i++) v = zoomBy(v, 1.25, PW, PH);
    expect(v.s).toBeCloseTo(3.814697265625, 12);
    expect(canZoomIn(v)).toBe(true);
    v = zoomBy(v, 1.25, PW, PH);
    expect(v.s).toBe(4);
    // Still centred: the middle of the page is in the middle of the box.
    const [mx, my] = pagePoint(400, 300, v, PW, PH);
    expect(mx).toBeCloseTo(0.5, 12);
    expect(my).toBeCloseTo(0.5, 12);
  });

  it("the percentage shown is rounded", () => {
    expect(zoomPercent(1)).toBe(100);
    expect(zoomPercent(1.25 ** 3)).toBe(195);
    expect(zoomPercent(4)).toBe(400);
  });

  it("Ctrl+wheel: a wheel step zooms by e^(−deltaY × 0.01)", () => {
    expect(wheelFactor(100)).toBeCloseTo(Math.exp(-1), 12);
    expect(wheelFactor(-50)).toBeCloseTo(Math.exp(0.5), 12);
  });
});

describe("#80 P9: the page can't be dragged away", () => {
  it("the scale is held to 1–4", () => {
    expect(clampView({ s: 0.5, tx: 0, ty: 0 }, PW, PH).s).toBe(1);
    expect(clampView({ s: 9, tx: 0, ty: 0 }, PW, PH).s).toBe(4);
  });

  it("the page's edges never come inside the box", () => {
    expect(clampView({ s: 2, tx: 50, ty: 40 }, PW, PH)).toEqual({ s: 2, tx: 0, ty: 0 });
    expect(clampView({ s: 2, tx: -900, ty: -700 }, PW, PH)).toEqual({ s: 2, tx: -800, ty: -600 });
    expect(clampView({ s: 2, tx: -300, ty: -200 }, PW, PH)).toEqual({ s: 2, tx: -300, ty: -200 });
  });

  it("at 100 % nothing moves", () => {
    expect(clampView({ s: 1, tx: -30, ty: 20 }, PW, PH)).toEqual({ s: 1, tx: 0, ty: 0 });
  });
});

describe("#80 P9: Space-drag (and the wheel) pan", () => {
  it("moves the page by the drag", () => {
    expect(panView({ s: 2, tx: -400, ty: -300 }, 100, 50, PW, PH)).toEqual({
      s: 2,
      tx: -300,
      ty: -250,
    });
  });

  it("stops at the page's edges", () => {
    expect(panView({ s: 2, tx: -400, ty: -300 }, 1000, -1000, PW, PH)).toEqual({
      s: 2,
      tx: 0,
      ty: -600,
    });
  });

  it("does nothing at 100 %", () => {
    expect(panView(FIT, 120, -80, PW, PH)).toEqual(FIT);
  });
});

describe("#80 P9: pinch zooms and pans", () => {
  const a = { x: 300, y: 300 };
  const b = { x: 500, y: 300 };

  it("remembers the two fingers' distance and middle", () => {
    expect(startPinch(a, b, FIT)).toEqual({ d0: 200, m0: [400, 300], v0: FIT });
  });

  it("fingers twice as far apart: 200 %, round the fingers' middle", () => {
    const p = startPinch(a, b, FIT);
    expect(pinchView(p, { x: 200, y: 300 }, { x: 600, y: 300 }, PW, PH)).toEqual({
      s: 2,
      tx: -400,
      ty: -300,
    });
  });

  it("the middle moving pans the page with it", () => {
    const p = startPinch(a, b, { s: 2, tx: -400, ty: -300 });
    const v = pinchView(p, { x: 250, y: 280 }, { x: 450, y: 280 }, PW, PH);
    expect(v).toEqual({ s: 2, tx: -450, ty: -320 });
  });

  it("pinching to over 400 % stops at 400 %", () => {
    const p = startPinch(a, b, FIT);
    const v = pinchView(p, { x: 0, y: 300 }, { x: 1000, y: 300 }, PW, PH);
    expect(v.s).toBe(4);
    expect(v.tx).toBeLessThanOrEqual(0);
    expect(v.tx).toBeGreaterThanOrEqual(PW * (1 - 4));
  });

  it("pinching in below 100 % stops at 100 %, fitted", () => {
    const p = startPinch(a, b, { s: 2, tx: -400, ty: -300 });
    expect(pinchView(p, { x: 390, y: 300 }, { x: 410, y: 300 }, PW, PH)).toEqual(FIT);
  });
});

describe("#80 P3: where a pointer lands on the page", () => {
  it("at 100 %: the box's pixels over its size", () => {
    expect(pagePoint(200, 150, FIT, PW, PH)).toEqual([0.25, 0.25]);
    expect(pagePoint(800, 600, FIT, PW, PH)).toEqual([1, 1]);
  });

  it("zoomed and panned: the middle of the box is the page's middle", () => {
    expect(pagePoint(400, 300, { s: 2, tx: -400, ty: -300 }, PW, PH)).toEqual([0.5, 0.5]);
    expect(pagePoint(0, 0, { s: 2, tx: -400, ty: -300 }, PW, PH)).toEqual([0.25, 0.25]);
  });

  it("outside the page it's outside 0–1 (the caller rounds and holds it to the page)", () => {
    const [x, y] = pagePoint(-80, 660, FIT, PW, PH);
    expect(x).toBeCloseTo(-0.1, 12);
    expect(y).toBeCloseTo(1.1, 12);
  });
});

describe("#80 P3: a new stroke point only after it moves 0.0012 of the page ÷ zoom", () => {
  it("at 100 %: just under 0.0012 is too close, just over is a point", () => {
    expect(farEnough([0.5, 0.5], [0.50119, 0.5], 1)).toBe(false);
    expect(farEnough([0.5, 0.5], [0.50121, 0.5], 1)).toBe(true);
  });

  it("exactly 0.0012 is still too close (it has to be further)", () => {
    expect(farEnough([0, 0], [0.0012, 0], 1)).toBe(false);
  });

  it("measured as a distance, not each way", () => {
    expect(farEnough([0.5, 0.5], [0.501, 0.501], 1)).toBe(true);
  });

  it("at 400 %: a quarter of that (0.0003)", () => {
    expect(farEnough([0.5, 0.5], [0.50029, 0.5], 4)).toBe(false);
    expect(farEnough([0.5, 0.5], [0.50031, 0.5], 4)).toBe(true);
    expect(farEnough([0.5, 0.5], [0.50031, 0.5], 1)).toBe(false);
  });
});
