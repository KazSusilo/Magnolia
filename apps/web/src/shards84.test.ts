import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { balance, durationsFrom, fromReport, lineOf, unlistable, type Listed } from "../e2e/shards";

/**
 * #84 P9: the browser tests' shards, balanced by measured time (e2e/shards.ts): every test exactly once over the
 * shards, each shard's time within one test of the others, a test not yet timed still run, the same split on every
 * machine.
 */
const t = (project: string, file: string, ...titles: string[]): Listed => ({
  project,
  file,
  titles,
});

/** Which tests a shard's lines pick, the way Playwright matches a test list (the line's titles start the test's). */
function picked(lines: string[], tests: Listed[]): Listed[] {
  return tests.filter((x) =>
    lines.some((line) => {
      const [p, file, ...titles] = line.split(" › ");
      return (
        p === `[${x.project}]` &&
        file === x.file &&
        titles.length <= x.titles.length &&
        titles.every((title, i) => x.titles[i] === title)
      );
    }),
  );
}

/** Every test in exactly one shard (by Playwright's own matching). */
function eachOnce(shards: Array<{ lines: string[] }>, tests: Listed[]) {
  const counts = tests.map((x) => shards.filter((s) => picked(s.lines, [x]).length > 0).length);
  return counts.every((n) => n === 1);
}

const many = Array.from({ length: 60 }, (_, i) =>
  t(["chromium", "firefox", "webkit"][i % 3]!, `f${i % 7}.spec.ts`, `d${i % 4}`, `test ${i}`),
);
const timed = Object.fromEntries(many.map((x, i) => [lineOf(x), ((i * 37) % 23) + 1]));

describe("#84 P9: balancing the shards by time", () => {
  it("positive: every test in exactly one shard; each shard within the longest test of the others", () => {
    for (const n of [1, 2, 3, 7]) {
      const shards = balance(many, timed, n);
      expect(shards).toHaveLength(n);
      expect(eachOnce(shards, many)).toBe(true);
      const longest = Math.max(...Object.values(timed));
      const times = shards.map((s) => s.seconds);
      expect(Math.max(...times) - Math.min(...times)).toBeLessThanOrEqual(longest);
      expect(times.reduce((a, b) => a + b, 0)).toBeCloseTo(
        Object.values(timed).reduce((a, b) => a + b, 0),
        6,
      );
    }
  });

  it("positive: by time, not by count (one 60 s test and six 10 s ones: the long one alone)", () => {
    const tests = [
      t("chromium", "a.spec.ts", "long"),
      ...[1, 2, 3, 4, 5, 6].map((i) => t("chromium", "b.spec.ts", `short ${i}`)),
    ];
    const d = Object.fromEntries(tests.map((x) => [lineOf(x), x.titles[0] === "long" ? 60 : 10]));
    const shards = balance(tests, d, 2);
    expect(shards.map((s) => s.seconds).sort()).toEqual([60, 60]);
    expect(shards.find((s) => s.lines.length === 1)?.lines).toEqual([
      "[chromium] › a.spec.ts › long",
    ]);
  });

  it("positive: a test not timed yet still runs, counted at its browser's median", () => {
    const fresh = t("firefox", "new.spec.ts", "brand new");
    const shards = balance([...many, fresh], timed, 3);
    expect(eachOnce(shards, [...many, fresh])).toBe(true);
    const ff = many
      .filter((x) => x.project === "firefox")
      .map((x) => timed[lineOf(x)]!)
      .sort((a, b) => a - b);
    const median =
      ff.length % 2 ? ff[(ff.length - 1) / 2]! : (ff[ff.length / 2 - 1]! + ff[ff.length / 2]!) / 2;
    const total = shards.reduce((a, s) => a + s.seconds, 0);
    expect(total - Object.values(timed).reduce((a, b) => a + b, 0)).toBeCloseTo(median, 6);
    // (With nothing timed at all: still every test, at 10 s each.)
    const none = balance(many, {}, 4);
    expect(eachOnce(none, many)).toBe(true);
    expect(none.reduce((a, s) => a + s.seconds, 0)).toBe(600);
  });

  it("boundary: a broken time (negative, not a number) counts as untimed; more shards than tests leaves some empty", () => {
    const bad = { ...timed, [lineOf(many[0]!)]: -5, [lineOf(many[1]!)]: Number.NaN };
    expect(balance(many, bad, 3).every((s) => s.seconds > 0)).toBe(true);
    const two = many.slice(0, 2);
    const shards = balance(two, timed, 5);
    expect(eachOnce(shards, two)).toBe(true);
    expect(shards.filter((s) => s.lines.length === 0)).toHaveLength(3);
  });

  it("deterministic: the same split whatever order the tests come in (every machine works it out alone)", () => {
    const a = balance(many, timed, 4);
    const b = balance([...many].reverse(), timed, 4);
    expect(b).toEqual(a);
    // (Ties included: everything the same length.)
    const flat = Object.fromEntries(many.map((x) => [lineOf(x), 5]));
    expect(balance([...many].reverse(), flat, 4)).toEqual(balance(many, flat, 4));
  });

  it("attack: tests a line would pick together (the same name twice; a test named like a describe) stay together, so nothing runs twice", () => {
    const tests = [
      t("chromium", "a.spec.ts", "same"),
      t("chromium", "a.spec.ts", "same"),
      t("chromium", "a.spec.ts", "box"),
      t("chromium", "a.spec.ts", "box", "inside"),
      t("chromium", "a.spec.ts", "other"),
      // (The same names in another browser or file are different tests.)
      t("firefox", "a.spec.ts", "box", "inside"),
      t("chromium", "b.spec.ts", "box"),
    ];
    const d = Object.fromEntries(tests.map((x) => [lineOf(x), 10]));
    for (const n of [2, 3, 7]) expect(eachOnce(balance(tests, d, n), tests)).toBe(true);
    const shards = balance(tests, d, 7);
    const box = shards.find((s) => s.lines.includes("[chromium] › a.spec.ts › box"))!;
    expect(box.lines).toContain("[chromium] › a.spec.ts › box › inside");
    expect(box.seconds).toBe(20);
    const same = shards.find((s) => s.lines.includes("[chromium] › a.spec.ts › same"))!;
    expect(same.seconds).toBe(20); // (both tests, one line)
  });

  it("negative: a name a test list can't hold is refused out loud, never quietly dropped", () => {
    expect(unlistable(t("chromium", "a.spec.ts", "fine"))).toBeNull();
    expect(unlistable(t("chromium", "a.spec.ts", "a › b"))).toMatch(/›/);
    expect(unlistable(t("chromium", "a.spec.ts", " padded"))).toMatch(/spaces/);
    expect(unlistable(t("chromium", "a.spec.ts", ""))).toMatch(/nothing/);
    expect(unlistable(t("odd]", "a.spec.ts", "x"))).toMatch(/\]/);
    expect(() => balance([t("chromium", "a.spec.ts", "a › b")], {}, 2)).toThrow(/can't be listed/);
    for (const n of [0, -1, 1.5, Number.NaN])
      expect(() => balance(many, timed, n)).toThrow(/shards/);
  });

  it("the camera and sound lane: each browser's share balanced on its own (both workers busy), not just the total", () => {
    const media = [
      ...Array.from({ length: 7 }, (_, i) => t("chromium-media", "m.spec.ts", `c${i}`)),
      ...Array.from({ length: 8 }, (_, i) => t("firefox-media", "m.spec.ts", `f${i}`)),
    ];
    const d = Object.fromEntries(
      media.map((x) => [lineOf(x), x.project === "chromium-media" ? 20 : 5]),
    );
    const per = balance(media, d, 2, { perProject: true });
    expect(eachOnce(per, media)).toBe(true);
    expect(per.map((s) => s.byProject)).toEqual([
      { "chromium-media": 80, "firefox-media": 20 },
      { "chromium-media": 60, "firefox-media": 20 },
    ]);
    // (By total alone, the machine with less of Chrome's gets more of Firefox's: 30 s against 10 s.)
    const total = balance(media, d, 2);
    expect(total.map((s) => s.byProject["firefox-media"])).toEqual([10, 30]);
  });
});

describe("#84 P9: reading Playwright's list and reports", () => {
  const report = {
    suites: [
      {
        title: "a.spec.ts",
        file: "a.spec.ts",
        specs: [
          {
            title: "top",
            file: "a.spec.ts",
            tests: [
              { projectName: "chromium", results: [{ status: "passed", duration: 3000 }] },
              { projectName: "webkit", results: [{ status: "skipped", duration: 0 }] },
            ],
          },
        ],
        suites: [
          {
            title: "box",
            specs: [
              {
                title: "inside",
                file: "a.spec.ts",
                tests: [
                  {
                    projectName: "chromium",
                    results: [
                      { status: "failed", duration: 90000 },
                      { status: "passed", duration: 4000 },
                    ],
                  },
                ],
              },
            ],
            suites: [
              {
                title: "deeper",
                specs: [{ title: "x", file: "a.spec.ts", tests: [{ projectName: "firefox" }] }],
              },
            ],
          },
        ],
      },
    ],
  };

  it("the tests, with their describes (not the file's own title) and browsers", () => {
    expect(fromReport(report)).toEqual([
      t("chromium", "a.spec.ts", "top"),
      t("webkit", "a.spec.ts", "top"),
      t("chromium", "a.spec.ts", "box", "inside"),
      t("firefox", "a.spec.ts", "box", "deeper", "x"),
    ]);
  });

  it("times: the median over the reports, passed or skipped (never a failed try's), rounded to 0.1 s", () => {
    const second = JSON.parse(JSON.stringify(report)) as typeof report;
    second.suites[0]!.specs[0]!.tests[0]!.results = [{ status: "passed", duration: 5040 }];
    const third = JSON.parse(JSON.stringify(report)) as typeof report;
    third.suites[0]!.specs[0]!.tests[0]!.results = [{ status: "passed", duration: 4440 }];
    expect(durationsFrom([report, second, third])).toEqual({
      "[chromium] › a.spec.ts › box › inside": 4,
      "[chromium] › a.spec.ts › top": 4.4,
      "[webkit] › a.spec.ts › top": 0,
    });
  });
});

describe("#84 P9: the real tests and times", () => {
  const BROWSERS = ["chromium", "firefox", "webkit", "iphone"];
  const list = (projects: string[]) =>
    fromReport(
      JSON.parse(
        execFileSync(
          "pnpm",
          [
            "exec",
            "playwright",
            "test",
            "--list",
            "--reporter=json",
            ...projects.map((p) => `--project=${p}`),
          ],
          { cwd: join(__dirname, ".."), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
        ),
      ) as Parameters<typeof fromReport>[0],
    );
  const durations = JSON.parse(
    readFileSync(join(__dirname, "..", "e2e", "durations.json"), "utf8"),
  ) as Record<string, number>;

  it("every browser test in exactly one of CI's 6 shards, and every camera test in one of its 3 (#84 step 3); the times file is fresh enough", () => {
    for (const [projects, n, perProject] of [
      [BROWSERS, 6, false],
      [["chromium-media", "firefox-media"], 3, true],
    ] as const) {
      const tests = list([...projects]);
      // (Each lane really listed: about 80 camera tests and 500 browser ones after #84's list 2.)
      expect(tests.length).toBeGreaterThan(60);
      expect(tests.filter((x) => unlistable(x))).toEqual([]);
      const shards = balance(tests, durations, n, { perProject });
      const lines = shards.flatMap((s) => s.lines);
      expect(new Set(lines).size).toBe(lines.length);
      expect(eachOnce(shards, tests)).toBe(true);
      // (A file gone stale: refresh it, `pnpm --filter @magnolia/web e2e:durations <run id>`, TESTING.md.)
      const untimed = tests.filter((x) => durations[lineOf(x)] === undefined);
      expect(untimed.length, untimed.map(lineOf).join("\n")).toBeLessThanOrEqual(
        tests.length * 0.1,
      );
    }
    for (const [k, v] of Object.entries(durations)) {
      expect(k).toMatch(/^\[[a-z-]+\] › [\w.-]+\.spec\.ts › /);
      expect(Number.isFinite(v) && v >= 0, k).toBe(true);
    }
  }, 60_000);

  it("CI runs the shards it balanced: 6 browser shards and 2 camera ones (#85 P4, P5: one machine went to the checks, and 6 + 2 measured faster than 5 + 3; 6 and 3 in #84 step 3), from the test lists, with the same browsers", () => {
    const ci = readFileSync(
      join(__dirname, "..", "..", "..", ".github", "workflows", "ci.yml"),
      "utf8",
    );
    expect(ci).toMatch(/shard: \[1, 2, 3, 4, 5, 6\]\n/);
    expect(ci).toMatch(/shard: \[1, 2\]\n/);
    expect(ci).toMatch(
      /node e2e\/shards\.ts list \$\{\{ matrix\.shard \}\} 6 shard\.txt\s+--project=chromium --project=firefox --project=webkit --project=iphone\n/,
    );
    expect(ci).toMatch(
      /node e2e\/shards\.ts list \$\{\{ matrix\.shard \}\} 2 shard\.txt --per-project\s+--project=chromium-media --project=firefox-media\n/,
    );
    expect(ci.match(/playwright test --test-list=shard\.txt\n/g)).toHaveLength(2);
    // (Playwright's own count-based split is gone.)
    expect(ci).not.toMatch(/--shard=/);
  });
});
