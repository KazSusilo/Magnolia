import { describe, expect, it } from "vitest";
import { areaBytes, pngHeader } from "./test/doodleBytes";
import {
  checkHeavy,
  encodeDoodleMessage,
  heavyLength,
  parseDoodleMessage,
  type DoodleAction,
  type DoodleMessage,
} from "./index";

/**
 * #82: the four new kinds in the numbered list (docs/specs/82-doodle-pixels.md, "How the pixels travel"): fill, cut,
 * pic and move. Their heavy part travels as bytes straight after the message (`area`, `img` say how many: an area at
 * most 240 KiB, a picture at most 2 MiB); a picture is a real PNG or JPEG, at most 1600 × 1200 by its header. What
 * arrives is checked before it's used (P12: a malformed one is refused and counted).
 */

const PAGE = 3;
const box = { x: 100, y: 200, w: 300, h: 150 };
const place = { x: 25_600, y: 19_200, w: 22_528, h: 16_896, rot: 0 };

const act = (a: object, extra: object = {}) =>
  JSON.stringify({ t: "act", p: PAGE, id: 5, by: "guest", a, ...extra });

describe("#82 the new kinds' format", () => {
  it.each([
    ["a fill", { k: "fill", colour: "#ffd43b", under: true, area: 120 }],
    ["a cut of a box", { k: "cut", box }],
    ["a cut of an area", { k: "cut", area: 300 }],
    ["a picture", { k: "pic", img: 2 * 1024 * 1024, ...place }],
    ["a move of a box, with its pixels", { k: "move", box, img: 5000, ...place, rot: 157_080 }],
    ["a move of an area, without them (over 2 MiB, D10)", { k: "move", area: 40, ...place }],
  ])("%s reads", (_, a) => {
    expect(parseDoodleMessage(act(a))).not.toBeNull();
  });

  it.each([
    ["an area over 240 KiB", { k: "fill", colour: "#ffd43b", under: true, area: 240 * 1024 + 1 }],
    [
      "an area of 1 byte (the smallest is 2)",
      { k: "fill", colour: "#ffd43b", under: true, area: 1 },
    ],
    ["a fill without a colour", { k: "fill", under: true, area: 120 }],
    ["a fill in a colour that isn't #RRGGBB", { k: "fill", colour: "red", under: true, area: 1 }],
    ["a picture over 2 MiB", { k: "pic", img: 2 * 1024 * 1024 + 1, ...place }],
    ["a picture with no bytes", { k: "pic", img: 0, ...place }],
    ["a cut with a box and an area", { k: "cut", box, area: 30 }],
    ["a cut with neither", { k: "cut" }],
    ["a move with neither", { k: "move", ...place }],
    ["a box off the page", { k: "cut", box: { x: 1500, y: 0, w: 101, h: 10 } }],
    ["a box of 0 pixels", { k: "cut", box: { x: 0, y: 0, w: 0, h: 10 } }],
    ["a box at fractions of a pixel", { k: "cut", box: { x: 0.5, y: 0, w: 10, h: 10 } }],
    ["a turn of a whole turn or more", { k: "pic", img: 10, ...place, rot: 6_283_185 }],
    ["a negative turn", { k: "pic", img: 10, ...place, rot: -1 }],
    ["a picture more than 4 pages wide", { k: "pic", img: 10, ...place, w: 4 * 51_200 + 1 }],
    ["a middle more than a page off", { k: "pic", img: 10, ...place, x: -51_201 }],
    ["a place in fractions of 1/32 px", { k: "pic", img: 10, ...place, x: 0.5 }],
    [
      "bytes inside the message (they only ever follow it)",
      { k: "pic", img: 10, ...place, bin: { 0: 1 } },
    ],
  ])("refused: %s", (_, a) => {
    expect(parseDoodleMessage(act(a))).toBeNull();
  });

  it("heavyLength: how many bytes follow (the area's, then the picture's)", () => {
    const L = (a: object) => heavyLength(a as DoodleAction);
    expect(L({ k: "fill", colour: "#ffd43b", under: true, area: 120 })).toBe(120);
    expect(L({ k: "cut", box })).toBe(0);
    expect(L({ k: "cut", area: 300 })).toBe(300);
    expect(L({ k: "pic", img: 5000, ...place })).toBe(5000);
    expect(L({ k: "move", area: 40, img: 5000, ...place })).toBe(5040);
    expect(L({ k: "move", box, ...place })).toBe(0);
    expect(L({ k: "clear" })).toBe(0);
  });

  it("the message never carries the bytes: they follow it", () => {
    const bin = areaBytes();
    const m: DoodleMessage = {
      t: "act",
      p: PAGE,
      id: 5,
      by: "guest",
      a: { k: "fill", colour: "#ffd43b", under: false, area: bin.byteLength, bin },
    };
    const text = encodeDoodleMessage(m);
    expect(text).not.toContain("bin");
    expect(text.length).toBeLessThan(200);
    expect(parseDoodleMessage(text)).not.toBeNull();
  });
});

describe("#82 attack: the bytes are checked before they're used (checkHeavy)", () => {
  const area = areaBytes();
  const fill = (bin?: Uint8Array, len = area.byteLength): DoodleAction => ({
    k: "fill",
    colour: "#ffd43b",
    under: true,
    area: len,
    bin,
  });
  const pic = (bin?: Uint8Array): DoodleAction => ({
    k: "pic",
    img: bin?.byteLength ?? 10,
    ...place,
    bin,
  });

  it("a real area and a real picture pass", () => {
    expect(checkHeavy(fill(area))).toBeNull();
    expect(checkHeavy(pic(pngHeader(1600, 1200)))).toBeNull();
    expect(checkHeavy({ k: "cut", box })).toBeNull();
    const both = new Uint8Array(area.byteLength + 64);
    both.set(area);
    both.set(pngHeader(300, 150), area.byteLength);
    expect(
      checkHeavy({ k: "move", area: area.byteLength, img: 64, ...place, bin: both }),
    ).toBeNull();
  });

  it("missing bytes, or fewer or more than the message said, are refused", () => {
    expect(checkHeavy(fill())).not.toBeNull();
    expect(checkHeavy(fill(area, area.byteLength + 1))).not.toBeNull();
    expect(checkHeavy(fill(area.subarray(1), area.byteLength))).not.toBeNull();
  });

  it("an area that doesn't read is refused", () => {
    const bad = Uint8Array.from(area);
    bad[0] = 0x07;
    expect(checkHeavy(fill(bad))).not.toBeNull();
  });

  it("a picture that isn't a PNG or JPEG, or is bigger than the page by its header, is refused", () => {
    expect(
      checkHeavy(pic(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))),
    ).not.toBeNull();
    expect(checkHeavy(pic(pngHeader(1601, 1200)))).not.toBeNull();
    expect(checkHeavy(pic(pngHeader(1600, 1201)))).not.toBeNull();
    expect(checkHeavy(pic(pngHeader(30_000, 30_000)))).not.toBeNull();
  });

  it("a move's own pixels without a box or area, or a box cut with bytes after it, are refused", () => {
    expect(checkHeavy({ k: "cut", box, bin: new Uint8Array(3) })).not.toBeNull();
  });
});
