import { describe, expect, it } from "vitest";
import { cleanPng } from "./pngClean";

/**
 * #84 P2 (doodle80's "both saves are the same PNG", in Firefox): Firefox writes a private chunk of its own ("deBG",
 * 16 characters that differ from one page to the next) into every PNG it saves from a canvas, so two people's saves of
 * the very same picture were different files (every pixel the same: diffed on the laptop, 20 of 20). The saved file now
 * keeps only what the picture is: its header, colour information, pixels and end; private chunks and text, time and
 * camera blocks go.
 */
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function chunk(type: string, data: number[] = []): number[] {
  const len = data.length;
  // (The CRC is copied as is, never checked: four bytes are enough to tell chunks apart here.)
  return [
    len >>> 24,
    (len >>> 16) & 255,
    (len >>> 8) & 255,
    len & 255,
    ...[...type].map((c) => c.charCodeAt(0)),
    ...data,
    1,
    2,
    3,
    4,
  ];
}
const png = (...chunks: number[][]) => new Uint8Array([...SIG, ...chunks.flat()]);
const types = (b: Uint8Array) => {
  const out: string[] = [];
  for (let p = 8; p + 8 <= b.length;) {
    const len = (b[p]! << 24) | (b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!;
    out.push(String.fromCharCode(...b.subarray(p + 4, p + 8)));
    p += 12 + len;
  }
  return out;
};
const IHDR = chunk("IHDR", Array(13).fill(0));
const IDAT = chunk("IDAT", [9, 9, 9]);
const IEND = chunk("IEND");

describe("#84 P2: a saved Doodle is the picture and nothing else", () => {
  it("Firefox's private deBG chunk goes; the header, pixels and end stay, byte for byte", () => {
    const firefox = png(IHDR, IDAT, chunk("deBG", [...Buffer.from("F872B19270F000E6")]), IEND);
    const clean = cleanPng(firefox);
    expect(types(clean)).toEqual(["IHDR", "IDAT", "IEND"]);
    expect([...clean]).toEqual([...png(IHDR, IDAT, IEND)]);
  });

  it("two saves that differ only in that chunk come out the same", () => {
    const a = cleanPng(png(IHDR, IDAT, chunk("deBG", [...Buffer.from("F872B19270F000E6")]), IEND));
    const b = cleanPng(png(IHDR, IDAT, chunk("deBG", [...Buffer.from("FDEA60E388E7814D")]), IEND));
    expect([...a]).toEqual([...b]);
  });

  it("colour information stays (sRGB, gAMA, cHRM, iCCP, tRNS, PLTE, pHYs); text, time and camera blocks go", () => {
    const all = png(
      IHDR,
      chunk("sRGB", [0]),
      chunk("gAMA", [0, 0, 0, 1]),
      chunk("cHRM", [0]),
      chunk("iCCP", [0]),
      chunk("PLTE", [0, 0, 0]),
      chunk("tRNS", [0]),
      chunk("pHYs", [0]),
      chunk("tEXt", [65]),
      chunk("zTXt", [65]),
      chunk("iTXt", [65]),
      chunk("tIME", [0]),
      chunk("eXIf", [0]),
      IDAT,
      IDAT,
      IEND,
    );
    expect(types(cleanPng(all))).toEqual([
      "IHDR",
      "sRGB",
      "gAMA",
      "cHRM",
      "iCCP",
      "PLTE",
      "tRNS",
      "pHYs",
      "IDAT",
      "IDAT",
      "IEND",
    ]);
  });

  it("negative: a clean PNG (Chrome's, Safari's) is returned unchanged", () => {
    const chrome = png(IHDR, IDAT, IEND);
    expect([...cleanPng(chrome)]).toEqual([...chrome]);
  });

  it("attack / boundary: not a PNG, cut short, or a length past the end: returned as it was (never a broken file)", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    expect(cleanPng(jpeg)).toBe(jpeg);
    const short = png(IHDR).subarray(0, 12);
    expect(cleanPng(short)).toBe(short);
    const lying = png(IHDR, [0x7f, 0xff, 0xff, 0xff, 0x64, 0x65, 0x42, 0x47, 1]);
    expect(cleanPng(lying)).toBe(lying);
  });
});
