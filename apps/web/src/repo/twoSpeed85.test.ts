import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classify,
  diffKind,
  gateState,
  lanes,
  nightlyAction,
  onlyVersionChanged,
  STATUS_CONTEXT,
  staleCacheFiles,
} from "../../../../.github/scripts/two-speed.mjs";

/**
 * #85: two-speed CI (docs/specs/85-two-speed-ci.md). The rules (`.github/scripts/two-speed.mjs`) and the workflow
 * that uses them (`.github/workflows/ci.yml`), read as text: a job is the block under its `  <id>:` line.
 * (A repo-wide check: run by `test:repo`, never cached, so a workflow change can't replay an old pass.)
 */
const ROOT = join(__dirname, "..", "..", "..", "..");
const CI = readFileSync(join(ROOT, ".github", "workflows", "ci.yml"), "utf8");

/** The workflow's jobs: id → its text (the lines under `  <id>:` up to the next job). */
function jobs(yml: string): Record<string, string> {
  const body = yml.slice(yml.indexOf("\njobs:\n") + 7);
  const out: Record<string, string> = {};
  let id: string | null = null;
  for (const line of body.split("\n")) {
    const m = /^ {2}([a-z0-9-]+):\s*$/.exec(line);
    if (m) {
      id = m[1]!;
      out[id] = "";
    } else if (id && !/^ {2}#/.test(line)) out[id] += `${line}\n`;
  }
  return out;
}
const J = jobs(CI);
/** The workflow's top part (before `jobs:`). */
const TOP = CI.slice(0, CI.indexOf("\njobs:\n"));
const nameOf = (job: string) =>
  /^ {4}name: (.+)$/m
    .exec(J[job] ?? "")?.[1]
    ?.trim()
    .replace(/^"(.*)"$/, "$1");
const ifOf = (job: string) => /^ {4}if: (.+)$/m.exec(J[job] ?? "")?.[1]?.trim();
const needsOf = (job: string) => {
  const m = /^ {4}needs: \[?([^\]\n]+)\]?$/m.exec(J[job] ?? "");
  return m ? m[1]!.split(",").map((s) => s.trim()) : [];
};
/** Every `run:` step's command, with the lines of a multi-line one (`|`, `>-`): those indented past `run:`. */
function runSteps(yml: string): string[] {
  const lines = yml.split("\n");
  const out: string[] = [];
  lines.forEach((line, i) => {
    const m = /^( *(?:- )?)run: (.*)$/.exec(line);
    if (!m) return;
    const col = m[1]!.length;
    const body = [m[2]!];
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j]!;
      if (l.trim() !== "" && l.length - l.trimStart().length <= col) break;
      body.push(l);
    }
    out.push(body.join("\n"));
  });
  return out;
}
/** A job's own `permissions:` block (scope → access), or null if it has none. */
const permissionsOf = (job: string) => {
  const m = /^ {4}permissions:\n((?: {6}[a-z-]+: [a-z]+\n)+)/m.exec(J[job] ?? "");
  if (!m) return null;
  return Object.fromEntries(
    m[1]!
      .trim()
      .split("\n")
      .map((l) => l.trim().split(": ") as [string, string]),
  );
};

describe("#85 P9: what a PR's whole diff is", () => {
  const no = () => false;
  it("positive: Markdown anywhere and anything under docs/ is docs; the manifest and a version-only package.json are a version bump", () => {
    expect(classify(["docs/DEVLOG.md", "README.md", "apps/web/AGENTS.md"], no)).toBe("docs");
    expect(classify(["docs/progress/85-two-speed-ci/run.png"], no)).toBe("docs");
    expect(
      classify(
        ["CHANGELOG.md", ".release-please-manifest.json", "package.json"],
        (p) => p === "package.json",
      ),
    ).toBe("version");
  });

  it("negative: anything else is code: the workflows, the lockfile, a config, an e2e file, a source file", () => {
    for (const p of [
      ".github/workflows/ci.yml",
      ".github/scripts/two-speed.mjs",
      "pnpm-lock.yaml",
      "turbo.json",
      "apps/web/e2e/rooms.spec.ts",
      "apps/web/src/app/page.tsx",
      "apps/realtime/wrangler.jsonc",
      "release-please-config.json",
      // Only a path ending in .md, or starting with docs/, is docs (found by mutation testing):
      "apps/web/src/content/notes.mdx",
      "apps/web/src/notes.md.ts",
      "apps/web/docs/setup.ts",
      "apps/web/public/docs/index.html",
    ])
      expect(classify(["docs/DEVLOG.md", p], no), p).toBe("code");
  });

  it("attack: a package.json that changes more than its version (a script or a dependency hidden next to it) is code", () => {
    const before = JSON.stringify({ name: "magnolia", version: "1.5.0", scripts: { a: "x" } });
    expect(onlyVersionChanged(before, before.replace("1.5.0", "1.6.0"))).toBe(true);
    expect(onlyVersionChanged(before, before.replace("1.5.0", "1.6.0").replace('"x"', '"y"'))).toBe(
      false,
    );
    expect(
      onlyVersionChanged(
        before,
        JSON.stringify({
          name: "magnolia",
          version: "1.6.0",
          scripts: { a: "x" },
          dependencies: { evil: "1" },
        }),
      ),
    ).toBe(false);
    expect(onlyVersionChanged(before, "{ not json")).toBe(false);
    // (A version-only change isn't docs: the classifier is told so by the caller, never assumed.)
    expect(classify(["package.json"], no)).toBe("code");
  });

  it("attack: a code file renamed into docs/ counts its old path too (the workflow diffs with --no-renames)", () => {
    expect(classify(["apps/web/src/lib/room.ts", "docs/room.ts.md"], no)).toBe("code");
    expect(J.changes).toMatch(/two-speed\.mjs changes/);
    const script = readFileSync(join(ROOT, ".github", "scripts", "two-speed.mjs"), "utf8");
    expect(script).toMatch(/"--no-renames", "HEAD\^1", "HEAD"/);
  });

  it("boundary: an empty diff is code (nothing to judge by: run everything)", () => {
    expect(classify([], no)).toBe("code");
  });

  it("attack: only a PR into main may skip: a docs-only diff against another branch is code (a status is the commit's, so one earned against a side branch would carry over when the PR is retargeted to main)", () => {
    const docs = ["docs/DEVLOG.md"];
    expect(diffKind({ event: "pull_request", base: "main", paths: docs, versionOnly: no })).toBe(
      "docs",
    );
    for (const base of ["feat-a", "", "Main", "main2"])
      expect(diffKind({ event: "pull_request", base, paths: docs, versionOnly: no }), base).toBe(
        "code",
      );
    for (const event of ["push", "schedule"])
      expect(diffKind({ event, base: "main", paths: docs, versionOnly: no }), event).toBe("code");
    expect(J.changes).toMatch(/BASE_REF: \$\{\{ github\.base_ref \}\}/);
    const script = readFileSync(join(ROOT, ".github", "scripts", "two-speed.mjs"), "utf8");
    expect(script).toMatch(/diffKind\(\{\s*event,\s*base: env\.BASE_REF/);
  });
});

describe("#85 P7, P9: which lanes run", () => {
  it("a push to main and the nightly run always run everything, whatever changed", () => {
    for (const event of ["push", "schedule"])
      for (const kind of ["docs", "version", "code"])
        expect(lanes({ event, draft: false, kind }).full).toBe(true);
  });

  it("a draft runs only the fast lane; ready runs the full matrix; ready with docs or the version only skips it", () => {
    expect(lanes({ event: "pull_request", draft: true, kind: "code" }).full).toBe(false);
    expect(lanes({ event: "pull_request", draft: false, kind: "code" }).full).toBe(true);
    expect(lanes({ event: "pull_request", draft: false, kind: "docs" }).full).toBe(false);
    expect(lanes({ event: "pull_request", draft: false, kind: "version" }).full).toBe(false);
  });

  it("the look runs unless the diff is docs only", () => {
    expect(lanes({ event: "pull_request", draft: false, kind: "docs" }).look).toBe(false);
    expect(lanes({ event: "pull_request", draft: true, kind: "docs" }).look).toBe(false);
    expect(lanes({ event: "pull_request", draft: false, kind: "version" }).look).toBe(true);
    expect(lanes({ event: "pull_request", draft: true, kind: "code" }).look).toBe(true);
  });
});

describe("#85 P8: the gate's status", () => {
  const ok = { result: "success" };
  const full = (overrides: Record<string, { result: string }> = {}) => ({
    changes: { result: "success", outputs: { full: "true", kind: "code" } },
    "checks-a": ok,
    "checks-b": ok,
    e2e: ok,
    "e2e-media": ok,
    ...overrides,
  });
  const skippedMatrix = (kind: string) => ({
    changes: { result: "success", outputs: { full: "false", kind } },
    "checks-a": ok,
    "checks-b": ok,
    e2e: { result: "skipped" },
    "e2e-media": { result: "skipped" },
  });
  const pr = { event: "pull_request", draft: false };

  it("positive: success only when every check and the whole matrix passed", () => {
    expect(gateState({ ...pr, needs: full() }).state).toBe("success");
    expect(gateState({ event: "push", draft: false, needs: full() }).state).toBe("success");
  });

  it("a draft is pending, whatever ran (so marking it ready can't make it mergeable before the matrix runs)", () => {
    for (const needs of [full(), skippedMatrix("code"), {}])
      expect(gateState({ event: "pull_request", draft: true, needs })).toEqual({
        state: "pending",
        description: "Draft: the full browser tests run when it's marked ready for review",
      });
    // Only a pull request can be a draft: anywhere else the flag is ignored (a failed push to main stays a failure).
    expect(
      gateState({ event: "push", draft: true, needs: full({ e2e: { result: "failure" } }) }).state,
    ).toBe("failure");
  });

  it("negative: a failed, cancelled or skipped browser or camera shard is a failure when the matrix should have run", () => {
    for (const job of ["e2e", "e2e-media"])
      for (const result of ["failure", "cancelled", "skipped"])
        expect(
          gateState({ ...pr, needs: full({ [job]: { result } }) }).state,
          `${job} ${result}`,
        ).toBe("failure");
  });

  it("negative: a failed fast-lane check is a failure too; so is a `changes` job that didn't succeed", () => {
    for (const job of ["checks-a", "checks-b"])
      for (const result of ["failure", "cancelled", "skipped"])
        expect(
          gateState({ ...pr, needs: full({ [job]: { result } }) }).state,
          `${job} ${result}`,
        ).toBe("failure");
    expect(gateState({ ...pr, needs: full({ changes: { result: "failure" } }) }).state).toBe(
      "failure",
    );
    expect(gateState({ ...pr, needs: {} }).state).toBe("failure");
  });

  it("docs or version only, ready: success with the matrix skipped, said so", () => {
    expect(gateState({ ...pr, needs: skippedMatrix("docs") })).toEqual({
      state: "success",
      description: "Docs only: nothing the browser tests run changed",
    });
    expect(gateState({ ...pr, needs: skippedMatrix("version") }).state).toBe("success");
  });

  it("attack: a skipped matrix without a docs or version reason, or anywhere but a PR, fails closed", () => {
    expect(gateState({ ...pr, needs: skippedMatrix("code") }).state).toBe("failure");
    expect(gateState({ ...pr, needs: skippedMatrix("") }).state).toBe("failure");
    expect(gateState({ event: "push", draft: false, needs: skippedMatrix("docs") }).state).toBe(
      "failure",
    );
    // (Docs only, but a shard that ran anyway and failed: still a failure.)
    expect(
      gateState({ ...pr, needs: { ...skippedMatrix("docs"), e2e: { result: "failure" } } }).state,
    ).toBe("failure");
  });

  it("the status's name is exactly the one the ruleset requires, and no job is named like it (a passing job of that name would satisfy the rule)", () => {
    expect(STATUS_CONTEXT).toBe("Full browser tests");
    for (const job of Object.keys(J)) expect(nameOf(job), job).not.toMatch(/^Full browser tests/);
  });
});

describe("#85 P10: the nightly report", () => {
  const sha = "0123456789abcdef";
  const runUrl = "https://github.com/KazSusilo/Magnolia/actions/runs/1";
  const green = { changes: { result: "success" }, e2e: { result: "success" } };
  const red = { changes: { result: "success" }, e2e: { result: "failure" } };

  it("red with no open issue: a new one, naming the failed jobs and the run", () => {
    const a = nightlyAction({ needs: red, openIssue: null, sha, runUrl });
    expect(a).toMatchObject({ kind: "create", title: "Nightly CI is red on 0123456" });
    expect(a.body).toContain("e2e (failure)");
    expect(a.body).toContain(runUrl);
    expect(a.body).not.toContain("changes");
  });

  it("red again: a comment on the open one (one issue, not one a night)", () => {
    expect(nightlyAction({ needs: red, openIssue: 7, sha, runUrl })).toMatchObject({
      kind: "comment",
      issue: 7,
    });
  });

  it("green: a comment on the open one, left open; nothing if none is open", () => {
    expect(nightlyAction({ needs: green, openIssue: 7, sha, runUrl })).toEqual({
      kind: "comment",
      issue: 7,
      body: `Green again on \`0123456\`: ${runUrl}`,
    });
    expect(nightlyAction({ needs: green, openIssue: null, sha, runUrl })).toEqual({ kind: "none" });
  });

  it("a cancelled or skipped job is red too", () => {
    for (const result of ["cancelled", "skipped"])
      expect(nightlyAction({ needs: { e2e: { result } }, openIssue: null, sha, runUrl }).kind).toBe(
        "create",
      );
  });
});

describe("#85 P1: the turbo cache keeps only this run's entries", () => {
  it("entries whose hash this run used are kept (all three of its files: the archive, -meta and -manifest), the rest dropped", () => {
    const files = [
      "aaa.tar.zst",
      "aaa-meta.json",
      "aaa-manifest.json",
      "bbb.tar.zst",
      "bbb-meta.json",
      "bbb-manifest.json",
      "ccc.tar.zst",
    ];
    expect(staleCacheFiles(files, new Set(["aaa", "ccc"]))).toEqual([
      "bbb.tar.zst",
      "bbb-meta.json",
      "bbb-manifest.json",
    ]);
    expect(staleCacheFiles(files, new Set())).toEqual(files);
  });
});

describe("#85 the workflow (ci.yml)", () => {
  it("P7: triggers: every PR push, ready for review, main, and nightly; no path filters (a filtered-out run leaves required checks waiting)", () => {
    expect(TOP).toMatch(
      /pull_request:\n {4}types: \[opened, synchronize, reopened, ready_for_review\]\n/,
    );
    expect(TOP).toMatch(/push:\n {4}branches: \[main\]\n/);
    expect(TOP).toMatch(/schedule:\n {4}- cron: "\d+ \d+ \* \* \*"/);
    expect(TOP).not.toMatch(/paths(-ignore)?:/);
    expect(TOP).not.toMatch(/pull_request_target|workflow_dispatch/);
  });

  it("P7: a nightly run never cancels a push to main's (or the other way round)", () => {
    expect(TOP).toMatch(/group: ci-\$\{\{ github\.event_name \}\}-\$\{\{ github\.ref \}\}/);
  });

  it("P4, P6: the fast lane is two checks jobs, named as the ruleset requires", () => {
    expect(nameOf("checks-a")).toBe("Checks: format, lint, typecheck, heavy tests, the look");
    expect(nameOf("checks-b")).toBe("Checks: unit and integration tests (with coverage)");
    for (const job of ["checks-a", "checks-b"]) expect(ifOf(job), job).toBeUndefined();
    expect(J["checks-a"]).toMatch(/pnpm format:check/);
    expect(J["checks-a"]).toMatch(/turbo run lint typecheck test:heavy test:repo/);
    expect(J["checks-a"]).toMatch(/--project=look/);
    expect(J["checks-b"]).toMatch(/turbo run test:coverage/);
    expect(J["checks-b"]).toMatch(/coverage:summary/);
  });

  it("P7, P13: the browser and camera shards run only when `changes` says the full matrix is needed (6 and 2 machines, each named with its count)", () => {
    for (const job of ["e2e", "e2e-media"]) {
      expect(needsOf(job), job).toEqual(["changes"]);
      expect(ifOf(job), job).toBe("needs.changes.outputs.full == 'true'");
    }
    expect(J.e2e).toMatch(/shard: \[1, 2, 3, 4, 5, 6\]\n/);
    expect(J["e2e-media"]).toMatch(/shard: \[1, 2\]\n/);
    expect(nameOf("e2e")).toMatch(/\$\{\{ matrix\.shard \}\}\/6$/);
    expect(nameOf("e2e-media")).toMatch(/\$\{\{ matrix\.shard \}\}\/2$/);
  });

  it("P8: the gate runs after everything, always, and only it can set the status", () => {
    expect(needsOf("gate")).toEqual(["changes", "checks-a", "checks-b", "e2e", "e2e-media"]);
    expect(ifOf("gate")).toBe("always()");
    expect(J.gate).toMatch(/two-speed\.mjs gate/);
    expect(J.gate).toMatch(/NEEDS: \$\{\{ toJSON\(needs\) \}\}/);
    expect(J.gate).toMatch(
      /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/,
    );
    expect(J.gate).toMatch(/DRAFT: \$\{\{ github\.event\.pull_request\.draft \}\}/);
  });

  it("P9: `changes` diffs the tested merge commit against its first parent (fetch depth 2)", () => {
    expect(J.changes).toMatch(/fetch-depth: 2/);
    expect(J.changes).toMatch(/two-speed\.mjs changes/);
    expect(J["checks-a"]).toMatch(
      /if: \$\{\{ !cancelled\(\) && needs\.changes\.outputs\.look == 'true' \}\}/,
    );
  });

  it("P10: the nightly report runs only on the schedule, after everything", () => {
    expect(ifOf("nightly")).toBe("always() && github.event_name == 'schedule'");
    expect(needsOf("nightly")).toEqual(["changes", "checks-a", "checks-b", "e2e", "e2e-media"]);
    expect(J.nightly).toMatch(/two-speed\.mjs nightly/);
  });

  it("P1: each checks job restores and saves its own turbo cache; main and the nightly never trust it", () => {
    expect(TOP).toMatch(/TURBO_FORCE: \$\{\{ github\.event_name != 'pull_request' \}\}/);
    for (const [job, key] of [
      ["checks-a", "turbo-a-"],
      ["checks-b", "turbo-b-"],
    ] as const) {
      expect(J[job], job).toMatch(/uses: actions\/cache\/restore@v\d/);
      expect(J[job], job).toMatch(/uses: actions\/cache\/save@v\d/);
      expect(J[job], job).toContain(`restore-keys: ${key}`);
      expect(J[job], job).toMatch(/two-speed\.mjs prune-cache/);
      expect(J[job], job).toMatch(/--summarize/);
      // (Restored only on a PR: main and the nightly run everything anyway.)
      expect(J[job], job).toMatch(
        /if: github\.event_name == 'pull_request'\n\s+uses: actions\/cache\/restore/,
      );
    }
  });

  it("P3: at most 4 test workers at once on a 4-CPU machine (turbo's concurrency × vitest's workers)", () => {
    const b = J["checks-b"]!;
    const conc = Number(/--concurrency=(\d+)/.exec(b)?.[1]);
    const workers = Number(/MAGNOLIA_VITEST_WORKERS: (\d+)/.exec(b)?.[1]);
    expect(conc * workers).toBeLessThanOrEqual(4);
    expect(conc * workers).toBeGreaterThanOrEqual(3);
    // The cap reaches vitest: turbo passes the variable through (its strict mode drops unlisted ones), and every
    // package's config reads it.
    const turbo = JSON.parse(readFileSync(join(ROOT, "turbo.json"), "utf8"));
    expect(turbo.globalPassThroughEnv).toContain("MAGNOLIA_VITEST_WORKERS");
    for (const pkg of ["apps/web", "apps/realtime", "packages/shared"])
      expect(readFileSync(join(ROOT, pkg, "vitest.config.ts"), "utf8"), pkg).toMatch(
        /maxWorkers: Number\(process\.env\.MAGNOLIA_VITEST_WORKERS\)/,
      );
  });

  it("P9: every step of the look is skipped on a docs-only diff (and still runs when a step above failed)", () => {
    const look = J["checks-a"]!.slice(J["checks-a"]!.indexOf("# The look (#30 P21)"));
    const steps = look.split(/\n {6}- /).slice(1);
    expect(steps.length).toBe(6);
    for (const step of steps)
      expect(step, step.split("\n")[0]).toMatch(
        /if: \$\{\{ !cancelled\(\) && needs\.changes\.outputs\.look == 'true'( && [^}]+)? \}\}/,
      );
  });

  it("P12: least privilege: contents read by default; statuses only for the gate, issues only for the nightly report; no secrets; no token left behind", () => {
    // Exactly one line at the top (a second, say `statuses: write`, would reach every job), and no job may set
    // its permissions inline (`permissions: write-all`) where the block reader below wouldn't see it.
    expect(TOP).toMatch(/^permissions:\n {2}contents: read\n(?! )/m);
    expect(TOP.match(/^permissions:/gm)).toHaveLength(1);
    expect(CI).not.toMatch(/permissions: *[^\s#]/);
    for (const job of Object.keys(J)) {
      const p = permissionsOf(job);
      if (job === "gate") expect(p).toEqual({ contents: "read", statuses: "write" });
      else if (job === "nightly") expect(p).toEqual({ contents: "read", issues: "write" });
      else expect(p, job).toBeNull();
    }
    expect(CI).not.toMatch(/secrets\./);
    const checkouts = CI.match(/uses: actions\/checkout@/g) ?? [];
    const kept = CI.match(/persist-credentials: false/g) ?? [];
    expect(checkouts.length).toBeGreaterThan(0);
    expect(kept.length).toBe(checkouts.length);
  });

  it("P10, P12: values reach the scripts by environment, never pasted into a command (only the matrix's own number is)", () => {
    const runs = runSteps(CI);
    expect(runs.length).toBeGreaterThan(10);
    expect(runs.some((r) => r.includes("--test-list=shard.txt"))).toBe(true);
    for (const run of runs)
      for (const x of run.match(/\$\{\{[^}]*\}\}/g) ?? [])
        expect(x, run.split("\n")[0]).toMatch(/^\$\{\{ matrix\.[a-z]+ \}\}$/);
  });

  it("the run-step reader itself: a pasted value inside a multi-line command is found", () => {
    const yml =
      "      - run: >-\n          echo hi\n          ${{ github.event.pull_request.title }}\n      - name: x\n";
    const runs = runSteps(yml);
    expect(runs[0]).toContain("github.event.pull_request.title");
  });
});
