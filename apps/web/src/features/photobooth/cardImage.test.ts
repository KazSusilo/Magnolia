import { describe, expect, it } from "vitest";
import { drawCard, renderCard, type CardImage } from "./cardImage";

/**
 * #19 P2, P6, P7: the downloaded card, drawn on a pretend canvas that records every call (tests written from
 * docs/specs/19-style.md before the code). Sizes and colours are the spec's, written out.
 */
type Call = { op: string; args: unknown[]; fill?: unknown; font?: string; align?: string };

function recorder() {
  const calls: Call[] = [];
  const stops: Array<[number, string]> = [];
  const ctx = {
    fillStyle: "" as unknown,
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    imageSmoothingQuality: "low",
    fillRect: (...args: unknown[]) => calls.push({ op: "fillRect", args, fill: ctx.fillStyle }),
    drawImage: (...args: unknown[]) => calls.push({ op: "drawImage", args }),
    fillText: (...args: unknown[]) =>
      calls.push({
        op: "fillText",
        args,
        fill: ctx.fillStyle,
        font: ctx.font,
        align: ctx.textAlign,
      }),
    createLinearGradient: (...args: number[]) => {
      const g = {
        gradient: args,
        stops,
        addColorStop: (at: number, c: string) => stops.push([at, c]),
      };
      return g;
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, stops };
}

/** A half of a photo: 960 × 1080 (8:9), named so the test can tell them apart. */
const half = (name: string): CardImage =>
  ({ name, width: 960, height: 1080 }) as unknown as CardImage;

const twoCut = (frame: "white" | "black" | "gradient" | "pink") => ({
  layout: "2-cut" as const,
  frame,
  date: "2026-12-06",
  font: "Caveat",
  photos: [
    [half("1-left"), half("1-right")],
    [half("2-left"), half("2-right")],
  ] as Array<[CardImage, CardImage]>,
});

describe("#19 P2: the frame, drawn", () => {
  it("White: the whole card white, then dark ink text", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, twoCut("white"));
    expect(calls[0]).toEqual({ op: "fillRect", args: [0, 0, 2064, 2510], fill: "#ffffff" });
    for (const t of calls.filter((c) => c.op === "fillText")) expect(t.fill).toBe("#1f1b24");
  });

  it("Black: the whole card black, white text", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, twoCut("black"));
    expect(calls[0]).toMatchObject({ op: "fillRect", args: [0, 0, 2064, 2510], fill: "#1b1c1f" });
    for (const t of calls.filter((c) => c.op === "fillText")) expect(t.fill).toBe("#ffffff");
  });

  it("Pink (a plain colour): the card pink, its own darker text", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, twoCut("pink"));
    expect(calls[0]).toMatchObject({ op: "fillRect", fill: "#fbd3e1" });
    for (const t of calls.filter((c) => c.op === "fillText")) expect(t.fill).toBe("#8a2c4f");
  });

  it("Gradient: top to bottom, the host's pink to the guest's blue; white text (changed by #36 P3: deeper blue)", () => {
    const { ctx, calls, stops } = recorder();
    drawCard(ctx, twoCut("gradient"));
    const fill = calls[0]!.fill as { gradient: number[] };
    expect(fill.gradient).toEqual([0, 0, 0, 2510]);
    expect(stops).toEqual([
      [0, "#e8579c"],
      [1, "#2f62d6"],
    ]);
    for (const t of calls.filter((c) => c.op === "fillText")) expect(t.fill).toBe("#ffffff");
  });
});

describe("#20 P15, P17: Gradient is the couple's own colours", () => {
  it("the host's colour at the top, the guest's at the bottom (Lime and Baby Blue); the text the more readable ink (changed by #36 P3: Teal and Yellow are gone)", () => {
    const { ctx, calls, stops } = recorder();
    drawCard(ctx, { ...twoCut("gradient"), colours: { host: "lime", guest: "baby-blue" } });
    expect(stops).toEqual([
      [0, "#a3e635"],
      [1, "#7cc4f5"],
    ]);
    // White reads at about 1.5:1 on the lime; the darker ink (Baby Blue's #1d6aa0) at least 3:1 on both.
    for (const t of calls.filter((c) => c.op === "fillText")) expect(t.fill).toBe("#1d6aa0");
  });

  it("pink and blue (the starting colours) keep white text", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, { ...twoCut("gradient"), colours: { host: "pink", guest: "blue" } });
    for (const t of calls.filter((c) => c.op === "fillText")) expect(t.fill).toBe("#ffffff");
  });

  it("always the host's colour on top (whoever downloads it)", () => {
    const { ctx, stops } = recorder();
    drawCard(ctx, { ...twoCut("gradient"), colours: { host: "violet", guest: "green" } });
    expect(stops[0]).toEqual([0, "#a78bfa"]);
  });
});

describe("#19 P7: the photos and the band, where the card on screen has them", () => {
  it("each photo's two halves side by side in its slot (2 cut: 1920 × 1080 at 72, 72 and 72, 1224)", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, twoCut("white"));
    const drawn = calls
      .filter((c) => c.op === "drawImage")
      .map((c) => [(c.args[0] as { name: string }).name, ...c.args.slice(5)]);
    expect(drawn).toEqual([
      ["1-left", 72, 72, 960, 1080],
      ["1-right", 1032, 72, 960, 1080],
      ["2-left", 72, 1224, 960, 1080],
      ["2-right", 1032, 1224, 960, 1080],
    ]);
  });

  it("#27 P4: a 960 × 1080 half is drawn dot for dot: the whole photo, at its own size", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, twoCut("white"));
    for (const c of calls.filter((c) => c.op === "drawImage")) {
      expect(c.args.slice(1, 5)).toEqual([0, 0, 960, 1080]);
      expect(c.args.slice(7, 9)).toEqual([960, 1080]);
    }
  });

  it("each half fills its place without stretching (cut to its shape from the middle)", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, twoCut("white"));
    for (const c of calls.filter((c) => c.op === "drawImage")) {
      const [, sx, sy, sw, sh, , , dw, dh] = c.args as number[];
      // The part of the photo used has the place's shape (no stretching)…
      expect(sw! / sh!).toBeCloseTo(dw! / dh!, 6);
      // …is as big as the photo allows (one side whole), and is from the middle.
      expect(Math.max(sw! / 960, sh! / 1080)).toBeCloseTo(1, 6);
      expect(sx).toBeCloseTo((960 - sw!) / 2, 6);
      expect(sy).toBeCloseTo((1080 - sh!) / 2, 6);
    }
  });

  it('"Magnolia" bottom left and the date bottom right, in the band, in the font on screen', () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, twoCut("white"));
    const texts = calls.filter((c) => c.op === "fillText");
    expect(texts.map((t) => [t.args[0], t.align])).toEqual([
      ["Magnolia", "left"],
      ["Dec 6, 2026", "right"],
    ]);
    const [magnolia, date] = texts;
    expect(magnolia!.args[1]).toBe(72); // (the border)
    expect(date!.args[1]).toBe(2064 - 72);
    // In the middle of the band (2304 to 2510).
    expect(magnolia!.args[2]).toBe(2407);
    expect(parseFloat(magnolia!.font!.replace("bold ", ""))).toBeCloseTo(2064 * 0.045, 6);
    expect(parseFloat(date!.font!)).toBeCloseTo(2064 * 0.045 * 0.72, 6);
  });

  it("the photos are drawn after the frame (over it), the text last", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, twoCut("gradient"));
    expect(calls.map((c) => c.op)).toEqual([
      "fillRect",
      "drawImage",
      "drawImage",
      "drawImage",
      "drawImage",
      "fillText",
      "fillText",
    ]);
  });
});

describe("#19 P6: the file", () => {
  it("a JPEG at quality 0.92, on a canvas the card's size", async () => {
    const { ctx } = recorder();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (cb: (b: Blob | null) => void, type: string, quality: number) =>
        cb(new Blob([`${type} ${quality} ${canvas.width}x${canvas.height}`], { type })),
    };
    const loaded: Blob[] = [];
    const blob = await renderCard(
      {
        ...twoCut("white"),
        photos: [
          [new Blob(["a"]), new Blob(["b"])],
          [new Blob(["c"]), new Blob(["d"])],
        ],
      },
      {
        createCanvas: () => canvas as unknown as HTMLCanvasElement,
        loadImage: async (b) => {
          loaded.push(b);
          return half("x");
        },
      },
    );
    // (The size it was drawn at; emptied afterwards.)
    expect(await blob!.text()).toBe("image/jpeg 0.92 2064x2510");
    expect(blob?.type).toBe("image/jpeg");

    expect(loaded).toHaveLength(4);
  });

  it("the photos opened to draw it are released, and the canvas emptied (phones have little memory)", async () => {
    const { ctx } = recorder();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (cb: (b: Blob | null) => void, type: string) => cb(new Blob(["x"], { type })),
    };
    let closed = 0;
    const blob = await renderCard(
      {
        ...twoCut("white"),
        photos: [
          [new Blob(["a"]), new Blob(["b"])],
          [new Blob(["c"]), new Blob(["d"])],
        ],
      },
      {
        createCanvas: () => canvas as unknown as HTMLCanvasElement,
        loadImage: async () =>
          ({ ...half("x"), close: () => void closed++ }) as unknown as CardImage,
      },
    );
    expect(blob).not.toBeNull();
    expect(closed).toBe(4);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it("…and released when one of them doesn't open, too", async () => {
    let closed = 0;
    let n = 0;
    const blob = await renderCard(
      {
        ...twoCut("white"),
        photos: [
          [new Blob(["a"]), new Blob(["b"])],
          [new Blob(["c"]), new Blob(["d"])],
        ],
      },
      {
        createCanvas: () => ({}) as HTMLCanvasElement,
        loadImage: async () =>
          n++ === 2 ? null : ({ ...half("x"), close: () => void closed++ } as unknown as CardImage),
      },
    );
    expect(blob).toBeNull();
    expect(closed).toBe(3);
  });

  it("negative: a photo that doesn't open: no file", async () => {
    const { ctx } = recorder();
    const blob = await renderCard(
      {
        ...twoCut("white"),
        photos: [
          [new Blob(["a"]), new Blob(["b"])],
          [new Blob(["c"]), new Blob(["d"])],
        ],
      },
      {
        createCanvas: () =>
          ({
            width: 0,
            height: 0,
            getContext: () => ctx,
            toBlob: () => {},
          }) as unknown as HTMLCanvasElement,
        loadImage: async () => null,
      },
    );
    expect(blob).toBeNull();
  });
});

describe("#30 P29: the date in Gaegu, the logo still Caveat", () => {
  it("draws Magnolia in the card's font and the date in the date font", () => {
    const { ctx, calls } = recorder();
    drawCard(ctx, { ...twoCut("white"), dateFont: "Gaegu" });
    const [magnolia, date] = calls.filter((c) => c.op === "fillText");
    expect(magnolia!.font).toMatch(/Caveat$/);
    expect(date!.font).toMatch(/Gaegu$/);
  });
});
