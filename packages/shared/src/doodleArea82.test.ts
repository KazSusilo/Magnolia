import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  areaBox,
  decodeArea,
  decodeAreaBox,
  encodeAreaRaw,
  inflateRaw,
  inflateWork,
} from "./index";

/** Timed bounds are for plain runs; under coverage (CI's only run, about 4 times slower) they're 4 times as long. */

/**
 * #82 (P15, P17, P18 and the wire rules in docs/specs/82-doodle-pixels.md, "How the pixels travel"): an area is the
 * 1600 × 1200 grid's pixels, sent as the smallest of alternating off/on counts (variable-length numbers, the first
 * may be 0, no other) or a 1-bit mask (240,000 bytes), either one squeezed (deflate) or not; at most 240 KiB. Read
 * back, the counts must add up to exactly 1,920,000 pixels, and a squeezed one is read only up to what a real area
 * can be (1,920,001 bytes of counts, 240,000 of mask): anything bigger is a bomb, dropped as soon as it's seen.
 * (Tests written from the spec before the code; numbers are the spec's, literally.)
 */

const PIXELS = 1600 * 1200; // 1,920,000
const RUNS = 0x01;
const MASK = 0x02;
const RUNS_Z = 0x11;
const MASK_Z = 0x12;

/** A variable-length number (7 bits a byte, low first). */
function varint(n: number): number[] {
  const out: number[] = [];
  do {
    let b = n & 0x7f;
    n = Math.floor(n / 128);
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return out;
}
const runsBytes = (runs: number[]) => Uint8Array.from([RUNS, ...runs.flatMap(varint)]);
const squeeze = (format: number, raw: Uint8Array) =>
  Uint8Array.from([format, ...deflateRawSync(raw.subarray(1))]);

/** A mask of the page (1 = in the area). */
function mask(fill: (x: number, y: number) => boolean): Uint8Array {
  const m = new Uint8Array(PIXELS);
  for (let y = 0; y < 1200; y++) for (let x = 0; x < 1600; x++) if (fill(x, y)) m[y * 1600 + x] = 1;
  return m;
}
const house = mask((x, y) => x >= 272 && x < 528 && y >= 600 && y < 960);
const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
const same = (a: Uint8Array | null, b: Uint8Array) => {
  expect(a).not.toBeNull();
  expect(a!.length).toBe(b.length);
  let diff = 0;
  for (let i = 0; i < b.length; i++) if (a![i] !== b[i]) diff++;
  expect(diff).toBe(0);
};

describe("#82 the area on the wire: counts and the mask, both ways", () => {
  it("counts: a box reads back exactly, and its counts are tiny (the mockup's house was about 0.3 KB)", () => {
    const raw = encodeAreaRaw(house);
    expect(raw.runs[0]).toBe(RUNS);
    // (Two counts a row, 360 rows: about 1.4 KB; the mockup's house, an outline, was 187 counts.)
    expect(raw.runs.byteLength).toBeLessThan(2 * 1024);
    same(decodeArea(raw.runs), house);
  });

  it("the mask: exactly 240,000 bytes after its first byte, read back exactly", () => {
    const raw = encodeAreaRaw(house);
    expect(raw.mask[0]).toBe(MASK);
    expect(raw.mask.byteLength).toBe(1 + 240_000);
    same(decodeArea(raw.mask), house);
  });

  it("a checkerboard (the worst for counts: 1,920,000 of them) reads back from its mask", () => {
    const board = mask((x, y) => (x + y) % 2 === 0);
    const raw = encodeAreaRaw(board);
    expect(raw.runs.byteLength).toBeGreaterThan(240 * 1024);
    expect(raw.mask.byteLength).toBeLessThanOrEqual(240 * 1024);
    same(decodeArea(raw.mask), board);
    expect(decodeArea(raw.runs)).toBeNull(); // (its counts are over 240 KiB: never sent, refused)
  });

  it("squeezed counts and a squeezed mask read back exactly", () => {
    const board = mask((x, y) => (x + y) % 2 === 0);
    const raw = encodeAreaRaw(board);
    same(decodeArea(squeeze(RUNS_Z, raw.runs)), board);
    same(decodeArea(squeeze(MASK_Z, raw.mask)), board);
    same(decodeArea(squeeze(RUNS_Z, encodeAreaRaw(house).runs)), house);
    // (A budget, not a check: two whole pages squeezed and read back. #84: 3.0 s on CI with the three packages' tests
    // side by side, near the 5 s default.)
  }, 30_000);

  it("the first count may be 0 (an area from the very first pixel); the whole page is one count", () => {
    same(
      decodeArea(runsBytes([0, PIXELS])),
      mask(() => true),
    );
    same(
      decodeArea(runsBytes([0, 1, PIXELS - 1])),
      mask((x, y) => x === 0 && y === 0),
    );
    same(
      decodeArea(runsBytes([PIXELS - 1, 1])),
      mask((x, y) => x === 1599 && y === 1199),
    );
  });

  it("areaBox: the whole pixels it covers (x, y, w, h), or null for nothing", () => {
    expect(areaBox(house)).toEqual({ x: 272, y: 600, w: 256, h: 360 });
    expect(areaBox(new Uint8Array(PIXELS))).toBeNull();
    expect(areaBox(mask((x, y) => x === 1599 && y === 1199))).toEqual({
      x: 1599,
      y: 1199,
      w: 1,
      h: 1,
    });
  });
});

describe("#82 attack: malformed areas are refused (null), never a throw", () => {
  it.each([
    ["counts that add up to one short", [PIXELS - 1]],
    ["counts that add up to one over", [PIXELS - 5, 6]],
    ["a zero count that isn't the first", [10, 0, PIXELS - 10]],
    ["a zero count in the middle of a real area", [10, 0, 5, 7, PIXELS - 22]],
    ["no pixel in the area (all off)", [PIXELS]],
    ["no counts at all", []],
  ])("%s", (_, runs) => {
    expect(decodeArea(runsBytes(runs))).toBeNull();
  });

  it("a variable-length number longer than a real one, or cut off, is refused", () => {
    // 1,920,000 needs 3 bytes; a 4th is never needed.
    expect(decodeArea(Uint8Array.from([RUNS, 0x80, 0x80, 0x80, 0x01]))).toBeNull();
    expect(decodeArea(Uint8Array.from([RUNS, 0x00, 0x80]))).toBeNull();
    // A padded number (0x80 0x00 means 0 the long way) is refused: one way to write each number.
    expect(decodeArea(Uint8Array.from([RUNS, 0x80, 0x00, ...varint(PIXELS)]))).toBeNull();
  });

  it("a mask one byte short or long, or with no pixel set, is refused", () => {
    const raw = encodeAreaRaw(house).mask;
    expect(decodeArea(raw.subarray(0, raw.length - 1))).toBeNull();
    expect(decodeArea(Uint8Array.from([...raw, 0]))).toBeNull();
    expect(decodeArea(Uint8Array.from([MASK, ...new Uint8Array(240_000)]))).toBeNull();
  });

  it("an unknown first byte, or nothing at all, is refused", () => {
    expect(decodeArea(new Uint8Array(0))).toBeNull();
    for (const f of [0x00, 0x03, 0x10, 0x13, 0xff])
      expect(decodeArea(Uint8Array.from([f, ...varint(0), ...varint(PIXELS)]))).toBeNull();
  });

  it("anything over 240 KiB is refused before it's read", () => {
    const big = new Uint8Array(240 * 1024 + 1);
    big[0] = RUNS_Z;
    expect(decodeArea(big)).toBeNull();
  });

  it("random bytes and damaged areas never throw (fuzzed)", () => {
    let seed = 82;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) * 256;
    const good = [
      encodeAreaRaw(house).runs,
      squeeze(RUNS_Z, encodeAreaRaw(house).runs),
      squeeze(MASK_Z, encodeAreaRaw(house).mask),
    ];
    for (let i = 0; i < 3000; i++) {
      let b: Uint8Array;
      if (i % 2) {
        b = Uint8Array.from({ length: 1 + Math.floor(rnd() * 64) }, () => Math.floor(rnd()));
        b[0] = [RUNS, MASK, RUNS_Z, MASK_Z][i % 4]!;
      } else {
        b = Uint8Array.from(good[i % 3]!);
        for (let k = 0; k < 3; k++) {
          const at = 1 + Math.floor((rnd() / 256) * (b.length - 1));
          b[at] = b[at]! ^ (1 << (i % 8));
        }
      }
      expect(() => decodeArea(b)).not.toThrow();
    }
    // (3,000 reads, each making a whole page's mask: about 5 s on CI under coverage, so a generous bound.)
  }, 30_000);
});

describe("#82 attack: a squeezed bomb is dropped as soon as it's seen", () => {
  it("squeezed counts that expand past 1,920,001 bytes are refused, without expanding it all", () => {
    // 100 MB of ones squeezes to about 100 KB: read only up to the cap.
    const bomb = Uint8Array.from([RUNS_Z, ...deflateRawSync(new Uint8Array(100_000_000).fill(1))]);
    expect(bomb.byteLength).toBeLessThan(240 * 1024);
    inflateWork.bytes = 0;
    expect(decodeArea(bomb)).toBeNull();
    // (Read only up to the cap, as work, not time: at most 1,920,001 bytes inflated, not 100 MB.)
    expect(inflateWork.bytes).toBeGreaterThan(0);
    expect(inflateWork.bytes).toBeLessThanOrEqual(1_920_001);
  });

  it("a squeezed mask that expands past 240,000 bytes is refused", () => {
    const m = encodeAreaRaw(house).mask;
    const over = new Uint8Array(240_001);
    over.set(m.subarray(1));
    expect(decodeArea(Uint8Array.from([MASK_Z, ...deflateRawSync(over)]))).toBeNull();
  });

  it("inflateRaw stops at its cap (null past it) and reads exactly up to it", () => {
    const data = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 251);
    const z = deflateRawSync(data);
    const got = inflateRaw(z, 5000);
    expect(got && equal(got, data)).toBe(true);
    expect(inflateRaw(z, 4999)).toBeNull();
    // The same at the cap for a stored block, and for a stream of literals only.
    let seed = 11;
    const noise = Uint8Array.from(
      { length: 5000 },
      () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24,
    );
    for (const level of [0, 9]) {
      const zz = deflateRawSync(noise, { level });
      expect(inflateRaw(zz, 5000)).not.toBeNull();
      expect(inflateRaw(zz, 4999)).toBeNull();
    }
    // (A Huffman-coded block of literals: Z_HUFFMAN_ONLY.)
    const lits = deflateRawSync(
      Uint8Array.from({ length: 300 }, (_, i) => 65 + (i % 3)),
      {
        strategy: 2,
      },
    );
    expect(inflateRaw(lits, 300)).not.toBeNull();
    expect(inflateRaw(lits, 299)).toBeNull();
  });

  it("inflateRaw reads every kind of block (stored, fixed, dynamic) the same as zlib wrote it", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
    for (const level of [0, 1, 6, 9]) {
      for (const n of [0, 1, 300, 70_000]) {
        const data = Uint8Array.from({ length: n }, () =>
          rnd() < 0.7 ? 65 : Math.floor(rnd() * 256),
        );
        const got = inflateRaw(deflateRawSync(data, { level }), n);
        expect(got && equal(got, data)).toBe(true);
      }
    }
    // (A fixed-Huffman block: zlib writes one for short data at Z_FIXED.)
    const fixed = deflateRawSync(new TextEncoder().encode("hello hello hello"), { strategy: 4 });
    expect(new TextDecoder().decode(inflateRaw(fixed, 100)!)).toBe("hello hello hello");
  });

  it("inflateRaw never throws or hangs on damaged streams (fuzzed)", () => {
    let seed = 3;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
    const z = deflateRawSync(Uint8Array.from({ length: 2000 }, (_, i) => (i * 13) % 97));
    for (let i = 0; i < 3000; i++) {
      const b = Uint8Array.from(z);
      for (let k = 0; k < 1 + (i % 4); k++)
        b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
      const cut = i % 5 === 0 ? b.subarray(0, Math.floor(rnd() * b.length)) : b;
      expect(() => inflateRaw(cut, 4000)).not.toThrow();
    }
  });
});

describe("#82 the engine's cost: decodeAreaBox gives the mask and its box in one read (no second full-page scan)", () => {
  /** Every form an area can travel in. */
  const forms = (m: Uint8Array) => {
    const raw = encodeAreaRaw(m);
    return {
      runs: raw.runs,
      mask: raw.mask,
      squeezedRuns: squeeze(RUNS_Z, raw.runs),
      squeezedMask: squeeze(MASK_Z, raw.mask),
    };
  };
  const cases: [string, Uint8Array][] = [
    ["the top-left pixel", mask((x, y) => x === 0 && y === 0)],
    ["the bottom-right pixel", mask((x, y) => x === 1599 && y === 1199)],
    [
      "the top-right and bottom-left pixels",
      mask((x, y) => (x === 1599 && y === 0) || (x === 0 && y === 1199)),
    ],
    ["the left edge, one column", mask((x) => x === 0)],
    ["the right edge, one column", mask((x) => x === 1599)],
    ["the top row", mask((_, y) => y === 0)],
    ["the bottom row", mask((_, y) => y === 1199)],
    ["the whole page", mask(() => true)],
    // (One count of on pixels running from the end of a row into the next: the box is the page's width.)
    ["a count across a row's end", mask((x, y) => (y === 5 && x >= 1590) || (y === 6 && x < 3))],
    ["two pixels of one byte's 8, mid-row", mask((x, y) => y === 300 && (x === 803 || x === 805))],
    ["the house", house],
    ["a checkerboard", mask((x, y) => (x + y) % 2 === 0)],
  ];
  for (const [name, m] of cases)
    it(`${name}: the same mask as decodeArea and the same box as areaBox, in every form`, () => {
      const want = areaBox(m)!;
      let read = 0;
      for (const [form, bytes] of Object.entries(forms(m))) {
        // (A form over the wire's 240 KiB, the checkerboard's raw counts, is refused by both.)
        if (bytes.byteLength > 240 * 1024) {
          expect(decodeAreaBox(bytes), form).toBeNull();
          continue;
        }
        read++;
        const got = decodeAreaBox(bytes);
        expect(got, form).not.toBeNull();
        expect(got!.box, form).toEqual(want);
        expect(equal(got!.mask, decodeArea(bytes)!), form).toBe(true);
      }
      expect(read).toBeGreaterThanOrEqual(3);
      // (Each is a whole page in 4 forms; the checkerboard, the heaviest: 0.6 s here under coverage, 2.5 s on CI.)
    }, 15_000);

  it("random areas (fuzzed): its box is always areaBox's", () => {
    let seed = 82;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
    // (Anywhere on the page; most boxes small, 2 of the 12 as big as the page allows. The page's corners, edges and the
    // whole page are the cases above. Each mask is made only over its box, not by a whole-page scan.)
    for (let i = 0; i < 12; i++) {
      const x0 = Math.floor(rnd() * 1600);
      const y0 = Math.floor(rnd() * 1200);
      const most = i < 2 ? 1 : 0.15;
      const x1 = x0 + Math.floor(rnd() * most * (1600 - x0));
      const y1 = y0 + Math.floor(rnd() * most * (1200 - y0));
      const m = new Uint8Array(PIXELS);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) if (rnd() < 0.3) m[y * 1600 + x] = 1;
      m[y0 * 1600 + x0] = 1;
      const want = areaBox(m);
      for (const [form, bytes] of Object.entries(forms(m)))
        if (bytes.byteLength <= 240 * 1024) expect(decodeAreaBox(bytes)?.box, form).toEqual(want);
    }
    // (Still 12 whole pages in 4 forms each: 0.8 s here under coverage (1.3 s before), 5.2 s on CI before; 15 s.)
  }, 15_000);

  it("refuses what decodeArea refuses (null), never a throw", () => {
    const bad = [
      new Uint8Array(0),
      Uint8Array.from([RUNS]),
      runsBytes([PIXELS]), // (no pixel in it)
      runsBytes([PIXELS - 1]), // (short)
      Uint8Array.from([MASK, ...new Uint8Array(240_000)]),
      Uint8Array.from([0x07, 1, 2]),
    ];
    for (const b of bad) {
      expect(decodeArea(b)).toBeNull();
      expect(decodeAreaBox(b)).toBeNull();
    }
  });
});
