import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** #38 P10: docs/FILMING.md, the story for filming. It's public: no private paths or personal details. */
const FILMING = join(__dirname, "..", "..", "..", "docs", "FILMING.md");

describe("#38 P10: docs/FILMING.md", () => {
  const text = () => readFileSync(FILMING, "utf8");

  it("exists, starts from the first idea, and has a chapter per merged feature PR so far", () => {
    const t = text();
    expect(t).toMatch(/^# /);
    expect(t).toMatch(/first idea/i);
    for (const pr of [
      "#11",
      "#13",
      "#17",
      "#18",
      "#19",
      "#20",
      "#27",
      "#30",
      "#32",
      "#34",
      "#36",
      "#38",
    ])
      expect(t).toContain(pr);
  });

  it("no private paths: no home folders, the private archive or Claude's own files", () => {
    const t = text();
    for (const bad of [/\/Users\//, /~\//, /content-archive/i, /\.claude/, /\.jsonl/, /Kazeyo/i])
      expect(t).not.toMatch(bad);
  });

  it("says the raw mockup code and chat history are kept privately, outside the repo", () => {
    expect(text()).toMatch(/kept privately/i);
  });
});
