import { describe, expect, it } from "vitest";
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  formatRoomCode,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from "./roomCode";

describe("generateRoomCode", () => {
  it("produces valid 6-character codes", () => {
    for (let i = 0; i < 1000; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect(isValidRoomCode(code)).toBe(true);
    }
  });

  it("never uses ambiguous characters", () => {
    for (const ch of "0O1I") expect(ROOM_CODE_ALPHABET).not.toContain(ch);
  });

  it("maps random bytes onto the alphabet", () => {
    const code = generateRoomCode(() => new Uint8Array([0, 1, 31, 32, 255, 64]));
    // indices 0, 1, 31, 32%32=0, 255%32=31, 64%32=0
    expect(code).toBe("AB9A9A");
  });
});

describe("normalizeRoomCode / isValidRoomCode", () => {
  it("accepts lowercase, dashes and spaces", () => {
    expect(normalizeRoomCode(" abc-def ")).toBe("ABCDEF");
    expect(isValidRoomCode(normalizeRoomCode("abc-def"))).toBe(true);
  });

  it("rejects wrong length or excluded characters", () => {
    expect(isValidRoomCode("ABCDE")).toBe(false);
    expect(isValidRoomCode("ABCDEFG")).toBe(false);
    expect(isValidRoomCode("ABCDE0")).toBe(false);
    expect(isValidRoomCode("ABCDEI")).toBe(false);
  });
});

describe("formatRoomCode", () => {
  it("adds a dash in the middle", () => {
    expect(formatRoomCode("ABCDEF")).toBe("ABC-DEF");
  });
});
