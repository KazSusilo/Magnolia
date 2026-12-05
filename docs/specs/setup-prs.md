# Setup PRs (#2, #4, #5, #7, #9, #10)

Short entries for the PRs that set up tooling, releases and docs rather than features (written after the fact,
2026-12-05, from each PR's description, `DEVLOG.md` and the repo as it is today). #3 was closed without merging
(superseded by #4); #8 is the open automatic release PR ("chore: release 0.2.0"), which waits for the photobooth.

## #2: CodeQL, Dependabot, security policy, PR checklist

- **What:** CodeQL code scanning (`security-extended` queries) of the TypeScript and the GitHub Actions workflows
  on every PR, every push to `main` and weekly (Mondays); Dependabot with weekly grouped update PRs for npm and
  GitHub Actions, security fixes at once; `SECURITY.md` (threat model, layers, private reporting); a PR template
  with a security-impact checklist. Turned on in the repo settings: Dependabot alerts and security updates,
  private vulnerability reporting (secret scanning and push protection were already on).
- **Why:** so every change is scanned automatically, and there's a written threat model to check each PR against.
- **Where it's checked:** `.github/workflows/codeql.yml` runs on every PR (it ran on #2
  itself); `.github/dependabot.yml`; the repo's Security tab (alert counts go in every PR description since #7).
  The CodeQL job alone has `security-events: write` (least privilege). Nothing in the test suite; it's the
  scanners themselves.

## #4: release-please tags `vX.Y.Z`

- **What:** fixed release-please, which had proposed **1.0.0** with `magnolia-v1.0.0` tags (#3) because the
  package name in tags hid the existing `v0.0.0`. Now `include-component-in-tag: false` (tags are `v0.1.0`,
  `v0.2.0`…), `initial-version: 0.1.0` as a safety net, release PRs titled `chore: release X.Y.Z`. `v0.0.0` was
  published as a GitHub Release so it's the starting point.
- **Why:** stay on 0.x until the MVP, one minor version per finished feature (DESIGN decision 14).
- **Where it's checked:** `release-please-config.json`; a dry run before merging proposed 0.1.0; the real proof
  was #5 creating `v0.1.0`. No automated test.

## #5: release 0.1.0

- **What:** release-please's own PR: bumped the version to **0.1.0** (`package.json`,
  `.release-please-manifest.json`), wrote `CHANGELOG.md` (one feature: the home page, #1), and on merge tagged
  `v0.1.0`.
- **Why:** the first milestone (a real page), and proof that #4's fix works.
- **Where it's checked:** `git tag -l 'v*'` shows `v0.0.0` and `v0.1.0`; the Releases page; the manifest says
  `0.1.0`.

## #7: resolve the CodeQL and Dependabot alerts

- **What:** fixed the **5 open alerts** on `main` that PR checks had missed (they only flag new problems):
  - CodeQL "biased random" in room codes (a false alarm: 256 is divisible by 32): rewritten with a 5-bit mask
    CodeQL recognises, a guard that throws if the alphabet ever stops being 32 characters, and a test.
  - 3 unpinned third-party GitHub Actions (`pnpm/action-setup`, `googleapis/release-please-action`): pinned to
    exact commits, version in a comment; Dependabot keeps the pins fresh.
  - `ws` below 8.23.0 (memory-exhaustion DoS; only used by the local test simulator, never shipped): forced to
    `^8.23.0` with a pnpm override.
- **Why:** green checks aren't the same as no alerts; every PR now reports repo-wide alert counts.
- **Where it's checked:** shared `roomCode.test.ts` ("is unbiased: every possible byte value maps to each
  character exactly 8 times"); the pins in `.github/workflows/ci.yml` and `release-please.yml`; the override in
  `pnpm-workspace.yaml` (simplified in #9 so Dependabot recognised it); `pnpm audit`; the Security tab (0 open).

## #9: coverage, multi-browser e2e, accessibility, testing guide

- **What:**
  - Coverage for every package, with minimums that fail CI if it drops, and a coverage table on each PR's
    checks page. #9 set them at lines 90% (realtime), 85% (shared), 75% (website); they've since been raised to
    92 / 92 / 88 (lines).
  - Browser tests in **Chrome, Firefox, Safari (WebKit) and an iPhone 15 profile**.
  - axe accessibility scans (WCAG 2.1 AA) on every page and pop-up. The first run found the "You"/"Partner"
    labels below the 4.5:1 contrast minimum (4.48 and 4.05), so the pink and blue text colours were darkened
    (to 5.3 and 5.1).
  - `docs/TESTING.md` (when tests run, when to write one, when a PR is tested enough, known gaps) and an
    "acceptance criteria → tests" table in the PR template.
- **Why:** to know the tests cover the code, in the browsers people actually use, and that pages stay usable
  with a screen reader or low vision.
- **Where it's checked:** `thresholds` in each `vitest.config.ts` (run by `pnpm check` and CI);
  `scripts/coverage-summary.mjs` (the PR table); the projects in `apps/web/playwright.config.ts`;
  `apps/web/e2e/accessibility.spec.ts` with `e2e/a11y.ts` (`expectAccessible`).

## #10: design doc and dev log

- **What:** `docs/DESIGN.md` (goals, MVP, architecture, rooms, costs, security, testing, later work, and a
  decision log with the alternatives considered: 14 decisions then, 70 now) and `docs/DEVLOG.md` (every step from
  day one, with what to show on camera); a Docs checklist in the PR template; a Docs section in the README.
- **Why:** the design had only been done in conversation, and invisible work (security, versioning, tests) is
  easy to forget before recording the build-in-public videos.
- **Where it's checked:** docs only: `pnpm format:check`; links checked by hand; every PR since has added a
  DEVLOG entry (the PR template's checklist).
