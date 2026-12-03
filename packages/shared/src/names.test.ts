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
});
