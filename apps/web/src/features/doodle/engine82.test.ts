import {
  encodeAreaRaw,
  encodePoints,
  type DoodleAction,
  type Entry,
  type PixelBox,
} from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCanvas, type CanvasCall, type FakeCanvas } from "@/test/fakeCanvas";
import { PageEngine } from "./engine";
import type { DoodleView } from "./types";

/**
 * #82 P15, P17, P18, P19 and the attack table's engine rows (docs/specs/82-doodle-pixels.md; the mockup's drawLayer
 * and drawPic): the page engine paints the four pixel actions (fill, cut, pic, move) from their bytes, in order,
 * never working a fill out on arrival; pictures are opened one at a time and not kept (at most 4); anything whose
 * bytes don't read paints nothing and is reported. jsdom has no canvas: every call is recorded (src/test/fakeCanvas.ts).
 * (Tests written before the code.)
 */

const W = 1600;
const H = 1200;

interface FakeImage {
  pic: number[];
  closed: boolean;
  /** How many canvas calls had been made when it was closed. */
  closedAt?: number;
  close(): void;
}

function rig(opts: { manual?: boolean } = {}) {
  const calls: CanvasCall[] = [];
  const canvases: Record<string, FakeCanvas> = {};
  const made: FakeCanvas[] = [];
  const decodes: { bytes: Uint8Array; type: string }[] = [];
  const images: FakeImage[] = [];
  const pending: (() => void)[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let failNext = false;
  const bad = vi.fn();
  const engine = new PageEngine({
    makeCanvas: (w, h, purpose) => {
      const c = fakeCanvas(purpose, w, h, calls);
      canvases[purpose] = c;
      made.push(c);
      return c as unknown as HTMLCanvasElement;
    },
    decode: async () => ({}) as CanvasImageSource,
    decodeImage: async (bytes, type) => {
      decodes.push({ bytes, type });
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (opts.manual) await new Promise<void>((res) => pending.push(res));
        if (failNext) {
          failNext = false;
          throw new Error("won't open");
        }
        const img: FakeImage = {
          pic: [...bytes.subarray(8, 10)],
          closed: false,
          close() {
            this.closed = true;
            this.closedAt = calls.length;
          },
        };
        images.push(img);
        return img as unknown as CanvasImageSource & { close(): void };
      } finally {
        inFlight--;
      }
    },
    toPng: async (c) => {
      const f = c as unknown as FakeCanvas;
      return new Blob([`${f.name} ${f.width}x${f.height}`], { type: "image/png" });
    },
    onBadPixels: bad,
  });
  return {
    engine,
    calls,
    canvases,
    made,
    decodes,
    images,
    pending,
    bad,
    maxInFlight: () => maxInFlight,
    failNextDecode: () => (failNext = true),
    reset: () => (calls.length = 0),
  };
}
type Rig = ReturnType<typeof rig>;
/** A rig whose page has had its first update (the blank base put down), with nothing recorded yet. */
async function ready(opts: { manual?: boolean } = {}) {
  const r = rig(opts);
  await r.engine.update(view());
  r.reset();
  return r;
}

function view(over: Partial<DoodleView> = {}): DoodleView {
  return {
    page: 7,
    paper: { tone: "white", pattern: "blank" },
    base: null,
    baseKey: 0,
    entries: [],
    flattenUpTo: 0,
    live: [],
    pointer: null,
    status: "connected",
    cutOff: false,
    waitingFull: false,
    pixelsFull: false,
    canUndo: false,
    canRedo: false,
    requests: {
      clear: { mine: false, theirs: false },
      paper: { mine: null, theirs: null },
      ready: true,
    },
    agreed: null,
    ...over,
  };
}

const entry = (
  seq: number | null,
  id: number,
  action: DoodleAction,
  by: "host" | "guest" = "host",
): Entry => ({
  seq,
  by,
  id,
  action,
});
const stroke = (seq: number, id: number, x: number) =>
  entry(seq, id, {
    k: "stroke",
    tool: "brush",
    colour: "#2f62d6",
    size: 18,
    pts: encodePoints([
      [x, 0.5],
      [x + 0.05, 0.6],
    ]),
  });

/** A mask with these pixels on. */
function maskOf(px: [number, number][]) {
  const m = new Uint8Array(W * H);
  for (const [x, y] of px) m[y * W + x] = 1;
  return m;
}
const rectMask = (b: PixelBox) => {
  const px: [number, number][] = [];
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) px.push([x, y]);
  return maskOf(px);
};
/** An area's bytes (the raw counts: what decodeArea reads). */
const areaBytes = (m: Uint8Array) => encodeAreaRaw(m).runs;

/** A PNG's first bytes (and a marker at 8–9 that the fake picture keeps), or a JPEG's. */
const png = (n: number) =>
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n, n, 0, 0]);
const jpeg = (n: number) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, n, n, 0, 0]);
const join = (a: Uint8Array, b: Uint8Array) => {
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a);
  out.set(b, a.byteLength);
  return out;
};

const fill = (seq: number | null, id: number, m: Uint8Array, colour: string, under: boolean) => {
  const bin = areaBytes(m);
  return entry(seq, id, { k: "fill", colour, under, area: bin.byteLength, bin });
};
const boxCut = (seq: number, id: number, box: PixelBox) => entry(seq, id, { k: "cut", box });
const areaCut = (seq: number, id: number, m: Uint8Array) => {
  const bin = areaBytes(m);
  return entry(seq, id, { k: "cut", area: bin.byteLength, bin });
};
const place = { x: 800 * 32, y: 600 * 32 + 16, w: 320 * 32, h: 240 * 32, rot: 523_599 };
const pic = (seq: number, id: number, bin: Uint8Array, at = place) =>
  entry(seq, id, { k: "pic", img: bin.byteLength, ...at, bin });

const callsOn = (r: Rig, on: string, op?: string) =>
  r.calls.filter((c) => c.on === on && (!op || c.op === op));
const opsOn = (r: Rig, on: string) => callsOn(r, on).map((c) => c.op);

describe("#82 P15: a fill is painted from its pixels, fully opaque, under or over", () => {
  let r: Rig;
  beforeEach(async () => (r = await ready()));

  it("exactly the area's pixels in the colour, in their box, put down at their place", async () => {
    // An L: (10,20), (11,20), (10,21); (11,21) isn't in it.
    const m = maskOf([
      [10, 20],
      [11, 20],
      [10, 21],
    ]);
    await r.engine.update(view({ entries: [fill(1, 1, m, "#ffd43b", false)] }));
    const put = callsOn(r, "patch", "putImageData");
    expect(put).toHaveLength(1);
    const [img, x, y] = put[0]!.args as [ImageData, number, number];
    expect([x, y, img.width, img.height]).toEqual([10, 20, 2, 2]);
    expect([...img.data]).toEqual([
      ...[255, 212, 59, 255],
      ...[255, 212, 59, 255],
      ...[255, 212, 59, 255],
      ...[0, 0, 0, 0],
    ]);
    const d = callsOn(r, "drawing", "drawImage");
    expect(d).toHaveLength(1);
    expect(d[0]!.args).toEqual([r.canvases.patch, 10, 20, 2, 2, 10, 20, 2, 2]);
  });

  it("on an empty pixel: under the lines (destination-over), so their soft edges stay soft", async () => {
    await r.engine.update(
      view({ entries: [fill(1, 1, rectMask({ x: 0, y: 0, w: 4, h: 4 }), "#ef4444", true)] }),
    );
    expect(callsOn(r, "drawing", "drawImage")[0]!.gco).toBe("destination-over");
    // (Put back after.)
    expect(r.canvases.drawing!.getContext("2d").globalCompositeOperation).toBe("source-over");
  });

  it("on a drawn one: over (source-over)", async () => {
    await r.engine.update(
      view({ entries: [fill(1, 1, rectMask({ x: 0, y: 0, w: 4, h: 4 }), "#ef4444", false)] }),
    );
    expect(callsOn(r, "drawing", "drawImage")[0]!.gco).toBe("source-over");
  });

  it("in order with the strokes", async () => {
    await r.engine.update(
      view({
        entries: [
          stroke(1, 1, 0.1),
          fill(2, 2, rectMask({ x: 5, y: 5, w: 2, h: 2 }), "#ef4444", true),
          stroke(3, 3, 0.3),
        ],
      }),
    );
    expect(opsOn(r, "drawing").filter((o) => o === "stroke" || o === "drawImage")).toEqual([
      "stroke",
      "drawImage",
      "stroke",
    ]);
  });

  it("a partner's fill is never worked out on arrival: no pixels are read", async () => {
    await r.engine.update(
      view({ entries: [fill(1, 1, rectMask({ x: 0, y: 0, w: 800, h: 600 }), "#ef4444", true)] }),
    );
    expect(r.calls.filter((c) => c.op === "getImageData")).toHaveLength(0);
  });

  it("the whole page: one patch, the page's size", async () => {
    await r.engine.update(
      view({ entries: [fill(1, 1, new Uint8Array(W * H).fill(1), "#000000", false)] }),
    );
    const [img, x, y] = callsOn(r, "patch", "putImageData")[0]!.args as [ImageData, number, number];
    expect([x, y, img.width, img.height]).toEqual([0, 0, W, H]);
  });
});

describe("#82 P18: a cut rubs out exactly its pixels", () => {
  let r: Rig;
  beforeEach(async () => (r = await ready()));

  it("a box: exactly those whole pixels cleared", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.1), boxCut(2, 2, { x: 13, y: 7, w: 101, h: 59 })] }),
    );
    const c = callsOn(r, "drawing", "clearRect");
    expect(c.map((k) => k.args)).toEqual([[13, 7, 101, 59]]);
    expect(opsOn(r, "drawing").indexOf("stroke")).toBeLessThan(
      opsOn(r, "drawing").indexOf("clearRect"),
    );
  });

  it("an area: exactly its pixels rubbed out (destination-out, the area opaque)", async () => {
    const m = maskOf([
      [100, 50],
      [101, 51],
    ]);
    await r.engine.update(view({ entries: [areaCut(1, 1, m)] }));
    const [img, x, y] = callsOn(r, "patch", "putImageData")[0]!.args as [ImageData, number, number];
    expect([x, y, img.width, img.height]).toEqual([100, 50, 2, 2]);
    expect([img.data[3], img.data[7], img.data[11], img.data[15]]).toEqual([255, 0, 0, 255]);
    const d = callsOn(r, "drawing", "drawImage");
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ gco: "destination-out" });
    expect(d[0]!.args).toEqual([r.canvases.patch, 100, 50, 2, 2, 100, 50, 2, 2]);
  });
});

describe("#82 P19: a picture, placed by its middle, size and turn", () => {
  let r: Rig;
  beforeEach(async () => (r = await ready()));

  it("translated to its middle (1/32 px), turned by rot / 1,000,000 rad, drawn centred at w/32 × h/32", async () => {
    const bin = png(3);
    await r.engine.update(view({ entries: [pic(1, 1, bin)] }));
    expect(r.decodes).toHaveLength(1);
    expect(r.decodes[0]!.type).toBe("image/png");
    expect([...r.decodes[0]!.bytes]).toEqual([...bin]);
    expect(opsOn(r, "drawing")).toEqual(["save", "translate", "rotate", "drawImage", "restore"]);
    const [tr, ro, di] = callsOn(r, "drawing").slice(1, 4);
    expect(tr!.args).toEqual([800, 600.5]);
    expect(ro!.args[0]).toBeCloseTo(0.523599, 9);
    expect(di!.args).toEqual([r.images[0], -160, -120, 320, 240]);
  });

  it("a JPEG is opened as a JPEG", async () => {
    await r.engine.update(view({ entries: [pic(1, 1, jpeg(4))] }));
    expect(r.decodes[0]!.type).toBe("image/jpeg");
  });

  it("odd sizes keep their fractions", async () => {
    await r.engine.update(
      view({ entries: [pic(1, 1, png(1), { x: 1, y: 33, w: 3, h: 65, rot: 0 })] }),
    );
    const di = callsOn(r, "drawing", "drawImage")[0]!;
    expect(di.args.slice(1)).toEqual([-3 / 64, -65 / 64, 3 / 32, 65 / 32]);
    expect(callsOn(r, "drawing", "translate")[0]!.args).toEqual([1 / 32, 33 / 32]);
  });
});

describe("#82 P18: a move: a cut and a picture, one action", () => {
  let r: Rig;
  beforeEach(async () => (r = await ready()));
  const box = { x: 40, y: 30, w: 200, h: 100 };
  const at = { x: 900 * 32, y: 500 * 32, w: 200 * 32, h: 100 * 32, rot: 0 };

  it("a box with its picture: the box cleared, then the picture drawn at its place", async () => {
    const bin = png(9);
    await r.engine.update(
      view({ entries: [entry(1, 1, { k: "move", box, img: bin.byteLength, ...at, bin })] }),
    );
    expect(opsOn(r, "drawing")).toEqual([
      "clearRect",
      "save",
      "translate",
      "rotate",
      "drawImage",
      "restore",
    ]);
    expect(callsOn(r, "drawing", "clearRect")[0]!.args).toEqual([40, 30, 200, 100]);
    expect(callsOn(r, "drawing", "translate")[0]!.args).toEqual([900, 500]);
    expect(callsOn(r, "drawing", "drawImage")[0]!.args).toEqual([r.images[0], -100, -50, 200, 100]);
  });

  it("an area with its picture: the area's bytes first, then the picture's", async () => {
    const m = rectMask({ x: 5, y: 6, w: 3, h: 2 });
    const area = areaBytes(m);
    const bin = join(area, png(2));
    await r.engine.update(
      view({ entries: [entry(1, 1, { k: "move", area: area.byteLength, img: 12, ...at, bin })] }),
    );
    expect([...r.decodes[0]!.bytes]).toEqual([...png(2)]);
    const d = callsOn(r, "drawing", "drawImage");
    expect(d[0]).toMatchObject({ gco: "destination-out" });
    expect(d[0]!.args).toEqual([r.canvases.patch, 5, 6, 3, 2, 5, 6, 3, 2]);
    expect(d[1]!.args[0]).toBe(r.images[0]);
  });

  it("without a picture (over 2 MiB, D10): the box copied from the page first, then cut, then the copy drawn", async () => {
    await r.engine.update(
      view({ entries: [stroke(1, 1, 0.05), entry(2, 2, { k: "move", box, ...at })] }),
    );
    expect(r.decodes).toHaveLength(0);
    const lift = r.made.find((c) => c.name === "lift")!;
    expect([lift.width, lift.height]).toEqual([200, 100]);
    const order = r.calls
      .filter((c) => c.op !== "save" && c.op !== "restore")
      .filter((c) => c.on === "lift" || c.on === "drawing")
      .map((c) => `${c.on}:${c.op}`);
    expect(order).toEqual([
      "drawing:beginPath",
      "drawing:moveTo",
      "drawing:lineTo",
      "drawing:stroke",
      "lift:drawImage",
      "drawing:clearRect",
      "drawing:translate",
      "drawing:rotate",
      "drawing:drawImage",
    ]);
    expect(callsOn(r, "lift", "drawImage")[0]!.args).toEqual([
      r.canvases.drawing,
      40,
      30,
      200,
      100,
      0,
      0,
      200,
      100,
    ]);
    expect(callsOn(r, "drawing", "drawImage")[0]!.args).toEqual([lift, -100, -50, 200, 100]);
  });

  it("without a picture, an area: only the area's pixels lifted (destination-in), only they cut", async () => {
    const m = maskOf([
      [10, 10],
      [12, 11],
    ]);
    const area = areaBytes(m);
    await r.engine.update(
      view({ entries: [entry(1, 1, { k: "move", area: area.byteLength, ...at, bin: area })] }),
    );
    const lift = r.made.find((c) => c.name === "lift")!;
    expect([lift.width, lift.height]).toEqual([3, 2]);
    const l = callsOn(r, "lift", "drawImage");
    expect(l[0]!.args).toEqual([r.canvases.drawing, 10, 10, 3, 2, 0, 0, 3, 2]);
    expect(l[1]).toMatchObject({ gco: "destination-in" });
    expect(l[1]!.args).toEqual([r.canvases.patch, 10, 10, 3, 2, 0, 0, 3, 2]);
    const d = callsOn(r, "drawing", "drawImage");
    expect(d[0]).toMatchObject({ gco: "destination-out" });
    expect(d[1]!.args[0]).toBe(lift);
  });
});

describe("#82 P12, P19: bytes that don't read paint nothing, and are reported once", () => {
  let r: Rig;
  beforeEach(async () => (r = await ready()));
  const junk = Uint8Array.from([0x01, 0x05]);

  it("a fill whose area doesn't read: nothing painted, onBadPixels once, the rest still drawn", async () => {
    const f = entry(1, 1, { k: "fill", colour: "#ef4444", under: true, area: 2, bin: junk });
    await r.engine.update(view({ entries: [f, stroke(2, 2, 0.2)] }));
    expect(callsOn(r, "drawing", "drawImage")).toHaveLength(0);
    expect(callsOn(r, "drawing", "stroke")).toHaveLength(1);
    expect(r.bad).toHaveBeenCalledTimes(1);
    // Drawn again from the base (an undo of the stroke): not reported again.
    await r.engine.update(view({ entries: [f] }));
    expect(r.bad).toHaveBeenCalledTimes(1);
  });

  it("a fill, a cut or a move with no bytes at all: nothing, reported", async () => {
    await r.engine.update(
      view({
        entries: [
          entry(1, 1, { k: "fill", colour: "#ef4444", under: true, area: 10 }),
          entry(2, 2, { k: "cut", area: 10 }),
          entry(3, 3, { k: "pic", img: 10, ...place }),
          entry(4, 4, { k: "move", box: { x: 0, y: 0, w: 5, h: 5 }, img: 10, ...place }),
        ],
      }),
    );
    expect(callsOn(r, "drawing").filter((c) => c.op !== "save" && c.op !== "restore")).toHaveLength(
      0,
    );
    expect(r.bad).toHaveBeenCalledTimes(4);
  });

  it("a cut whose area doesn't read: nothing rubbed out", async () => {
    await r.engine.update(view({ entries: [entry(1, 1, { k: "cut", area: 2, bin: junk })] }));
    expect(callsOn(r, "drawing")).toHaveLength(0);
    expect(r.bad).toHaveBeenCalledTimes(1);
  });

  it("a picture that won't open: nothing drawn, reported, and the update still finishes", async () => {
    r.failNextDecode();
    await expect(
      r.engine.update(view({ entries: [pic(1, 1, png(1)), stroke(2, 2, 0.2)] })),
    ).resolves.toBeUndefined();
    expect(callsOn(r, "drawing", "drawImage")).toHaveLength(0);
    expect(callsOn(r, "drawing", "stroke")).toHaveLength(1);
    expect(r.bad).toHaveBeenCalledTimes(1);
  });

  it("bytes that aren't a PNG or a JPEG: never opened", async () => {
    await r.engine.update(
      view({ entries: [pic(1, 1, Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0, 0, 0, 0, 0, 0]))] }),
    );
    expect(r.decodes).toHaveLength(0);
    expect(r.bad).toHaveBeenCalledTimes(1);
  });

  it("a move whose picture won't open: not even its cut", async () => {
    r.failNextDecode();
    const bin = png(1);
    await r.engine.update(
      view({
        entries: [
          entry(1, 1, {
            k: "move",
            box: { x: 0, y: 0, w: 9, h: 9 },
            img: bin.byteLength,
            ...place,
            bin,
          }),
        ],
      }),
    );
    expect(callsOn(r, "drawing", "clearRect")).toHaveLength(0);
    expect(r.bad).toHaveBeenCalledTimes(1);
  });

  it("a move whose area doesn't read: nothing (no lift, no cut)", async () => {
    await r.engine.update(
      view({ entries: [entry(1, 1, { k: "move", area: 2, ...place, bin: junk })] }),
    );
    expect(r.made.some((c) => c.name === "lift")).toBe(false);
    expect(callsOn(r, "drawing")).toHaveLength(0);
    expect(r.bad).toHaveBeenCalledTimes(1);
  });

  it("onBadPixels can be set after (as the screen does)", async () => {
    const later = vi.fn();
    r.engine.onBadPixels = later;
    await r.engine.update(view({ entries: [entry(1, 1, { k: "cut", area: 2, bin: junk })] }));
    expect(later).toHaveBeenCalledTimes(1);
  });
});

describe("#82 P19: pictures are opened one at a time and not kept (at most 4)", () => {
  it("never two opening at once, even with a PNG being made at the same time", async () => {
    const r = await ready({ manual: true });
    const entries = [pic(1, 1, png(1)), pic(2, 2, png(2)), pic(3, 3, png(3))];
    // (The PNG first: it starts at once, and the update then runs beside it.)
    const p = r.engine.drawingPng([pic(4, 4, png(4)), pic(5, 5, png(5))]);
    const u = r.engine.update(view({ entries }));
    for (let k = 0; k < 40; k++) {
      await new Promise((res) => setTimeout(res, 0));
      expect(r.pending.length).toBeLessThanOrEqual(1);
      r.pending.shift()?.();
    }
    await Promise.all([u, p]);
    expect(r.decodes).toHaveLength(5);
    expect(r.maxInFlight()).toBe(1);
  });

  it("at most 4 open pictures: the oldest are closed, and a closed one is never drawn", async () => {
    const r = await ready();
    const entries = [1, 2, 3, 4, 5, 6].map((n) => pic(n, n, png(n)));
    await r.engine.update(view({ entries }));
    expect(r.decodes).toHaveLength(6);
    expect(r.images.filter((i) => !i.closed)).toHaveLength(4);
    expect(r.images.slice(0, 2).every((i) => i.closed)).toBe(true);
    // Drawn again from the base (the first undone): never with a picture already closed.
    await r.engine.update(view({ entries: entries.slice(1) }));
    r.calls.forEach((c, at) => {
      const img = c.args[0] as FakeImage;
      if (c.op === "drawImage" && img.pic && img.closedAt !== undefined)
        expect(img.closedAt).toBeGreaterThan(at);
    });
    expect(r.decodes.length - r.images.filter((i) => i.closed).length).toBe(4);
    expect(r.images.filter((i) => !i.closed)).toHaveLength(4);
  });

  it("a picture still open is used again, not opened again", async () => {
    const r = await ready();
    const a = pic(1, 1, png(1));
    await r.engine.update(view({ entries: [a] }));
    await r.engine.update(view({ entries: [stroke(1, 9, 0.1), a] }));
    expect(r.decodes).toHaveLength(1);
    expect(r.calls.filter((c) => c.op === "drawImage" && c.args[0] === r.images[0])).toHaveLength(
      2,
    );
  });
});

describe("#82: areas read back aren't all kept", () => {
  it("at most 8 whole-page ones at once (each is 1.9 MB), however many fills; small ones are all kept", async () => {
    // (After the review: kept by their bytes, 16 MiB, not by how many; engine82cost.test.ts has the rest.)
    const r = await ready();
    const page = areaBytes(rectMask({ x: 0, y: 0, w: W, h: H }));
    const fills = Array.from({ length: 12 }, (_, n) =>
      entry(n + 1, n + 1, {
        k: "fill",
        colour: "#ef4444",
        under: false,
        area: page.byteLength,
        bin: page,
      }),
    );
    await r.engine.update(view({ entries: fills }));
    expect((r.engine as unknown as { areas: Map<unknown, unknown> }).areas.size).toBe(8);
    const small = await ready();
    const tiny = Array.from({ length: 12 }, (_, n) =>
      fill(n + 1, n + 1, rectMask({ x: n, y: 0, w: 1, h: 1 }), "#ef4444", false),
    );
    await small.engine.update(view({ entries: tiny }));
    expect((small.engine as unknown as { areas: Map<unknown, unknown> }).areas.size).toBe(12);
    // (Whole-page areas are its point: 0.9 s here under coverage, about 3.5 s on CI; 15 s is 4 times that.)
  }, 15_000);
});

describe("#82 P8: an undo of a pixel action draws again from the base, without it", () => {
  let r: Rig;
  beforeEach(async () => (r = await ready()));

  it("a fill undone: cleared, the base, the strokes; no fill", async () => {
    const f = fill(2, 2, rectMask({ x: 0, y: 0, w: 10, h: 10 }), "#ef4444", true);
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1), f, stroke(3, 3, 0.3)] }));
    r.reset();
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1), stroke(3, 3, 0.3)] }));
    expect(callsOn(r, "drawing", "clearRect")[0]!.args).toEqual([0, 0, W, H]);
    const d = callsOn(r, "drawing", "drawImage");
    expect(d.map((c) => c.args[0])).toEqual([r.canvases.base]);
    expect(callsOn(r, "drawing", "stroke")).toHaveLength(2);
    expect(callsOn(r, "patch")).toHaveLength(0);
  });

  it("with pictures: painted aside, then put on the drawing at once (never half drawn while one opens)", async () => {
    const r2 = await ready({ manual: true });
    const a = pic(2, 2, png(2));
    const go = r2.engine.update(view({ entries: [stroke(1, 1, 0.1), a] }));
    await new Promise((res) => setTimeout(res, 0));
    r2.pending.shift()!();
    await go;
    r2.reset();
    const undo = r2.engine.update(view({ entries: [a] }));
    await new Promise((res) => setTimeout(res, 0));
    // (The picture is still open from before: no wait. Draw a new one so it must wait.)
    await undo;
    r2.reset();
    const b = pic(3, 3, png(3));
    const again = r2.engine.update(view({ entries: [b, a] }));
    await new Promise((res) => setTimeout(res, 0));
    expect(callsOn(r2, "drawing")).toHaveLength(0);
    r2.pending.shift()!();
    await again;
    expect(opsOn(r2, "drawing")).toEqual(["clearRect", "drawImage"]);
    expect(callsOn(r2, "drawing", "drawImage")[0]!.args).toEqual([r2.canvases.redraw, 0, 0]);
    expect(callsOn(r2, "redraw", "drawImage").map((c) => c.args[0])).toEqual([
      r2.canvases.base,
      r2.images[1],
      r2.images[0],
    ]);
  });

  it("a fill merged into the base is painted on the base", async () => {
    await r.engine.update(
      view({
        entries: [fill(1, 1, rectMask({ x: 0, y: 0, w: 2, h: 2 }), "#ef4444", false)],
        flattenUpTo: 1,
      }),
    );
    expect(callsOn(r, "base", "drawImage")[0]!.args[0]).toBe(r.canvases.patch);
  });
});

describe("#82 P13, P10: drawingPng(entries) paints the new kinds too", () => {
  it("a fill and a picture on the PNG, not on the drawing", async () => {
    const r = await ready();
    await r.engine.update(view());
    r.reset();
    const blob = await r.engine.drawingPng([
      fill(1, 1, rectMask({ x: 3, y: 3, w: 2, h: 2 }), "#ef4444", true),
      pic(2, 2, png(5)),
      boxCut(3, 3, { x: 0, y: 0, w: 1, h: 1 }),
    ]);
    expect(await blob.text()).toBe("png 1600x1200");
    const p = callsOn(r, "png");
    expect(p.filter((c) => c.op === "drawImage").map((c) => c.args[0])).toEqual([
      r.canvases.base,
      r.canvases.patch,
      r.images[0],
    ]);
    expect(p.find((c) => c.op === "drawImage" && c.args[0] === r.canvases.patch)!.gco).toBe(
      "destination-over",
    );
    expect(p.filter((c) => c.op === "clearRect").map((c) => c.args)).toEqual([[0, 0, 1, 1]]);
    expect(callsOn(r, "drawing")).toHaveLength(0);
  });
});

describe("#82 P15, P16, P18: what the screen reads, and hiding what's lifted", () => {
  let r: Rig;
  beforeEach(async () => (r = await ready()));
  const target = () => fakeCanvas("target", 800, 600, r.calls) as unknown as HTMLCanvasElement;

  it("drawingPixels: one read of the whole drawing (no paper, no live strokes)", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1)] }));
    r.reset();
    const d = r.engine.drawingPixels();
    expect(d).toHaveLength(W * H * 4);
    expect(r.calls.map((c) => `${c.on}:${c.op}`)).toEqual(["drawing:getImageData"]);
    expect(r.calls[0]!.args).toEqual([0, 0, W, H]);
  });

  it("seenColourAt: the paper, then the drawing (with live strokes), at that pixel, as #rrggbb", async () => {
    await r.engine.update(
      view({
        paper: { tone: "night", pattern: "grid" },
        live: [
          { id: 1, by: "guest", tool: "brush", colour: "#ffd43b", size: 6, pts: [[0.1, 0.1]] },
        ],
      }),
    );
    r.reset();
    expect(r.engine.seenColourAt(120.7, 45.2)).toBe("#070707");
    const pick = r.made.find((c) => c.name === "pick")!;
    expect([pick.width, pick.height]).toEqual([1, 1]);
    const p = callsOn(r, "pick");
    expect(p.find((c) => c.op === "translate")!.args).toEqual([-120, -45]);
    expect(p.find((c) => c.op === "fillRect")).toMatchObject({
      fillStyle: "#211c38",
      args: [0, 0, W, H],
    });
    expect(p.find((c) => c.op === "drawImage")!.args).toEqual([r.canvases.live, 0, 0]);
    expect(p.at(-1)!.op === "getImageData" || p.some((c) => c.op === "getImageData")).toBe(true);
    expect(p.find((c) => c.op === "getImageData")!.args).toEqual([0, 0, 1, 1]);
    // Held to the page.
    r.reset();
    r.engine.seenColourAt(-4, 5000);
    expect(callsOn(r, "pick", "translate")[0]!.args).toEqual([0, -1199]);
  });

  it("liftPng(box): the drawing's pixels in the box, as a PNG the box's size", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1)] }));
    r.reset();
    const bytes = await r.engine.liftPng({ box: { x: 10, y: 20, w: 30, h: 40 } });
    expect(new TextDecoder().decode(bytes)).toBe("lift 30x40");
    expect(callsOn(r, "lift", "drawImage")[0]!.args).toEqual([
      r.canvases.drawing,
      10,
      20,
      30,
      40,
      0,
      0,
      30,
      40,
    ]);
  });

  it("liftPng(mask): the area's box, transparent outside the area", async () => {
    const bytes = await r.engine.liftPng({
      mask: maskOf([
        [50, 60],
        [52, 60],
      ]),
    });
    expect(new TextDecoder().decode(bytes)).toBe("lift 3x1");
    const l = callsOn(r, "lift", "drawImage");
    expect(l[1]).toMatchObject({ gco: "destination-in" });
    expect(l[1]!.args).toEqual([r.canvases.patch, 50, 60, 3, 1, 0, 0, 3, 1]);
  });

  it("drawTo with a box hidden: that box drawn empty on your screen; the drawing itself untouched", async () => {
    await r.engine.update(view({ entries: [stroke(1, 1, 0.1)] }));
    r.reset();
    r.engine.drawTo(target(), { box: { x: 1, y: 2, w: 3, h: 4 } });
    expect(callsOn(r, "hide").map((c) => c.op)).toEqual(["clearRect", "drawImage", "clearRect"]);
    expect(callsOn(r, "hide", "drawImage")[0]!.args).toEqual([r.canvases.drawing, 0, 0]);
    expect(callsOn(r, "hide", "clearRect")[1]!.args).toEqual([1, 2, 3, 4]);
    expect(callsOn(r, "target", "drawImage")[0]!.args).toEqual([r.canvases.hide, 0, 0, 800, 600]);
    expect(callsOn(r, "drawing")).toHaveLength(0);
    // Without: as before.
    r.reset();
    r.engine.drawTo(target());
    expect(callsOn(r, "target", "drawImage")[0]!.args).toEqual([
      r.canvases.drawing,
      0,
      0,
      800,
      600,
    ]);
  });

  it("drawTo with an area hidden: rubbed out over the live strokes too (the mockup's cut in the live list)", async () => {
    await r.engine.update(
      view({
        live: [
          { id: 1, by: "guest", tool: "brush", colour: "#ffd43b", size: 6, pts: [[0.1, 0.1]] },
        ],
      }),
    );
    r.reset();
    const m = maskOf([[7, 8]]);
    r.engine.drawTo(target(), { mask: m });
    const h = callsOn(r, "hide", "drawImage");
    expect(h[0]!.args).toEqual([r.canvases.live, 0, 0]);
    expect(h[1]).toMatchObject({ gco: "destination-out" });
    expect(h[1]!.args).toEqual([r.canvases.patch, 7, 8, 1, 1, 7, 8, 1, 1]);
    // The same area next frame: its pixels aren't put down again.
    r.reset();
    r.engine.drawTo(target(), { mask: m });
    expect(callsOn(r, "patch", "putImageData")).toHaveLength(0);
  });
});
