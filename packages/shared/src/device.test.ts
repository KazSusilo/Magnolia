import { describe, expect, it } from "vitest";
import { generateDeviceId, isValidDeviceId } from "./device";

describe("device IDs", () => {
  it("generates valid, unique IDs", () => {
    const ids = new Set(Array.from({ length: 100 }, generateDeviceId));
    expect(ids.size).toBe(100);
    for (const id of ids) expect(isValidDeviceId(id)).toBe(true);
  });

  it.each([
    ["too short", "abc"],
    ["too long", "a".repeat(65)],
    ["bad characters", "abcdefgh<script>12"],
    ["not a string", 12345],
    ["missing", undefined],
  ])("rejects %s", (_label, id) => {
    expect(isValidDeviceId(id)).toBe(false);
  });

  it("#11 P6/P13: device IDs of exactly 16 and 64 characters are accepted", () => {
    expect(isValidDeviceId("a".repeat(16))).toBe(true);
    expect(isValidDeviceId("A_-9".repeat(16))).toBe(true); // 64 characters
  });

  it("#11 P6/P13: device IDs of 15 and 65 characters are refused", () => {
    expect(isValidDeviceId("a".repeat(15))).toBe(false);
    expect(isValidDeviceId("a".repeat(65))).toBe(false);
  });
});
