# 85: Two-speed CI and a faster checks job

**Status:** Draft · **PR:** #85 (built on #84's branch; rebased onto `main` once #84 merges) · **PR title:**
`ci: two-speed CI and a faster checks job` (a `ci:` change: no release) · **Tag:** `progress/85-two-speed-ci`

## Goal

Today every push to a PR runs everything: 10 machines for about 400 s, about 11 times per feature PR, and the
checks job (not the browser tests) is now the slowest part. This PR makes a push cheap and quick (a fast lane of
about 2 machines and about 3 minutes) and keeps the full browser and camera matrix, on clean machines, as a
**required** step before anything merges: it runs when the PR is marked ready, on every push after that, on `main`
and every night. It also makes the checks job itself faster, so the full run fits **under 300 s on at most 10
machines**. Still $0.

Words used below:

- **Fast lane:** the checks every push gets: format, lint, typecheck, the unit and integration tests with coverage,
  the heavy number-crunching tests (without coverage) and the look (screenshot comparisons).
- **Full matrix:** the browser tests in Chrome, Firefox, Safari and iPhone (5 machines) and the camera and sound
  lane in Chrome and Firefox (3 machines).
- **Draft:** a PR marked "draft" on GitHub. GitHub never merges a draft. **Ready** is the "Ready for review" button.
- **Required check:** a check the "Protect main" ruleset insists is green before merging, matched by its name.
- **Skipped job:** a job whose `if:` was false. GitHub reports a skipped job as **passing**, even when it's a required
  check ([GitHub's docs](https://docs.github.com/en/actions/using-jobs/using-conditions-to-control-job-execution)).
- **Commit status:** a small coloured mark (pending, success, failure) a workflow can put on a commit, with a name.
  The ruleset can require one by name, the same way as a job.
- **The gate:** a small job, at the end of every run, that sets one commit status saying whether the full matrix ran
  and passed on this commit.
- **Turbo cache:** turbo (our task runner) remembers a task's result by a fingerprint of everything it reads; when
  nothing changed it replays the result instead of running it. On CI the remembered results are kept between runs in
  GitHub's free Actions cache.

## What we measured (before)

From run 51984512817 (#84's tip, green) and the 400 CI runs since 2026-12-02 (the deep dive, kept privately):

| Measure                                                 | Before                                                                                                                                                                                                |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A run, first job start to last end                      | **425 s** (the run before: 400 s), set by the checks job both times                                                                                                                                   |
| The checks job                                          | 425 s: `pnpm test:coverage` 273 s, the look 45 s, format, lint and typecheck ~51 s                                                                                                                    |
| Why the unit tests take 273 s                           | 4 vitest processes at once (shared, realtime, web, the piles), ~3 workers each, on a 4-CPU machine                                                                                                    |
| Their real work                                         | 277 laptop CPU-seconds: web 125, the piles 59, realtime 58, shared 34; CI is ~3.75× slower per core                                                                                                   |
| Browser shards (6) / camera shards (3)                  | 218–302 s / ~215 s each; ~70 s of each is fixed cost (container, install, servers)                                                                                                                    |
| Machine time per run                                    | ~2,600 machine-seconds over 10 jobs (plus 2 CodeQL)                                                                                                                                                   |
| Runs per feature PR                                     | ~11 (283 feature-branch runs of 400); #84 alone had 33                                                                                                                                                |
| Turbo cache on CI                                       | none: every task is a "cache miss" every run                                                                                                                                                          |
| Release-please and docs-only runs                       | 42 of 400 runs are release-please branches; 22% of feature commits touch only docs or CI                                                                                                              |
| Heavy test files on the laptop, without → with coverage | `stackedSet` 1.3 → 16.3 s, `stackedMaker` 0.3 → 4.3, `doodleArea82` 1.9 → 5.4, `pixels82` 2.5 → 6.7, `sync82rate` 1.1 → 5.9 (web and shared use V8 coverage; realtime's Istanbul costs nothing extra) |
| Red runs, by browser                                    | of 31 browser-red runs: 18 only in Firefox, Safari or iPhone, 10 only in Chrome, 3 in both                                                                                                            |

## Sketches

Before (every push, ready or not):

```
push ─┬─ checks (format, lint, typecheck, 4 vitest at once, the look) ............ 425 s
      ├─ browser 1/6 … 6/6 .................................................... 218–302 s
      └─ camera 1/3 … 3/3 ..................................................... ~215 s
      10 machines, ~2,600 machine-s, all required by name
```

After:

```
push to a draft:
  changes (which files, draft?) ~10 s ─┐
  checks A: format, lint, typecheck,   │
            heavy tests, the look      ├─ gate ─► status "Full browser tests": PENDING (draft)
  checks B: unit & integration tests   │          (not mergeable, even the instant it's marked ready)
            with coverage ─────────────┘
  2 machines (+ 2 tiny jobs), ~2–3 min, ~300–450 machine-s

marked ready, every push while ready, main, nightly:
  changes ─┬─ checks A, checks B
           ├─ browser 1/5 … 5/5
           └─ camera 1/3 … 3/3 ────────────► gate ─► status: SUCCESS only if all of these passed
  10 machines (+ 2 tiny jobs), target < 300 s

ready, but the PR changes only docs or the version:
  changes ─┬─ checks A, checks B (mostly replayed from the cache)
           └─ browser and camera: skipped ───► gate ─► status: SUCCESS "docs or version only"
```

## Promises

### A: the checks job

- **P1. The turbo cache on CI, from GitHub's free Actions cache.** Each checks job restores `.turbo/cache` before
  its tasks and saves it after, keyed by the job and the commit, falling back to the latest entry for that job.
  - Positive: a push that changes only `apps/web` replays shared's and realtime's tests, lint and typecheck from the
    cache (turbo says "cache hit, replaying"), and their coverage reports still appear in the summary.
  - **Every input counted (the stale-pass attack):** a cached pass is only as honest as its fingerprint. Files a
    package's tests read from **outside** the package are listed as that task's inputs: today the web tests read the
    root `package.json` (the version on the home page) and `.github/workflows/ci.yml` (the shard checks); realtime's
    read `apps/web/wrangler.jsonc`, `apps/web/.env.example` and `apps/web/playwright.config.ts`; the root configs
    (`tsconfig*.json`, `eslint.config.*`, `.nvmrc`, `.prettierrc*`, `pnpm-lock.yaml`) count for every task. A unit
    test **fails** if a test file reads a path outside its package that isn't listed (so a new one can't slip in).
  - **Main and nightly never trust it:** on `main` and the nightly run every task runs from scratch (`--force`), so a
    fingerprint that missed something is caught there within a day at worst, and those runs save the fresh results.
  - **Bounded:** the saved cache holds only the entries this run used (hits and new ones), so it never grows run
    after run; GitHub's limit is 10 GB a repo, entries unused for 7 days are dropped by GitHub.
  - **Cache poisoning:** GitHub lets a PR's run read caches from its own PR and from `main`, never another PR's, and
    `main` reads only `main`'s. So nothing a PR (or a fork's PR) saves can reach `main` or another PR. `main` doesn't
    read the turbo cache at all (`--force`).
- **P2. The heavy number-crunching tests run without coverage, in their own task.** A new `test:heavy` task (it
  replaces `test:piles`) runs, without coverage: in shared `stackedSet.test.ts`, `stackedMaker.test.ts`,
  `stackedMaker.{easy,normal,hard}.test.ts` (the piles, already uncovered) and `doodleArea82.test.ts`; in web
  `pixels82.test.ts` and `sync82rate.test.ts`. `test:coverage` leaves exactly those out. Realtime's
  `stackedRandom74` stays covered (Istanbul costs it nothing).
  - Positive: every test file runs on CI **exactly once**, in the covered run or the heavy one (a unit test checks it
    by the globs, so a heavy file can't end up running nowhere, or twice).
  - **Coverage kept honest:** the thresholds in each `vitest.config.ts` **don't change**. The PR lists, for each module
    those files test (`stackedSet.ts`, `stackedMaker.ts`, `doodleArea.ts`, the pixel tools, the stroke rate), its line
    and branch coverage before and after. If one drops by more than 5 points, it gets a small fast test in the covered
    run (or its heavy file stays covered); the thresholds are never lowered to fit.
  - `pnpm check` on the laptop still runs everything, the heavy tests included (one command).
- **P3. No more 12 test workers fighting over 4 CPUs.** On CI, the test processes running at once use **at most 4
  workers between them** on a 4-CPU machine (turbo's `--concurrency` and/or vitest's `--maxWorkers`, set on CI only;
  the laptop is unchanged). Which mix (one package at a time with 4 workers, or side by side with the workers split)
  is decided by measuring both on CI, and written in the Changes.
- **P4. The checks over 2 machines,** balanced by measured time (est. ~195 s each, uncached):
  - **A, "Checks: format, lint, typecheck, heavy tests, the look":** format, lint, typecheck, `test:heavy`, the look.
  - **B, "Checks: unit and integration tests (with coverage)":** `test:coverage` for shared, realtime and web, the
    coverage summary and its upload.
  - The machine comes from the browser lane: **5 browser shards** (was 6), re-balanced by `e2e/shards.ts` from fresh
    times. The camera lane stays 3. So a full run is **2 + 5 + 3 = 10 machines**, plus the two tiny jobs (`changes`
    and the gate, each est. under 15 s, no install). Said plainly: 12 jobs, 10 that do the work.
- **P5. A full run under 300 s:** median ≤ 300 s, first job start to last job end, over the three final green full
  runs, with **zero retries** (Playwright's flaky count 0 in every job). Measured both ways and both written in the
  PR: a ready push (checks mostly replayed) and a `main`-style run (`--force`, nothing replayed).
  - Honest estimate: the checks drop to ~195 s, so the browser shards set the time: 5 shards at ~2,014 test-seconds
    over 2 workers is ~200 s of tests + ~70 s fixed + the shards' ±18% noise + ~10 s waiting for `changes` ≈
    **280–320 s (est.)**. If the measured median is over 300 s, the next steps, in order, each measured before the
    next: re-balance (6 browser + 2 camera shards, still 10 machines); then **ask the owner** (11 machines, or the test
    cuts listed in "Not in scope"). Never longer timeouts, never retries.

### B: two speeds

- **P6. Every push to a PR runs the fast lane (required):** checks A and B, on **2 machines** (+ `changes` and the
  gate). Targets, median of 3 runs each: **≤ 240 s** with nothing cached, **≤ 150 s** on a push that changes only
  `apps/web` (realtime and shared replayed), **≤ 90 s and 0 browser machines** on a docs-only push. Machine time per
  ordinary push **≤ 500 machine-s** (before: ~2,600).
- **P7. The full matrix runs**, required before merge, on:
  - a PR opened as ready (not a draft), a draft **marked ready for review**, and **every later push while it's
    ready** (`pull_request` types `opened`, `synchronize`, `reopened`, `ready_for_review`);
  - every push to `main` (always, whatever changed: the safety net under every skip);
  - **every night** (P10).
  - On a draft, the browser and camera jobs are skipped by their job-level `if:` (never by `on.paths`, which would
    leave required checks waiting forever).
- **P8. Merging is impossible unless the full matrix ran and passed on the PR's head commit.** Because a skipped job
  counts as passing, the browser and camera jobs are **no longer required by name**. Instead, the gate job runs at the
  end of every run (`if: always()`, so it runs even when a job before it failed or was cancelled) and sets one
  commit status, **"Full browser tests"**, on the PR's head commit:
  - **success** only when: `changes` succeeded, and either every browser and camera job's result is `success`, or
    `changes` said the PR's whole diff is docs or version only (P9), in which case they're `skipped` on purpose;
  - **pending** ("Draft: the full browser tests run when it's marked ready for review") on a draft;
  - **failure** for anything else: a job failed, was cancelled, or was skipped when it should have run.
  - The ruleset requires that status (from GitHub Actions only), checks A and B, and CodeQL. A missing status blocks
    the merge too, so if the gate never runs (a cancelled run, a fork whose token can't write statuses) the PR stays
    unmergeable: it **fails closed**.
  - **Why a pending status, not a skipped or failing job:** a skipped gate would count as passing, so the moment a
    draft is marked ready it would be mergeable (and auto-merge would fire) before the new run even started. A failing
    gate would close that gap too, but paints a red X and sends the owner a "CI failed" email on every draft push
    (~11 a PR). Pending blocks the merge, isn't red, and sends nothing. (Owner decision below.)
  - The rules live in a small checked-in script (`.github/scripts/two-speed.mjs`), so they're unit-tested, not only
    read from YAML.
  - Attack / boundary cases:
    - **Marked ready and merged at once:** the draft's run left "pending" on this commit; the ready run's gate is the
      only thing that can turn it green. Mergeable only after the matrix finishes green.
    - **"Re-run" of a draft's jobs:** a re-run uses the original event, still a draft, so it sets pending again.
    - **A cancelled run** (a newer push cancels it, `concurrency`): the gate says failure, or never runs (status
      stays as it was on that commit, never success unless the matrix had passed on it); the newer commit starts with
      no status at all: blocked.
    - **One shard failing, or being skipped while the PR is ready and not docs-only:** failure.
    - **A new push:** a new head commit has no status; the old commit's green doesn't count for it (GitHub matches
      required checks on the head commit).
    - **Another workflow or job setting the same status name:** only workflows in this repo can, and only with
      `statuses: write`, which **only the gate job** has (a test checks every other job's permissions). Fork PRs get a
      read-only token. The ruleset pins the status to GitHub Actions as its source.
    - **A PR that edits `ci.yml` itself to fake the gate:** a PR's run uses the PR's own workflow file, so this is
      possible today for every check, as it was before. What stops it: the owner reviews and merges every PR,
      CodeQL's workflow scan runs on any `.github/` change, and `main` runs the full matrix after the merge. Said in
      SECURITY.md as a standing risk.
  - **Proven with a test PR** (opened from a branch off this one, against `main`, closed unmerged afterwards):
    1. opened as a draft, with a code change: only the fast lane runs; "Full browser tests" is **pending**; the PR's
       required checks are **not** satisfied (`gh pr view --json statusCheckRollup`);
    2. marked ready, and checked **immediately**: `mergeStateStatus` is `BLOCKED`, not `CLEAN`; after the full
       matrix passes, `CLEAN`;
    3. a planted failing browser test pushed while ready: status **failure**, `BLOCKED`;
    4. a docs-only change on its own test PR (ready): browser and camera skipped, status **success** "docs or version
       only", `CLEAN`.
       The ruleset must require the new names for this (the main session switches it; see "Ruleset" below).
- **P9. Docs-only and version-bump PRs skip the full matrix,** safely:
  - **Judged on the PR's whole diff, not the last push:** the `changes` job diffs the commit GitHub tests (the PR
    merged into the current `main`) against its first parent, i.e. everything the PR would change on `main` today.
    So a code push, then a docs-only push, still runs the matrix.
  - **An allowlist, not a denylist.** Skipped only if every changed path is one of: a `*.md` file anywhere; anything
    under `docs/`; `.release-please-manifest.json`; a `package.json` whose **only** change is its `"version"` (compared
    as parsed JSON, so a dependency or script change hidden next to it runs everything). Anything else, including
    `.github/**`, the lockfile, configs and e2e files, runs the full matrix.
  - **Renames and deletions count both ways** (`--no-renames`): moving a code file into `docs/` lists the deleted code
    path too, so it runs everything.
  - **Nothing that runs reads a `.md` file or `docs/`:** a unit test fails if any source, test or config file has a
    quoted path ending in `.md` or starting with `docs/` (comments that cite a spec are fine: they aren't quoted
    paths). That's what makes "docs can't break a browser test" true, and keeps it true.
  - The fast lane still runs on these PRs (format checks the Markdown; the unit tests that read the root
    `package.json` run again because it's in their inputs: the home page's version test).
  - **The branch name and the author are never trusted;** only the files. A release-please PR skips because of what
    it changes (CHANGELOG, the manifest, the version), not because of its name.
  - `main` always runs everything, so even a wrong skip is caught after merge.
- **P10. Nightly, free, and loud when red.** A `schedule` (once a day, at an off-the-hour minute) runs the full run
  on `main` with nothing replayed (`--force`). If any job is red, a last job opens an issue labelled `nightly-red`
  ("Nightly CI is red on <short sha>", the failed jobs, a link to the run), or comments on the open one if there
  already is one (one issue, not one a night). When a later nightly is green it comments "Green again on <sha>" and
  leaves the issue for the owner to close (a flake is a bug to look at).
  - Uses only `GITHUB_TOKEN`, with `issues: write` on that one job only; the issue text uses only GitHub's own values
    (run ID, commit, job names), passed through environment variables, never pasted into the script.
  - Boundary: GitHub turns off a schedule in a public repo after 60 days with no activity; TESTING.md says so.
  - Not on PRs; not on a push to `main` (the owner already gets GitHub's failure email for their own merge).
- **P11. The decision this costs, said plainly (owner to confirm):** a failure only in Firefox, Safari or iPhone (18
  of the last 31 browser-red runs), or only in the camera lane, now shows up **when the PR is marked ready**, not on
  the push that caused it. It's still caught before merge. Developers still run `pnpm test:e2e` (Chrome and Firefox)
  and `pnpm check` before pushing, as TESTING.md says. **Flake detection gets weaker:** a test failing 2% of the time
  shows up in ~20% of PRs today (11 runs each) and in ~3% with this (1.5 full runs), plus one sample every night.

### C: everything else

- **P12. Least privilege.** The workflow's default stays `contents: read`; only the gate has `statuses: write`, only
  the nightly report has `issues: write`; checkout keeps `persist-credentials: false`; no `pull_request_target`; no
  secrets. A unit test reads the workflow and fails on any other permission.
- **P13. Nothing lost from the full run.** The same tests, the same browsers, the same retries (0) and
  `failOnFlakyTests` as #84; every test still exactly once per browser (`shards84.test.ts` at 5 shards).

## Not in scope (later owner decisions, from the deep dive)

- Chrome-only for the server-decided cross-browser tests (~366 test-seconds, 18% of the browser lanes).
- Shortening the Stacked smoke test (a test-only round count; ~200–240 test-seconds).
- Setting up rooms through the server's API instead of the pop-ups (~400–470 test-seconds; bends "real flows").
- The fast clock for `style.spec`'s automatic shoot (~100–150 s off Chrome's camera lane).
- Caching the Next build (#84 measured: 3–4 s); a merge queue (not on a personal account's repo); a manual "run the
  full matrix now" button (`workflow_dispatch`).
- Contributions from forks: their token can't set the status, so they can't merge until the owner pushes the branch
  to this repo (fail closed). None today.

## Decisions

| Question                                   | Answer (and who decided)                                                                                                                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| When does the full matrix run?             | **Marked ready (or opened ready), every push while ready, `main`, nightly.** Required before merge. (the main session, from the deep dive; owner to confirm)                                                               |
| Firefox/Safari-only failures found later   | **At "ready", not on every push** (P11). Developers still run Chrome and Firefox locally. (assumed by the main session; **owner to confirm**)                                                                              |
| How a draft shows the missing matrix       | Recommended: **a pending status** (not red, no emails, blocks merging). Alternative: a failing gate job (simpler, no `statuses: write`, but a red X and an email on every draft push). (**owner to decide**)               |
| What's required by name                    | Recommended: **checks A, checks B, "Full browser tests", CodeQL's JavaScript analysis.** The shards aren't required one by one any more, so changing their number never needs a ruleset edit again. (**owner to confirm**) |
| Nightly red                                | Recommended: **one `nightly-red` issue, commented on each red night, left open for the owner when green again.** (**owner to confirm**)                                                                                    |
| Nightly: once, or each test several times? | Recommended: **once**, the same as the required run, so its result means the same; add `--repeat-each` later if flakes get through. (**owner to confirm**)                                                                 |
| A "ready" label (the deep dive's idea)     | **Not used:** the ready-for-review button already exists and drafts can't merge; a label is one more thing to forget. (the main session's brief)                                                                           |

## Cost and abuse (the 5 questions)

- **Cost:** $0. GitHub's standard machines are free for public repos, the Actions cache (10 GB) and issues are free,
  and nothing asks for a card. Machine time per ordinary push drops from ~2,600 to ≤ 500 machine-seconds; fewer jobs
  at once also keep us further from the free plan's 20-jobs-at-once cap (3 of 4 recent runs queued 6–12 minutes).
  The nightly adds ~2,600 machine-seconds a day, free. **Abuse:** pushing many times now costs less; a stranger's fork
  PR needs the owner's approval to run at all (GitHub's setting for first-time contributors), as before.
- **Finding things:** nothing new is reachable. The nightly issue says only what's already public (the run, the
  commit, the job names). No secrets in any job.
- **Bothering the partner:** none (no product change). The nearest thing, bothering the owner: one nightly issue, not
  one a night; no failure email per draft push (the pending status).
- **Growth:** more tests make the full run longer, not the fast lane's machine count; the shards are balanced by
  time, and the cache is bounded to one run's entries.
- **Many at once:** a push while the full matrix is running cancels the old run (`concurrency`); its gate can't turn
  the new commit green. Ready and a push at the same instant: two runs, the older cancelled, the newer decides. Two
  PRs share nothing in the cache (scoped per PR).

## Ruleset ("Protect main"): the change, made by the main session

Today: the checks job, CodeQL's JavaScript analysis, and the 9 shards by name. After (exact names fixed when the
workflow is built, and repeated in the PR description):

- `Checks: format, lint, typecheck, heavy tests, the look`
- `Checks: unit and integration tests (with coverage)`
- `Full browser tests` (a commit status, from GitHub Actions)
- `Analyze (javascript-typescript)`

**When:** the old names stop existing once this merges, and the new ones don't exist before it. So the switch happens
right before #85 is marked ready (after #84 merges and #85 is rebased), which is also when the test PR in P8 runs.
Any other open PR then needs a rebase onto `main` to get the new checks.

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                            |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | `apps/web/src/twoSpeed85.test.ts` (the cache steps: restored and saved per job, `--force` on `main` and nightly); `turboInputs85.test.ts` (every outside path a test reads is a listed input; seen failing first); CI: a web-only push replaying the rest                        |
| P2      | `heavyTests85.test.ts` (every test file in exactly one of the covered and heavy runs; the heavy list is exactly the named files; thresholds unchanged); the coverage before/after table in the PR                                                                                |
| P3      | `twoSpeed85.test.ts` (workers on CI ≤ 4 in total); CI timing of both mixes                                                                                                                                                                                                       |
| P4, P13 | `shards84.test.ts` (5 browser shards, 3 camera, every test once); `twoSpeed85.test.ts` (the two checks jobs and their steps)                                                                                                                                                     |
| P5, P6  | CI runs measured from GitHub's API and the Playwright reports (the table in the PR): 3 consecutive green full runs with zero retries; fast-lane runs cold, web-only and docs-only                                                                                                |
| P7, P8  | `twoSpeed85.test.ts` (triggers, the `if:`s, the gate's `if: always()` and `needs`); `.github/scripts/two-speed.mjs`'s rules tested in `twoSpeed85.test.ts` (every result combination: draft, ready, docs-only, a failed, cancelled or wrongly skipped job); the test PR scenario |
| P9      | `twoSpeed85.test.ts` (the classifier: docs, `*.md`, the manifest, a version-only `package.json`, a version plus a dependency, a rename into `docs/`, a deletion, `.github/`, the lockfile); the no-`.md`-reads check; the test PR's docs-only step                               |
| P10     | `twoSpeed85.test.ts` (the schedule, `--force`, the report job's `if:`, its only permission, values passed by environment); one real red nightly on the test branch (a planted failure), then closed                                                                              |
| P11     | DESIGN's decisions row and TESTING's "When tests run" table                                                                                                                                                                                                                      |
| P12     | `twoSpeed85.test.ts` (every job's permissions, no `pull_request_target`, `persist-credentials: false` everywhere)                                                                                                                                                                |

All the workflow tests are written first and **seen failing** against #84's `ci.yml`.

## Changes

- 2026-12-26: drafted, from the deep dive's §1, §1b and §2.
- 2026-12-26, choices made where the brief left room (closest to the deep dive): the browser lane gives the machine
  to the checks (6 → 5 shards, the deep dive's "2 checks + 5 browser + 3 camera"); the heavy tests share checks A
  with the static checks and the look so the two checks machines come out even (the deep dive's split was static
  and look | units, which leaves the units machine ~60 s longer); "ready" is the ready-for-review button, not the
  deep dive's label; the tiny `changes` and gate jobs aren't counted as machines (each under 15 s, no install) but
  are said plainly in P4.
