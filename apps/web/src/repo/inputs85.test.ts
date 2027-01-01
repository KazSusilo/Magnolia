import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * #85 P1, P2, P9 (docs/specs/85-two-speed-ci.md): what the turbo cache and the docs-only skip rely on.
 * - P1: a package's tasks are fingerprinted from its own files; a file it reads from outside must be one of its
 *   listed inputs, or a change there would replay a stale pass.
 * - P2: every unit test file runs exactly once on CI, in the covered run or the heavy one; the thresholds stay.
 * - P9: nothing the browser tests run reads a Markdown file or docs/.
 */
const ROOT = join(__dirname, "..", "..", "..", "..");
const PACKAGES = ["apps/web", "apps/realtime", "packages/shared"];
const tracked = (dir: string) =>
  execFileSync("git", ["ls-files", dir], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.(ts|tsx|mts|mjs|js)$/.test(f));

/** The repo paths a file names outside its package (imports, globs, `join(__dirname, …)`, `new URL(…)`, reads). */
export function outsideRefs(
  file: string,
  text: string,
  pkg: string,
  importsOnly = false,
): string[] {
  const here = dirname(join(ROOT, file));
  const found: string[] = [];
  const add = (abs: string) => {
    const rel = relative(ROOT, abs.replace(/\?.*$/, "")) + (abs.endsWith("/") ? "/" : "");
    if (rel !== pkg && !rel.startsWith(`${pkg}/`) && !rel.includes("node_modules")) found.push(rel);
  };
  for (const m of text.matchAll(/(?:from\s+|import\(\s*)["'](\.{1,2}\/[^"']+)["']/g))
    add(resolve(here, m[1]!));
  if (importsOnly) return found;
  for (const m of text.matchAll(/import\.meta\.glob\(\s*["'](\.{1,2}\/[^"']+)["']/g))
    add(resolve(here, m[1]!));
  for (const m of text.matchAll(/new URL\(\s*["'](\.{1,2}\/[^"']*)["']\s*,\s*import\.meta\.url/g))
    add(resolve(here, m[1]!));
  for (const m of text.matchAll(/join\(\s*__dirname\s*,([^)]*)\)/g)) {
    const parts = [...m[1]!.matchAll(/["']([^"']+)["']/g)].map((x) => x[1]!);
    if (parts.length) add(resolve(here, ...parts));
  }
  for (const m of text.matchAll(/readFileSync\(\s*["'](\.\.\/[^"']+)["']/g))
    add(resolve(join(ROOT, pkg), m[1]!));
  // A path kept in a variable and built on (`const web = join(__dirname, …)`, then `join(web, "../x")`); a folder
  // is named with a trailing slash (its files are read: an input must cover the folder's files).
  const strings = (args: string) => [...args.matchAll(/["']([^"']+)["']/g)].map((x) => x[1]!);
  const addPath = (abs: string) =>
    add(existsSync(abs) && statSync(abs).isDirectory() ? `${abs}/` : abs);
  const bases = new Map([["__dirname", here]]);
  for (const m of text.matchAll(
    /(?:const|let)\s+(\w+)\s*=\s*(join|resolve)\(\s*(\w+)\s*,([^)]*)\)/g,
  )) {
    const base = bases.get(m[3]!);
    if (base === undefined) continue;
    const abs = resolve(base, ...strings(m[4]!));
    bases.set(m[1]!, abs);
    if (m[3] !== "__dirname" || m[2] === "resolve") addPath(abs);
  }
  for (const m of text.matchAll(/(?<!=\s*)\b(?:join|resolve)\(\s*(\w+)\s*,([^)]*)\)/g)) {
    const base = bases.get(m[1]!);
    const parts = strings(m[2]!);
    if (base === undefined || m[1] === "__dirname" || parts.length === 0) continue;
    addPath(resolve(base, ...parts));
  }
  return found;
}

/** A turbo input glob (`$TURBO_ROOT$/…`, `*`, `**`) as a test on a repo path. */
const globTest = (glob: string) => {
  const g = glob.replace(/^\$TURBO_ROOT\$\//, "");
  const re = g
    .split("**")
    .map((part) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*"))
    .join(".*");
  return new RegExp(`^${re}$`);
};
const turbo = (dir: string) => JSON.parse(readFileSync(join(ROOT, dir, "turbo.json"), "utf8"));
const scripts = (dir: string): Record<string, string> =>
  JSON.parse(readFileSync(join(ROOT, dir, "package.json"), "utf8")).scripts;

describe("#85 P1: the turbo cache's inputs", () => {
  it("every file a package reads from outside it is an input of each of its test and typecheck tasks", () => {
    const root = turbo(".");
    const global: string[] = root.globalDependencies ?? [];
    const problems: string[] = [];
    for (const pkg of PACKAGES) {
      const tasks = turbo(pkg).tasks as Record<string, { inputs?: string[] }>;
      const names = ["test", "test:coverage", "typecheck", "test:heavy"].filter(
        (t) => scripts(pkg)[t],
      );
      for (const file of tracked(pkg)) {
        // (The repo-wide checks read anything and are never cached, test:repo: only their imports, for typecheck.)
        const repo = file.includes("/src/repo/");
        for (const ref of outsideRefs(file, readFileSync(join(ROOT, file), "utf8"), pkg, repo))
          for (const task of names) {
            if (repo && task !== "typecheck") continue;
            const inputs = [...(tasks[task]?.inputs ?? []), ...global];
            const covers = (g: string) =>
              ref.endsWith("/")
                ? g.replace(/^\$TURBO_ROOT\$\//, "").startsWith(`${ref}*`)
                : globTest(g).test(ref);
            if (!inputs.some(covers))
              problems.push(`${file} reads ${ref}: not an input of ${pkg}'s ${task}`);
          }
      }
      for (const task of names)
        expect(tasks[task]?.inputs?.[0], `${pkg} ${task}`).toBe("$TURBO_DEFAULT$");
    }
    expect([...new Set(problems)]).toEqual([]);
  });

  it("the finder itself: an import, a glob, a join and a URL out of the package are found; inside ones aren't", () => {
    const text = [
      'import root from "../../../../package.json";',
      'const w = import.meta.glob("../../../../.github/workflows/*.yml");',
      'const f = join(__dirname, "..", "..", "..", "..", "docs", "FILMING.md");',
      'const u = new URL("../../../realtime/wrangler.jsonc", import.meta.url);',
      'const r = readFileSync("../../package.json");',
      'import x from "./near";',
      'const e = join(__dirname, "..", "..", "e2e");',
      'const c = readFileSync("src/app/globals.css");',
      // (A folder named through a variable, then listed: e2e80's shape.)
      'const web = join(__dirname, "../..");',
      'const flows = join(web, "../../.github/workflows");',
      "const all = readdirSync(flows);",
      'const s = resolve(__dirname, "../../../../SECURITY.md");',
    ].join("\n");
    expect(outsideRefs("apps/web/src/app/x.ts", text, "apps/web").sort()).toEqual(
      [
        "package.json",
        ".github/workflows/*.yml",
        "apps/realtime/wrangler.jsonc",
        "docs/FILMING.md",
        "package.json",
        ".github/workflows/",
        "SECURITY.md",
      ].sort(),
    );
  });

  it("the root configs every task reads are global inputs", () => {
    expect(turbo(".").globalDependencies).toEqual(
      expect.arrayContaining([
        "tsconfig.base.json",
        ".nvmrc",
        "eslint.config.mjs",
        ".prettierrc.json",
      ]),
    );
  });

  it("the repo-wide checks are never cached", () => {
    expect(turbo("apps/web").tasks["test:repo"].cache).toBe(false);
  });
});

/** #85 P2: the heavy files, named in the spec, each with why. */
const HEAVY: Record<string, string[]> = {
  // The piles' statistics (#74, uncovered since #84) and the sweep over all 3,000 piles of the set (12× slower
  // covered); doodleArea82 and stackedMaker.test.ts stay covered: without them their modules lose over 5 points.
  "packages/shared": [
    "src/stackedMaker.easy.test.ts",
    "src/stackedMaker.hard.test.ts",
    "src/stackedMaker.normal.test.ts",
    "src/stackedSet.bank.test.ts",
  ],
  // The partner's fills paced at 5 a second (5.9 s covered, 1.1 s not); pixels82 stays covered (pixels.ts would
  // lose 12 points of branches without it).
  "apps/web": ["src/features/doodle/sync82rate.test.ts"],
  "apps/realtime": [],
};
/** The file arguments of a script (quoted or not), after the command and its flags. */
const fileArgs = (script: string, flag?: string) =>
  [
    ...script.matchAll(
      flag ? new RegExp(`${flag}[ =]"?([^"\\s]+)"?`, "g") : /(?:^|\s)"?(src\/[^"\s]+)"?/g,
    ),
  ].map((m) => m[1]!);

describe("#85 P2: the heavy tests, without coverage, and every test file exactly once", () => {
  it("the heavy run is exactly the named files; the covered run leaves exactly those out", () => {
    for (const pkg of PACKAGES) {
      const s = scripts(pkg);
      const heavy = HEAVY[pkg]!;
      if (heavy.length === 0) {
        expect(s["test:heavy"], pkg).toBeUndefined();
        expect(s["test:coverage"], pkg).not.toMatch(/--exclude/);
        continue;
      }
      expect(s["test:heavy"]).toMatch(/^vitest run /);
      expect(s["test:heavy"]).not.toMatch(/--coverage/);
      expect(fileArgs(s["test:heavy"]!).sort(), pkg).toEqual(heavy);
      expect(fileArgs(s["test:coverage"]!, "--exclude").sort(), pkg).toEqual(heavy);
    }
  });

  it("every unit test file is in the covered run or the heavy one, never both, never neither", () => {
    for (const pkg of PACKAGES) {
      const tests = tracked(pkg)
        .map((f) => f.slice(pkg.length + 1))
        .filter((f) => /\.test\.tsx?$/.test(f) && !f.startsWith("src/repo/"))
        .filter((f) => (pkg === "apps/realtime" ? f.startsWith("test/") : f.startsWith("src/")));
      const heavy = new Set(HEAVY[pkg]);
      for (const h of heavy) expect(tests, `${pkg}: ${h} exists`).toContain(h);
      const covered = tests.filter((f) => !heavy.has(f));
      expect(covered.length + heavy.size, pkg).toBe(tests.length);
      expect(covered.length, pkg).toBeGreaterThan(10);
    }
  });

  it("pnpm check still runs them all (the heavy run and the repo checks are in test:coverage)", () => {
    const root = scripts(".");
    expect(root["test:coverage"]).toBe("turbo run test:coverage test:heavy test:repo");
    expect(root.check).toMatch(/pnpm test:coverage$/);
    // (turbo skips a package without the script, silently: so the repo checks' script must exist, and find them.)
    expect(scripts("apps/web")["test:repo"]).toBe("vitest run --config vitest.repo.config.ts");
    expect(readFileSync(join(ROOT, "apps/web/vitest.repo.config.ts"), "utf8")).toContain(
      'include: ["src/repo/**/*.test.ts"]',
    );
  });

  it("the coverage minimums are unchanged (#85 P2: never lowered to fit)", () => {
    const min = (pkg: string) =>
      /thresholds: (\{[^}]+\})/.exec(
        readFileSync(join(ROOT, pkg, "vitest.config.ts"), "utf8"),
      )?.[1];
    expect(min("apps/web")).toBe("{ lines: 88, statements: 87, functions: 82, branches: 85 }");
    expect(min("apps/realtime")).toBe("{ lines: 92, statements: 92, functions: 90, branches: 82 }");
    expect(min("packages/shared")).toBe(
      "{ lines: 92, statements: 92, functions: 95, branches: 75 }",
    );
  });
});

describe("#85 P9: nothing the browser tests run reads Markdown or docs/", () => {
  it("no quoted path ending in .md, or starting with docs/, in the app, its servers, the e2e tests or their configs", () => {
    const files = PACKAGES.flatMap(tracked).filter(
      (f) => !/\.test\.tsx?$/.test(f) && !f.includes("/src/repo/") && !f.includes("/scripts/"),
    );
    const bad = files.filter((f) =>
      /["'`](?:[^"'`\s]*\/)?[^"'`\s/]+\.md["'`]|["'`](?:\.\.\/)*docs\//.test(
        readFileSync(join(ROOT, f), "utf8"),
      ),
    );
    expect(files.length).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  });
});
