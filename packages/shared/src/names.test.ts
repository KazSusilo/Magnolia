import { describe, expect, it } from "vitest";
import { MAX_NAME_LENGTH, cleanDisplayName } from "./names";

describe("cleanDisplayName (used by both the website and the server)", () => {
  it("trims and collapses whitespace", () => {
    expect(cleanDisplayName("   Alex    Kim  ")).toBe("Alex Kim");
  });

  it("removes control characters", () => {
    expect(cleanDisplayName("Al\u0000ex\u0007\u007f")).toBe("Alex");
  });

  it("caps the length without splitting emoji", () => {
    expect(Array.from(cleanDisplayName("😀".repeat(MAX_NAME_LENGTH + 5)))).toHaveLength(
      MAX_NAME_LENGTH,
    );
  });

  it("returns empty for names that are only whitespace or control characters", () => {
    expect(cleanDisplayName(" \u0000 \t ")).toBe("");
  });

  it("leaves HTML-looking text as plain text (the website shows it as text, never as HTML)", () => {
    expect(cleanDisplayName("<b>Sam</b>")).toBe("<b>Sam</b>");
  });

  describe("#15 P2: invisible characters are removed (the server cleans names with this too)", () => {
    const cases: Array<[string, string, string]> = [
      ["a zero-width space", "\u200BSam\u200B", "Sam"],
      ["zero-width non-joiner and word joiner", "S\u200Ca\u2060m", "Sam"],
      ["a right-to-left override (could flip or fake text)", "\u202Eteg", "teg"],
      ["direction isolates", "\u2066Sam\u2069", "Sam"],
      ["a soft hyphen", "Sa\u00ADm", "Sam"],
      ["a C1 control (next line, U+0085)", "\u0085Sam", "Sam"],
      ["a byte-order mark", "\uFEFFSam", "Sam"],
      ["a Hangul filler (a blank letter)", "\u3164Sam", "Sam"],
    ];
    for (const [what, raw, clean] of cases) {
      it(`removes ${what}`, () => {
        expect(cleanDisplayName(raw)).toBe(clean);
      });
    }

    it("a name of only invisible characters counts as empty (shown as 'Partner', not a blank tag)", () => {
      for (const raw of [
        "\u200B",
        "\u200D",
        "\u200D\u200D",
        "\u3164\u3164",
        "\uFE0F",
        " \u200B \u2060 ",
      ]) {
        expect(cleanDisplayName(raw)).toBe("");
      }
    });

    it("keeps emoji made of joined emoji whole (the joiner inside them stays)", () => {
      expect(cleanDisplayName("Alex 👩‍❤️‍👨")).toBe("Alex 👩‍❤️‍👨");
      expect(cleanDisplayName("👨‍👩‍👧")).toBe("👨‍👩‍👧");
    });

    it("drops a joiner at either end (it joins nothing there)", () => {
      expect(cleanDisplayName("\u200DSam\u200D")).toBe("Sam");
    });

    it("stays fast on huge inputs full of spaces, tabs and joiners (no slow-regex trap; CodeQL)", () => {
      const nasty =
        "x" + "\t".repeat(50_000) + "\u200D".repeat(50_000) + "x" + " \t".repeat(50_000);
      const started = performance.now();
      expect(cleanDisplayName(nasty)).toBe("x"); // the 24-character cut falls inside the joiners
      expect(performance.now() - started).toBeLessThan(200);
    });

    it("drops a joiner left dangling where the 24-character cut falls", () => {
      expect(cleanDisplayName("x".repeat(23) + "\u200Dy")).toBe("x".repeat(23));
    });
  });
});
