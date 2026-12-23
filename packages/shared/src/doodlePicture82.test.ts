import { describe, expect, it } from "vitest";
import { isWirePicture, pictureType, pictureWork, sniffPicture } from "./index";

/** The header walk's steps for one picture (work, not time: the same on any machine). */
function steps(b: Uint8Array) {
  pictureWork.steps = 0;
  const got = sniffPicture(b);
  return { got, steps: pictureWork.steps };
}

/**
 * #82 Doodle part 2, P19: a picture's kind and size by its own bytes, before anything opens it (tests written from
 * docs/specs/82-doodle-pixels.md, "Pictures in: the checks, in order" and "A picture on the wire", before the code).
 * The numbers are the spec's, literally: on the wire at most 2 MiB (2 × 1024 × 1024 bytes), a PNG or JPEG only, its
 * header's size at least 1 × 1 and at most 1600 × 1200. Every header here is built by hand, byte by byte.
 */

const MiB = 1024 * 1024;

function u32be(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}
function u16be(n: number): number[] {
  return [(n >> 8) & 0xff, n & 0xff];
}
function u16le(n: number): number[] {
  return [n & 0xff, (n >> 8) & 0xff];
}
function u24le(n: number): number[] {
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
}
function ascii(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0));
}
/** Bytes, padded with zeros to `total` (to reach an exact file size). */
function bytes(parts: number[], total = parts.length): Uint8Array {
  const b = new Uint8Array(total);
  b.set(parts.slice(0, total));
  return b;
}

/** A PNG: the 8-byte signature, then IHDR (length 13) with its width and height, depth 8, colour type 6. */
function png(w: number, h: number, total?: number): Uint8Array {
  const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = [...u32be(13), ...ascii("IHDR"), ...u32be(w), ...u32be(h), 8, 6, 0, 0, 0];
  const crc = [0, 0, 0, 0];
  const iend = [...u32be(0), ...ascii("IEND"), 0xae, 0x42, 0x60, 0x82];
  const all = [...head, ...ihdr, ...crc, ...iend];
  return bytes(all, total ?? all.length);
}

/** A JPEG segment: FF, its marker, its length (2 + the payload), its payload. */
function seg(marker: number, payload: number[]): number[] {
  return [0xff, marker, ...u16be(payload.length + 2), ...payload];
}
/** A frame header's payload: precision 8, height, width, 3 components. */
function frame(w: number, h: number): number[] {
  return [8, ...u16be(h), ...u16be(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
}
/** A JPEG: SOI, an APP1 holding "Exif" and a GPS-ish payload, a COM, then the frame (SOF0 by default), SOS. */
function jpeg(w: number, h: number, sof = 0xc0, total?: number): Uint8Array {
  const all = [
    0xff,
    0xd8,
    ...seg(0xe1, [...ascii("Exif"), 0, 0, ...ascii("MM"), 0, 42, ...ascii("GPS SECRET-LOCATION")]),
    ...seg(0xfe, ascii("a comment")),
    ...seg(0xdb, new Array(65).fill(1)),
    ...seg(sof, frame(w, h)),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]),
    0x12,
    0x34,
    0xff,
    0xd9,
  ];
  return bytes(all, total ?? all.length);
}
/** Where a GIF's first frame goes, and what comes before it (each extension: its label and its sub-blocks). */
type GifFrame = { left?: number; top?: number; w?: number; h?: number; exts?: number[][] };
/** A GIF's blocks: an extension (0x21) with its label and data in sub-blocks of at most 255, then the 0 end. */
function gifExt(label: number, data: number[]): number[] {
  const out = [0x21, label];
  for (let at = 0; at < data.length; at += 255) {
    const part = data.slice(at, at + 255);
    out.push(part.length, ...part);
  }
  return [...out, 0];
}
/**
 * A GIF: its logical screen (w × h) with a 256-colour global table (0xF7), a graphic control extension and any
 * others, then the first frame's image descriptor (its own place and size: the screen's unless said), a little
 * image data and the trailer.
 */
function gif(w: number, h: number, version = "GIF89a", f: GifFrame = {}): Uint8Array {
  const exts = f.exts ?? [gifExt(0xf9, [0, 0, 0, 0])];
  return bytes([
    ...ascii(version),
    ...u16le(w),
    ...u16le(h),
    0xf7,
    0,
    0,
    ...new Array(768).fill(0),
    ...exts.flat(),
    0x2c,
    ...u16le(f.left ?? 0),
    ...u16le(f.top ?? 0),
    ...u16le(f.w ?? w),
    ...u16le(f.h ?? h),
    0,
    2,
    2,
    0x4c,
    0x01,
    0,
    0x3b,
  ]);
}
/** The bytes up to the end of a GIF's first image descriptor (what's needed for its size). */
const GIF_HEAD = 6 + 7 + 768 + 8 + 10;
function riff(chunk: string, data: number[]): Uint8Array {
  const body = [...ascii("WEBP"), ...ascii(chunk), ...u32le(data.length), ...data];
  return bytes([...ascii("RIFF"), ...u32le(body.length), ...body]);
}
function u32le(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}
/** WebP, lossy: a key frame's tag, the start code 9D 01 2A, 14-bit width and height. */
function webpLossy(w: number, h: number): Uint8Array {
  return riff("VP8 ", [0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a, ...u16le(w), ...u16le(h), 0, 0, 0, 0]);
}
/** WebP, lossless: 0x2F, then width − 1 and height − 1 in 14 bits each, packed little-endian. */
function webpLossless(w: number, h: number): Uint8Array {
  const v = (w - 1) | ((h - 1) << 14);
  return riff("VP8L", [0x2f, ...u32le(v >>> 0), 0, 0, 0]);
}
/** WebP, extended: flags, 3 reserved, canvas width − 1 and height − 1 in 24 bits each. */
function webpExtended(w: number, h: number): Uint8Array {
  return riff("VP8X", [0x10, 0, 0, 0, ...u24le(w - 1), ...u24le(h - 1)]);
}

describe("#82 P19: a picture's kind by its first bytes", () => {
  it.each([
    ["png", png(400, 300), 400, 300],
    ["jpeg (APP1 Exif, a comment, tables, then SOF0)", jpeg(640, 480), 640, 480],
    ["jpeg (progressive, SOF2)", jpeg(1024, 768, 0xc2), 1024, 768],
    ["jpeg (SOF15)", jpeg(33, 44, 0xcf), 33, 44],
    ["gif (89a)", gif(320, 200), 320, 200],
    ["gif (87a)", gif(7, 9, "GIF87a"), 7, 9],
    ["webp (VP8, lossy)", webpLossy(550, 368), 550, 368],
    ["webp (VP8L, lossless)", webpLossless(1600, 1200), 1600, 1200],
    ["webp (VP8X, extended)", webpExtended(5000, 3000), 5000, 3000],
  ])("%s: its size is read from the header", (_, b, w, h) => {
    const s = sniffPicture(b);
    expect(s).toEqual({ type: expect.any(String), w, h });
    expect(pictureType(b)).toBe(s!.type);
  });

  it("names each kind", () => {
    expect(sniffPicture(png(1, 1))?.type).toBe("png");
    expect(sniffPicture(jpeg(1, 1))?.type).toBe("jpeg");
    expect(sniffPicture(gif(1, 1))?.type).toBe("gif");
    expect(sniffPicture(webpLossy(1, 1))?.type).toBe("webp");
    expect(sniffPicture(webpLossless(1, 1))?.type).toBe("webp");
    expect(sniffPicture(webpExtended(1, 1))?.type).toBe("webp");
  });

  it("WebP's largest sizes: 16383 (VP8, VP8L's 14 bits) and 16,777,216 (VP8X's 24 bits)", () => {
    expect(sniffPicture(webpLossy(16383, 16383))).toEqual({ type: "webp", w: 16383, h: 16383 });
    expect(sniffPicture(webpLossless(16384, 16384))).toEqual({ type: "webp", w: 16384, h: 16384 });
    expect(sniffPicture(webpExtended(16_777_216, 2))).toEqual({
      type: "webp",
      w: 16_777_216,
      h: 2,
    });
  });

  it("a lossy WebP's two top bits are its scaling, not its size", () => {
    const b = webpLossy(100, 50);
    b[27] = b[27]! | 0xc0; // width's high byte: scale bits
    b[29] = b[29]! | 0x40; // height's
    expect(sniffPicture(b)).toEqual({ type: "webp", w: 100, h: 50 });
  });

  it.each([
    ["SVG", ascii('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>')],
    ["SVG with an XML line first", ascii('<?xml version="1.0"?><svg width="10" height="10"/>')],
    ["HTML", ascii("<!doctype html><html><body><img src=x onerror=alert(1)></body></html>")],
    [
      "a text file renamed .png",
      ascii("just some text, nothing to see here, honestly, none at all"),
    ],
    ["empty", []],
    ["BMP", [0x42, 0x4d, ...new Array(60).fill(0)]],
    [
      "a PNG signature with one byte wrong",
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b, ...png(4, 4).slice(8)],
    ],
    [
      "RIFF but WAVE",
      [...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVEfmt "), ...new Array(30).fill(1)],
    ],
    ["GIF88a", [...gif(5, 5, "GIF88a")]],
  ])("%s: not a picture (null)", (_, b) => {
    expect(sniffPicture(new Uint8Array(b))).toBeNull();
    expect(pictureType(new Uint8Array(b))).toBeNull();
  });
});

describe("#82 P19: no size, no picture (null, never a throw)", () => {
  it.each([
    ["a PNG of width 0", png(0, 10)],
    ["a PNG of height 0", png(10, 0)],
    ["a JPEG of width 0", jpeg(0, 10)],
    ["a JPEG of height 0", jpeg(10, 0)],
    ["a GIF of width 0", gif(0, 10)],
    ["a GIF of height 0", gif(10, 0)],
    ["a lossy WebP of width 0", webpLossy(0, 10)],
    ["a lossy WebP of height 0", webpLossy(10, 0)],
  ])("%s", (_, b) => {
    expect(sniffPicture(b)).toBeNull();
  });

  it("a PNG whose first chunk isn't IHDR, or isn't 13 long: null", () => {
    const notIhdr = png(10, 10);
    notIhdr.set(ascii("tEXt"), 12);
    expect(sniffPicture(notIhdr)).toBeNull();
    const long = png(10, 10);
    long.set(u32be(14), 8);
    expect(sniffPicture(long)).toBeNull();
    // (still a PNG by its signature)
    expect(pictureType(notIhdr)).toBe("png");
  });

  it("every header cut short, at every length: null (the kind alone is still known)", () => {
    const cases: Array<[Uint8Array, number]> = [
      [png(10, 10), 24],
      [gif(10, 10), GIF_HEAD],
      [webpLossy(10, 10), 30],
      [webpLossless(10, 10), 25],
      [webpExtended(10, 10), 30],
    ];
    for (const [b, need] of cases) {
      expect(sniffPicture(b.slice(0, need))).not.toBeNull();
      for (let n = 0; n < need; n++) expect(sniffPicture(b.slice(0, n))).toBeNull();
    }
    const j = jpeg(10, 10);
    const sof = j.findIndex((v, i) => v === 0xff && j[i + 1] === 0xc0);
    for (let n = 0; n < sof + 9; n++) expect(sniffPicture(j.slice(0, n))).toBeNull();
    expect(sniffPicture(j.slice(0, sof + 9))).not.toBeNull();
  });

  it("a JPEG whose frame header is cut off in its middle: null", () => {
    const j = jpeg(640, 480);
    const at = j.findIndex((v, i) => v === 0xff && j[i + 1] === 0xc0);
    for (let n = at; n < at + 9; n++) expect(sniffPicture(j.slice(0, n))).toBeNull();
    expect(sniffPicture(j.slice(0, at + 9))).toEqual({ type: "jpeg", w: 640, h: 480 });
  });

  it("a JPEG with no frame header before SOS, or before its end: null", () => {
    const noFrame = new Uint8Array([
      0xff,
      0xd8,
      ...seg(0xe0, ascii("JFIF\0")),
      ...seg(0xda, [1, 1, 0]),
      1,
      2,
      0xff,
      0xd9,
    ]);
    expect(sniffPicture(noFrame)).toBeNull();
    const ends = new Uint8Array([0xff, 0xd8, ...seg(0xe0, ascii("JFIF\0")), 0xff, 0xd9]);
    expect(sniffPicture(ends)).toBeNull();
  });

  it("DHT (C4), JPG (C8) and DAC (CC) are not frame headers", () => {
    for (const m of [0xc4, 0xc8, 0xcc]) {
      const b = new Uint8Array([
        0xff,
        0xd8,
        ...seg(m, frame(300, 200)),
        ...seg(0xc0, frame(64, 32)),
        ...seg(0xda, [0]),
      ]);
      expect(sniffPicture(b)).toEqual({ type: "jpeg", w: 64, h: 32 });
    }
  });

  it.each([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])(
    "SOF %s is a frame header",
    (m) => {
      expect(sniffPicture(jpeg(12, 34, m))).toEqual({ type: "jpeg", w: 12, h: 34 });
    },
  );

  it("fill bytes (extra FFs) before a marker are skipped; restart markers have no length", () => {
    const b = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xff,
      0xff,
      ...seg(0xe0, ascii("JFIF\0")).slice(1),
      0xff,
      0xd0,
      ...seg(0xc0, frame(77, 66)),
    ]);
    expect(sniffPicture(b)).toEqual({ type: "jpeg", w: 77, h: 66 });
  });

  it.each([
    ["past the end", 0xfff0],
    ["0", 0],
    ["1", 1],
  ])("a JPEG segment whose length is %s: null", (_, len) => {
    const b = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe1,
      ...u16be(len),
      1,
      2,
      3,
      ...seg(0xc0, frame(10, 10)),
    ]);
    expect(sniffPicture(b)).toBeNull();
  });

  it("a frame header shorter than its sizes: null", () => {
    const b = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, ...u16be(4), 8, 0, 10, 0, 10, 3]);
    expect(sniffPicture(b)).toBeNull();
  });

  it("garbage after FF D8 FF: null", () => {
    expect(sniffPicture(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
    expect(sniffPicture(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBeNull();
    const g = new Uint8Array(4000);
    g.set([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
    for (let i = 6; i < g.length; i++) g[i] = (i * 37) & 0x7f; // never an FF where a marker should be
    expect(sniffPicture(g)).toBeNull();
    expect(pictureType(g)).toBe("jpeg");
    // Garbage between segments, even with a real frame header after it: no searching ahead for one.
    const hidden = new Uint8Array([
      0xff,
      0xd8,
      ...seg(0xe0, ascii("JFIF\0")),
      0x12,
      ...seg(0xc0, frame(10, 10)),
    ]);
    expect(sniffPicture(hidden)).toBeNull();
  });

  it("a JPEG made only of empty segments ends (no endless walk), as does one of all FFs", () => {
    const many: number[] = [0xff, 0xd8];
    for (let i = 0; i < 30_000; i++) many.push(0xff, 0xe2, 0, 2);
    // (Each step moves on at least a byte: never more steps than bytes, so never a hang or a walk back.)
    const a = steps(new Uint8Array(many));
    expect(a.got).toBeNull();
    expect(a.steps).toBeGreaterThanOrEqual(30_000);
    expect(a.steps).toBeLessThanOrEqual(many.length);
    const ff = steps(new Uint8Array(100_000).fill(0xff));
    expect(ff.got).toBeNull();
    expect(ff.steps).toBeLessThanOrEqual(100_000);
  });

  it("fuzz: thousands of random and mutated headers never throw, never hang", () => {
    let seed = 82;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x80000000;
    };
    const seeds = [
      png(400, 300),
      jpeg(640, 480),
      jpeg(64, 64, 0xc2),
      gif(9, 9),
      webpLossy(5, 5),
      webpLossless(7, 7),
      webpExtended(9, 9),
    ];
    for (let i = 0; i < 5000; i++) {
      let b: Uint8Array;
      if (i % 5 === 0) {
        b = new Uint8Array(Math.floor(rnd() * 200));
        for (let k = 0; k < b.length; k++) b[k] = Math.floor(rnd() * 256);
      } else {
        const base = seeds[i % seeds.length]!;
        b = base.slice(0, Math.floor(rnd() * (base.length + 1)));
        const flips = 1 + Math.floor(rnd() * 6);
        for (let f = 0; f < flips && b.length; f++)
          b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
      }
      const { got: s, steps: n } = steps(b);
      // (Never more steps than bytes: it never hangs, whatever the bytes.)
      expect(n).toBeLessThanOrEqual(b.length);
      if (s) {
        expect(s.w).toBeGreaterThanOrEqual(1);
        expect(s.h).toBeGreaterThanOrEqual(1);
      }
      expect(typeof isWirePicture(b)).toBe("boolean");
    }
  });

  it("reads a view into a bigger buffer by its own offset", () => {
    const big = new Uint8Array(100);
    big.set(png(321, 123), 10);
    expect(sniffPicture(big.subarray(10))).toEqual({ type: "png", w: 321, h: 123 });
  });
});

describe("#82 P19: a picture on the wire (what arrives from a partner)", () => {
  it("a PNG or JPEG at most 1600 × 1200 is fine", () => {
    expect(isWirePicture(png(1600, 1200))).toBe(true);
    expect(isWirePicture(jpeg(1600, 1200))).toBe(true);
    expect(isWirePicture(png(1, 1))).toBe(true);
    expect(isWirePicture(jpeg(1, 1, 0xc2))).toBe(true);
  });

  it("1601 × 1200 and 1600 × 1201: refused", () => {
    expect(isWirePicture(png(1601, 1200))).toBe(false);
    expect(isWirePicture(png(1600, 1201))).toBe(false);
    expect(isWirePicture(jpeg(1601, 1200))).toBe(false);
    expect(isWirePicture(jpeg(1600, 1201))).toBe(false);
  });

  it("a 30,000 × 30,000 'bomb' PNG: its size is read, and it's refused", () => {
    expect(sniffPicture(png(30_000, 30_000))).toEqual({ type: "png", w: 30_000, h: 30_000 });
    expect(isWirePicture(png(30_000, 30_000))).toBe(false);
    expect(isWirePicture(jpeg(30_000, 30_000))).toBe(false);
  });

  it("a PNG width past 2³¹ reads as itself, and is refused", () => {
    expect(isWirePicture(png(0xffffffff, 1))).toBe(false);
  });

  it("exactly 2 MiB is fine; one byte over is refused", () => {
    expect(isWirePicture(png(800, 600, 2 * MiB))).toBe(true);
    expect(isWirePicture(png(800, 600, 2 * MiB + 1))).toBe(false);
    expect(isWirePicture(jpeg(800, 600, 0xc0, 2 * MiB))).toBe(true);
    expect(isWirePicture(jpeg(800, 600, 0xc0, 2 * MiB + 1))).toBe(false);
  });

  it("GIF and WebP don't travel (only the re-saved PNG and JPEG do)", () => {
    expect(isWirePicture(gif(10, 10))).toBe(false);
    expect(isWirePicture(webpLossy(10, 10))).toBe(false);
    expect(isWirePicture(webpLossless(10, 10))).toBe(false);
    expect(isWirePicture(webpExtended(10, 10))).toBe(false);
  });

  it("SVG, HTML, nothing, a 0-size or a cut-off header: refused", () => {
    expect(isWirePicture(new Uint8Array(ascii("<svg width='1' height='1'/>")))).toBe(false);
    expect(isWirePicture(new Uint8Array(ascii("<html></html>")))).toBe(false);
    expect(isWirePicture(new Uint8Array())).toBe(false);
    expect(isWirePicture(png(0, 5))).toBe(false);
    expect(isWirePicture(png(5, 5).slice(0, 20))).toBe(false);
  });
});

describe("#82 review: a GIF's size is its screen's or its first frame's, whichever is bigger", () => {
  it("a 1 × 1 screen with a 30,000 × 30,000 first frame: 30,000 × 30,000 (over 40 MP)", () => {
    const b = gif(1, 1, "GIF89a", { w: 30_000, h: 30_000 });
    expect(sniffPicture(b)).toEqual({ type: "gif", w: 30_000, h: 30_000 });
  });

  it("the frame's place counts: a 100 × 100 frame at (50, 20) on a 100 × 100 screen is 150 × 120", () => {
    const b = gif(100, 100, "GIF89a", { left: 50, top: 20, w: 100, h: 100 });
    expect(sniffPicture(b)).toEqual({ type: "gif", w: 150, h: 120 });
  });

  it("a frame inside a bigger screen: the screen's size", () => {
    expect(sniffPicture(gif(640, 480, "GIF89a", { left: 5, top: 5, w: 10, h: 10 }))).toEqual({
      type: "gif",
      w: 640,
      h: 480,
    });
  });

  it("no global colour table, and the extensions skipped (a comment of many sub-blocks, NETSCAPE's loop)", () => {
    const exts = [
      gifExt(0xfe, new Array(1000).fill(0x41)),
      gifExt(0xff, [...ascii("NETSCAPE2.0")])
        .slice(0, -1)
        .concat([3, 1, 0, 0, 0]),
      gifExt(0xf9, [0, 0, 0, 0]),
    ];
    const b = gif(1, 1, "GIF89a", { w: 9000, h: 8000, exts });
    expect(sniffPicture(b)).toEqual({ type: "gif", w: 9000, h: 8000 });
    // (Without its 768-byte table: the packed byte says none.)
    const noTable = [...b.slice(0, 13), ...b.slice(13 + 768)];
    noTable[10] = 0x00;
    expect(sniffPicture(new Uint8Array(noTable))).toEqual({ type: "gif", w: 9000, h: 8000 });
  });

  it("the table's size comes from its packed byte (a 2-colour table is 6 bytes)", () => {
    const b = gif(4, 4, "GIF89a", { w: 5000, h: 5000 });
    const small = [...b.slice(0, 13), 0, 0, 0, 1, 1, 1, ...b.slice(13 + 768)];
    small[10] = 0x80;
    expect(sniffPicture(new Uint8Array(small))).toEqual({ type: "gif", w: 5000, h: 5000 });
  });

  it("no image descriptor within the bytes: null (cut before it, the trailer first, or a block that isn't one)", () => {
    const b = gif(10, 10);
    for (let n = 13; n < GIF_HEAD; n++) expect(sniffPicture(b.slice(0, n))).toBeNull();
    expect(sniffPicture(b.slice(0, GIF_HEAD))).toEqual({ type: "gif", w: 10, h: 10 });
    expect(sniffPicture(gif(10, 10, "GIF89a", { exts: [[0x3b]] }))).toBeNull();
    expect(sniffPicture(gif(10, 10, "GIF89a", { exts: [[0x99]] }))).toBeNull();
    // (Shaped like an extension, but not introduced by 0x21: not one.)
    expect(sniffPicture(gif(10, 10, "GIF89a", { exts: [[0x99, 0xfe, 0]] }))).toBeNull();
    // An extension whose sub-block says more than there is.
    const runOff = [...b.slice(0, 13 + 768), 0x21, 0xfe, 200, 1, 2, 3];
    expect(sniffPicture(new Uint8Array(runOff))).toBeNull();
  });

  it("thousands of empty extensions: walked quickly, never a hang", () => {
    const exts = Array.from({ length: 20_000 }, () => [0x21, 0xfe, 0]);
    const b = gif(2, 2, "GIF89a", { exts });
    const r = steps(b);
    expect(r.got).toEqual({ type: "gif", w: 2, h: 2 });
    // (A step or two an extension, never more steps than bytes.)
    expect(r.steps).toBeGreaterThanOrEqual(20_000);
    expect(r.steps).toBeLessThanOrEqual(b.length);
  });
});
