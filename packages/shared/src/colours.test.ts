import { describe, expect, it } from "vitest";
import {
  COLOURS,
  ColourIdSchema,
  arrivalColour,
  colourOf,
  gradientText,
  startingColour,
} from "./colours";

/** #20 P13, P14, P17: the 8 colours, written out from the spec (not read from the code). */
const SPEC = [
  { name: "Blue", colour: "#4a86e8", ink: "#2a5fc0", tint: "#e3edfc" },
  { name: "Pink", colour: "#e8579c", ink: "#b3264f", tint: "#ffe3ee" },
  { name: "Yellow", colour: "#facc15", ink: "#a16207", tint: "#fef9c3" },
  { name: "Green", colour: "#22c55e", ink: "#15803d", tint: "#dcfce7" },
  { name: "Violet", colour: "#a78bfa", ink: "#6d28d9", tint: "#ede9fe" },
  { name: "Red", colour: "#ef4444", ink: "#b91c1c", tint: "#fee2e2" },
  { name: "Teal", colour: "#14b8a6", ink: "#0f766e", tint: "#ccfbf1" },
  { name: "Orange", colour: "#f97316", ink: "#c2410c", tint: "#ffedd5" },
];
const id = (name: string) => name.toLowerCase();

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
    for (const bad of ["purple", "Pink", "#e8579c", "", "gold", 3, null]) {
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
    expect(colourOf(null, "guest").colour).toBe("#4a86e8");
  });
});

describe("#20 P14 never the same colour, on arriving", () => {
  it("you get your remembered colour when it's free (or nobody else is here yet)", () => {
    expect(arrivalColour("guest", "teal", "pink")).toBe("teal");
    expect(arrivalColour("host", "blue", null)).toBe("blue");
  });

  it("no remembered colour: your starting one, when it's free", () => {
    expect(arrivalColour("host", undefined, null)).toBe("pink");
    expect(arrivalColour("guest", undefined, "teal")).toBe("blue");
  });

  it("a clash gives the first free colour in the list, starting from your starting colour", () => {
    // Guest remembers Pink, the host is Pink: the guest's starting colour, Blue, is free.
    expect(arrivalColour("guest", "pink", "pink")).toBe("blue");
    // Guest with nothing remembered, the host is Blue: from Blue on, the next free is Pink.
    expect(arrivalColour("guest", undefined, "blue")).toBe("pink");
    // Host remembers Teal, the guest is Teal: the host's Pink is free.
    expect(arrivalColour("host", "teal", "teal")).toBe("pink");
    // Host with nothing remembered, the guest is Pink: from Pink on, the next is Yellow.
    expect(arrivalColour("host", undefined, "pink")).toBe("yellow");
  });

  it("boundary: the colour right after yours in the list, and never your partner's in any case", () => {
    // The host remembers Pink, the guest is Pink: from Pink on, the next is Yellow.
    expect(arrivalColour("host", "pink", "pink")).toBe("yellow");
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

  it("pink and blue keep white (it reads better than either ink); yellow and teal get ink", () => {
    expect(gradientText("pink", "blue")).toBe("#ffffff");
    expect(gradientText("yellow", "teal")).not.toBe("#ffffff");
  });
});
