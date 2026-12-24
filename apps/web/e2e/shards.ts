/**
 * #84 P9: the browser tests' shards, balanced by measured time. Playwright 1.66 splits a run into shards by counting
 * tests, not by how long they take, so one machine could get 6 minutes of work and another 2. This gives each CI
 * machine its share by time instead, as a list of tests Playwright runs (`--test-list`): every test listed exactly
 * once, over all the shards.
 *
 * - How long each test takes comes from `e2e/durations.json` (seconds, from a CI run's reports). A test it hasn't timed
 *   yet still runs, counted at the median.
 * - Longest first, each to the machine with the least so far (the same answer on every machine: no randomness).
 * - The camera and sound lane (`perProject`): one test at a time per browser, Chrome's and Firefox's side by side on a
 *   machine, so each browser's share is balanced on its own (both workers busy).
 *
 * On CI (ci.yml): `node e2e/shards.ts list <shard> <shards> <file> [--per-project] --project=…`, then
 * `playwright test --test-list=<file> --project=…`.
 * Refresh the times from a green CI run: `pnpm --filter @magnolia/web e2e:durations <run id>` (TESTING.md).
 *
 * No imports from the app (Node runs this file directly).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** One test in one browser: its project, file (from the tests' folder, e2e/: `x.spec.ts`, as Playwright names it) and titles. */
export interface Listed {
  project: string;
  file: string;
  titles: string[];
}

const SEP = " › ";

/** A test's line in a Playwright test list, which is also its key in durations.json. */
export function lineOf(t: Listed): string {
  return [`[${t.project}]`, t.file, ...t.titles].join(SEP);
}

/** Why a test can't be named in a test list (null: it can). */
export function unlistable(t: Listed): string | null {
  for (const part of [t.project, t.file, ...t.titles]) {
    if (part.includes("›")) return `"›" in "${part}"`;
    if (part !== part.trim() || part === "") return `spaces around, or nothing in, "${part}"`;
  }
  if (t.project.includes("]")) return `"]" in the project "${t.project}"`;
  return null;
}

/** Does a test-list line for `a` also pick `b` (Playwright matches the line's titles as a prefix of the test's)? */
function covers(a: Listed, b: Listed): boolean {
  return (
    a.project === b.project &&
    a.file === b.file &&
    a.titles.length <= b.titles.length &&
    a.titles.every((title, i) => b.titles[i] === title)
  );
}

function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1]! + s[mid]!) / 2;
}

/** What a shard holds: its test-list lines and the seconds they're expected to take (per project when balanced so). */
export interface Shard {
  lines: string[];
  seconds: number;
  byProject: Record<string, number>;
}

/**
 * Splits `tests` into `shards` by `durations` (seconds per line). Tests one line would pick together (the same
 * name, or one's titles the start of another's) always go together, so every test runs exactly once.
 */
export function balance(
  tests: Listed[],
  durations: Record<string, number>,
  shards: number,
  { perProject = false } = {},
): Shard[] {
  if (!Number.isInteger(shards) || shards < 1)
    throw new Error(`shards must be 1 or more, not ${shards}`);
  for (const t of tests) {
    const why = unlistable(t);
    if (why) throw new Error(`${lineOf(t)} can't be listed: ${why}`);
  }
  // Groups: tests that a line of one of them would also pick.
  const parent = tests.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const byFile = new Map<string, number[]>();
  tests.forEach((t, i) => {
    const k = `${t.project}\n${t.file}`;
    byFile.set(k, [...(byFile.get(k) ?? []), i]);
  });
  for (const ids of byFile.values())
    for (const i of ids)
      for (const j of ids) if (i !== j && covers(tests[i]!, tests[j]!)) parent[find(i)] = find(j);
  const known = (project: string) =>
    tests.filter((t) => t.project === project).flatMap((t) => durations[lineOf(t)] ?? []);
  const fallback = new Map<string, number>();
  const all = Object.values(durations).filter((d) => Number.isFinite(d) && d >= 0);
  const guess = (t: Listed) => {
    if (!fallback.has(t.project))
      fallback.set(t.project, median(known(t.project)) ?? median(all) ?? 10);
    return fallback.get(t.project)!;
  };
  const seconds = (t: Listed) => {
    const d = durations[lineOf(t)];
    return d !== undefined && Number.isFinite(d) && d >= 0 ? d : guess(t);
  };
  const groups = new Map<number, Listed[]>();
  tests.forEach((t, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), t]));
  const jobs = [...groups.values()].map((g) => ({
    project: g[0]!.project,
    lines: [...new Set(g.map(lineOf))].sort(),
    // (A line naming several tests is timed once per test.)
    seconds: g.reduce((sum, t) => sum + seconds(t), 0),
  }));
  // Longest first; ties by name, so every machine works out the same split.
  jobs.sort((a, b) => b.seconds - a.seconds || (a.lines[0]! < b.lines[0]! ? -1 : 1));
  const out: Shard[] = Array.from({ length: shards }, () => ({
    lines: [],
    seconds: 0,
    byProject: {},
  }));
  const load = (s: Shard, project: string) =>
    perProject ? (s.byProject[project] ?? 0) : s.seconds;
  for (const job of jobs) {
    let best = 0;
    for (let i = 1; i < shards; i++)
      if (load(out[i]!, job.project) < load(out[best]!, job.project)) best = i;
    const s = out[best]!;
    s.lines.push(...job.lines);
    s.seconds += job.seconds;
    s.byProject[job.project] = (s.byProject[job.project] ?? 0) + job.seconds;
  }
  for (const s of out) s.lines.sort();
  return out;
}

type Suite = {
  title?: string;
  file?: string;
  specs?: Array<{ title: string; file: string; tests: Array<{ projectName: string }> }>;
  suites?: Suite[];
};

/** The tests in Playwright's JSON list (`playwright test --list --reporter=json`), as test-list entries. */
export function fromReport(report: { suites?: Suite[] }): Listed[] {
  const out: Listed[] = [];
  const walk = (s: Suite, titles: string[], top: boolean) => {
    // (The top-level suites are the files: their title is the file name, not a describe.)
    const here = top ? titles : [...titles, s.title ?? ""];
    for (const spec of s.specs ?? [])
      for (const t of spec.tests)
        out.push({ project: t.projectName, file: spec.file, titles: [...here, spec.title] });
    for (const child of s.suites ?? []) walk(child, here, false);
  };
  for (const s of report.suites ?? []) walk(s, [], true);
  return out;
}

/** Each test's time (median seconds, rounded to 0.1 s; passed or skipped) from Playwright JSON reports of a run. */
export function durationsFrom(reports: Array<{ suites?: Suite[] }>): Record<string, number> {
  type Timed = Suite & {
    specs?: Array<{
      title: string;
      file: string;
      tests: Array<{
        projectName: string;
        results?: Array<{ status?: string; duration?: number }>;
      }>;
    }>;
    suites?: Timed[];
  };
  const times = new Map<string, number[]>();
  const walk = (s: Timed, titles: string[], top: boolean) => {
    const here = top ? titles : [...titles, s.title ?? ""];
    for (const spec of s.specs ?? [])
      for (const t of spec.tests)
        for (const r of t.results ?? [])
          // (Skipped ones too: a test skipped on CI takes no time, and mustn't be guessed at the median.)
          if ((r.status === "passed" || r.status === "skipped") && typeof r.duration === "number") {
            const k = lineOf({
              project: t.projectName,
              file: spec.file,
              titles: [...here, spec.title],
            });
            times.set(k, [...(times.get(k) ?? []), r.duration / 1000]);
          }
    for (const child of s.suites ?? []) walk(child, here, false);
  };
  for (const r of reports) for (const s of (r.suites ?? []) as Timed[]) walk(s, [], true);
  const out: Record<string, number> = {};
  for (const k of [...times.keys()].sort()) out[k] = Math.round(median(times.get(k)!)! * 10) / 10;
  return out;
}

/** (Worked out when run, not on import: the unit tests import this in a pretend browser.) */
const here = () => fileURLToPath(new URL(".", import.meta.url));
const durationsFile = () => join(here(), "durations.json");

function listTests(projects: string[]): Listed[] {
  const json = execFileSync(
    "pnpm",
    ["exec", "playwright", "test", "--list", "--reporter=json", ...projects],
    {
      cwd: join(here(), ".."),
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const report = JSON.parse(json) as { suites?: Suite[]; errors?: unknown[] };
  if (report.errors?.length)
    throw new Error(`Playwright's list has errors: ${JSON.stringify(report.errors)}`);
  return fromReport(report);
}

function findReports(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...findReports(p));
    else if (name === "results.json") out.push(p);
  }
  return out;
}

function main(args: string[]) {
  const [command, ...rest] = args;
  if (command === "list") {
    const [shard, shards, file, ...flags] = rest;
    const i = Number(shard);
    const n = Number(shards);
    if (!file || !Number.isInteger(i) || i < 1 || i > n)
      throw new Error("usage: list <shard> <shards> <file> …");
    const perProject = flags.includes("--per-project");
    const projects = flags.filter((f) => f.startsWith("--project="));
    const durations = JSON.parse(readFileSync(durationsFile(), "utf8")) as Record<string, number>;
    const split = balance(listTests(projects), durations, n, { perProject });
    const mine = split[i - 1]!;
    writeFileSync(file, mine.lines.join("\n") + "\n");
    const fmt = (s: Shard) => `${s.lines.length} tests, ~${Math.round(s.seconds)} s`;
    console.log(
      `Shard ${i}/${n}: ${fmt(mine)} (${JSON.stringify(mine.byProject, (_, v) => (typeof v === "number" ? Math.round(v) : v))})`,
    );
    console.log(`All shards: ${split.map(fmt).join("; ")}`);
    return;
  }
  if (command === "durations") {
    // From a CI run: the required browser jobs' reports downloaded (each holds a results.json; never a temporary
    // repeat job's, whose repeats would skew the times).
    const [run] = rest;
    if (!run) throw new Error("usage: durations <CI run id | folder of downloaded reports>");
    let dir = run;
    let made = false;
    if (/^\d+$/.test(run)) {
      dir = mkdtempSync(join(tmpdir(), "magnolia-durations-"));
      made = true;
      execFileSync(
        "gh",
        [
          "run",
          "download",
          run,
          "-p",
          "playwright-report-[0-9]*",
          "-p",
          "playwright-report-media-*",
          "-D",
          dir,
        ],
        {
          stdio: "inherit",
        },
      );
    }
    try {
      const files = findReports(dir);
      if (!files.length) throw new Error(`no results.json under ${dir}`);
      const durations = durationsFrom(files.map((f) => JSON.parse(readFileSync(f, "utf8"))));
      writeFileSync(durationsFile(), JSON.stringify(durations, null, 2) + "\n");
      console.log(
        `${Object.keys(durations).length} tests timed, from ${files.length} reports: ${durationsFile()}`,
      );
    } finally {
      if (made) rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  throw new Error("usage: node e2e/shards.ts list … | durations …");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
