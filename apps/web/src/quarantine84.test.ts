import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_DAYS,
  QUARANTINE,
  quarantineProblems,
  quarantined,
  testId,
  type Quarantined,
} from "../e2e/quarantine";

/**
 * #84 P4: the quarantine's rules, enforced on every PR (tests written from docs/specs/84-no-flakes-faster-ci.md). The
 * first test is about the real clock on purpose (the one place TESTING's "a fixed clock" rule doesn't apply): an entry
 * past its expiry fails `pnpm check`, on every PR, until it's fixed or taken out.
 */
const E2E = join(__dirname, "..", "e2e");

/** Every test id Playwright lists, in every project (no servers, no browsers). */
function listedIds(): Set<string> {
  const out = execFileSync("pnpm", ["exec", "playwright", "test", "--list", "--reporter=json"], {
    cwd: join(__dirname, ".."),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  type Suite = { title: string; specs?: Array<{ title: string }>; suites?: Suite[] };
  const report = JSON.parse(out) as { suites: Suite[] };
  const ids = new Set<string>();
  const walk = (s: Suite, path: string[]) => {
    for (const spec of s.specs ?? []) ids.add(testId([...path, spec.title]));
    for (const child of s.suites ?? []) walk(child, [...path, child.title]);
  };
  for (const file of report.suites) walk(file, [file.title]);
  return ids;
}

const KNOWN = "rooms.spec.ts › a group › a test";
const entry = (over: Partial<Quarantined> = {}): Quarantined => ({
  test: KNOWN,
  issue: "https://github.com/KazSusilo/Magnolia/issues/90",
  added: "2027-01-01",
  expires: "2027-01-08",
  ...over,
});
const known = new Set([KNOWN]);

describe("#84 P4: the quarantine list, today", () => {
  it("nothing in it is past its expiry, too long, misdated, without one of this repo's issues, or not a real test (real clock)", () => {
    const today = new Date().toISOString().slice(0, 10);
    const ids = QUARANTINE.length ? listedIds() : new Set<string>();
    expect(quarantineProblems(QUARANTINE, today, ids)).toEqual([]);
  }, 60_000);

  it("every browser test file takes its `test` from fixtures.ts, so the quarantine applies to all of them", () => {
    for (const file of readdirSync(E2E).filter((f) => f.endsWith(".spec.ts"))) {
      const text = readFileSync(join(E2E, file), "utf8");
      expect(text, file).not.toMatch(/import \{[^}]*\btest\b[^}]*\} from "@playwright\/test"/);
      expect(text, file).toMatch(/from "\.\/fixtures"/);
    }
  });

  it("the ids it uses are Playwright's own: a real test's id is listed (file › describe › title)", () => {
    const ids = listedIds();
    expect(
      ids.has(
        "home.spec.ts › home page › shows the activity grid (changed by #32 P2: the four activities)",
      ),
    ).toBe(true);
  }, 60_000);
});

describe("#84 P4: the rules themselves", () => {
  it("positive: a well-formed entry, within its week, on a real test: no problems (boundary: exactly 7 days, on its last day)", () => {
    expect(MAX_DAYS).toBe(7);
    expect(quarantineProblems([entry()], "2027-01-01", known)).toEqual([]);
    expect(quarantineProblems([entry()], "2027-01-08", known)).toEqual([]);
  });

  it("expired: fails the day after its last day", () => {
    expect(quarantineProblems([entry()], "2027-01-09", known)).toEqual([
      expect.stringContaining("expired on 2027-01-08"),
    ]);
  });

  it("too long: 8 days after it was added fails, even before it expires", () => {
    expect(quarantineProblems([entry({ expires: "2027-01-09" })], "2027-01-02", known)).toEqual([
      expect.stringContaining("8 days after it was added (at most 7)"),
    ]);
  });

  it("dates: added in the future, expiring before it was added, or not a real day: each fails", () => {
    expect(
      quarantineProblems(
        [entry({ added: "2027-01-02", expires: "2027-01-05" })],
        "2027-01-01",
        known,
      ),
    ).toEqual([expect.stringContaining("added in the future")]);
    expect(quarantineProblems([entry({ expires: "2026-12-31" })], "2027-01-01", known)).toEqual(
      expect.arrayContaining([expect.stringContaining("expires before it was added")]),
    );
    expect(quarantineProblems([entry({ added: "2027-02-30" })], "2027-01-01", known)).toEqual(
      expect.arrayContaining([expect.stringContaining("isn't a day")]),
    );
    expect(quarantineProblems([entry({ expires: "next week" })], "2027-01-01", known)).toEqual(
      expect.arrayContaining([expect.stringContaining("isn't a day")]),
    );
  });

  it("the issue must be one of this repo's (not another repo's, not a PR, not missing)", () => {
    for (const issue of [
      "",
      "https://github.com/someone/else/issues/9",
      "https://github.com/KazSusilo/Magnolia/pull/84",
      "https://github.com/KazSusilo/Magnolia/issues/0",
      "http://github.com/KazSusilo/Magnolia/issues/9",
    ])
      expect(quarantineProblems([entry({ issue })], "2027-01-01", known), issue).toEqual([
        expect.stringContaining("isn't one of this repo's issues"),
      ]);
  });

  it("a test that isn't listed (renamed or gone) fails, and so does one listed twice", () => {
    expect(
      quarantineProblems([entry({ test: "rooms.spec.ts › gone" })], "2027-01-01", known),
    ).toEqual([expect.stringContaining("no such test")]);
    expect(quarantineProblems([entry(), entry()], "2027-01-01", known)).toEqual([
      expect.stringContaining("listed twice"),
    ]);
  });

  it("which tests it takes out: exactly the one named, by its whole title path", () => {
    expect(quarantined(["rooms.spec.ts", "a group", "a test"], [entry()])).toEqual(entry());
    expect(quarantined(["rooms.spec.ts", "a group", "a test 2"], [entry()])).toBeUndefined();
    expect(quarantined(["rooms.spec.ts", "a group"], [entry()])).toBeUndefined();
    expect(quarantined(["other.spec.ts", "a group", "a test"], [entry()])).toBeUndefined();
  });
});
