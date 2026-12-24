import * as shared from "@magnolia/shared";
import { encodePoints, type DoodleAction, type Entry } from "@magnolia/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCanvas, type CanvasCall, type FakeCanvas } from "@/test/fakeCanvas";
import { AREA_BYTES_KEPT, PageEngine, type CanvasPurpose } from "./engine";
import { encodeArea } from "./pixels";
import type { DoodleView } from "./types";

/**
 * #82, after the review and the threat review (the attack table's "A partner's fill freezing your screen: fills are
 * painted, never worked out"): what painting the pixel actions costs. An area is read once (its mask and its box in
 * one read, never a second scan of the page) and kept small (its box's pixels only), up to 16 MiB of them, so a page
 * of many small fills is drawn again (an undo) without reading any again; a move without a picture uses one lift
 * canvas, however many; and one update that throws never stops the ones after it.
 * (Tests written before the code.)
 */

vi.mock("@magnolia/shared", async (orig) => {
  const real = await orig<typeof import("@magnolia/shared")>();
  return {
    ...real,
    decodeArea: vi.fn(real.decodeArea),
    decodeAreaBox: vi.fn(real.decodeAreaBox),
    areaBox: vi.fn(real.areaBox),
  };
});

const W = 1600;
const H = 1200;

function rig(opts: { throwOnce?: CanvasPurpose; decodeThrowsOnce?: boolean } = {}) {
  const calls: CanvasCall[] = [];
  const made: FakeCanvas[] = [];
  let throwFor = opts.throwOnce;
  let decodeThrows = opts.decodeThrowsOnce ?? false;
  const bad = vi.fn();
  const engine = new PageEngine({
    makeCanvas: (w, h, purpose) => {
      if (purpose === throwFor) {
        throwFor = undefined;
        throw new Error("no canvas");
      }
      const c = fakeCanvas(purpose, w, h, calls);
      made.push(c);
      return c as unknown as HTMLCanvasElement;
    },
    decode: async () => ({}) as CanvasImageSource,
    decodeImage: () => {
      if (decodeThrows) {
        decodeThrows = false;
        // (Thrown straight away, not a rejected promise.)
        throw new Error("won't open");
      }
      return Promise.resolve({ close() {} } as unknown as CanvasImageSource & { close(): void });
    },
    toPng: async () => new Blob(["png"], { type: "image/png" }),
    onBadPixels: bad,
  });
  return { engine, calls, made, bad, reset: () => (calls.length = 0) };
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
const entry = (seq: number, id: number, action: DoodleAction): Entry => ({
  seq,
  by: "guest",
  id,
  action,
});
const stroke = (seq: number, id: number) =>
  entry(seq, id, {
    k: "stroke",
    tool: "brush",
    colour: "#2f62d6",
    size: 18,
    pts: encodePoints([
      [0.1, 0.5],
      [0.15, 0.6],
    ]),
  });
const fillOf = (seq: number, id: number, bin: Uint8Array, colour = "#ef4444"): Entry =>
  entry(seq, id, { k: "fill", colour, under: false, area: bin.byteLength, bin });

/** An honest small fill's bytes, as a screen sends them (the smallest form): a w × h block at (x, y). */
async function blockBytes(x: number, y: number, w: number, h: number) {
  const m = new Uint8Array(W * H);
  for (let yy = y; yy < y + h; yy++) m.fill(1, yy * W + x, yy * W + x + w);
  return (await encodeArea(m))!;
}

const decodes = () =>
  vi.mocked(shared.decodeArea).mock.calls.length +
  vi.mocked(shared.decodeAreaBox).mock.calls.length;

/** A w × h block at (x, y) as its counts (what a screen sends for a small block: the smallest form), written directly. */
function blockRuns(x: number, y: number, w: number, h: number) {
  const out: number[] = [0x01];
  const push = (n: number) => {
    do {
      let b = n & 0x7f;
      n >>>= 7;
      if (n) b |= 0x80;
      out.push(b);
    } while (n);
  };
  push(y * W + x);
  for (let row = 0; row < h; row++) {
    push(w);
    push(row < h - 1 ? W - w : W * H - ((y + row) * W + x + w));
  }
  return Uint8Array.from(out);
}

/** A page of 150 small fills (30 × 20 blocks, 15 a row), each its own colour. */
const page150: Entry[] = Array.from({ length: 150 }, (_, n) =>
  fillOf(
    n + 2,
    n + 2,
    blockRuns((n % 15) * 100 + 5, Math.floor(n / 15) * 100 + 5, 30, 20),
    `#${(0x100000 + n * 997).toString(16).slice(-6)}`,
  ),
);

beforeEach(() => {
  vi.mocked(shared.decodeArea).mockClear();
  vi.mocked(shared.decodeAreaBox).mockClear();
  vi.mocked(shared.areaBox).mockClear();
});

describe("#82 cost: a fill's area is read once, with its box, and kept small", () => {
  it("an arriving fill is read once, its box worked out as it's read (no second full-page scan)", async () => {
    const r = rig();
    await r.engine.update(view({ entries: page150.slice(0, 1) }));
    expect(decodes()).toBe(1);
    expect(shared.areaBox).not.toHaveBeenCalled();
  });

  it("an undo on a page of 150 small fills reads none of them again", async () => {
    const r = rig();
    await r.engine.update(view({ entries: [stroke(1, 1), ...page150] }));
    expect(decodes()).toBe(150);
    vi.mocked(shared.decodeArea).mockClear();
    vi.mocked(shared.decodeAreaBox).mockClear();
    // (The stroke under them all undone: every fill is drawn again from the base.)
    r.reset();
    await r.engine.update(view({ entries: page150 }));
    expect(r.calls.filter((c) => c.on === "drawing" && c.op === "drawImage")).toHaveLength(151);
    expect(decodes()).toBe(0);
  });

  it("an undo on a page of 150 small fills puts down only their boxes' pixels (work, not time: 150 × 30 × 20)", async () => {
    // (It was 1.7 s in jsdom: every fill read again and painted through a whole page. Counted as pixels put down,
    // the same on any machine: a page-sized patch per fill would be 150 × 1,920,000.)
    const r = rig();
    await r.engine.update(view({ entries: [stroke(1, 1), ...page150] }));
    vi.mocked(shared.decodeArea).mockClear();
    vi.mocked(shared.decodeAreaBox).mockClear();
    r.reset();
    await r.engine.update(view({ entries: page150 }));
    const put = r.calls.filter((c) => c.op === "putImageData");
    const pixels = put.reduce((n, c) => {
      const img = c.args[0] as { width: number; height: number };
      return n + img.width * img.height;
    }, 0);
    expect(put).toHaveLength(150);
    expect(pixels).toBe(150 * 30 * 20);
    // (And each is drawn onto the page by its box, not as a whole page: after the base, 150 draws of 30 × 20.)
    const drawn = r.calls.filter((c) => c.on === "drawing" && c.op === "drawImage").slice(1);
    expect(drawn).toHaveLength(150);
    for (const c of drawn) expect(c.args.slice(3, 5)).toEqual([30, 20]);
    expect(decodes()).toBe(0);
  });

  it("a kept area is only its box's pixels; what's kept is at most 16 MiB, however big the fills", async () => {
    expect(AREA_BYTES_KEPT).toBe(16 * 1024 * 1024);
    const r = rig();
    const whole = await blockBytes(0, 0, W, H);
    const big = Array.from({ length: 12 }, (_, n) => fillOf(n + 1, n + 1, whole));
    await r.engine.update(view({ entries: big }));
    const kept = (r.engine as unknown as { areas: Map<unknown, { mask: Uint8Array } | null> })
      .areas;
    let bytes = 0;
    for (const a of kept.values()) bytes += a?.mask.byteLength ?? 0;
    expect(bytes).toBeLessThanOrEqual(16 * 1024 * 1024);
    // (8 whole pages fit: 15.4 MB.)
    expect(kept.size).toBe(8);
    const small = rig();
    await small.engine.update(view({ entries: page150.slice(0, 1) }));
    const one = [
      ...(
        small.engine as unknown as { areas: Map<unknown, { mask: Uint8Array } | null> }
      ).areas.values(),
    ][0]!;
    expect(one.mask.byteLength).toBe(30 * 20);
  });

  it("an area at the page's far corner is painted right from its kept box (only the box's pixels touched)", async () => {
    const r = rig();
    const bin = await blockBytes(W - 3, H - 2, 3, 2);
    await r.engine.update(view({ entries: [fillOf(1, 1, bin, "#102030")] }));
    const put = r.calls.find((c) => c.on === "patch" && c.op === "putImageData")!;
    const img = put.args[0] as ImageData;
    expect([img.width, img.height, put.args[1], put.args[2]]).toEqual([3, 2, W - 3, H - 2]);
    expect([...img.data.subarray(0, 4)]).toEqual([0x10, 0x20, 0x30, 255]);
    expect(img.data.every((v, i) => v === [0x10, 0x20, 0x30, 255][i % 4])).toBe(true);
    const d = r.calls.find(
      (c) =>
        c.on === "drawing" && c.op === "drawImage" && (c.args[0] as FakeCanvas).name === "patch",
    )!;
    expect(d.args.slice(1)).toEqual([W - 3, H - 2, 3, 2, W - 3, H - 2, 3, 2]);
  });
});

describe("#82 cost: a move without a picture uses one lift canvas", () => {
  it("20 moves, then a redraw of them all: at most one lift canvas made", async () => {
    const r = rig();
    const moves = Array.from({ length: 20 }, (_, n) =>
      entry(n + 2, n + 2, {
        k: "move",
        box: { x: 10 * n, y: 10, w: 100 + n, h: 50 },
        x: 800 * 32,
        y: 600 * 32,
        w: 100 * 32,
        h: 50 * 32,
        rot: 0,
      }),
    );
    await r.engine.update(view({ entries: [stroke(1, 1), ...moves] }));
    await r.engine.update(view({ entries: moves }));
    expect(r.made.filter((c) => c.name === "lift").length).toBeLessThanOrEqual(1);
  });

  it("a reused lift canvas starts empty and the box's size each time", async () => {
    const r = rig();
    const mv = (seq: number, w: number, h: number) =>
      entry(seq, seq, { k: "move", box: { x: 0, y: 0, w, h }, x: 0, y: 0, w: 32, h: 32, rot: 0 });
    await r.engine.update(view({ entries: [mv(1, 30, 20)] }));
    r.reset();
    await r.engine.update(view({ entries: [mv(1, 30, 20), mv(2, 30, 20), mv(3, 50, 40)] }));
    const lift = r.made.find((c) => c.name === "lift")!;
    expect([lift.width, lift.height]).toEqual([50, 40]);
    const lc = r.calls.filter((c) => c.on === "lift" && c.op !== "save" && c.op !== "restore");
    // (Only the new two are painted.) The second (the same size): cleared, then copied. The third: a new size
    // (which empties it), then copied.
    expect(lc.map((c) => c.op)).toEqual(["clearRect", "drawImage", "drawImage"]);
    expect(lc[0]!.args).toEqual([0, 0, 30, 20]);
  });
});

describe("#82: one update that throws never stops the ones after it", () => {
  it("a canvas that can't be made once: that update draws nothing, the next draws (from the base again)", async () => {
    const r = rig({ throwOnce: "patch" });
    await r.engine.update(view());
    const f = page150[0]!;
    await expect(r.engine.update(view({ entries: [f] }))).resolves.toBeUndefined();
    r.reset();
    await r.engine.update(view({ entries: [f, stroke(200, 200)] }));
    const d = r.calls.filter((c) => c.on === "drawing");
    expect(d.filter((c) => c.op === "clearRect")[0]?.args).toEqual([0, 0, W, H]);
    expect(d.filter((c) => c.op === "drawImage")).toHaveLength(2);
    expect(d.filter((c) => c.op === "stroke")).toHaveLength(1);
  });

  it("a picture opener that throws straight away: reported, and the next update still draws", async () => {
    const r = rig({ decodeThrowsOnce: true });
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 1]);
    const p = entry(1, 1, {
      k: "pic",
      img: png.byteLength,
      x: 0,
      y: 0,
      w: 32,
      h: 32,
      rot: 0,
      bin: png,
    });
    await r.engine.update(view({ entries: [p] }));
    expect(r.bad).toHaveBeenCalledTimes(1);
    r.reset();
    await r.engine.update(view({ entries: [p, stroke(2, 2)] }));
    expect(r.calls.filter((c) => c.on === "drawing" && c.op === "stroke")).toHaveLength(1);
  });

  it("a PNG asked for after a throw still comes", async () => {
    const r = rig({ throwOnce: "redraw" });
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 1]);
    const p = entry(2, 2, {
      k: "pic",
      img: png.byteLength,
      x: 0,
      y: 0,
      w: 32,
      h: 32,
      rot: 0,
      bin: png,
    });
    await r.engine.update(view({ entries: [stroke(1, 1), p] }));
    await r.engine.update(view({ entries: [p] })).catch(() => {});
    await expect(r.engine.drawingPng([p])).resolves.toBeInstanceOf(Blob);
  });
});
