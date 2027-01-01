# 85: Two-speed CI and a faster checks job

**Status:** Built (2026-12-29), for review · **PR:** #85 (#84 merged in from `main`) · **PR title:**
`ci: two-speed CI and a faster checks job` (a `ci:` change: no release) · **Tag:** `progress/85-two-speed-ci`

## Goal

Today every push to a PR runs everything: 10 machines for about 400 s, about 11 times per feature PR, and the
checks job (not the browser tests) is now the slowest part. This PR makes a push cheap and quick (a fast lane of
about 2 machines and about 3 minutes) and keeps the full browser and camera matrix, on clean machines, as a
**required** step before anything merges: it runs when the PR is marked ready, on every push after that, on `main`
and every night. It also makes the checks job itself faster, and trims the full run's own work (server-decided tests
in Chrome only, a shorter Stacked smoke, the photobooth's shoot on the tests' fast clock), so the full run fits
**under 300 s, aiming for about 4 minutes, on at most 10 machines**. Still $0.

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
  replaces `test:piles`) runs, without coverage: in shared the piles (`stackedMaker.{easy,normal,hard}.test.ts`,
  already uncovered) and `stackedSet.bank.test.ts` (the 3,000-pile fairness sweep, moved out of `stackedSet.test.ts`);
  in web `sync82rate.test.ts`. `test:coverage` leaves exactly those out. Realtime's `stackedRandom74` stays covered
  (Istanbul costs it nothing). `stackedMaker.test.ts`, `doodleArea82.test.ts` and `pixels82.test.ts` stay covered:
  measured, their modules would each lose more than 5 points without them (the rule below).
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
- **P5. A full run under 300 s, aiming for about 240 s:** median ≤ 300 s (the promise) and ~240 s (the owner's aim,
  reported either way), first job start to last job end, over the three final green full runs, with **zero
  retries** (Playwright's flaky count 0 in every job). Measured both ways and both written in the PR: a ready push
  (checks mostly replayed) and a `main`-style run (`--force`, nothing replayed).
  - Honest estimate: the checks drop to ~195 s, so the browser shards set the time. With P14–P16 the browser lanes go
    from ~2,014 to ~1,740 test-seconds (est.); over 5 shards and 2 workers that's ~175 s of tests + ~70 s fixed + the
    shards' ±15% noise + ~10 s waiting for `changes` ≈ **255–285 s (est.)**; the camera lane ~195 s. So 240 s is
    likely **not** reached by this PR alone, and the PR says so with the measured numbers.
  - Two layouts are measured, both 10 machines: 5 browser + 3 camera, and 6 browser + 2 camera (the camera lane has
    room: est. ~260 s at 2 shards, the browser lane ~235 s at 6). The faster one ships; the other's numbers are
    written down. If neither is under 300 s, **ask the owner** (11 machines, or room setup through the API, still out
    of scope). Never longer timeouts, never retries.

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
  - **Nothing the browser tests run reads a `.md` file or `docs/`:** a unit test fails if any app source, e2e or
    config file has a quoted path ending in `.md` or starting with `docs/` (comments that cite a spec are fine: they
    aren't quoted paths). That's what makes "docs can't break a browser test" true, and keeps it true. Unit tests
    may read a doc (`filming38` reads `docs/FILMING.md`) only if it's a listed turbo input, so the fast lane, which
    still runs on docs-only PRs, reruns them.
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
- **P13. Nothing lost from the full run beyond P14–P16's stated changes.** The same retries (0) and
  `failOnFlakyTests` as #84; every test still exactly once per browser it runs in (`shards84.test.ts` at the shipped
  shard counts).

### D: less work in the full run (added by the owner, 2026-12-26)

- **P14. Server-decided tests run in Chrome only.** The deep dive's list (H1, ~366 test-seconds) was checked one test
  at a time against the owner's rule: **anything touching layout, focus, dialogs, hover, touch, the camera, CSP,
  offline, tabs or storage stays in every browser.** These move to Chrome only (tagged `@chrome`, on lanes75's
  Chrome-only list, seen failing first), each with why nothing a browser does differently is lost:

  | Test                                                                                                        | Its seconds (Firefox + Safari + iPhone) | Why only Chrome                                                                                                                                                                                                                                                      |
  | ----------------------------------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `rooms` "create, share the code, partner joins: both see each other"                                        | 13                                      | Who gets which seat and the "is here" lines are the room's decision. The create and join pop-ups it opens are opened in every browser by every two-person test (every game's smoke, `photobooth-lobby`'s pop-up tests)                                               |
  | `rooms` "the partner can join straight from the shared link"                                                | 9                                       | Opening `/room/CODE` is a plain page load; the room seats them. Every browser still opens a room page in every two-person test                                                                                                                                       |
  | `rooms` "P8: a code that leaked: … the stranger is left behind"                                             | 24                                      | A new code and the old room keeping the stranger are the server's decisions (also in the room's own tests); Leave going home is checked in every browser by `rooms`' "leaving and coming back" and `booth-layout`'s P14                                              |
  | `rooms` "a partner named like HTML is shown as that text …; nothing runs"                                   | 16                                      | The name is put on the page as text by React, the same code in every engine (no HTML is ever parsed from it); the page's CSP is still checked in every browser (`deploy44`'s P3)                                                                                     |
  | `rooms` "P6: an old /photobooth/CODE link (lowercase, with the dash) takes you to /room/CODE"               | 9                                       | The redirect is the server's (its 301 is already Chrome-only, #84 P8) and the room page tidies the code in JavaScript; the room page itself loads in every browser                                                                                                   |
  | `rooms` "P6 (negative): a malformed old link: the 'doesn't look right' page"                                | 2                                       | Plain text from the server's page; the same page's broken-% cases (URL decoding, which browsers do differently) stay in every browser (`photobooth-lobby`'s #06 P10)                                                                                                 |
  | `booth-layout` "either can choose a layout: both screens show it, with who chose it, and a reload keeps it" | 26                                      | Checks only the room's shared state (which radio is checked, the status line, the preview's `data-layout`, kept across a reload by the room); nothing is measured on screen. The layout list and preview's placement stay in every browser (`booth-layout`'s P2, P9) |
  | `lobby` "P12, P14, P15: Alex picks Lime: Sam sees it …, and Lime is crossed out for Sam"                    | 11                                      | Which colours are taken is the room's decision; the tag menu it opens is opened, with its focus and Esc, in every browser by `rooms`' rename test and `lobby`'s P10                                                                                                  |
  | `lobby67` "P4: Random in Co-op lands on a Co-op one … then Random in Versus …"                              | 35                                      | Where Random lands, and the partner's tab following, are the room's decisions (its own tests); the roll's display stays in every browser (`live58`'s P15, on lanes75's `ROLL_SHOWN`)                                                                                 |
  | `photobooth-lobby` "a well-formed link to no booth is explained"                                            | 2                                       | The server says there's no room; plain text. The pop-up's own error message stays in every browser (the code box test)                                                                                                                                               |
  | `analytics52` "#52 P7: the privacy page: linked from the home page; the four lines"                         | 4                                       | A static page and one link; the home page's layout and links stay in every browser (`home.spec`)                                                                                                                                                                     |

  About **151 test-seconds** (of H1's ~366). **Kept in every browser, from H1's list, and why:** `rooms`' "both leave,
  the host comes back first" and "reloading keeps your seat" (your seat key is in the browser's storage), "works while
  you wait alone, and the lobby remembers your new name" (storage), the rename from your tag (focus, Esc, the menu),
  "leaving and coming back, and closing the tab" (tabs, storage), "losing the internet" (offline), the second tab
  (tabs); `booth-layout`'s P14 (the sides measured on screen); `polish32`'s P12/P15/P16 (Select lined up with the
  panel's text, measured); `lobby`'s P10 (focus back on the tag after Esc); every `live*` "from the card to a room"
  test and `live83`'s P28 (each checks the page or lobby fits the window, and runs an accessibility scan; Suit
  Yourself's long line not cut off is text wrapping, which differs by engine); `photobooth-lobby`'s code box (#84 P8
  relies on it to show the pop-up's error in every browser) and "create a booth: name is remembered" (storage).
  - Negative: lanes75 fails if any of these runs outside Chrome, if any other test is `@chrome` without being on the
    list, or if a listed one no longer exists.

- **P15. A shorter Stacked smoke, the same proof.** Stacked's smoke test (every browser) played a whole 10-round game
  on the fast clock (43–55 s per browser, the longest cross-browser test). It now plays a **2-round game**: a
  test-only round count that a fast test room can ask for (2 is the only other allowed value), honoured exactly when
  the fast clock is (the test server's `E2E_FAST_CLOCK`, reached at a loopback address) and followed only by the
  tests' own build (`NEXT_PUBLIC_FAST_CLOCK`). A real room is always 10 rounds; a production build ignores it.
  - **What the smoke still proves, in every browser:** two people start it (the same difficulty, Ready), each round's
    counting, Alex locking in first and Sam seeing it on Alex's camera (never the number), the reveal with the same
    pile and sums on both screens, **Next round** into round 2 ("Round 2 of 2"), and who won on both screens. **What
    only Chrome proves now:** rounds 3–10 (the same code as rounds 1–2) and the real-speed whole game (`@game`
    "P10-P14", 10 rounds at 1280 × 800 and 1200 × 800, unchanged).
  - Tested first in the room's tests (a 2-round fast room ends after 2; a real room, a non-loopback request, a server
    without the setting, or any other asked number (0, 1, 3, 11, "2", 2.5) plays 10) and the web's (the round count
    shown comes from the room; a production build shows 10 whatever the room says).
  - **The other games' smokes:** Colour Match's already plays Best of 3 and Dialed In's first to 3, their shortest
    real settings, and Suit Yourself's plays one turn: the same doesn't hold, so they're unchanged. Doodle has no
    rounds. Exactly one smoke per browser per game (two for Doodle) stays: lanes75 checks it.
- **P16. The photobooth's shoot on the fast clock, for the style tests.** In a fast test room, the shoot's moments
  (each countdown, the photo, the 1 s grace, Swap sides' 1 s lock, a Stop) are on the room's game clock, as the games'
  are, in the room and on both screens; in a real room they're the real clock, exactly as now (game time is real time
  at speed 1). The `@media` style tests (`style.spec.ts`, which waited out each 3 s automatic countdown) run on the
  fast clock, **with every assertion kept**. Any style test whose check needs the camera's real time (the 1080p
  sharpness test waits for the camera to step up) stays at real speed, said in its comment.
  - Tested first: the room's tests (in a fast room a run's photos are taken at game time, a Stop and a dropout count
    photos by game time, Swap sides' lock is game time; in a real room nothing changes) and the web's (`ShootStep`'s
    countdown and its photo follow the room's clock; at speed 1 it's as before).
  - The room's comment saying "the photobooth's shoot stays on the real clock" (#75) changes, and DESIGN says so.

## Not in scope (later owner decisions, from the deep dive)

- Setting up rooms through the server's API instead of the pop-ups (~400–470 test-seconds): **the owner keeps "real
  flows only"** (2026-12-26).
- The rest of H1's list: the tests kept in every browser in P14, each for its stated reason.
- Caching the Next build (#84 measured: 3–4 s); a merge queue (not on a personal account's repo); a manual "run the
  full matrix now" button (`workflow_dispatch`).
- Contributions from forks: their token can't set the status, so they can't merge until the owner pushes the branch
  to this repo (fail closed). None today.

## Decisions

| Question                                   | Answer (and who decided)                                                                                                                                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| When does the full matrix run?             | **Marked ready (or opened ready), every push while ready, `main`, nightly.** Required before merge. (the owner, 2026-12-26)                                                                                                                                                                             |
| Firefox/Safari-only failures found later   | **At "ready", not on every push** (P11). Developers still run Chrome and Firefox locally. (the owner, 2026-12-26)                                                                                                                                                                                       |
| How a draft shows the missing matrix       | **A pending status** (not red, no emails, blocks merging). (the owner, 2026-12-26)                                                                                                                                                                                                                      |
| What's required by name                    | **Checks A, checks B, "Full browser tests", CodeQL's JavaScript analysis.** The shards aren't required one by one any more. (the owner, 2026-12-26)                                                                                                                                                     |
| Nightly red                                | **One `nightly-red` issue, commented on each red night, left open when green again.** (the owner, 2026-12-26)                                                                                                                                                                                           |
| Nightly: once, or each test several times? | **Once**, the same as the required run. (recommended; the owner didn't object)                                                                                                                                                                                                                          |
| A "ready" label (the deep dive's idea)     | **Not used:** the ready-for-review button already exists and drafts can't merge. (the main session's brief)                                                                                                                                                                                             |
| The test PR for P8                         | **Allowed:** a throwaway PR against `main`, named obviously temporary, marked ready, verified, closed unmerged and its branch deleted. (the owner, 2026-12-26)                                                                                                                                          |
| More cuts to the full run                  | **In scope (the owner, 2026-12-26), aiming for ~4 min on 10 machines:** server-decided tests in Chrome only (each checked against the rule in P14), a shorter Stacked smoke (P15), the shoot on the fast clock for the style tests (P16). **Room setup through the API stays out** ("real flows only"). |

## Cost and abuse (the 5 questions)

- **Cost:** $0. GitHub's standard machines are free for public repos, the Actions cache (10 GB) and issues are free,
  and nothing asks for a card. Machine time per ordinary push drops from ~2,600 to ≤ 500 machine-seconds; fewer jobs
  at once also keep us further from the free plan's 20-jobs-at-once cap (3 of 4 recent runs queued 6–12 minutes).
  The nightly adds ~2,600 machine-seconds a day, free. **Abuse:** pushing many times now costs less; a stranger's fork
  PR needs the owner's approval to run at all (GitHub's setting for first-time contributors), as before.
- **Finding things:** nothing new is reachable. The nightly issue says only what's already public (the run, the
  commit, the job names). No secrets in any job.
- **Bothering the partner:** none: the only app changes (P15, P16) act in test rooms only, which a real server never makes. The nearest thing, bothering the owner: one nightly issue, not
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

| Promise | Tests                                                                                                                                                                                                                                                                                  |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | `apps/web/src/repo/twoSpeed85.test.ts` (the cache steps: restored and saved per job, `--force` on `main` and nightly); `apps/web/src/repo/inputs85.test.ts` (every outside path a test reads is a listed input; seen failing first); CI: a web-only push replaying the rest            |
| P2      | `inputs85.test.ts` (every test file in exactly one of the covered and heavy runs; the heavy list is exactly the named files; thresholds unchanged); the coverage before/after table in the PR                                                                                          |
| P3      | `twoSpeed85.test.ts` (workers on CI ≤ 4 in total); CI timing of both mixes                                                                                                                                                                                                             |
| P4, P13 | `shards84.test.ts` (5 browser shards, 3 camera, every test once); `twoSpeed85.test.ts` (the two checks jobs and their steps)                                                                                                                                                           |
| P5, P6  | CI runs measured from GitHub's API and the Playwright reports (the table in the PR): 3 consecutive green full runs with zero retries; fast-lane runs cold, web-only and docs-only                                                                                                      |
| P7, P8  | `twoSpeed85.test.ts` (triggers, the `if:`s, the gate's `if: always()` and `needs`); `.github/scripts/two-speed.mjs`'s rules tested in `twoSpeed85.test.ts` (every result combination: draft, ready, docs-only, a failed, cancelled or wrongly skipped job); the test PR scenario       |
| P9      | `twoSpeed85.test.ts` (the classifier: docs, `*.md`, the manifest, a version-only `package.json`, a version plus a dependency, a rename into `docs/`, a deletion, `.github/`, the lockfile); the no-`.md`-reads check; the test PR's docs-only step                                     |
| P10     | `twoSpeed85.test.ts` (the schedule, `--force`, the report job's `if:`, its only permission, values passed by environment); the report script's rules (new issue, comment on the open one, green again) tested with a stand-in for `gh`; the first real nightly after the merge checked |
| P11     | DESIGN's decisions row and TESTING's "When tests run" table                                                                                                                                                                                                                            |
| P12     | `twoSpeed85.test.ts` (every job's permissions, no `pull_request_target`, `persist-credentials: false` everywhere)                                                                                                                                                                      |
| P14     | `lanes75.test.ts` (the new Chrome-only entries; seen failing first)                                                                                                                                                                                                                    |
| P15     | `apps/realtime/test/shortGame85.test.ts` (who may ask, the allowed count, a real room always 10); `packages/shared` clock tests; the web's Stacked test (rounds shown from the room); `stacked71.spec.ts`'s smoke in every browser; lanes75 (one smoke per browser per game)           |
| P16     | `apps/realtime/test/shootClock85.test.ts` (photos, Stop, dropout, Swap's lock on game time in a fast room; unchanged in a real one); `ShootStep` tests; `style.spec.ts` on the fast clock, `--repeat-each` on CI                                                                       |

All the workflow tests are written first and **seen failing** against #84's `ci.yml`.

## Changes

- 2026-12-26: drafted, from the deep dive's §1, §1b and §2.
- 2026-12-26, choices made where the brief left room (closest to the deep dive): the browser lane gives the machine
  to the checks (6 → 5 shards, the deep dive's "2 checks + 5 browser + 3 camera"); the heavy tests share checks A
  with the static checks and the look so the two checks machines come out even (the deep dive's split was static
  and look | units, which leaves the units machine ~60 s longer); "ready" is the ready-for-review button, not the
  deep dive's label; the tiny `changes` and gate jobs aren't counted as machines (each under 15 s, no install) but
  are said plainly in P4.
- 2026-12-26, the owner approved the spec: the pending status, the four required names, one `nightly-red` issue left
  open when green, the Firefox/Safari-at-ready trade-off, and a throwaway test PR for P8. The owner also moved three
  cuts into scope, aiming for a full run of about 4 minutes: P14 (server-decided tests in Chrome only, each checked:
  151 of H1's ~366 test-seconds qualify, the rest touch layout, focus, storage, tabs or offline and stay), P15 (a
  2-round Stacked smoke; Colour Match and Dialed In already use their shortest real settings) and P16 (the shoot on
  the fast clock for the style tests). API room setup stays out. P5 now aims at ~240 s, with the estimate saying it
  likely lands at ~255–285 s; P10's test plan no longer plans a red nightly on a branch (a schedule runs only on
  `main`).
- 2026-12-26, P16, choices made where the spec left room (closest to it): "Taken" and the flash stay real time (only
  for the eye), and so does a sleeping tab's 1 s allowance (how late a tab or a message may be, which a fast room
  doesn't speed up); "camera off, then left" (#80) stays a real-time limit. A silent partner's dropout counts photos
  up to when they were last heard, on game time, but it can't happen mid-run (a seat goes silent after 90 s, a run
  lasts at most 61 s), so it has no test of its own. Both #27 style tests stay at real speed (P1, P2 waits for the
  camera to step to 1080p and back, P8 for it to settle at 1080p); P12's other two booths' hosts ask for the fast
  clock as the test's own page does. One visible difference on the fast clock only: "Photo taken" stays up its real
  1.5 s, longer than a 3 s timer's 0.75 s real between photos, so in a fast Timed run the read-aloud line stays on
  "Photo taken"; no fast test checks that line; the real-speed `polish32` browser tests and `RoomView.shoot` unit tests still do.
- 2026-12-27, while building: the heavy set is narrower than P2 first named. Leaving out `stackedMaker.test.ts`,
  `doodleArea82` and `pixels82` cost their modules more than 5 points each (`pixels.ts` lost 12 branch points), so
  they stay covered; the fairness sweep moved into its own `stackedSet.bank.test.ts`, and one fast covered test keeps
  `stackedSet.ts` at 100%. Totals before → after: web lines 95.78 → 95.77, branches 89.88 → 89.85; shared unchanged
  (97.9 lines). P9's no-docs check covers what the browser tests run; unit tests that read a doc list it as an input.
  #84 merged while this was open: `main` was merged in (no rebase, so no force-push); the required checks were
  switched in "Protect main" by the main session. A throwaway PR (`tmp/85-ready-check`) carries its own commit, so
  its statuses can't land on this PR's head.
- 2026-12-27, P15 as built: the test asks with `window.__MAGNOLIA_STACKED_ROUNDS__ = 2` (as the fast clock's
  `__MAGNOLIA_FAST_CLOCK__`); the room keeps the count with its clock and puts `length: 2` on the game it starts, and the
  screens read the game's count (the welcome's clock no longer carries it). A short game builds piles for its 2 rounds
  only (the review). "Round 2 of 2" is watched for from inside each page, because on the fast clock the 3-2-1 is gone
  in under a second. Tests seen failing first against d62b58d's code (the code and tests had landed together in the
  salvaged commit): shared 18 failed, web 7 failed, realtime 2 failed (the 2-round game and Again; its negatives
  passed, as guards should), the smoke in Chrome timed out waiting for "Round 2 of 2" while the web still said 10;
  the pile-building cost test failed (9 built, not 1) before its fix. Mutation: two survivors, both equivalent because a
  second guard stands: the room's ask taking 3 (the room checks the count again before starting a game; the shared
  check's test catches it), and the pile builder's loop going to 10 (a short game's pile list holds 2; with both
  undone the cost test fails).
- 2026-12-28, from the independent review and mutation testing: only a PR into `main` may skip the full matrix (a
  status belongs to the commit, so a docs-only pass against a stacked PR's branch would have counted after a
  retarget to `main`; a PR into any other branch now runs everything, closest to P9's "judged on what it would
  change on `main`"). Web's tests list every workflow as an input (`e2e80` reads them all, not only `ci.yml`), and the
  input finder now follows a path kept in a variable and a folder that's listed (it missed that shape). The
  least-privilege test rejects a second top-level permission or an inline one, and the injection test reads
  multi-line commands too (only `${{ matrix.* }}` may be pasted). `prune-cache` keeps nothing when turbo wrote no
  summary. Mutation testing: 49 planted bugs in the rules, the workflow and the inputs, 48 caught; the one left is
  the coverage summary's `if: always()` (a report, no promise rests on it). Left as they are (each fails closed):
  re-running an old run can post an older verdict on the same commit (a draft's pending, or a flaky failure), and a
  fork PR or a Dependabot PR without `statuses: write` gets no status and stays blocked.
- 2026-12-27, P16, a flake found on CI (run 52219019190, chromium-media): P12's strip booth showed "Photo 1, lost" on
  both screens. Its trace shows all three booths starting their shoots within 1 s of each other, and the screens
  running 0.5–1.3 s behind (the Ready click took 0.7 s to land; the countdown froze on "2" for over a second): on the
  fast clock each booth takes a photo every 0.75 s (two frame grabs and JPEGs per screen, then sent across), so three
  shoots at once kept a screen busy past photo 1's moment, and a photo more than 1 s late (real time, the sleeping
  tab's allowance) isn't taken. Nothing in the app counted a real-time allowance in game time: the rule held, the CI
  machine was too busy. The fix is P12's: its three booths still set up side by side, but shoot one at a time (each
  once the one before is on Pick), about 8 s more; every check kept. No unit test (the app is unchanged).
- 2026-12-28, P16, the same flake again with the shoots taking turns (run 52221596701: "Photo 2, lost" in P12): the
  camera lane's other tests share the machine, so a photo every 0.75 s was still too much. P12 is back at real speed,
  exactly as before #85 (its three booths side by side, as #34 made it); its checks are sizes on Pick and Style, not
  the shoot. The other five style tests stay on the fast clock; the two #27 ones stay real. So P16 saves less than
  planned: P12 was the longest shoot.
- 2026-12-29, P5, the two layouts measured (both 10 machines): 5 browser + 3 camera, three consecutive green full runs
  on the throwaway PR (52222784984: 483 s, its shard times still #84's; 52235255214: 340 s, times refreshed;
  52236463321: 552 s, one shard's checkout alone took 184 s); 6 browser + 2 camera, 316 s (52450317966: the browser
  shards' tests 154–220 s, the camera ones 207–210 s). 6 + 2 ships, as P5 says, and its three green runs are on the
  second throwaway PR. P5's 300 s median isn't met by 5 + 3; the PR gives 6 + 2's median.
- 2026-12-29, P5 measured on 6 + 2 (the second throwaway PR, its tree the same as this branch's): three consecutive
  green full runs with no retries, 358 s, 359 s and 336 s (median 358 s; 52461494951, 52462557799, 52463567168). P5's
  300 s is **not met**; the ~240 s aim neither. The long poles are the camera shards (255–323 s each, ~60 s of it
  setup) and the browser shards (205–269 s). Against 5 + 3 it is about the same at best (340 s) and steadier. One run
  before those three failed in a test this PR doesn't change (`video.spec.ts:242`, Firefox's browser closed mid-run,
  after "script terminated by timeout" warnings on a busy machine); not fixed here, reported. GitHub's own steps were
  slow at times (a checkout of 184 s and of 255 s, a sound device start of 179 s): counted in the times above.
  The draft lane: 247 s cold, 183 s after a website-only push, 138 s after a docs-only push (every package
  replayed); a docs-only PR into `main` also skips the look (~50 s), so ~90 s (est.: provable only after merge).
- 2027-01-01, the Firefox failure in `video.spec.ts:242` (run 52460143214), looked into as the owner asked. What the
  trace shows: Sam's new page never opened because Firefox's main process had gone ("Exiting due to channel error"
  from its page processes). The "script terminated by timeout" warning next to it (PostHog reading its consent from
  storage on `pagehide`) turned out to be routine: a temporary repeat job (run 53188951808: Firefox's video tests 20
  times, beside the heaviest Chrome camera tests, on the camera lane's machine set-up, with Firefox's own output
  logged on every test) printed it about 230 times per machine while every test passed, and the WebRTC and Juggler
  errors just as often. No run lost Firefox, and memory never went above 5.9 of 16 GB (so not out of memory). The
  failure didn't come back in 20 repeats nor in the three full runs since (nor the seven before it); nothing in the tests or the app
  (the sound check runs every 100 ms, no long loop) points at a cause we own. Not fixed, not quarantined, no retries:
  if it happens again, its browser log now has a known baseline to compare against. The repeat job is removed.
