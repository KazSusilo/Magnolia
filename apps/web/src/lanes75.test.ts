import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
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

/**
 * #84 P9: the only tests that run in Chrome alone without being a game's long test (@chrome): Random's two landing
 * rolls; and (#84 P8, step 4) a booth that's full, the wrong-code lockout, the tab title, and the plain requests
 * (redirects, 404, headers), each the room's or the server's decision, with nothing a browser draws differently.
 */
const CHROME_ONLY = [
  /^live66\.spec\.ts .*P19: in the lobby, Random can land on it/,
  /^live73\.spec\.ts .*P17: .*Random in Versus can land on it/,
  /^rooms\.spec\.ts a third person is told the booth is full$/,
  /^rooms\.spec\.ts counts down, then blocks for 15 minutes/,
  /^rooms\.spec\.ts #12 P6 \(#25 P8\): in a room the tab title is exactly/,
  /^rooms\.spec\.ts P6: the old link's redirect is permanent/,
  /^rooms\.spec\.ts P6 \(attack\): an old link can't send you anywhere else/,
  /^deploy44\.spec\.ts a page that doesn't exist is the site's own 'not found' \(404\)$/,
  /^deploy44\.spec\.ts \/(photobooth|room\/ABCDEF)?: no framing, no referrer/,
  // #85 P14: the server's decisions, each checked against the rule (nothing touching layout, focus, dialogs, hover,
  // touch, the camera, CSP, offline, tabs or storage); why each loses nothing a browser does differently: spec 85 P14.
  /^rooms\.spec\.ts create, share the code, partner joins: both see each other$/,
  /^rooms\.spec\.ts the partner can join straight from the shared link$/,
  /^rooms\.spec\.ts the new booth has a new code; the stranger is left behind in the old one$/,
  /^rooms\.spec\.ts #06 P5 \/ #12 P5: a partner named like HTML is shown as that text/,
  /^rooms\.spec\.ts P6: an old \/photobooth\/CODE link \(lowercase, with the dash\)/,
  /^rooms\.spec\.ts P6 \(negative\): a malformed old link/,
  /^booth-layout\.spec\.ts either can choose a layout: both screens show it/,
  /^lobby\.spec\.ts P12, P14, P15: Alex picks Lime/,
  /^lobby67\.spec\.ts Random in Co-op lands on a Co-op one for you both/,
  /^photobooth-lobby\.spec\.ts a well-formed link to no booth is explained$/,
  /^analytics52\.spec\.ts linked from the home page; the four lines; nothing else to click but home$/,
];
/** #84 P9: the roll's display, still in every browser (and on the iPhone at its size). */
const ROLL_SHOWN = /^live58\.spec\.ts P15: Random: the panel keeps the pick until the roll lands$/;

/**
 * #84 P8, P9, P10: what else is wrong with the lanes. Firefox and Safari run the same tests; Chrome runs all of them
 * and its own (@game, @chrome); @chrome is only the Chrome-only list (CHROME_ONLY), and the roll's display runs
 * everywhere; the iPhone runs what Safari runs, except a laptop-size file's tests that aren't @smoke or @phone.
 * `laptopFiles`: the files that set `test.use(laptopSize)`.
 */
function sizeProblems(listed: Listed[], laptopFiles: string[]): string[] {
  const problems: string[] = [];
  const id = (t: Listed) => `${t.file.replace(/^.*e2e\//, "")} ${t.title}`;
  const ids = (project: string) => new Set(listed.filter((t) => t.project === project).map(id));
  const [chromium, firefox, webkit, iphone] = BROWSERS.map(ids) as [
    Set<string>,
    Set<string>,
    Set<string>,
    Set<string>,
  ];
  const tagsOf = new Map(listed.map((t) => [id(t), t.tags] as const));
  const laptop = (i: string) => laptopFiles.includes(i.split(" ")[0] ?? "");
  const phoneToo = (i: string) => (tagsOf.get(i) ?? []).some((g) => g === "smoke" || g === "phone");
  for (const i of firefox) if (!webkit.has(i)) problems.push(`${i}: in Firefox, not Safari`);
  for (const i of webkit) if (!firefox.has(i)) problems.push(`${i}: in Safari, not Firefox`);
  for (const i of firefox) if (!chromium.has(i)) problems.push(`${i}: in Firefox, not Chrome`);
  for (const i of chromium) {
    const tags = tagsOf.get(i) ?? [];
    const chromeOnly = tags.includes("game") || tags.includes("chrome");
    if (!chromeOnly && !firefox.has(i)) problems.push(`${i}: in Chrome only, untagged`);
    if (tags.includes("chrome") && !CHROME_ONLY.some((r) => r.test(i)))
      problems.push(`${i}: @chrome, but not on the Chrome-only list`);
  }
  for (const r of CHROME_ONLY)
    if (![...chromium].some((i) => r.test(i))) problems.push(`no Chrome test matches ${r}`);
  // #85 P14: and a test on the list runs in Chrome alone (tagged @chrome), never in the other browsers.
  for (const [name, p] of [
    ["firefox", firefox],
    ["webkit", webkit],
    ["iphone", iphone],
  ] as const)
    for (const i of p)
      if (CHROME_ONLY.some((r) => r.test(i)))
        problems.push(`${i}: on the Chrome-only list, in ${name}`);
  for (const p of [chromium, firefox, webkit, iphone])
    if (![...p].some((i) => ROLL_SHOWN.test(i)))
      problems.push("the roll's display isn't in every browser");
  for (const i of iphone) {
    if (!webkit.has(i)) problems.push(`${i}: on the iPhone, not Safari`);
    if (laptop(i) && !phoneToo(i)) problems.push(`${i}: laptop-size on the iPhone`);
  }
  for (const i of webkit)
    if (!iphone.has(i) && !(laptop(i) && !phoneToo(i)))
      problems.push(`${i}: in Safari, not the iPhone`);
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

const E2E = join(__dirname, "..", "e2e");
/** The laptop-size files (as playwright.config.ts finds them). */
const laptopFiles = () =>
  readdirSync(E2E)
    .filter((f) => f.endsWith(".spec.ts"))
    .filter((f) => /^test\.use\(laptopSize\);/m.test(readFileSync(join(E2E, f), "utf8")));

describe("#84 P3, P8–P10: retries, Chrome-only tests and the iPhone's size, as Playwright runs them", () => {
  it("positive: the same tests in Firefox and Safari; Chrome-only only by @game or the Chrome-only list; the iPhone has Safari's minus the laptop-size ones, but their smoke tests", () => {
    const files = laptopFiles();
    // (The 21 files that set a 1280 × 800 window, and no other way of setting it at the top of a file; 23 until #84's
    // list 2 folded round3's and instantStop34's one test each into others.)
    expect(files.length).toBe(21);
    for (const f of readdirSync(E2E).filter((x) => x.endsWith(".spec.ts")))
      expect(readFileSync(join(E2E, f), "utf8"), f).not.toMatch(
        /^test\.use\(\{ viewport: \{ width: 1280, height: 800 \} \}\);/m,
      );
    const tests = listed();
    expect(sizeProblems(tests, files)).toEqual([]);
    // The games' smoke tests (Doodle's two) are on the iPhone, from the laptop-size files.
    const phoneSmoke = tests.filter(
      (t) => t.project === "iphone" && t.tags.includes("smoke") && files.includes(t.file),
    );
    expect(phoneSmoke.length).toBe(GAMES.length + 1);
  }, 60_000);

  it("P3 (final): no retries anywhere, a failure's trace kept; no lane has its own", () => {
    const config = readFileSync(join(__dirname, "..", "playwright.config.ts"), "utf8");
    expect(config).toMatch(/^ {2}retries: 0,$/m);
    // (A guard if a retry is ever added back: a test that needed it still fails the run.)
    expect(config).toMatch(/^ {2}failOnFlakyTests: !!process\.env\.CI,$/m);
    expect(config.match(/\bretries:/g)).toHaveLength(1);
    expect(config).toMatch(/trace: "retain-on-failure"/);
  });

  it("#84 step 3: 2 workers a machine on CI for every lane (3 starved the processor), none of them raised per browser; the camera lane one at a time per browser", () => {
    const config = readFileSync(join(__dirname, "..", "playwright.config.ts"), "utf8");
    expect(config).toMatch(/^ {2}workers: process\.env\.CI \? 2 : undefined,$/m);
    expect(config).not.toMatch(/workers: process\.env\.CI \? [3-9]/);
    for (const name of ["chromium-media", "firefox-media", "look"])
      expect(config).toMatch(new RegExp(`name: "${name}",[^}]*workers: 1\\b`, "s"));
  });
});

describe("#84 P8–P10: the size and Chrome-only checks themselves", () => {
  const t = (file: string, title: string, project: string, tags: string[] = []): Listed => ({
    file,
    title,
    tags,
    project,
  });
  const everywhere = (
    file: string,
    title: string,
    tags: string[] = [],
    on: readonly string[] = BROWSERS,
  ) => on.map((b) => t(file, title, b, tags));
  const NOT_PHONE = BROWSERS.filter((b) => b !== "iphone");
  const fine = [
    ...everywhere("live58.spec.ts", "P15: Random: the panel keeps the pick until the roll lands", [
      "phone",
    ]),
    t(
      "live66.spec.ts",
      "P19: in the lobby, Random can land on it (rolled until it does)",
      "chromium",
      ["chrome"],
    ),
    t(
      "live73.spec.ts",
      "P17: x; Random in Versus can land on it (rolled until it does)",
      "chromium",
      ["chrome"],
    ),
    // (#84 step 4: the rest of the Chrome-only list.)
    ...[
      ["rooms.spec.ts", "a third person is told the booth is full"],
      ["rooms.spec.ts", "counts down, then blocks for 15 minutes (even a correct code)"],
      ["rooms.spec.ts", '#12 P6 (#25 P8): in a room the tab title is exactly "Room · Magnolia"'],
      ["rooms.spec.ts", "P6: the old link's redirect is permanent (301)"],
      ["rooms.spec.ts", "P6 (attack): an old link can't send you anywhere else"],
      ["deploy44.spec.ts", "a page that doesn't exist is the site's own 'not found' (404)"],
      ["deploy44.spec.ts", "/: no framing, no referrer, camera and mic only here"],
      ["deploy44.spec.ts", "/photobooth: no framing, no referrer, camera and mic only here"],
      ["deploy44.spec.ts", "/room/ABCDEF: no framing, no referrer, camera and mic only here"],
      // (#85 P14.)
      ["rooms.spec.ts", "create, share the code, partner joins: both see each other"],
      ["rooms.spec.ts", "the partner can join straight from the shared link"],
      ["rooms.spec.ts", "the new booth has a new code; the stranger is left behind in the old one"],
      ["rooms.spec.ts", "#06 P5 / #12 P5: a partner named like HTML is shown as that text"],
      ["rooms.spec.ts", "P6: an old /photobooth/CODE link (lowercase, with the dash) takes you"],
      ["rooms.spec.ts", "P6 (negative): a malformed old link"],
      ["booth-layout.spec.ts", "either can choose a layout: both screens show it"],
      ["lobby.spec.ts", "P12, P14, P15: Alex picks Lime"],
      ["lobby67.spec.ts", "Random in Co-op lands on a Co-op one for you both"],
      ["photobooth-lobby.spec.ts", "a well-formed link to no booth is explained"],
      [
        "analytics52.spec.ts",
        "linked from the home page; the four lines; nothing else to click but home",
      ],
    ].map(([file, title]) => t(file!, title!, "chromium", ["chrome"])),
    ...everywhere("home.spec.ts", "a page"),
    ...everywhere("lobby.spec.ts", "laptop only", [], NOT_PHONE),
    ...everywhere("lobby.spec.ts", "a smoke", ["smoke"]),
    ...everywhere("lobby.spec.ts", "a phone one", ["phone"]),
    t("lobby.spec.ts", "a long one", "chromium", ["game"]),
  ];
  const laptop = ["live58.spec.ts", "live66.spec.ts", "live73.spec.ts", "lobby.spec.ts"];
  const without = (l: Listed[], project: string, title: string) =>
    l.filter((x) => !(x.project === project && x.title === title));

  it("good lanes have no problems", () => {
    expect(sizeProblems(fine, laptop)).toEqual([]);
  });

  it("negative: a laptop-size test on the iPhone fails, and a non-laptop one missing from it", () => {
    expect(sizeProblems([...fine, t("lobby.spec.ts", "laptop only", "iphone")], laptop)).toEqual([
      "lobby.spec.ts laptop only: laptop-size on the iPhone",
    ]);
    expect(sizeProblems(without(fine, "iphone", "a page"), laptop)).toEqual([
      "home.spec.ts a page: in Safari, not the iPhone",
    ]);
    // (A laptop file's smoke or @phone test missing from the iPhone fails too.)
    expect(sizeProblems(without(fine, "iphone", "a smoke"), laptop)).toEqual([
      "lobby.spec.ts a smoke: in Safari, not the iPhone",
    ]);
    expect(sizeProblems(without(fine, "iphone", "a phone one"), laptop)).toEqual([
      "lobby.spec.ts a phone one: in Safari, not the iPhone",
    ]);
  });

  it("negative: a test in one of Firefox and Safari only, or on the iPhone only, fails", () => {
    expect(sizeProblems(without(fine, "webkit", "a page"), laptop)).toEqual([
      "home.spec.ts a page: in Firefox, not Safari",
      "home.spec.ts a page: on the iPhone, not Safari",
    ]);
    expect(sizeProblems(without(fine, "firefox", "a page"), laptop)).toEqual([
      "home.spec.ts a page: in Safari, not Firefox",
      "home.spec.ts a page: in Chrome only, untagged",
    ]);
  });

  it("negative: a test dropped to Chrome only without a tag, or @chrome on anything not on the Chrome-only list, fails", () => {
    const chromeOnly = fine.filter((x) => !(x.title === "a page" && x.project !== "chromium"));
    expect(sizeProblems(chromeOnly, laptop)).toEqual([
      "home.spec.ts a page: in Chrome only, untagged",
    ]);
    expect(
      sizeProblems([...fine, t("home.spec.ts", "something else", "chromium", ["chrome"])], laptop),
    ).toEqual(["home.spec.ts something else: @chrome, but not on the Chrome-only list"]);
  });

  it("#85 P14 negative: a test on the Chrome-only list that still runs in another browser fails", () => {
    const leaked = [
      ...fine,
      t(
        "live66.spec.ts",
        "P19: in the lobby, Random can land on it (rolled until it does)",
        "firefox",
        ["chrome"],
      ),
    ];
    expect(sizeProblems(leaked, laptop)).toContain(
      "live66.spec.ts P19: in the lobby, Random can land on it (rolled until it does): on the Chrome-only list, in firefox",
    );
  });

  it("negative: Random's roll display missing from a browser fails; a landing roll gone from Chrome fails", () => {
    for (const b of BROWSERS)
      expect(
        sizeProblems(
          without(fine, b, "P15: Random: the panel keeps the pick until the roll lands"),
          laptop,
        ),
      ).toContain("the roll's display isn't in every browser");
    expect(
      sizeProblems(
        fine.filter((x) => !x.title.startsWith("P19")),
        laptop,
      ),
    ).toEqual([`no Chrome test matches ${CHROME_ONLY[0]}`]);
  });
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
