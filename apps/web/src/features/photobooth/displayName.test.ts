import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  DISPLAY_NAME_KEY,
  MAX_NAME_LENGTH,
  cleanDisplayName,
  saveDisplayName,
  useDisplayName,
} from "./displayName";

describe("cleanDisplayName", () => {
  it("trims and collapses whitespace", () => {
    expect(cleanDisplayName("   Alex    Kim  ")).toBe("Alex Kim");
  });

  it("removes control characters", () => {
    expect(cleanDisplayName("Al\u0000ex\u0007\u007f")).toBe("Alex");
  });

  it("caps the length without splitting emoji", () => {
    const long = "😀".repeat(MAX_NAME_LENGTH + 5);
    expect(Array.from(cleanDisplayName(long))).toHaveLength(MAX_NAME_LENGTH);
  });
});

describe("saveDisplayName / useDisplayName", () => {
  it("remembers the cleaned name and updates listeners", () => {
    const { result } = renderHook(() => useDisplayName());
    expect(result.current).toBe("");

    act(() => {
      saveDisplayName("  Alex ");
    });
    expect(result.current).toBe("Alex");
    expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBe("Alex");
  });

  it("forgets the name when saved empty", () => {
    saveDisplayName("Alex");
    saveDisplayName("   ");
    expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBeNull();
  });
});
