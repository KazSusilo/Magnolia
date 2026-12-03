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
});
