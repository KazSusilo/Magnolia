import { describe, expect, it } from "vitest";
import {
  COLOURS,
  ColourIdSchema,
  arrivalColour,
  colourOf,
  gradientText,
  startingColour,
} from "./colours";

/**
 * #20 P13, P14, P17: the 8 colours, written out from the spec (not read from the code). (Changed by #36 P3: Blue,
 * Pink, Red, Green, Violet, Baby Blue, Lime, Orange; Yellow and Teal gone; Blue and Green deeper.)
 */
const SPEC = [
  { name: "Blue", colour: "#2f62d6", ink: "#1e4bb0", tint: "#e0e9fc" },
  { name: "Pink", colour: "#e8579c", ink: "#b3264f", tint: "#ffe3ee" },
  { name: "Red", colour: "#ef4444", ink: "#b91c1c", tint: "#fee2e2" },
  { name: "Green", colour: "#16a34a", ink: "#166534", tint: "#dcfce7" },
  { name: "Violet", colour: "#a78bfa", ink: "#6d28d9", tint: "#ede9fe" },
  { name: "Baby Blue", colour: "#7cc4f5", ink: "#1d6aa0", tint: "#e3f3fd" },
  { name: "Lime", colour: "#a3e635", ink: "#4d7c0f", tint: "#f0fbd5" },
  { name: "Orange", colour: "#f97316", ink: "#c2410c", tint: "#ffedd5" },
];
/** (#36: lowercase, a hyphen for the space: "baby-blue".) */
const id = (name: string) => name.toLowerCase().replace(" ", "-");

/** WCAG contrast, worked out here independently of the code. */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

describe("#20 the 8 colours", () => {
  it("P13: exactly the spec's 8, in the user's order, each with its colour, ink and tint", () => {
    expect(COLOURS.map((c) => c.name)).toEqual(SPEC.map((c) => c.name));
    for (const s of SPEC) {
      expect(COLOURS.find((c) => c.name === s.name)).toMatchObject({ id: id(s.name), ...s });
    }
  });

  it("P13: only those 8 ids are colours (attack: anything else is refused)", () => {
    for (const s of SPEC) expect(ColourIdSchema.safeParse(id(s.name)).success).toBe(true);
    // (#36 P3: Yellow and Teal are gone, so a remembered one is refused too.)
    for (const bad of [
      "purple",
      "Pink",
      "#e8579c",
      "",
      "gold",
      3,
      null,
      "yellow",
      "teal",
      "baby blue",
    ]) {
      expect(ColourIdSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("P13: the host starts Pink and the guest Blue", () => {
    expect(startingColour("host")).toBe("pink");
    expect(startingColour("guest")).toBe("blue");
  });

  it("P13: colourOf gives the colour's values (an unset colour is the seat's starting one)", () => {
    expect(colourOf("violet")).toMatchObject({ colour: "#a78bfa", ink: "#6d28d9" });
    expect(colourOf(null, "host").colour).toBe("#e8579c");
    expect(colourOf(null, "guest").colour).toBe("#2f62d6");
  });
});

describe("#20 P14 never the same colour, on arriving", () => {
  it("you get your remembered colour when it's free (or nobody else is here yet)", () => {
    expect(arrivalColour("guest", "lime", "pink")).toBe("lime");
    expect(arrivalColour("host", "blue", null)).toBe("blue");
  });

  it("no remembered colour: your starting one, when it's free", () => {
    expect(arrivalColour("host", undefined, null)).toBe("pink");
    expect(arrivalColour("guest", undefined, "lime")).toBe("blue");
  });

  it("a clash gives the first free colour in the list, starting from your starting colour", () => {
    // Guest remembers Pink, the host is Pink: the guest's starting colour, Blue, is free.
    expect(arrivalColour("guest", "pink", "pink")).toBe("blue");
    // Guest with nothing remembered, the host is Blue: from Blue on, the next free is Pink.
    expect(arrivalColour("guest", undefined, "blue")).toBe("pink");
    // Host remembers Lime, the guest is Lime: the host's Pink is free.
    expect(arrivalColour("host", "lime", "lime")).toBe("pink");
    // Host with nothing remembered, the guest is Pink: from Pink on, the next is Red (changed by #36 P3).
    expect(arrivalColour("host", undefined, "pink")).toBe("red");
  });

  it("boundary: the colour right after yours in the list, and never your partner's in any case", () => {
    // The host remembers Pink, the guest is Pink: from Pink on, the next is Red (changed by #36 P3).
    expect(arrivalColour("host", "pink", "pink")).toBe("red");
    // Every result is never the partner's, for every combination.
    for (const role of ["host", "guest"] as const) {
      for (const mine of [undefined, ...SPEC.map((s) => id(s.name))]) {
        for (const theirs of [null, ...SPEC.map((s) => id(s.name))]) {
          const got = arrivalColour(role, mine as never, theirs as never);
          expect(got).not.toBe(theirs);
          expect(SPEC.map((s) => id(s.name))).toContain(got);
        }
      }
    }
  });
});

describe("#20 P17 Gradient's text stays readable", () => {
  it("for every pair of different colours: white or an ink, whichever reads better against both", () => {
    for (const a of SPEC) {
      for (const b of SPEC) {
        if (a === b) continue;
        const text = gradientText(id(a.name) as never, id(b.name) as never);
        const darkerInk = luminance(a.ink) <= luminance(b.ink) ? a.ink : b.ink;
        const worst = (t: string) => Math.min(contrast(t, a.colour), contrast(t, b.colour));
        expect([`#ffffff`, darkerInk]).toContain(text);
        expect(worst(text)).toBeGreaterThanOrEqual(Math.max(worst("#ffffff"), worst(darkerInk)));
      }
    }
  });

  it("pink and blue keep white (it reads better than either ink); lime and baby blue get ink (changed by #36 P3)", () => {
    expect(gradientText("pink", "blue")).toBe("#ffffff");
    expect(gradientText("lime", "baby-blue")).not.toBe("#ffffff");
  });

  it("#36 P3: each colour's ink reads on its tint (4.5:1 or more)", () => {
    for (const s of SPEC) expect(contrast(s.ink, s.tint)).toBeGreaterThanOrEqual(4.5);
  });
});
