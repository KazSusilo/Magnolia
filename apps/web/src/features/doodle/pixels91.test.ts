import { describe, expect, it } from "vitest";
import { floodArea, wandArea } from "./pixels";

/**
 * #91 (docs/specs/91-doodle-wand-outline.md): a magic-wand delete leaves no dust (P1), the bucket compares colours as
 * you see them, premultiplied (P2), and nothing else changes (P3). Written before the fix, from the spec. The dust is
 * as measured in real Chromium and Firefox: after a wand delete, pixels of a line's full colour at opacity 1 or 2 of
 * 255, e.g. (255, 0, 0, 2) for red.
 */

const W = 1600;
const H = 1200;
type Rgba = [number, number, number, number];

const hexRgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** Drawing by coverage, as #82's pixels test does (a browser's anti-aliasing), then as getImageData gives it. */
function drawn(
  shapes: { hex: string; dist: (x: number, y: number) => number; hw: number; box: Rgba }[],
  ramp = 1,
): Uint8ClampedArray {
  const pm = new Float64Array(W * H * 4);
  for (const { hex, dist, hw, box } of shapes) {
    const [r, g, b] = hexRgb(hex);
    const [x0, y0, x1, y1] = box;
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
        const cov = Math.min(1, Math.max(0, (hw - dist(x + 0.5, y + 0.5)) / ramp + 0.5));
        if (cov <= 0) continue;
        const k = (y * W + x) * 4;
        const keep = 1 - cov;
        pm[k] = r * cov + pm[k]! * keep;
        pm[k + 1] = g * cov + pm[k + 1]! * keep;
        pm[k + 2] = b * cov + pm[k + 2]! * keep;
        pm[k + 3] = cov + pm[k + 3]! * keep;
      }
  }
  const d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const k = i * 4;
    const a = pm[k + 3]!;
    const a8 = Math.round(a * 255);
    if (!a8) continue;
    d[k] = Math.round(pm[k]! / a);
    d[k + 1] = Math.round(pm[k + 1]! / a);
    d[k + 2] = Math.round(pm[k + 2]! / a);
    d[k + 3] = a8;
  }
  return d;
}
const ring = (cx: number, cy: number, R: number) => (x: number, y: number) =>
  Math.abs(Math.hypot(x - cx, y - cy) - R);
const segment = (ax: number, ay: number, bx: number, by: number) => (x: number, y: number) => {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - ax - t * vx, y - ay - t * vy);
};

const blank = () => new Uint8ClampedArray(W * H * 4);
function rect(d: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number, c: Rgba) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d.set(c, (y * W + x) * 4);
  return d;
}
const count = (mask: Uint8Array) => mask.reduce((n, v) => n + (v ? 1 : 0), 0);
const at = (mask: Uint8Array, x: number, y: number) => mask[y * W + x];
/** Delete on a wand selection: exactly the mask's pixels rubbed out (the engine's destination-out). */
function cut(d: Uint8ClampedArray, mask: Uint8Array) {
  for (let i = 0; i < W * H; i++) if (mask[i]) d.fill(0, i * 4, i * 4 + 4);
}
/** The bucket under the lines (destination-over), as the engine paints it. */
function paintUnder(d: Uint8ClampedArray, mask: Uint8Array, hex: string) {
  const [r, g, b] = hexRgb(hex);
  for (let i = 0; i < W * H; i++) {
    if (!mask[i]) continue;
    const k = i * 4;
    const a = d[k + 3]! / 255;
    d[k] = Math.round(d[k]! * a + r * (1 - a));
    d[k + 1] = Math.round(d[k + 1]! * a + g * (1 - a));
    d[k + 2] = Math.round(d[k + 2]! * a + b * (1 - a));
    d[k + 3] = 255;
  }
}
/** Pixels with any opacity at all. */
const anyLeft = (d: Uint8ClampedArray) => {
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  return n;
};
const notExactly = (d: Uint8ClampedArray, hex: string) => {
  const [r, g, b] = hexRgb(hex);
  let n = 0;
  for (let k = 0; k < d.length; k += 4)
    if (d[k] !== r || d[k + 1] !== g || d[k + 2] !== b || d[k + 3] !== 255) n++;
  return n;
};

/**
 * Opaque red up to x 800, then its soft edge one column a ring (alpha 128, 60, 20: the 3 rings), then the columns
 * given (the browsers' dust, or a 4th ring), then empty. Only the left 20 rows, so a page-wide flood stays cheap.
 */
const RED: [number, number, number] = [255, 0, 0];
function fading(after: number[]) {
  const d = rect(blank(), 0, 0, 800, 20, [...RED, 255]);
  [128, 60, 20, ...after].forEach((a, k) => rect(d, 800 + k, 0, 801 + k, 20, [...RED, a]));
  return d;
}

describe("#91 P1: a magic-wand delete leaves nothing of the line", () => {
  it("takes the browsers' dust next to its area: opacity 2 and 1, full red", () => {
    for (const a of [2, 1]) {
      const d = fading([a]);
      const mask = wandArea(d, [10, 10]);
      expect(at(mask, 803, 10)).toBe(1);
      cut(d, mask);
      expect(anyLeft(d)).toBe(0);
    }
  });

  it("opacity 3 in the 4th ring isn't dust: it stays (the soft edge is still 3 rings)", () => {
    const d = fading([3]);
    const mask = wandArea(d, [10, 10]);
    expect(at(mask, 802, 10)).toBe(1);
    expect(at(mask, 803, 10)).toBe(0);
  });

  it("only one ring of dust: a dust pixel past another dust pixel stays", () => {
    const d = fading([2, 1]);
    const mask = wandArea(d, [10, 10]);
    expect(at(mask, 803, 10)).toBe(1);
    expect(at(mask, 804, 10)).toBe(0);
  });

  it("dust touching the area only at a corner is taken (its 8 neighbours, not 4)", () => {
    const d = rect(blank(), 0, 0, 10, 10, [...RED, 255]);
    d.set([...RED, 2], (10 * W + 10) * 4);
    const mask = wandArea(d, [5, 5]);
    expect(at(mask, 10, 10)).toBe(1);
    expect(count(mask)).toBe(101);
  });

  it("dust at the page's edge: only its real neighbours (no wrap to the row's other end)", () => {
    // Red down the left edge; dust at the right edge of the row above. Wrapping, x 0's left would be x 1599.
    const d = rect(blank(), 0, 0, 1, H, [...RED, 255]);
    d.set([...RED, 2], (10 * W + W - 1) * 4);
    expect(at(wandArea(d, [0, 20]), W - 1, 10)).toBe(0);
  });

  it("dust that isn't next to the area stays", () => {
    const d = fading([]);
    d.set([...RED, 2], (10 * W + 900) * 4);
    expect(at(wandArea(d, [10, 10]), 900, 10)).toBe(0);
  });

  it("the bucket's own area is unchanged by it (#80 P15: over a line, opacity 2 next to it stays out)", () => {
    const d = fading([2]);
    expect(at(floodArea(d, [10, 10]).mask, 802, 10)).toBe(1);
    expect(at(floodArea(d, [10, 10]).mask, 803, 10)).toBe(0);
  });

  // Drawn lines, as a browser draws them: a ring of each colour, with a 1 and a 2 px soft edge.
  for (const hex of ["#2a2340", "#ffffff", "#ef4444"])
    for (const ramp of [1, 2])
      it(`a ${hex} ring (a ${ramp} px soft edge) deleted leaves no pixel with any opacity`, () => {
        const d = drawn(
          [{ hex, dist: ring(800, 600, 200), hw: 9, box: [580, 380, 1020, 820] }],
          ramp,
        );
        cut(d, wandArea(d, [1000, 600]));
        expect(anyLeft(d)).toBe(0);
      });
});

describe("#91 P2: the bucket compares colours as you see them (premultiplied)", () => {
  it("a page with dust on it (opacity 1 and 2, full colour): a fill from an empty pixel covers every pixel", () => {
    const d = blank();
    for (let x = 100; x < 1500; x += 7) {
      d.set([255, 0, 0, 2], (300 * W + x) * 4);
      d.set([0, 0, 255, 1], (301 * W + x) * 4);
      d.set([255, 255, 255, 2], (900 * W + x) * 4);
    }
    const { mask, empty } = floodArea(d, [5, 5]);
    expect(empty).toBe(true);
    expect(count(mask)).toBe(W * H);
    // (A whole-page flood: about 0.1 s here; under coverage on CI about 4 times that.)
  }, 15_000);

  it("red at opacity 24 (premultiplied 24 + 24 = 48 from empty) joins; at 25 (50) it doesn't", () => {
    // A red column across the top 20 rows; empty both sides. (20 rows: the flood is the same, and cheap.)
    const col = (a: number) => {
      const d = rect(blank(), 0, 20, W, H, [0, 0, 0, 255]);
      return rect(d, 800, 0, 801, 20, [...RED, a]);
    };
    expect(count(floodArea(col(24), [10, 10]).mask)).toBe(W * 20);
    expect(count(floodArea(col(25), [10, 10]).mask)).toBe(800 * 20);
  });

  it("a red line and an Ink ring, wand-deleted, then a fill: the page is exactly the fill colour", () => {
    const d = drawn([
      {
        hex: "#ef4444",
        dist: segment(100.3, 100.7, 1500.6, 400.4),
        hw: 3,
        box: [90, 90, 1510, 410],
      },
      { hex: "#2a2340", dist: ring(800, 700, 250), hw: 9, box: [540, 440, 1060, 960] },
    ]);
    cut(d, wandArea(d, [800, 250])); // (on the red line: it crosses x 800 at y 250.4)
    cut(d, wandArea(d, [1050, 700]));
    const { mask, empty } = floodArea(d, [5, 5]);
    expect(empty).toBe(true);
    paintUnder(d, mask, "#ffd43b");
    expect(notExactly(d, "#ffd43b")).toBe(0);
    // (Three whole-page floods: about 0.5 s here; under coverage on CI about 4 times that.)
  }, 15_000);
});

describe("#91 P3: nothing else changes", () => {
  it("near-opaque pixels of the same colour still join the flood (not only both opaque): no ring used up", () => {
    // The reviewer's case: opaque White, then its edge 240, 128, 60, 20. Compared premultiplied alone, White at 240 is
    // 60 from opaque White and drops to the soft edge's 1st ring, so the alpha-20 pixel was left (about 8 %).
    const d = rect(blank(), 0, 0, 800, 20, [255, 255, 255, 255]);
    [240, 128, 60, 20].forEach((a, k) => rect(d, 800 + k, 0, 801 + k, 20, [255, 255, 255, a]));
    cut(d, wandArea(d, [10, 10]));
    expect(anyLeft(d)).toBe(0);
    // And a fill over: White at 230 next to opaque White joins (25 off, as before), the whole strip.
    const e = rect(
      rect(blank(), 0, 0, 800, 20, [255, 255, 255, 255]),
      800,
      0,
      W,
      20,
      [255, 255, 255, 230],
    );
    expect(count(floodArea(e, [10, 10]).mask)).toBe(W * 20);
  });

  it("a fill on a coloured area stops at a different colour (opaque, and both half-opaque)", () => {
    for (const a of [255, 100]) {
      const d = rect(rect(blank(), 0, 0, 800, 20, [...RED, a]), 800, 0, W, 20, [0, 0, 255, a]);
      const { mask, empty } = floodArea(d, [10, 10]);
      expect(empty).toBe(a < 128);
      expect(count(mask)).toBe(800 * 20);
    }
  });

  it("a fill outside a thin (1 px) Ink ring doesn't leak inside it", () => {
    const d = drawn([
      { hex: "#2a2340", dist: ring(800, 600, 100), hw: 0.5, box: [690, 490, 910, 710] },
    ]);
    const { mask } = floodArea(d, [5, 5]);
    expect(at(mask, 800, 600)).toBe(0);
    expect(at(mask, 750, 620)).toBe(0);
  });
});
