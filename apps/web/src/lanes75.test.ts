import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOM_ACTIVITIES } from "@magnolia/shared";
import { describe, expect, it } from "vitest";

/**
 * #75 P1: the lane check. Every game is played in every browser; the long versions only in Chrome. Each live game has
 * exactly one @smoke test per browser (Chrome, Firefox, Safari, iPhone; Doodle two, `SMOKE_TESTS`); every other test in a game's file is @game
 * and runs in Chrome only; a test in a game's file with neither tag (or both) fails, so a new test can't silently run
 * nowhere or everywhere; and a game that goes live later fails until it has its own smoke test. Read from Playwright's
 * own list of what each browser runs (`playwright test --list`: no servers, no browsers).
 */
const BROWSERS = ["chromium", "firefox", "webkit", "iphone"] as const;
/**
 * How many smoke tests a game has in each browser (1 unless listed). #83: Doodle has two, drawing (doodle80) and its
 * end (Finish, the last look, Keep drawing, Lobby: doodleEnd83). It's the only activity whose drawing goes directly
 * between the browsers without the camera, so WebKit's path differs (where Doodle broke before: Safari's hidden local
 * addresses), and the end must be proved there too.
 */
const SMOKE_TESTS: Record<string, number> = { draw: 2 };

interface Listed {
  file: string;
  title: string;
  tags: string[];
  project: string;
}

/** What's wrong with the lanes (empty: nothing). `live`: the games on the lobby's list (not the photobooth). */
function laneProblems(listed: Listed[], live: string[]): string[] {
  const problems: string[] = [];
  const gameOf = (t: Listed) => t.tags.filter((tag) => live.includes(tag));
  // A game's files: any file with a test of a live game in it.
  const gameFiles = new Set(listed.filter((t) => gameOf(t).length > 0).map((t) => t.file));
  for (const t of listed) {
    const where = `${t.file} "${t.title}" (${t.project})`;
    const smoke = t.tags.includes("smoke");
    const long = t.tags.includes("game");
    if (gameFiles.has(t.file) || smoke || long) {
      if (gameOf(t).length !== 1) problems.push(`${where}: not tagged with exactly one live game`);
      if (smoke === long) problems.push(`${where}: needs exactly one of @smoke or @game`);
    }
    if (long && t.project !== "chromium") problems.push(`${where}: a @game test outside Chrome`);
  }
  for (const game of live)
    for (const project of BROWSERS) {
      const n = listed.filter(
        (t) => t.project === project && t.tags.includes(game) && t.tags.includes("smoke"),
      ).length;
      const want = SMOKE_TESTS[game] ?? 1;
      if (n !== want)
        problems.push(`${game} has ${n} smoke tests in ${project} (needs exactly ${want})`);
    }
  return problems;
}

/** Playwright's list of the tests each browser runs. */
function listed(): Listed[] {
  const out = execFileSync(
    "pnpm",
    [
      "exec",
      "playwright",
      "test",
      "--list",
      "--reporter=json",
      ...BROWSERS.map((b) => `--project=${b}`),
    ],
    { cwd: join(__dirname, ".."), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  type Suite = {
    specs?: Array<{
      file: string;
      title: string;
      tags?: string[];
      tests: Array<{ projectName: string }>;
    }>;
    suites?: Suite[];
  };
  const report = JSON.parse(out) as { suites: Suite[]; errors?: unknown[] };
  expect(report.errors ?? []).toEqual([]);
  const all: Listed[] = [];
  const walk = (s: Suite) => {
    for (const spec of s.specs ?? [])
      for (const t of spec.tests)
        all.push({
          file: spec.file,
          title: spec.title,
          tags: spec.tags ?? [],
          project: t.projectName,
        });
    for (const child of s.suites ?? []) walk(child);
  };
  report.suites.forEach(walk);
  return all;
}

const LIVE_GAMES = ROOM_ACTIVITIES.filter((a) => a.available && a.id !== "photobooth").map(
  (a) => a.id,
);
/** (#80 held Doodle, then on a preview copy of the site, to the same lanes; #83: it's live, so it's one of them.) */
const GAMES: string[] = LIVE_GAMES;

describe("#75 P1: the lanes, as Playwright runs them", () => {
  it("positive: each live game's smoke test (Doodle's two) in all 4 browsers, its @game tests only in Chrome, nothing untagged", () => {
    const tests = listed();
    expect(LIVE_GAMES).toEqual(["colour-match", "suit-yourself", "dialed-in", "stacked", "draw"]);
    // (#83: no preview copy of the site, and so no game switched on early, in the browser tests.)
    expect(readFileSync(join(__dirname, "..", "playwright.config.ts"), "utf8")).not.toMatch(
      /NEXT_PUBLIC_PREVIEW_ACTIVITIES=[a-z]|PREVIEW_ACTIVITIES:[a-z]|PREVIEW_PORT|3102|8791/,
    );
    expect(laneProblems(tests, GAMES)).toEqual([]);
    for (const game of GAMES) {
      const smoke = tests.filter((t) => t.tags.includes(game) && t.tags.includes("smoke"));
      expect(smoke.map((t) => t.project).sort()).toEqual(
        [...BROWSERS].flatMap((b) => Array<string>(SMOKE_TESTS[game] ?? 1).fill(b)).sort(),
      );
      const long = tests.filter((t) => t.tags.includes(game) && t.tags.includes("game"));
      expect(long.length).toBeGreaterThan(0);
      expect(new Set(long.map((t) => t.project))).toEqual(new Set(["chromium"]));
    }
    // Everything else (the lobby, rooms, the photobooth, the "goes live" pages, accessibility) still everywhere.
    const rest = tests.filter((t) => !t.tags.some((tag) => GAMES.includes(tag)));
    for (const project of BROWSERS)
      expect(rest.filter((t) => t.project === project).length).toBeGreaterThan(100);
  }, 60_000);

  it("negative: no skip inside a game's file (Playwright's list can't see one in a test's body, so a smoke test could quietly run in Chrome only)", () => {
    const files = [
      ...new Set(
        listed()
          .filter((t) => t.tags.some((tag) => GAMES.includes(tag)))
          .map((t) => t.file),
      ),
    ];
    // (at least one file a game; #82: Doodle has two, its part 1 and its pictures)
    expect(files.length).toBeGreaterThanOrEqual(GAMES.length);
    for (const file of files) {
      const text = readFileSync(join(__dirname, "..", "e2e", file.replace(/^.*e2e\//, "")), "utf8");
      expect(text, file).not.toMatch(/\btest\.(skip|fixme)\(|browserName/);
    }
  }, 60_000);
});

describe("#75 P1: the lane check itself", () => {
  const t = (file: string, tags: string[], project: string, title = "a test"): Listed => ({
    file,
    title,
    tags,
    project,
  });
  const smokeEverywhere = (game: string, file: string) =>
    BROWSERS.map((b) => t(file, [game, "smoke"], b, "smoke"));
  const fine = [
    ...smokeEverywhere("colour-match", "cm.spec.ts"),
    t("cm.spec.ts", ["colour-match", "game"], "chromium"),
  ];

  it("a good set of lanes has no problems", () => {
    expect(laneProblems(fine, ["colour-match"])).toEqual([]);
  });

  it("negative: a @game test under Firefox, Safari or iPhone fails", () => {
    for (const b of ["firefox", "webkit", "iphone"])
      expect(
        laneProblems([...fine, t("cm.spec.ts", ["colour-match", "game"], b)], ["colour-match"]),
      ).toEqual([expect.stringMatching(/a @game test outside Chrome/)]);
  });

  it("negative: a test in a game's file with neither tag, or both, fails", () => {
    expect(
      laneProblems([...fine, t("cm.spec.ts", ["colour-match"], "chromium")], ["colour-match"]),
    ).toEqual([expect.stringMatching(/exactly one of @smoke or @game/)]);
    expect(
      laneProblems(
        [...fine, t("cm.spec.ts", ["colour-match", "game", "smoke"], "chromium")],
        ["colour-match"],
      ),
    ).toContainEqual(expect.stringMatching(/exactly one of @smoke or @game/));
    // (…and one without the game's tag at all, in its file.)
    expect(
      laneProblems([...fine, t("cm.spec.ts", [], "firefox")], ["colour-match"]),
    ).toContainEqual(expect.stringMatching(/exactly one live game/));
  });

  it("boundary: a game that goes live later (Doodle) fails until it has its own smoke tests", () => {
    expect(laneProblems(fine, ["colour-match", "draw"])).toEqual(
      BROWSERS.map((b) => `draw has 0 smoke tests in ${b} (needs exactly 2)`),
    );
    expect(
      laneProblems(
        [
          ...fine,
          ...smokeEverywhere("draw", "draw.spec.ts"),
          ...smokeEverywhere("draw", "drawEnd.spec.ts"),
        ],
        ["colour-match", "draw"],
      ),
    ).toEqual([]);
  });

  it("#83: Doodle has two smoke tests (drawing, and its end), every other game one; Doodle with one, or three, fails", () => {
    expect(SMOKE_TESTS).toEqual({ draw: 2 });
    expect(
      laneProblems([...fine, ...smokeEverywhere("draw", "draw.spec.ts")], ["colour-match", "draw"]),
    ).toEqual(BROWSERS.map((b) => `draw has 1 smoke tests in ${b} (needs exactly 2)`));
    const three = [1, 2, 3].flatMap((n) => smokeEverywhere("draw", `draw${n}.spec.ts`));
    expect(laneProblems([...fine, ...three], ["colour-match", "draw"])).toEqual(
      BROWSERS.map((b) => `draw has 3 smoke tests in ${b} (needs exactly 2)`),
    );
  });

  it("boundary: exactly one smoke test per game per browser: two fails too, and a missing browser", () => {
    expect(
      laneProblems(
        [...fine, t("cm.spec.ts", ["colour-match", "smoke"], "webkit")],
        ["colour-match"],
      ),
    ).toEqual(["colour-match has 2 smoke tests in webkit (needs exactly 1)"]);
    expect(
      laneProblems(
        fine.filter((x) => x.project !== "iphone"),
        ["colour-match"],
      ),
    ).toEqual(["colour-match has 0 smoke tests in iphone (needs exactly 1)"]);
  });
});
