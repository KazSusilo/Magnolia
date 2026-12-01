import { describe, expect, it } from "vitest";
import { cleanCodeInput, codeProblem, displayCodeInput } from "./codeInput";

describe("cleanCodeInput", () => {
  it("uppercases and drops dashes, spaces and punctuation", () => {
    expect(cleanCodeInput(" abc-def ")).toBe("ABCDEF");
    expect(cleanCodeInput("ab.c d!e_f")).toBe("ABCDEF");
  });

  it("caps at 6 characters", () => {
    expect(cleanCodeInput("ABCDEFGH")).toBe("ABCDEF");
  });

  it("keeps characters codes never use, so they can be pointed out", () => {
    expect(cleanCodeInput("abc0o1")).toBe("ABC0O1");
  });
});

describe("displayCodeInput", () => {
  it.each([
    ["", ""],
    ["ABC", "ABC"],
    ["ABCD", "ABC-D"],
    ["ABCDEF", "ABC-DEF"],
  ])("%s -> %s", (clean, shown) => {
    expect(displayCodeInput(clean)).toBe(shown);
  });
});

describe("codeProblem", () => {
  it("accepts a full valid code", () => {
    expect(codeProblem("ABCDEF")).toBeNull();
  });

  it("flags characters that never appear in codes", () => {
    for (const bad of ["ABCDE0", "ABCDEO", "ABCDE1", "ABCDEI", "AB0"]) {
      expect(codeProblem(bad)).toBe("bad-characters");
    }
  });

  it("flags short codes", () => {
    expect(codeProblem("ABC")).toBe("too-short");
    expect(codeProblem("")).toBe("too-short");
  });
});
