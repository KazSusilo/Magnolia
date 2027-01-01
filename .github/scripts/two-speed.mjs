// #85: two-speed CI's rules, in one place so they're unit-tested (apps/web/src/repo/twoSpeed85.test.ts), not only
// read from the workflow. Plain Node, no packages: the `changes` and gate jobs run it without installing anything.
//
//   node .github/scripts/two-speed.mjs changes      which lanes this run needs (to $GITHUB_OUTPUT)
//   node .github/scripts/two-speed.mjs gate         sets the "Full browser tests" commit status
//   node .github/scripts/two-speed.mjs nightly      opens or comments on the nightly-red issue
//   node .github/scripts/two-speed.mjs prune-cache  keeps only this run's turbo cache entries
import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

/** The commit status the ruleset requires (P8). */
export const STATUS_CONTEXT = "Full browser tests";
/** The nightly run's issue label (P10). */
export const NIGHTLY_LABEL = "nightly-red";

/**
 * P9: what a PR's whole diff is, from its changed paths (renames already split into a deletion and an addition).
 * An allowlist: "docs" when every path is Markdown or under docs/; "version" when the rest is the release manifest
 * or a package.json whose only change is its version (`versionOnly(path)` decides, comparing the parsed files);
 * anything else is "code". An empty diff is "code" too (nothing to judge by: run everything).
 */
export function classify(paths, versionOnly) {
  if (paths.length === 0) return "code";
  let kind = "docs";
  for (const p of paths) {
    if (/\.md$/i.test(p) || p.startsWith("docs/")) continue;
    if (p === ".release-please-manifest.json") {
      kind = "version";
      continue;
    }
    if (/(^|\/)package\.json$/.test(p) && versionOnly(p)) {
      kind = "version";
      continue;
    }
    return "code";
  }
  return kind;
}

/**
 * P9: what a run's diff counts as. Only a pull request into main may skip: a status belongs to the commit, so one
 * earned against another base (a stacked PR's branch) would still count when the PR is retargeted to main.
 */
export function diffKind({ event, base, paths, versionOnly }) {
  if (event !== "pull_request" || base !== "main") return "code";
  return classify(paths, versionOnly);
}

/** P9: true when two package.json texts differ only in "version" (any text that doesn't parse: false). */
export function onlyVersionChanged(before, after) {
  try {
    const a = JSON.parse(before);
    const b = JSON.parse(after);
    if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
    delete a.version;
    delete b.version;
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * P7, P9: which lanes a run needs. Only a pull request can skip the full matrix: as a draft (until it's marked
 * ready), or when its whole diff is docs or the version. A push to main and the nightly run always run everything.
 */
export function lanes({ event, draft, kind }) {
  if (event !== "pull_request") return { full: true, look: true, reason: "all of it" };
  if (draft) return { full: false, look: kind !== "docs", reason: "draft" };
  if (kind === "code") return { full: true, look: true, reason: "ready" };
  return { full: false, look: kind !== "docs", reason: kind };
}

const MATRIX = ["e2e", "e2e-media"];
const CHECKS = ["checks-a", "checks-b"];

/**
 * P8: the commit status. Success only when the full matrix ran and passed (or, on a ready PR whose whole diff is
 * docs or the version, was skipped on purpose); pending on a draft; failure for anything else, including a job
 * that was skipped when it should have run. `needs` is the workflow's `needs` (each job's `result`).
 */
export function gateState({ event, draft, needs }) {
  const result = (job) => needs[job]?.result ?? "missing";
  if (event === "pull_request" && draft)
    return {
      state: "pending",
      description: "Draft: the full browser tests run when it's marked ready for review",
    };
  if (result("changes") !== "success")
    return { state: "failure", description: `Couldn't tell what changed (${result("changes")})` };
  const full = needs.changes.outputs?.full === "true";
  const kind = needs.changes.outputs?.kind;
  for (const job of CHECKS)
    if (result(job) !== "success")
      return { state: "failure", description: `${job} didn't pass (${result(job)})` };
  if (full) {
    for (const job of MATRIX)
      if (result(job) !== "success")
        return { state: "failure", description: `${job} didn't pass (${result(job)})` };
    return { state: "success", description: "Every browser and the camera lane passed" };
  }
  // Not full on a ready PR: only for docs or the version (anything else is a contradiction: fail closed).
  if (event !== "pull_request" || (kind !== "docs" && kind !== "version"))
    return { state: "failure", description: "The full matrix should have run" };
  for (const job of MATRIX)
    if (result(job) !== "skipped" && result(job) !== "success")
      return { state: "failure", description: `${job} didn't pass (${result(job)})` };
  return {
    state: "success",
    description:
      kind === "docs"
        ? "Docs only: nothing the browser tests run changed"
        : "Version bump only: nothing the browser tests run changed",
  };
}

/**
 * P10: what the nightly report does, from the run's jobs and the open nightly-red issue (null: none).
 * Red: a new issue, or a comment on the open one. Green: a comment on the open one, if any (left open).
 */
export function nightlyAction({ needs, openIssue, sha, runUrl }) {
  const failed = Object.entries(needs)
    .filter(([, n]) => n.result !== "success")
    .map(([job, n]) => `${job} (${n.result})`);
  const short = sha.slice(0, 7);
  if (failed.length > 0) {
    const body = `The nightly run on \`${short}\` is red.\n\nJobs: ${failed.join(", ")}\n\nRun: ${runUrl}`;
    return openIssue === null
      ? { kind: "create", title: `Nightly CI is red on ${short}`, body }
      : { kind: "comment", issue: openIssue, body };
  }
  if (openIssue === null) return { kind: "none" };
  return { kind: "comment", issue: openIssue, body: `Green again on \`${short}\`: ${runUrl}` };
}

/** P1: the cache files to delete: every entry not used by this run (hashes from turbo's run summaries). */
export function staleCacheFiles(files, keep) {
  return files.filter(
    (f) => !keep.has(f.replace(/(-meta\.json|-manifest\.json|\.tar\.zst|\.tar)$/, "")),
  );
}

async function api(path, init = {}) {
  const res = await fetch(`${process.env.GITHUB_API_URL}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "x-github-api-version": "2022-11-28",
    },
  });
  if (!res.ok && !(init.allow ?? []).includes(res.status))
    throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

const out = (line) => {
  console.log(line);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
};
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

async function main(command) {
  const env = process.env;
  const repo = `/repos/${env.GITHUB_REPOSITORY}`;
  if (command === "changes") {
    const event = env.EVENT;
    let paths = [];
    if (event === "pull_request") {
      // The commit GitHub tests is the PR merged into the current main: against its first parent, that's everything
      // the PR would change on main today, not just the last push. Renames as a deletion and an addition.
      paths = git("diff", "--name-only", "--no-renames", "HEAD^1", "HEAD")
        .split("\n")
        .filter(Boolean);
      console.log(paths.join("\n"));
    }
    const show = (rev, p) => {
      try {
        return git("show", `${rev}:${p}`);
      } catch {
        return null;
      }
    };
    const kind = diffKind({
      event,
      base: env.BASE_REF,
      paths,
      versionOnly: (p) => {
        const before = show("HEAD^1", p);
        const after = show("HEAD", p);
        return before !== null && after !== null && onlyVersionChanged(before, after);
      },
    });
    const l = lanes({ event, draft: env.DRAFT === "true", kind });
    out(`kind=${kind}`);
    out(`full=${l.full}`);
    out(`look=${l.look}`);
    out(`reason=${l.reason}`);
    return;
  }
  if (command === "gate") {
    const { state, description } = gateState({
      event: env.EVENT,
      draft: env.DRAFT === "true",
      needs: JSON.parse(env.NEEDS),
    });
    console.log(`${STATUS_CONTEXT}: ${state} (${description})`);
    await api(`${repo}/statuses/${env.HEAD_SHA}`, {
      method: "POST",
      body: JSON.stringify({
        state,
        description,
        context: STATUS_CONTEXT,
        target_url: env.RUN_URL,
      }),
    });
    // (The status is the gate; the job itself fails too when it's red, so the run shows it.)
    if (state === "failure") process.exitCode = 1;
    return;
  }
  if (command === "nightly") {
    const open = await api(`${repo}/issues?state=open&labels=${NIGHTLY_LABEL}&per_page=1`);
    const action = nightlyAction({
      needs: JSON.parse(env.NEEDS),
      openIssue: open[0]?.number ?? null,
      sha: env.HEAD_SHA,
      runUrl: env.RUN_URL,
    });
    console.log(JSON.stringify(action));
    if (action.kind === "create") {
      await api(`${repo}/labels`, {
        method: "POST",
        body: JSON.stringify({ name: NIGHTLY_LABEL, color: "d73a4a" }),
        allow: [422], // (already there)
      });
      await api(`${repo}/issues`, {
        method: "POST",
        body: JSON.stringify({ title: action.title, body: action.body, labels: [NIGHTLY_LABEL] }),
      });
    } else if (action.kind === "comment") {
      await api(`${repo}/issues/${action.issue}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: action.body }),
      });
    }
    return;
  }
  if (command === "prune-cache") {
    const runs = ".turbo/runs";
    const cache = ".turbo/cache";
    const keep = new Set();
    let summaries = [];
    try {
      summaries = readdirSync(runs).filter((x) => x.endsWith(".json"));
    } catch {
      // (No run summary: turbo stopped before writing one. Keep nothing, so the save step can't grow the cache.)
    }
    for (const f of summaries)
      for (const t of JSON.parse(readFileSync(join(runs, f), "utf8")).tasks ?? []) keep.add(t.hash);
    let files = [];
    try {
      files = readdirSync(cache);
    } catch {
      return;
    }
    const stale = staleCacheFiles(files, keep);
    for (const f of stale) rmSync(join(cache, f), { force: true });
    console.log(`turbo cache: kept ${files.length - stale.length} files, dropped ${stale.length}`);
    return;
  }
  throw new Error(`unknown command: ${command}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main(process.argv[2]);
