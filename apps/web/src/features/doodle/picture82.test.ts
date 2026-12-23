import { afterEach, describe, expect, it, vi } from "vitest";
import { CANT_ADD, preparePicture, type PictureDeps } from "./picture";

/**
 * #82 Doodle part 2, P19 and P20: your own picture in, checked and re-saved before anything shows (tests written
 * from docs/specs/82-doodle-pixels.md, "Pictures in: the checks, in order", before the code). The spec's numbers,
 * literally: first bytes PNG, JPEG, GIF or WebP (never SVG); at most 20 MB (20 × 1024 × 1024 bytes); width × height
 * by the header at most 40,000,000, before it's opened; fitted inside 1600 × 1200, never enlarged; JPEG at 0.9, 0.8,
 * 0.7, 0.6, 0.5 then 80 % smaller each time at 0.5, until at most 2 MiB, or PNG (80 % smaller each time) when
 * anything is see-through. jsdom has no canvas: the opening, drawing and saving are stand-ins that record what they
 * were asked; a real browser runs the real ones (e2e/doodlePicture82.spec.ts).
 */

const MiB = 1024 * 1024;

const u32be = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16be = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

function png(w: number, h: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...u32be(13),
    ...ascii("IHDR"),
    ...u32be(w),
    ...u32be(h),
    8,
    6,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
}
const seg = (m: number, payload: number[]) => [0xff, m, ...u16be(payload.length + 2), ...payload];
const sof = (w: number, h: number) => seg(0xc0, [8, ...u16be(h), ...u16be(w), 1, 1, 0x11, 0]);
/** A JPEG whose APP1 holds "Exif" and a GPS marker with a place in it, then its frame header. */
function jpegWithGps(w: number, h: number, before: number[] = []): Uint8Array<ArrayBuffer> {
  return new Uint8Array([
    0xff,
    0xd8,
    ...seg(0xe1, [...ascii("Exif"), 0, 0, ...ascii("MM"), 0, 42, ...ascii("GPS SECRET-LOCATION")]),
    ...before,
    ...sof(w, h),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]),
    0xff,
    0xd9,
  ]);
}
/** A GIF: its screen (no colour table), then its first frame's image descriptor (the screen's size unless said). */
function gif(
  w: number,
  h: number,
  frame: { w: number; h: number } = { w, h },
  before: number[] = [],
): Uint8Array<ArrayBuffer> {
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  return new Uint8Array([
    ...ascii("GIF89a"),
    ...u16(w),
    ...u16(h),
    0,
    0,
    0,
    ...before,
    0x2c,
    0,
    0,
    0,
    0,
    ...u16(frame.w),
    ...u16(frame.h),
    0,
    2,
    2,
    0x4c,
    0x01,
    0,
    0x3b,
  ]);
}
function webpX(w: number, h: number): Uint8Array<ArrayBuffer> {
  const data = [
    0,
    0,
    0,
    0,
    (w - 1) & 0xff,
    ((w - 1) >> 8) & 0xff,
    (w - 1) >> 16,
    (h - 1) & 0xff,
    ((h - 1) >> 8) & 0xff,
    (h - 1) >> 16,
  ];
  return new Uint8Array([
    ...ascii("RIFF"),
    22,
    0,
    0,
    0,
    ...ascii("WEBPVP8X"),
    10,
    0,
    0,
    0,
    ...data,
  ]);
}

/**
 * A file of `size` bytes starting with `head` (zeros after), that records how far anything read it: a 25 MB file
 * is never really made.
 */
function file(head: Uint8Array, size = head.byteLength, type = "") {
  const reads: Array<[number, number]> = [];
  const make = (start: number, end: number): Blob => {
    reads.push([start, end]);
    const out = new Uint8Array(Math.max(0, end - start));
    out.set(head.subarray(start, Math.min(end, head.byteLength)));
    return new Blob([out]);
  };
  const f = {
    size,
    type,
    slice: (start = 0, end = size) => make(start, Math.min(end, size)),
    arrayBuffer: () => make(0, size).arrayBuffer(),
    stream: () => make(0, size).stream(),
    text: () => make(0, size).text(),
  };
  return {
    file: f as unknown as Blob,
    reads,
    maxRead: () => Math.max(0, ...reads.map((r) => r[1])),
  };
}

type FakeCanvas = { width: number; height: number };
type Encoded = { type: string; quality: number | undefined; w: number; h: number };

/**
 * The stand-ins: `decode` opens to `opened` (the upright size), every pixel opaque unless `seeThrough`, and the
 * encoder writes a real header of the canvas's size, padded to `sizeOf(...)` bytes.
 */
function deps(
  opts: {
    opened?: { width: number; height: number };
    seeThrough?: "none" | "last" | "first";
    sizeOf?: (e: Encoded) => number;
    encodeNull?: boolean;
  } = {},
) {
  const encoded: Encoded[] = [];
  const outputs: Uint8Array<ArrayBuffer>[] = [];
  const close = vi.fn();
  const d = {
    decode: vi.fn(async () => ({ ...(opts.opened ?? { width: 400, height: 300 }), close })),
    makeCanvas: vi.fn((w: number, h: number) => ({ width: w, height: h }) as FakeCanvas),
    draw: vi.fn(),
    readPixels: vi.fn((c: FakeCanvas) => {
      const px = new Uint8ClampedArray(c.width * c.height * 4).fill(255);
      if (opts.seeThrough === "last") px[px.length - 1] = 254;
      if (opts.seeThrough === "first") px[3] = 0;
      return px;
    }),
    encode: vi.fn(async (c: FakeCanvas, type: string, quality?: number) => {
      const e = { type, quality, w: c.width, h: c.height };
      encoded.push(e);
      if (opts.encodeNull) return null;
      const header = type === "image/png" ? png(c.width, c.height) : jpegNoExif(c.width, c.height);
      const out = new Uint8Array(Math.max(header.byteLength, opts.sizeOf?.(e) ?? 1000));
      out.set(header);
      outputs.push(out);
      return new Blob([out], { type });
    }),
  };
  return { d: d as unknown as Partial<PictureDeps>, raw: d, encoded, outputs, close };
}
function jpegNoExif(w: number, h: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array([
    0xff,
    0xd8,
    ...seg(0xe0, ascii("JFIF\0")),
    ...sof(w, h),
    ...seg(0xda, [0]),
    0xff,
    0xd9,
  ]);
}

afterEach(() => vi.unstubAllGlobals());

/** The stand-ins with the real opening (createImageBitmap, stubbed per test). */
function withoutDecode(raw: ReturnType<typeof deps>["raw"]): Partial<PictureDeps> {
  const rest: Partial<typeof raw> = { ...raw };
  delete rest.decode;
  return rest;
}

describe("#82 P19: the toast's words", () => {
  it('a refused picture says "That picture can\'t be added"', () => {
    expect(CANT_ADD).toBe("That picture can't be added");
  });
});

describe("#82 P19 step 1: the first bytes say PNG, JPEG, GIF or WebP", () => {
  it.each([
    ["a PNG", png(400, 300)],
    ["a JPEG", jpegWithGps(400, 300)],
    ["a GIF", gif(400, 300)],
    ["a WebP", webpX(400, 300)],
  ])("%s goes on to be opened", async (_, head) => {
    const { d, raw } = deps();
    expect(await preparePicture(file(head).file, d)).not.toBeNull();
    expect(raw.decode).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "an SVG named .png, typed image/png",
      ascii('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'),
    ],
    ["an HTML page", ascii("<!doctype html><script>alert(1)</script>")],
    ["a renamed text file", ascii("hello, this is not a picture at all")],
    ["nothing", []],
  ])("%s: refused, never opened", async (_, head) => {
    const { d, raw } = deps();
    expect(
      await preparePicture(file(new Uint8Array(head), head.length, "image/png").file, d),
    ).toBeNull();
    expect(raw.decode).not.toHaveBeenCalled();
  });

  it("a PNG-looking file with no size in its header: refused, never opened", async () => {
    const broken = png(400, 300);
    broken.set(ascii("tEXt"), 12);
    const { d, raw } = deps();
    expect(await preparePicture(file(broken).file, d)).toBeNull();
    expect(raw.decode).not.toHaveBeenCalled();
  });
});

describe("#82 P19 step 2: at most 20 MB (20 × 1024 × 1024 bytes)", () => {
  it("exactly 20 MB is fine", async () => {
    const { d, raw } = deps();
    expect(await preparePicture(file(png(400, 300), 20 * MiB).file, d)).not.toBeNull();
    expect(raw.decode).toHaveBeenCalledTimes(1);
  });

  it("one byte over: refused, never opened", async () => {
    const { d, raw } = deps();
    expect(await preparePicture(file(png(400, 300), 20 * MiB + 1).file, d)).toBeNull();
    expect(raw.decode).not.toHaveBeenCalled();
  });

  it("a 25 MB file is refused without being read (only its first bytes)", async () => {
    const { d, raw } = deps();
    const f = file(png(400, 300), 25 * MiB);
    expect(await preparePicture(f.file, d)).toBeNull();
    expect(raw.decode).not.toHaveBeenCalled();
    expect(f.maxRead()).toBeLessThanOrEqual(64 * 1024);
  });
});

describe("#82 P19 step 3: at most 40 megapixels by the header, before it's opened", () => {
  it("exactly 40,000,000 (8000 × 5000) is opened", async () => {
    const { d, raw } = deps({ opened: { width: 8000, height: 5000 } });
    expect(await preparePicture(file(png(8000, 5000)).file, d)).not.toBeNull();
    expect(raw.decode).toHaveBeenCalledTimes(1);
  });

  it("40,000,001 (40,000,001 × 1): refused, never opened", async () => {
    const { d, raw } = deps();
    expect(await preparePicture(file(png(40_000_001, 1)).file, d)).toBeNull();
    expect(raw.decode).not.toHaveBeenCalled();
  });

  it.each([
    ["PNG", png(30_000, 30_000)],
    ["JPEG", jpegWithGps(30_000, 30_000)],
    ["GIF", gif(30_000, 30_000)],
    ["GIF (a 1 × 1 screen, its first frame 30,000 × 30,000)", gif(1, 1, { w: 30_000, h: 30_000 })],
    ["WebP", webpX(30_000, 30_000)],
  ])("a 30,000 × 30,000 %s 'bomb' (a few bytes): refused, never opened", async (_, head) => {
    const { d, raw } = deps();
    expect(await preparePicture(file(head).file, d)).toBeNull();
    expect(raw.decode).not.toHaveBeenCalled();
  });

  it("#82 review: a GIF whose first frame comes after 200 KB of comments still has its size read (and checked)", async () => {
    const comment: number[] = [0x21, 0xfe];
    for (let i = 0; i < 800; i++) comment.push(255, ...new Array(255).fill(0x41));
    comment.push(0);
    const ok = deps();
    expect(
      await preparePicture(file(gif(400, 300, { w: 400, h: 300 }, comment)).file, ok.d),
    ).not.toBeNull();
    const bomb = deps();
    expect(
      await preparePicture(file(gif(1, 1, { w: 30_000, h: 30_000 }, comment)).file, bomb.d),
    ).toBeNull();
    expect(bomb.raw.decode).not.toHaveBeenCalled();
  });

  it("a JPEG whose frame header comes after 200 KB of other segments still has its size read", async () => {
    const big: number[] = [];
    for (let i = 0; i < 3; i++) big.push(...seg(0xe2, new Array(65_000).fill(7)));
    const { d, raw } = deps();
    expect(await preparePicture(file(jpegWithGps(30_000, 30_000, big)).file, d)).toBeNull();
    expect(raw.decode).not.toHaveBeenCalled();
    const ok = deps();
    expect(await preparePicture(file(jpegWithGps(400, 300, big)).file, ok.d)).not.toBeNull();
  });

  it("a JPEG whose segments run on past 1 MiB without a frame header: refused, never opened, read no further", async () => {
    const segs: number[] = [];
    while (segs.length < 1.2 * MiB) segs.push(...seg(0xe2, new Array(65_000).fill(7)));
    const head = new Uint8Array([0xff, 0xd8, ...segs, ...sof(400, 300)]);
    const { d, raw } = deps();
    const f = file(head, head.byteLength);
    expect(await preparePicture(f.file, d)).toBeNull();
    expect(raw.decode).not.toHaveBeenCalled();
    expect(f.maxRead()).toBeLessThanOrEqual(MiB);
  });
});

describe("#82 P19 step 4: opened, upright, fitted inside 1600 × 1200, never enlarged", () => {
  it.each([
    [400, 300, 400, 300],
    [1600, 1200, 1600, 1200],
    [3200, 1200, 1600, 600],
    [1200, 1600, 900, 1200],
    [4000, 3000, 1600, 1200],
    [1601, 1200, 1600, 1199],
    [1, 100_000, 1, 1200],
    [100_000, 3, 1600, 1],
    [1, 1, 1, 1],
  ])("%i × %i is redrawn at %i × %i", async (w, h, fw, fh) => {
    const { d, raw, encoded } = deps({ opened: { width: w, height: h } });
    const out = await preparePicture(file(png(w, h)).file, d);
    expect(out).toMatchObject({ w: fw, h: fh });
    expect(raw.makeCanvas).toHaveBeenCalledWith(fw, fh);
    expect(raw.draw).toHaveBeenCalledWith(expect.anything(), expect.anything(), fw, fh);
    expect(encoded[0]).toMatchObject({ w: fw, h: fh });
  });

  it("upright: the size it opens to (turned by its own orientation) is fitted, not its header's", async () => {
    // A phone photo: stored 4000 × 3000 on its side, orientation 6: upright it's 3000 × 4000.
    const { d } = deps({ opened: { width: 3000, height: 4000 } });
    expect(await preparePicture(file(jpegWithGps(4000, 3000)).file, d)).toMatchObject({
      w: 900,
      h: 1200,
    });
  });

  it("opened just once, the file itself (a GIF: the browser's first frame), and closed when done", async () => {
    const big = (e: Encoded) => (e.w > 1000 ? 3 * MiB : 1000);
    const { d, raw, close } = deps({ opened: { width: 1600, height: 1200 }, sizeOf: big });
    const f = file(gif(1600, 1200));
    expect(await preparePicture(f.file, d)).not.toBeNull();
    expect(raw.decode).toHaveBeenCalledTimes(1);
    expect(raw.decode).toHaveBeenCalledWith(f.file);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("opening fails (a broken file): refused", async () => {
    const { d, raw } = deps();
    raw.decode.mockRejectedValueOnce(new Error("broken"));
    expect(await preparePicture(file(png(400, 300)).file, d)).toBeNull();
  });

  it("opened to a size of 0, or to over 40 megapixels: refused, and closed", async () => {
    for (const opened of [
      { width: 0, height: 300 },
      { width: 400, height: 0 },
      { width: 8001, height: 5000 },
    ]) {
      const { d, raw, close } = deps({ opened });
      expect(await preparePicture(file(png(400, 300)).file, d)).toBeNull();
      expect(raw.encode).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(1);
    }
  });
});

describe("#82 P19 step 5: saved again, at most 2 MiB", () => {
  it("nothing see-through: JPEG at 0.9", async () => {
    const { d, encoded } = deps();
    const out = await preparePicture(file(png(400, 300)).file, d);
    expect(out?.type).toBe("image/jpeg");
    expect(encoded).toEqual([{ type: "image/jpeg", quality: 0.9, w: 400, h: 300 }]);
  });

  it.each(["last", "first"] as const)(
    "one see-through pixel (the %s): PNG, never JPEG",
    async (where) => {
      const { d, encoded } = deps({ seeThrough: where });
      const out = await preparePicture(file(png(400, 300)).file, d);
      expect(out?.type).toBe("image/png");
      expect(encoded.map((e) => e.type)).toEqual(["image/png"]);
    },
  );

  it("JPEG: 0.9, 0.8, 0.7, … stopping at the first at most 2 MiB (exactly 2 MiB fits)", async () => {
    const sizes: Record<string, number> = { "0.9": 3 * MiB, "0.8": 2 * MiB + 1, "0.7": 2 * MiB };
    const { d, encoded } = deps({ sizeOf: (e) => sizes[String(e.quality)] ?? 1000 });
    const out = await preparePicture(file(png(400, 300)).file, d);
    expect(encoded.map((e) => e.quality)).toEqual([0.9, 0.8, 0.7]);
    expect(out?.bytes.byteLength).toBe(2 * MiB);
  });

  it("JPEG: down to 0.5, then 80 % smaller each time at 0.5, until it fits", async () => {
    // 2 bytes a pixel: 1600 × 1200 and 1280 × 960 are too big, 1024 × 768 fits.
    const { d, encoded } = deps({
      opened: { width: 1600, height: 1200 },
      sizeOf: (e) => e.w * e.h * 2,
    });
    const out = await preparePicture(file(png(1600, 1200)).file, d);
    expect(encoded).toEqual([
      { type: "image/jpeg", quality: 0.9, w: 1600, h: 1200 },
      { type: "image/jpeg", quality: 0.8, w: 1600, h: 1200 },
      { type: "image/jpeg", quality: 0.7, w: 1600, h: 1200 },
      { type: "image/jpeg", quality: 0.6, w: 1600, h: 1200 },
      { type: "image/jpeg", quality: 0.5, w: 1600, h: 1200 },
      { type: "image/jpeg", quality: 0.5, w: 1280, h: 960 },
      { type: "image/jpeg", quality: 0.5, w: 1024, h: 768 },
    ]);
    expect(out).toMatchObject({ type: "image/jpeg", w: 1024, h: 768 });
  });

  it("PNG: 80 % smaller each time until it fits", async () => {
    const { d, encoded, raw } = deps({
      opened: { width: 1600, height: 1200 },
      seeThrough: "last",
      sizeOf: (e) => e.w * e.h * 2,
    });
    const out = await preparePicture(file(png(1600, 1200)).file, d);
    expect(encoded.map((e) => [e.type, e.w, e.h])).toEqual([
      ["image/png", 1600, 1200],
      ["image/png", 1280, 960],
      ["image/png", 1024, 768],
    ]);
    expect(out).toMatchObject({ type: "image/png", w: 1024, h: 768 });
    // Each smaller one is redrawn from the opened picture, at its size.
    expect(raw.draw).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 1024, 768);
  });

  it("never fits, down to 1 × 1: refused (and it stops)", async () => {
    const { d, encoded, close } = deps({
      opened: { width: 1600, height: 1200 },
      sizeOf: () => 3 * MiB,
    });
    expect(await preparePicture(file(png(1600, 1200)).file, d)).toBeNull();
    expect(encoded.at(-1)).toMatchObject({ w: 1, h: 1 });
    expect(encoded.length).toBeLessThan(60);
    // every step smaller than the one before
    for (let i = 5; i < encoded.length; i++)
      expect(encoded[i]!.w * encoded[i]!.h).toBeLessThan(encoded[i - 1]!.w * encoded[i - 1]!.h);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("the canvas can't save: refused, and closed", async () => {
    const { d, close } = deps({ encodeNull: true });
    expect(await preparePicture(file(png(400, 300)).file, d)).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("our own bug guard: what the encoder gave isn't a wire picture (a GIF, or too big a header): refused", async () => {
    const { d, raw } = deps();
    raw.encode.mockResolvedValueOnce(new Blob([gif(400, 300)]));
    expect(await preparePicture(file(png(400, 300)).file, d)).toBeNull();
    const two = deps();
    two.raw.encode.mockResolvedValueOnce(new Blob([png(1601, 300)]));
    expect(await preparePicture(file(png(400, 300)).file, two.d)).toBeNull();
  });
});

describe("#82 P20: no hidden data out", () => {
  it("the bytes returned are exactly the encoder's: a JPEG's Exif and its GPS place never come out", async () => {
    const { d, outputs } = deps();
    const input = jpegWithGps(400, 300);
    expect(new TextDecoder().decode(input)).toContain("SECRET-LOCATION");
    const out = await preparePicture(file(input).file, d);
    expect(out).not.toBeNull();
    expect([...out!.bytes]).toEqual([...outputs[0]!]);
    const text = new TextDecoder("latin1").decode(out!.bytes);
    expect(text).not.toContain("Exif");
    expect(text).not.toContain("GPS");
    expect(text).not.toContain("SECRET-LOCATION");
  });
});

describe("#82 P19: the real browser's parts (the defaults)", () => {
  it("opens with the picture's own orientation (from-image)", async () => {
    const close = vi.fn();
    const cib = vi.fn(async () => ({ width: 400, height: 300, close }));
    vi.stubGlobal("createImageBitmap", cib);
    const rest = withoutDecode(deps().raw);
    const f = file(png(400, 300));
    await preparePicture(f.file, rest);
    expect(cib).toHaveBeenCalledWith(f.file, { imageOrientation: "from-image" });
    expect(close).toHaveBeenCalled();
  });

  it("a browser that doesn't know from-image (a TypeError): opened without it (its default is upright)", async () => {
    const cib = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("bad enum"))
      .mockResolvedValueOnce({ width: 400, height: 300, close: vi.fn() });
    vi.stubGlobal("createImageBitmap", cib);
    const rest = withoutDecode(deps().raw);
    expect(await preparePicture(file(png(400, 300)).file, rest)).not.toBeNull();
    expect(cib).toHaveBeenCalledTimes(2);
    expect(cib.mock.calls[1]).toHaveLength(1);
  });

  it("a broken picture (not a TypeError) isn't opened twice", async () => {
    const cib = vi.fn().mockRejectedValue(new DOMException("broken", "InvalidStateError"));
    vi.stubGlobal("createImageBitmap", cib);
    const rest = withoutDecode(deps().raw);
    expect(await preparePicture(file(png(400, 300)).file, rest)).toBeNull();
    expect(cib).toHaveBeenCalledTimes(1);
  });
});
