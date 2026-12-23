import { AREA_PIXELS, decodeArea, encodeAreaRaw, LIMITS, squeezedFormat } from "@magnolia/shared";
import { describe, expect, it } from "vitest";
import {
  EDGE_RINGS,
  encodeArea,
  fillChanges,
  floodArea,
  seenHex,
  smallestArea,
  TOLERANCE,
} from "./pixels";

/** Timed bounds are for plain runs; under coverage (CI's only run, about 4 times slower) they're 4 times as long. */
const SLOWER = process.env.MAGNOLIA_COVERAGE ? 4 : 1;

/**
 * #82 P15 (the bucket), P16 (the colour picker), P17 (the magic wand), from docs/specs/80-doodle.md P15–P17 and the
 * mockup's paint.ts (floodMask, growEdge, maskAt), on plain pixel arrays (tests written before the code). The
 * drawings are made here by coverage, as a browser draws them: a line's middle solid, its outermost pixel or two a
 * blend of its colour and what's under it (its soft edge), so the halo and the ring are real.
 */

const W = 1600;
const H = 1200;
type Rgba = [number, number, number, number];

// --- Drawing by coverage (a browser's anti-aliasing: a pixel is as covered as its middle is inside the line) ---

const hexRgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

class Raster {
  /** Premultiplied: colour × opacity (0..255), opacity (0..1). */
  readonly pm = new Float64Array(W * H * 4);
  /**
   * Draws a shape: `dist` is a pixel middle's distance from its centre line, `hw` its half-width, `ramp` how many
   * pixels its soft edge takes (1 as Chrome draws a line; 2 for a wider, fainter edge), in the bounding box given.
   */
  draw(
    hex: string,
    dist: (x: number, y: number) => number,
    hw: number,
    [x0, y0, x1, y1]: [number, number, number, number],
    ramp = 1,
  ) {
    const [r, g, b] = hexRgb(hex);
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++)
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
        const cov = coverage(dist(x + 0.5, y + 0.5), hw, ramp);
        if (cov <= 0) continue;
        const k = (y * W + x) * 4;
        const keep = 1 - cov;
        this.pm[k] = r * cov + this.pm[k]! * keep;
        this.pm[k + 1] = g * cov + this.pm[k + 1]! * keep;
        this.pm[k + 2] = b * cov + this.pm[k + 2]! * keep;
        this.pm[k + 3] = cov + this.pm[k + 3]! * keep;
      }
    return this;
  }
  /** As getImageData gives it: 8 bits a channel, not premultiplied. */
  data(): Uint8ClampedArray {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const k = i * 4;
      const a = this.pm[k + 3]!;
      const a8 = Math.round(a * 255);
      if (!a8) continue;
      d[k] = Math.round(this.pm[k]! / a);
      d[k + 1] = Math.round(this.pm[k + 1]! / a);
      d[k + 2] = Math.round(this.pm[k + 2]! / a);
      d[k + 3] = a8;
    }
    return d;
  }
}
const coverage = (d: number, hw: number, ramp: number) =>
  Math.min(1, Math.max(0, (hw - d) / ramp + 0.5));
const ring = (cx: number, cy: number, R: number) => (x: number, y: number) =>
  Math.abs(Math.hypot(x - cx, y - cy) - R);
const segment = (ax: number, ay: number, bx: number, by: number) => (x: number, y: number) => {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - ax - t * vx, y - ay - t * vy);
};

// --- Painting a mask, as the engine does (the same compositing as the canvas) ---

/** The bucket under the lines (destination-over): what's there stays on top, the fill shows through. */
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
/** Delete on a wand selection: exactly the mask's pixels rubbed out. */
function cut(d: Uint8ClampedArray, mask: Uint8Array) {
  for (let i = 0; i < W * H; i++) if (mask[i]) d.fill(0, i * 4, i * 4 + 4);
}

// --- Plain pages, a pixel at a time ---

const blank = () => new Uint8ClampedArray(W * H * 4);
function rect(d: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number, c: Rgba) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d.set(c, (y * W + x) * 4);
  return d;
}
const count = (mask: Uint8Array) => mask.reduce((n, v) => n + (v ? 1 : 0), 0);
const at = (mask: Uint8Array, x: number, y: number) => mask[y * W + x];
const alpha = (d: Uint8ClampedArray, i: number) => d[i * 4 + 3]!;

describe("#82 P15: the flood's tolerance is 48 (the sum of the four channels' differences)", () => {
  it("is 48 and the soft edge is 3 rings, as the mockup", () => {
    expect(TOLERANCE).toBe(48);
    expect(EDGE_RINGS).toBe(3);
  });

  // The left half one grey, the right half another: (+24, −24) is 48 off, (+25, −24) is 49 off. Neither is a blend
  // of the left's colour with anything, so the soft edge never takes the right half's first column either.
  const halves = (right: Rgba) =>
    rect(rect(blank(), 0, 0, 800, H, [100, 100, 100, 255]), 800, 0, W, H, right);

  it("a pixel exactly 48 off joins: the whole page", () => {
    const { mask } = floodArea(halves([124, 76, 100, 255]), [10, 10]);
    expect(count(mask)).toBe(W * H);
  });

  it("one 49 off doesn't: only the left half", () => {
    const { mask } = floodArea(halves([125, 76, 100, 255]), [10, 10]);
    expect(count(mask)).toBe(800 * H);
    expect(at(mask, 799, 600)).toBe(1);
    expect(at(mask, 800, 600)).toBe(0);
  });

  it("the alpha counts too: 48 less opaque joins, 49 doesn't", () => {
    // (Black: a blend of black and empty is black less opaque, so this column is a soft edge; seen from the right.)
    const page = (a: number) => rect(blank(), 0, 0, W, H, [0, 0, 0, a]);
    const d48 = rect(page(255 - 48), 0, 0, 800, H, [0, 0, 0, 255]);
    expect(count(floodArea(d48, [1500, 10]).mask)).toBe(W * H);
    const d49 = rect(page(255 - 49), 0, 0, 800, H, [0, 0, 0, 255]);
    // From the fainter side the opaque half isn't a blend toward empty (t > 1.05): it stays out.
    expect(count(floodArea(d49, [1500, 10]).mask)).toBe(800 * H);
    // (Two whole-page floods: 0.75 s here under coverage, about 3 s on CI; 15 s is 5 times that.)
  }, 15_000);

  it("the flood joins through four sides; past a diagonal touch only the soft edge's 3 rings go on", () => {
    // A 10 × 10 block and a diagonal chain of the same colour off its corner: the flood can't follow a diagonal, and
    // the soft edge (which looks at all eight neighbours) takes the chain's first 3 pixels, never the 4th.
    const d = rect(blank(), 0, 0, 10, 10, [40, 40, 40, 255]);
    for (let k = 0; k < 5; k++) d.set([40, 40, 40, 255], ((10 + k) * W + 10 + k) * 4);
    const { mask } = floodArea(d, [0, 0]);
    expect([0, 1, 2, 3, 4].map((k) => at(mask, 10 + k, 10 + k))).toEqual([1, 1, 1, 0, 0]);
    expect(count(mask)).toBe(103);
  });
});

describe("#82 P15: the soft edge (the mockup's growEdge), at its boundaries", () => {
  // Opaque black on the left; then columns of black fading out, a blend toward empty, one ring each.
  it("takes up to 3 rings of a line's soft edge, never a 4th", () => {
    const d = rect(blank(), 0, 0, 800, H, [0, 0, 0, 255]);
    [200, 150, 100, 50].forEach((a, k) => rect(d, 800 + k, 0, 801 + k, H, [0, 0, 0, a]));
    const { mask } = floodArea(d, [10, 10]);
    expect(at(mask, 800, 600)).toBe(1);
    expect(at(mask, 801, 600)).toBe(1);
    expect(at(mask, 802, 600)).toBe(1);
    expect(at(mask, 803, 600)).toBe(0);
    expect(count(mask)).toBe(803 * H);
  });

  it("against empty, even a faint pixel is the line's: t ≥ 0.01 (alpha 3 of 255 in, 2 out)", () => {
    const with_ = (a: number) =>
      rect(rect(blank(), 0, 0, 800, H, [0, 0, 0, 255]), 800, 0, 801, H, [0, 0, 0, a]);
    expect(count(floodArea(with_(3), [10, 10]).mask)).toBe(801 * H);
    expect(count(floodArea(with_(2), [10, 10]).mask)).toBe(800 * H);
  });

  it("against another colour, only a clear share: t ≥ 0.04 (red into blue: 11 of 255 in, 10 out)", () => {
    const between = (red: number) =>
      rect(
        rect(rect(blank(), 0, 0, 800, H, [255, 0, 0, 255]), 801, 0, W, H, [0, 0, 255, 255]),
        800,
        0,
        801,
        H,
        [red, 0, 255 - red, 255],
      );
    expect(count(floodArea(between(11), [10, 10]).mask)).toBe(801 * H);
    expect(count(floodArea(between(10), [10, 10]).mask)).toBe(800 * H);
    // (Two whole-page floods: 0.5 s here under coverage, about 2 s on CI; 15 s is 7 times that.)
  }, 15_000);

  it("at most 20 off the line between the two (19.6 in, 20.1 out)", () => {
    // Half-opaque, with a little red: premultiplied (39 × 128/255, 0, 0, 128) is 19.6 off black-toward-empty.
    const off = (red: number) =>
      rect(rect(blank(), 0, 0, 800, H, [0, 0, 0, 255]), 800, 0, 801, H, [red, 0, 0, 128]);
    expect(count(floodArea(off(39), [10, 10]).mask)).toBe(801 * H);
    expect(count(floodArea(off(40), [10, 10]).mask)).toBe(800 * H);
  });

  it("not past the area's own colour: t ≤ 1.05 (alpha 209 next to 200 in, 211 out)", () => {
    // Only touching diagonally, so the flood (four sides) can't take it and only the soft edge can.
    const past = (a: number) => {
      const d = rect(blank(), 0, 0, 10, 10, [0, 0, 0, 200]);
      d.set([0, 0, 0, a], (10 * W + 10) * 4);
      return d;
    };
    expect(at(floodArea(past(209), [0, 0]).mask, 10, 10)).toBe(1);
    expect(at(floodArea(past(211), [0, 0]).mask, 10, 10)).toBe(0);
  });

  it("no blend between two colours under 24 apart (20 out; 26 apart, the same pixel in)", () => {
    // Black's area; a pixel diagonal to it that's 14,14 off the line toward a dark blue next to it (and too far off
    // the line toward empty to be taken that way).
    const near = (blue: number, pb: number) => {
      const d = rect(blank(), 0, 0, 10, 10, [0, 0, 0, 255]);
      d.set([14, 14, pb, 255], (10 * W + 10) * 4);
      d.set([0, 0, blue, 255], (11 * W + 11) * 4);
      return d;
    };
    expect(at(floodArea(near(20, 10), [0, 0]).mask, 10, 10)).toBe(0);
    expect(at(floodArea(near(26, 13), [0, 0]).mask, 10, 10)).toBe(1);
  });
});

describe("#82 P15: under on an empty pixel, over on a drawn one (alpha under 128)", () => {
  it("alpha 127: under; 128: over", () => {
    // (Under or over is the clicked pixel's alone: a 10 × 10 patch says it without flooding a whole page each time.)
    expect(floodArea(rect(blank(), 0, 0, 10, 10, [9, 9, 9, 127]), [5, 5]).empty).toBe(true);
    expect(floodArea(rect(blank(), 0, 0, 10, 10, [9, 9, 9, 128]), [5, 5]).empty).toBe(false);
    expect(floodArea(blank(), [5, 5]).empty).toBe(true);
  });
});

describe("#82 P15, P18: inside a selection, only inside its box or the wand's area", () => {
  const box = { x: 100, y: 200, w: 50, h: 40 };

  it("clipped to a box: exactly the box's pixels on an empty page", () => {
    const { mask } = floodArea(blank(), [120, 210], { clip: box });
    expect(count(mask)).toBe(50 * 40);
    expect(at(mask, 100, 200)).toBe(1);
    expect(at(mask, 149, 239)).toBe(1);
    expect(at(mask, 150, 239)).toBe(0);
    expect(at(mask, 149, 240)).toBe(0);
    expect(at(mask, 99, 200)).toBe(0);
  });

  it("the soft edge stays in the box too", () => {
    // Black up to x 150, the box's right edge; a soft column just outside it; and a hole on the box's edge, so the
    // area's edge reaches the box's (the pixels below the hole look out past the box).
    const d = rect(rect(blank(), 0, 0, 150, H, [0, 0, 0, 255]), 150, 0, 151, H, [0, 0, 0, 120]);
    d.fill(0, (220 * W + 149) * 4, (220 * W + 150) * 4);
    const { mask } = floodArea(d, [120, 210], { clip: box });
    expect(count(mask)).toBe(50 * 40 - 1);
    expect(at(mask, 150, 221)).toBe(0);
    // Without the box, the column is the edge's.
    expect(at(floodArea(d, [120, 210]).mask, 150, 210)).toBe(1);
  });

  it("a click outside the box: nothing", () => {
    expect(count(floodArea(blank(), [99, 210], { clip: box }).mask)).toBe(0);
    expect(count(floodArea(blank(), [150, 210], { clip: box }).mask)).toBe(0);
    expect(count(floodArea(blank(), [120, 240], { clip: box }).mask)).toBe(0);
  });

  it("within a mask: only its pixels, the soft edge too; a click outside it: nothing", () => {
    const within = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) within.fill(1, y * W, y * W + 400);
    const d = rect(rect(blank(), 0, 0, 400, H, [0, 0, 0, 255]), 400, 0, 401, H, [0, 0, 0, 120]);
    const { mask } = floodArea(d, [10, 10], { within });
    expect(count(mask)).toBe(400 * H);
    expect(at(floodArea(d, [10, 10]).mask, 400, 10)).toBe(1);
    expect(count(floodArea(blank(), [500, 10], { within }).mask)).toBe(0);
  });

  it("a click off the page: nothing", () => {
    expect(count(floodArea(blank(), [-1, 10]).mask)).toBe(0);
    expect(count(floodArea(blank(), [1600, 10]).mask)).toBe(0);
    expect(count(floodArea(blank(), [10, 1200]).mask)).toBe(0);
  });
});

// --- The mockup's measurements, on drawn lines ---

const INK = "#2a2340";
const YELLOW = "#ffd43b";
const differs = (d: Uint8ClampedArray, i: number, hex: string) => {
  const [r, g, b] = hexRgb(hex);
  return d[i * 4] !== r || d[i * 4 + 1] !== g || d[i * 4 + 2] !== b;
};

describe("#82 P15: the bucket leaves no halo and keeps the lines' soft edges (the mockup's 1,550 → 0)", () => {
  for (const ramp of [1, 2]) {
    it(`a ring of Ink, filled inside with Yellow, under (a ${ramp} px soft edge)`, () => {
      const [cx, cy, R] = [800, 600, 200];
      const inside = (i: number) =>
        Math.hypot((i % W) + 0.5 - cx, Math.floor(i / W) + 0.5 - cy) < R;
      const d = new Raster().draw(INK, ring(cx, cy, R), 9, [580, 380, 1020, 820], ramp).data();
      const before = d.slice();
      const soft = (x: Uint8ClampedArray, i: number) => alpha(x, i) > 0 && alpha(x, i) < 255;

      const { mask, empty } = floodArea(d, [cx, cy]);
      expect(empty).toBe(true);
      paintUnder(d, mask, YELLOW);

      let halo = 0; // inside the ring, the paper still showing (4 % or more of it: alpha 244 or less)
      let faintest = 255; // the least opaque pixel left inside
      let haloBefore = 0; // what a flood without the soft edge leaves: the ring's inner soft pixels
      let innerSoft = 0;
      let keptSoft = 0; // those, after: still a blend of the line and the fill
      let outerSoft = 0;
      let outerKept = 0; // the ring's outer soft edge: never touched
      let softAfter = 0;
      for (let i = 0; i < W * H; i++) {
        if (soft(d, i) || (alpha(d, i) === 255 && differs(d, i, INK) && differs(d, i, YELLOW)))
          softAfter++;
        if (inside(i)) {
          if (alpha(d, i) <= 244) halo++;
          faintest = Math.min(faintest, alpha(d, i));
          if (soft(before, i)) {
            haloBefore++;
            innerSoft++;
            if (differs(d, i, INK) && differs(d, i, YELLOW)) keptSoft++;
          }
        } else if (soft(before, i)) {
          outerSoft++;
          if (d.subarray(i * 4, i * 4 + 4).every((v, c) => v === before[i * 4 + c])) outerKept++;
        }
      }
      console.info(
        `[pixels82] ramp ${ramp}: halo ${haloBefore} → ${halo} (faintest left ${faintest}/255); inner soft ${keptSoft}/${innerSoft} still soft; ` +
          `outer soft ${outerKept}/${outerSoft} untouched; ${softAfter} soft pixels left`,
      );
      expect(haloBefore).toBeGreaterThan(1000);
      expect(halo).toBe(0);
      // (What's left is the line's own: at least 96 % of it, the soft edge's "a clear share" of 4 %.)
      expect(faintest).toBeGreaterThanOrEqual(245);
      expect(keptSoft).toBeGreaterThan(innerSoft * 0.95);
      expect(outerKept).toBe(outerSoft);
      expect(softAfter).toBeGreaterThan(2000);
    });
  }
});

describe("#82 P17: the wand's area deleted leaves no ring (the mockup's 473 → 0 and 889 → 0)", () => {
  const wandDelete = (hex: string, ramp: number) => {
    const [cx, cy, R] = [800, 600, 200];
    const d = new Raster().draw(hex, ring(cx, cy, R), 9, [580, 380, 1020, 820], ramp).data();
    let softBefore = 0;
    for (let i = 0; i < W * H; i++)
      if (alpha(d, i) > 0 && alpha(d, i) < 255 - TOLERANCE) softBefore++;
    const { mask, empty } = floodArea(d, [cx + R, cy]);
    expect(empty).toBe(false);
    cut(d, mask);
    // Left behind: anything with 1 % or more of the line in it (alpha 3 or more; the soft edge's own "even a faint
    // pixel" against empty, t ≥ 0.01). Under that, nothing at all is visible.
    let left = 0;
    let most = 0;
    for (let i = 0; i < W * H; i++) {
      if (alpha(d, i) >= 3) left++;
      most = Math.max(most, alpha(d, i));
    }
    expect(most).toBeLessThanOrEqual(2);
    return [softBefore, left] as const;
  };

  for (const ramp of [1, 2]) {
    it(`White paper: an Ink ring (a ${ramp} px soft edge)`, () => {
      const [before, left] = wandDelete(INK, ramp);
      console.info(`[pixels82] wand, Ink, ramp ${ramp}: ring ${before} → ${left}`);
      expect(before).toBeGreaterThan(1000);
      expect(left).toBe(0);
    });

    it(`Night paper: a White ring (a ${ramp} px soft edge)`, () => {
      const [before, left] = wandDelete("#ffffff", ramp);
      console.info(`[pixels82] wand, White, ramp ${ramp}: ring ${before} → ${left}`);
      expect(before).toBeGreaterThan(1000);
      expect(left).toBe(0);
    });
  }

  it("where a line crosses another: no trace of the deleted one, on its own or on the other", () => {
    const blueDist = segment(300, 600, 1300, 600);
    const redDist = segment(800, 200, 800, 1000);
    const r = new Raster()
      .draw("#2f62d6", blueDist, 9, [280, 580, 1320, 620])
      .draw("#ef4444", redDist, 9, [780, 180, 820, 1020]);
    const d = r.data();
    const red = (i: number) => coverage(redDist((i % W) + 0.5, Math.floor(i / W) + 0.5), 9, 1);
    const blue = (i: number) => coverage(blueDist((i % W) + 0.5, Math.floor(i / W) + 0.5), 9, 1);
    const trace = (x: Uint8ClampedArray) => {
      let alone = 0; // the red line's own pixels left on the empty page
      let onBlue = 0; // blue pixels left with a visible share of red (4 % or more) in them
      for (let i = 0; i < W * H; i++) {
        if (alpha(x, i) === 0 || red(i) === 0) continue;
        if (blue(i) === 0) alone++;
        else if (red(i) >= 0.04) onBlue++;
      }
      return [alone, onBlue];
    };
    const [aloneBefore, onBlueBefore] = trace(d);
    const { mask } = floodArea(d, [800, 300]);
    cut(d, mask);
    const [alone, onBlue] = trace(d);
    console.info(
      `[pixels82] wand, crossing: red alone ${aloneBefore} → ${alone}, red on blue ${onBlueBefore} → ${onBlue}`,
    );
    expect(alone).toBe(0);
    expect(onBlue).toBe(0);
    // The blue line is still there (only what the red one covered of it goes).
    expect(alpha(d, 600 * W + 400)).toBe(255);
    expect(alpha(d, 600 * W + 1200)).toBe(255);
  });
});

describe("#82 P15: a tap on a line's own colour still gives an area; whether painting it changes anything", () => {
  // A solid block (whole pixels, no soft edge) of Ink.
  const block = () => rect(blank(), 400, 300, 600, 500, [42, 35, 64, 255]);

  it("the block's own colour over it: an area, but no pixel would change", () => {
    const d = block();
    const { mask, empty } = floodArea(d, [500, 400]);
    expect(empty).toBe(false);
    expect(count(mask)).toBe(200 * 200);
    expect(fillChanges(d, mask, INK, false)).toBe(false);
    expect(fillChanges(d, mask, "#2A2340", false)).toBe(false);
  });

  it("another colour over it: changes", () => {
    const d = block();
    const { mask } = floodArea(d, [500, 400]);
    expect(fillChanges(d, mask, "#2a2341", false)).toBe(true);
  });

  it("under: changes only where something isn't opaque", () => {
    const d = block();
    const { mask } = floodArea(d, [500, 400]);
    expect(fillChanges(d, mask, YELLOW, true)).toBe(false);
    const e = blank();
    expect(fillChanges(e, floodArea(e, [5, 5]).mask, YELLOW, true)).toBe(true);
    // One half-see-through pixel is enough.
    const f = block();
    f[(400 * W + 500) * 4 + 3] = 254;
    expect(fillChanges(f, floodArea(f, [500, 400]).mask, YELLOW, true)).toBe(true);
  });

  it("over a pixel that's the colour but see-through: changes", () => {
    const d = block();
    d[(400 * W + 500) * 4 + 3] = 254;
    expect(fillChanges(d, floodArea(d, [450, 400]).mask, INK, false)).toBe(true);
  });

  it("an empty mask changes nothing", () => {
    expect(fillChanges(blank(), new Uint8Array(W * H), YELLOW, true)).toBe(false);
  });
});

describe("#82 P15: speed", () => {
  it("a whole-page flood in well under a second (about 15 ms; slower under coverage)", () => {
    const d = blank();
    floodArea(d, [800, 600]); // (warm up)
    const t0 = performance.now();
    const { mask } = floodArea(d, [800, 600]);
    const ms = performance.now() - t0;
    console.info(`[pixels82] whole-page flood: ${ms.toFixed(1)} ms`);
    expect(count(mask)).toBe(W * H);
    // (1.15 s once on CI under coverage, against 1 s; about 0.4 s here under coverage, 15 ms without.)
    expect(ms).toBeLessThan(1000 * SLOWER);
  });

  it("a page of drawn lines: the ring's inside, in well under a second", () => {
    const r = new Raster();
    for (let k = 0; k < 12; k++) r.draw(INK, ring(800, 600, 40 + k * 45), 6, [0, 0, W, H]);
    const d = r.data();
    const t0 = performance.now();
    const { mask } = floodArea(d, [800 + 40 + 6 * 45 + 20, 600]);
    const ms = performance.now() - t0;
    console.info(`[pixels82] flood between rings: ${ms.toFixed(1)} ms, ${count(mask)} px`);
    expect(count(mask)).toBeGreaterThan(10000);
    expect(ms).toBeLessThan(1000 * SLOWER);
    // (Drawing 12 rings on a whole page is most of it: 0.9 s here under coverage, about 3.5 s on CI; 15 s is 4 times.)
  }, 15_000);
});

// --- Encoding an area (the smallest form, round-trips through the shared decodeArea) ---

describe("#82 P15, P17: an area as it travels: the smallest form, read back exactly", () => {
  const m = (fill: (x: number, y: number) => boolean) => {
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fill(x, y)) out[y * W + x] = 1;
    return out;
  };
  const roundTrips = (mask: Uint8Array, bytes: Uint8Array | null) => {
    expect(bytes).not.toBeNull();
    expect(bytes!.byteLength).toBeLessThanOrEqual(LIMITS.doodleAreaBytes);
    const back = decodeArea(bytes!);
    expect(back).not.toBeNull();
    expect(Buffer.from(back!).equals(Buffer.from(mask))).toBe(true);
  };
  const raw = (mask: Uint8Array) => encodeAreaRaw(mask);

  it("one pixel: the counts, not squeezed (the smallest)", async () => {
    const mask = m((x, y) => x === 7 && y === 3);
    const bytes = await encodeArea(mask);
    expect(bytes![0]).toBe(0x01);
    expect(bytes!.byteLength).toBe(raw(mask).runs.byteLength);
    roundTrips(mask, bytes);
  });

  it("a filled shape over many rows: the counts, squeezed", async () => {
    const mask = m((x, y) => Math.hypot(x - 800, y - 600) < 300);
    const bytes = await encodeArea(mask);
    expect(bytes![0]).toBe(squeezedFormat(0x01));
    expect(bytes!.byteLength).toBeLessThan(raw(mask).runs.byteLength);
    roundTrips(mask, bytes);
  });

  it("a checkerboard (every pixel its own count): the mask, squeezed", async () => {
    const mask = m((x, y) => (x + y) % 2 === 0);
    const bytes = await encodeArea(mask);
    expect(bytes![0]).toBe(squeezedFormat(0x02));
    expect(bytes!.byteLength).toBeLessThan(5000);
    roundTrips(mask, bytes);
  });

  it("noise (nothing squeezes it): the 1-bit mask as it is, 240,001 bytes", async () => {
    // (mulberry32: random enough that neither form squeezes.)
    let s = 12345;
    const rnd = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) & 1;
    };
    const mask = m(() => rnd() === 1);
    const bytes = await encodeArea(mask);
    expect(bytes![0]).toBe(0x02);
    expect(bytes!.byteLength).toBe(240_001);
    roundTrips(mask, bytes);
  });

  it("the whole page round-trips", async () => {
    const mask = new Uint8Array(AREA_PIXELS).fill(1);
    roundTrips(mask, await encodeArea(mask));
  });

  it("an empty area: null (there's nothing to fill or select)", async () => {
    expect(await encodeArea(new Uint8Array(AREA_PIXELS))).toBeNull();
  });

  it("the smallest of the forms; null when even it is over 240 KiB", () => {
    const a = new Uint8Array(10);
    const b = new Uint8Array(4);
    const c = new Uint8Array(7);
    expect(smallestArea([a, b, c])).toBe(b);
    expect(smallestArea([a, c, b])).toBe(b);
    const limit = LIMITS.doodleAreaBytes;
    const at = new Uint8Array(limit);
    expect(smallestArea([new Uint8Array(limit + 5), at])).toBe(at);
    expect(smallestArea([new Uint8Array(limit + 1), new Uint8Array(limit + 2)])).toBeNull();
    expect(smallestArea([])).toBeNull();
  });
});

describe("#82 P16: the colour you see, the paper included", () => {
  it("an opaque pixel: its own colour", () => {
    expect(seenHex([239, 68, 68, 255], "#ffffff")).toBe("#ef4444");
  });

  it("nothing drawn: the paper", () => {
    expect(seenHex([239, 68, 68, 0], "#211c38")).toBe("#211c38");
    expect(seenHex([0, 0, 0, 0], "#FFFFFF")).toBe("#ffffff");
  });

  it("a soft pixel: the blend of it and the paper", () => {
    // Black at 128/255 over White: 255 × 127/255 = 127.
    expect(seenHex([0, 0, 0, 128], "#ffffff")).toBe("#7f7f7f");
    // White at 51/255 (20 %) over Night (#211c38): 33 + 0.2 × 222 = 77.4, 28 + 0.2 × 227 = 73.4, 56 + 0.2 × 199 = 95.8.
    expect(seenHex([255, 255, 255, 51], "#211c38")).toBe("#4d4960");
  });
});
