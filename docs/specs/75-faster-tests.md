# 75: Faster, steadier browser tests (games in Chrome, a test-only fast clock, the flaky tests fixed)

**Status:** Implemented in #75 (P12's 240 s not met: see the numbers at the end) · **PR:** #75 (#74 is the Stacked piles fix, opened first) · **PR title:** `fix: faster, steadier browser tests` · **Version:** 1.4.1
(a `fix:`; if this merges before #70, release-please folds it into 1.4.0 instead, so #70 should merge first) ·
**Tag:** `progress/75-faster-tests`

## Goal

CI (the checks GitHub runs on every PR) takes 6 to 7 minutes on its slowest machine, and about 1 PR run in 3 has
gone red, or needed a re-run, because of a test that fails only sometimes. This makes it faster and steadier by
doing less repeated work and by fixing the unreliable tests at their cause, **without adding machines** (it stays
$0 on GitHub's free machines for public repos).

Words used below:

- **Shard:** one of the machines the browser tests are split across (8 for the browsers, 4 for camera and sound).
  The run is only as fast as its slowest shard.
- **Worker:** one of the 2 test runners on each shard (each drives its own browsers).
- **Flaky:** a test that sometimes fails and passes when tried again. CI tries each failing test up to 2 more
  times; a test that needed that is reported as "flaky", one that failed all 3 times turns the run red.
- **Trace:** Playwright's recording of a retried test (every step, page snapshots, network), kept in the run's
  **artifact** (a zip file the run keeps for 7 days).
- **Required check:** a check the "Protect main" rule (ruleset 29388648) insists is green before merging, matched by
  its exact name.

## What we measured (before)

From the six most recent CI runs (PRs #71, #72, #73 and the #72 push to main, 2026-12-21), job and step times
from GitHub's API, and test times from each shard's Playwright report.

**Each browser shard (8 shards; the camera and sound shards look the same):**

| Part of the job                                                             | Time                                                   |
| --------------------------------------------------------------------------- | ------------------------------------------------------ |
| Start Playwright's container (download its image)                           | 18–33 s                                                |
| Check out, set up pnpm and Node                                             | 10–20 s                                                |
| `pnpm install` (from the cache)                                             | 6–11 s                                                 |
| Start the 3 local servers, **`next build` included**, and the warm-up booth | **15–22 s** (start of the test step to its first test) |
| The tests themselves                                                        | 160–370 s                                              |
| Upload the report                                                           | ~2 s                                                   |
| **Whole job**                                                               | **213–424 s**                                          |

**The slowest job in each run** (8-shard runs only):

| Run (PR)                | Slowest browser shard | Slowest camera/sound shard | Whole run, start to finish |
| ----------------------- | --------------------- | -------------------------- | -------------------------- |
| 50730210485 (#72)       | 352 s (5/8)           | 286 s (1/4)                | 313 s (its re-run)         |
| 50732063794 (#72, main) | 394 s (8/8)           | 295 s (1/4)                | 402 s                      |
| 50732261928 (#73)       | 424 s (7/8)           | 259 s (1/4)                | 569 s (151 s queued)       |
| 50734314129 (#73)       | 414 s (7/8)           | 273 s (1/4)                | 422 s                      |
| 50735451797 (#73)       | 353 s (5/8)           | 246 s (1/4)                | 360 s                      |

(The 151 s "queued": GitHub's free plan runs at most 20 jobs at once per account; one CI run is 14 jobs plus
CodeQL's 1, so when two runs overlap, e.g. a push to main and release-please's PR, some shards wait for a machine.)

**Where the browser time goes** (run 50735451797, all 8 shards, seconds of test time added up per browser):

| Browser                | All tests | The 4 games' own files (Colour Match, Suit Yourself, Dialed In, Stacked) |
| ---------------------- | --------- | ------------------------------------------------------------------------ |
| Chrome                 | 706       | 414                                                                      |
| Firefox                | 693       | 267                                                                      |
| Safari (WebKit)        | 991       | 401                                                                      |
| iPhone (WebKit, touch) | 1023      | 493                                                                      |
| **Total**              | **3413**  | **1575** (46%)                                                           |

The slowest files: Dialed In on iPhone 169 s, Suit Yourself on iPhone 152 s, Stacked in Chrome 145 s (its whole
game alone is 105 s), Suit Yourself on Safari 144 s, Dialed In on Safari 133 s. The slowest single tests: Stacked's
whole game (Chrome, 105 s), Colour Match's "nobody answers a best of 7" (Chrome, 90 s, almost all waiting), Dialed
In's whole match (74 s on iPhone, 59 s Safari, 35 s Firefox, 30 s Chrome). The game tests on iPhone run at
1280 × 800 like the desktop ones (`test.use` sets it), so there they mostly repeat Safari with touch.

**Flaky and failed tests in the last 8 runs** (15 times in all; 3 runs red or re-run because of them):

| Test                                       | Browser             | Times                      | What happened                                                                     |
| ------------------------------------------ | ------------------- | -------------------------- | --------------------------------------------------------------------------------- |
| dialedIn65:125 a whole match               | iPhone 3, Firefox 1 | 4                          | 3× two screens' scores differ (2.3 vs 2.5); 1× stuck 150 s before the game starts |
| suitYourself61:60 the opening, one turn    | Safari 3, iPhone 1  | 4                          | accessibility check fails on `.cs-banner`'s contrast                              |
| colourMatch57:140 P7 Sam reloads mid-round | iPhone              | 1 (all 3 tries) and on #71 | 30 s test time-out                                                                |
| dialedIn65:195 and :209                    | iPhone, Chrome      | 2                          | stuck 150 s before the game starts (as above)                                     |
| rooms.spec:199 rename from your tag        | iPhone              | 1                          | partner kept seeing "L" instead of "Lex"                                          |
| rooms.spec:50 leaving and coming back      | iPhone              | 1                          | 30 s time-out                                                                     |
| stacked71:203 the 3-2-1 timing             | iPhone              | 1                          | already fixed in #73 (timed in Chrome only)                                       |

## Why the two known flaky tests fail (from their logs and traces)

- **colourMatch57:140 "P7: Sam reloads mid-round" on iPhone: a test bug (its time budget), not an app bug.** It has
  Playwright's default 30 s limit. The trace of its first retry (run 50730210485, job 156542134242) shows the
  setup alone (make a room, join, pick Colour Match, settings, Ready) took **22.4 s** on the iPhone, with each click
  about 1 s (4 WebKit pages on the machine at once, 2 per worker); the round's 3-2-1 and the colour took 4.3 s, Alex's
  Lock in 2.9 s, and the reload started at 29.6 s: out of time. In each attempt the app did the right thing as far as
  it got (on the last try Alex's screen already showed "Sam gets the point" with Sam's guess). On a quieter machine
  the same test passes in 23 s, which is why it's only sometimes.
- **dialedIn65:125 "a whole match" on iPhone: a test bug (it reads a number while it's still counting up).** Each
  score counts up from 0 over 0.7 s (the mockup's `Score`, `DialedIn.tsx`). The test reads the host's score on
  both screens straight after the reveal appears and expects them equal; one screen was mid-count ("2.3" vs "2.5";
  "58.7" vs "61.3"; "8.1" vs "8.3", always the same Hz and line). The room sends both screens the same score.
- **Found on the way** (the same kinds of cause):
  - suitYourself61:60 on Safari: the accessibility check runs while the turn banner (`.cs-banner`, a 1.7 s
    fade-in-and-out) is half see-through, so its contrast is measured against a blend. A test bug.
  - dialedIn65:125, :195, :209 stuck for 150 s: in both saved snapshots the lobby shows Dialed In picked by both but
    one person's Ready not counted. The test didn't notice for 150 s because its "we're in the settings" check
    (`heading "Dialed In"`) also matches the lobby's own Dialed In card. The test bug is certain (the check that
    can't fail); **whether the room loses a Ready pressed straight after a pick is not proven yet** (the trace
    kept is of the retry that passed). This PR adds a room test for exactly that; if it fails, it's an app bug
    and gets fixed here.
  - rooms.spec:199 on iPhone: **probably an app bug.** Your browser sends name changes at most one per 1.1 s, and
    the room refuses one that arrives within 1 s of the last. If the first message is delayed more than 0.1 s on
    the way (a busy machine; a phone network), the room refuses your latest name and your partner keeps the old
    one ("L") until you change it again. Proposed as its own small fix (see Decisions).

## Promises

### Fewer repeats: whole games in Chrome, a smoke test per game everywhere

- **P1. Every game is played in every browser; the long versions only in Chrome.** Colour Match, Suit Yourself,
  Dialed In and Stacked each have exactly **one smoke test** (tagged `@smoke`): two people start the game, play one
  round to its reveal, and reach the end (who won), on both screens. It runs in Chrome, Firefox, Safari and iPhone.
  Every other test in those four games' files (whole matches, reloads mid-round, time's up, every screen size) is
  tagged `@game` and runs in **Chrome only**.
  - Positive: `playwright test --list` shows each game's smoke test under all 4 browsers and each `@game` test only
    under Chrome.
  - Negative: a `@game` test never appears under Firefox, Safari or iPhone; a test in a game's file with neither
    tag fails the lane check (so a new test can't silently run nowhere, or everywhere).
  - Boundary: a game that goes live later (the lobby's list, e.g. Doodle) fails the lane check until it has its own
    smoke test; exactly one smoke test per game per browser (two fails too).
  - Cost: none (fewer machine-minutes; the same free machines).
- **P2. What each browser still checks is written down.** `docs/TESTING.md` lists what moved to Chrome only and
  what still runs everywhere (the lobby, rooms, the photobooth, the "goes live" pages, accessibility), so a
  browser-only bug in a game's later rounds is a known, written gap.

### A fast clock, for tests only

- **P3. A test can ask a room to run its game clock faster.** With the fast clock on, every game timer in the room
  and on both screens (3-2-1, see/hear time, time to answer, a reveal's pause, Suit Yourself's turn and show times,
  Stacked's waits) runs **4× faster** (Decision 3: measured; 8× was too fast for CI's iPhone, 16× broke). The test asks when it makes the room; tests that don't ask get
  real speed.
  - Positive: in a fast room, Colour Match's "nobody answers a best of 7" (10 s to answer each round) finishes in
    about a quarter of its real time; the times on screen match the room's (the 3-2-1 still shows 3, 2, 1).
  - Negative: a room made without asking runs at real speed, even on the same test servers.
  - Boundary: the speed is fixed for the room's whole life (set when it's made; no message can change it); only the
    allowed speeds (1× and 4×) are taken; anything else (0, −1, 1000, "fast", 4.5) is refused and the room is real
    speed.
- **P4. Production can't be sped up: it fails closed.** The fast clock works only when all of these hold, and
  otherwise is real speed with nothing said:
  1. the realtime server has the test-only setting `E2E_FAST_CLOCK=true` (set only by `playwright.config.ts`'s
     `wrangler dev` line; never in `wrangler.jsonc`, its `staging` copy, or a deploy), **and**
  2. the server is being reached at a loopback address (127.0.0.1, localhost, [::1]): the same rule as today's
     `LOCAL_DEV_IP_LIMITS_PER_DEVICE` (`identity.ts`), which the real site never meets;
  3. on the website: only the tests' own build (`MAGNOLIA_E2E=1`) follows a room's fast clock; a real build shows
     real time whatever a room says, and a production build with the website's fast-clock setting refuses to build
     (`buildChecks.ts`, as for the Turnstile and PostHog test addresses).
  - Attack: a stranger (or a modified browser) asks for a fast room on the real server: real speed. A crafted
    header or query that "says" it's a test: ignored (the server decides from its own settings and address, never
    from what the caller claims). A partner can't speed up the other's game.
  - **The test that proves it** (the owner asked for one): the realtime tests make rooms with the fast-clock ask
    (a) with the setting on but a real address (`magnolia-realtime.oncf.workers.dev`), (b) on loopback without the
    setting, (c) with neither: each runs at real speed, timed with the room's own clock. A config test fails if
    `E2E_FAST_CLOCK` appears in `wrangler.jsonc` (any environment) or a workflow's deploy step. A website test shows
    a real build ignoring a room's 4×, and a production build with the fast-clock setting failing.
  - Cost: none in production (it's never on); it can't make the real room wake more often.
- **P5. The real-speed timing is still tested, in Chrome.** These stay at real speed: Stacked's 3-2-1 timing test
  (stacked71:203: the 3 on screen about 1.5 s, timed frame by frame) and **one whole game at real speed**, Stacked's
  (stacked71:175, 10 rounds, 105 s; Decision 4). The room's own timings stay exactly tested in the realtime tests
  (unchanged). Everything else in the game files may use the fast clock.
  - Negative: a mutation that breaks a real-speed time (e.g. the 3-2-1 at 2 s) is still caught.

### The flaky tests, fixed at the cause

- **P6. Colour Match P7 has the time it needs.** Its setup is shared with the smoke test's and runs on the fast
  clock; the test gets the same 90 s limit its whole-match neighbour has. The promise it tests (a reload mid-round
  keeps Alex's lock-in and the round carries on) is unchanged.
- **P7. Two screens are compared once a score has finished counting up.** Dialed In's "same scores on both screens"
  waits until each screen's score has settled (it compares the final numbers, retrying for up to 2 s), never a
  number mid-count. The same check across the other games that count a score up.
- **P8. Accessibility is checked once the moving parts have settled.** Suit Yourself's check waits for the turn
  banner's animation to finish (as the who-won checks already wait 700–800 ms). The banner's real colours are
  still checked.
- **P9. "We're in the game's settings" means the settings screen.** Each game's helper waits for something only the
  settings screen has (its settings groups), within 10 s, so a Ready that didn't count fails in seconds with a
  clear message instead of 150 s later. A realtime test: both pick a game and press Ready with no pause at all, from
  both at the same instant too: the game's settings open every time (if it doesn't, the room is fixed, failing test
  first).
- **P10. Steadiness, measured.** Before merging, the full suite runs **5 times in a row on CI** (re-runs of the PR's
  run, free) with **no test needing a retry**, and the touched game tests repeat 10× on Firefox, Safari and iPhone
  in a one-off CI job (`--repeat-each=10`; never locally: WebKit and the camera lanes stay off the owner's Mac).

### The shape of CI

- **P11. The required checks don't change.** Shard counts and job names stay as they are (8 browser shards, 4
  camera and sound shards), so the "Protect main" ruleset needs no change (Decision 5 for the option of fewer
  shards, with the exact swap).
- **P12. The target.** Measured over the PR's 5 runs: **the slowest browser shard under 4 minutes (240 s; today
  352–424 s)**, and the whole run under 5 minutes when it isn't queued behind another (today 6–7). The PR shows
  the before and after table.

## Estimated savings

| Idea                                               | Machine time saved (all browser shards)                                           | Slowest shard               | Notes                                                                                                                                                                                                                                      |
| -------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| (a) Games: Chrome only, plus a smoke test per game | ~890 s of 3413 s (−26%): Firefox −210, Safari −310, iPhone −370                   | −60 to −90 s                | And less load on each machine, which is what made the iPhone tests slow and flaky                                                                                                                                                          |
| (b) The fast clock                                 | ~200–300 s (Colour Match's best of 7: 90 → ~25 s; Dialed In, Suit Yourself waits) | −20 to −40 s                | The smoke tests reach "who won" quickly; Stacked's real-speed game stays 105 s and becomes the longest test                                                                                                                                |
| (c) The flaky tests fixed                          | each retry costs 30–150 s on its shard; a red run costs a whole re-run (~6 min)   | −30 to −150 s on a bad run  | 15 flaky or failed in 8 runs; the steadiness is the main win                                                                                                                                                                               |
| (d) Build the site once and share it               | ~8 × 12 s of `next build` = ~100 s                                                | **+20 to +40 s (slower)**   | Measured: the build is fast (servers + build + warm-up 15–22 s per shard). A separate build job must finish (~40–60 s: machine, install, build, upload) before any shard starts, so the run gets slower. Recommended: not now (Decision 2) |
| **(a)+(b)+(c)**                                    | **~1100–1200 s (−33 to −35%)**                                                    | **~352–424 s → ~230–280 s** | The camera and sound shards (246–295 s) become the slowest; they're out of scope here                                                                                                                                                      |

## Not in scope

- More or fewer machines (beyond Decision 5), paid runners, or a different CI service.
- The camera and sound lane (`@media`, 4 shards) and the screenshot comparisons ("The look"): unchanged.
- Changing any game's real timings, rules or screens.
- Balancing shards by time instead of by count (Playwright splits by test count; shard 5 with Safari only is the
  slow one now). A follow-up once these savings are in.
- The rename fix (rooms.spec:199) unless the owner adds it (Decision 6).
- Running WebKit, iPhone or camera/sound tests on the owner's Mac.

## Decisions

| Question                                        | Answer (and who decided)                                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. One PR, or two?                              | **One PR** (the owner, 2026-12-21): (a) whole games Chrome-only plus a smoke test per game elsewhere, (b) the test-only fast clock, fail closed as designed (`E2E_FAST_CLOCK` + loopback in the room, the test build only on the website, a production build refuses), (c) the flaky-test fixes. |
| 2. (d) Build once and share it?                 | **Dropped** (the owner): the numbers show it would slow runs; written in TESTING.md.                                                                                                                                                                                                             |
| 3. How much faster is the fast clock?           | **As fast as holds** (the owner): try 4×, 8× and higher; pick the fastest where the suite passes 5 CI runs in a row with no retries; the numbers recorded here.                                                                                                                                  |
| 4. Which whole games stay real speed in Chrome? | **One real-speed whole game per game, all 4** (the owner), in Chrome, plus the existing real-speed timing tests (Stacked's 3-2-1 and the like). Everything else may use the fast clock.                                                                                                          |
| 5. Shards                                       | **Keep 8 browser + 4 camera and sound shards** (the owner); no more machines; required check names unchanged (no ruleset swap).                                                                                                                                                                  |
| 6. The rename race (rooms.spec:199)             | **Fix it in this PR, browser side only** (the owner): send the latest name once the room's 1 s window has passed, so the latest name always wins; the room's 1 s limit unchanged; a failing test first (a room delay over 0.1 s), in Chrome.                                                     |
| 7. The smoke test's end                         | **The who-won screen** (the owner).                                                                                                                                                                                                                                                              |
| 8. A live-site check                            | **No** (the owner).                                                                                                                                                                                                                                                                              |

## Cost and abuse (the 5 questions)

- **Cost:** CI stays on GitHub's free machines for public repos, with fewer machine-minutes than today (about a
  third less). Production: the fast clock is never on there (P4), so the room can't be made to set alarms more
  often (each alarm is a Durable Object wake-up against the free allowance). Artifacts: unchanged (reports kept
  7 days, well under the free storage).
- **Finding things:** nothing new is reachable; the fast-clock setting and the test addresses are throwaway values
  in a public test file, as today. The server ignores any caller's claim to be a test.
- **Bothering the partner:** one person can't speed up (or slow down) the other's game: the speed is set by the
  server's own settings and address, once, when the room is made.
- **Growth:** at 10× or 100× more tests, the Chrome-only lane grows and the others grow only by one smoke test per
  new game; the lane check makes each new game choose. The 20-jobs-at-once limit is the next wall (Decision 5).
- **Many at once:** two people pressing Ready at the same instant, straight after picking (P9's realtime test);
  both screens reading a score at the same moment (P7); two CI runs at once (queueing, measured above).

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | A lane check in `pnpm check` (a vitest in apps/web that runs `playwright test --list` per browser): one `@smoke` per live game per browser, `@game` only in Chrome, no untagged test in a game file, a new live game without a smoke test fails                                       |
| P2      | Doc review (TESTING.md lists the Chrome-only gaps)                                                                                                                                                                                                                                    |
| P3      | Realtime tests: a fast room's 3-2-1 / answer / reveal times are a quarter of real; a real room's unchanged; refused speeds. E2E: Colour Match's best of 7 on the fast clock, the screens' times following the room                                                                    |
| P4      | Realtime: (a) setting on + real address, (b) loopback without the setting, (c) neither: real speed; crafted header/query ignored. Config test: no `E2E_FAST_CLOCK` in `wrangler.jsonc` (any env) or a deploy. Web: a real build ignores 4×; a production build with the setting fails |
| P5      | stacked71:203 and :175 unchanged and at real speed (they don't ask); mutation: the 3-2-1 at 2 s is caught                                                                                                                                                                             |
| P6–P8   | The fixed tests, each first shown failing for its real cause: P6 under a 30 s limit with the slow setup (the trace's numbers); P7 by reading mid-count; P8 by checking mid-fade (Chrome/Firefox locally; Safari/iPhone on CI only)                                                    |
| P9      | Realtime: pick then Ready with no pause, both at once, 50 times; E2E helper fails within 10 s if the settings don't open                                                                                                                                                              |
| P10     | 5 full CI runs with no retries; a one-off CI job, `--repeat-each=10` on the touched game tests in Firefox, Safari, iPhone                                                                                                                                                             |
| P11     | The job names in ci.yml unchanged (compared with the ruleset's 15 required names before merging)                                                                                                                                                                                      |
| P12     | The before/after table in the PR, from the 5 runs                                                                                                                                                                                                                                     |

Mutation testing (one planted bug per promise): a `@game` test left in Firefox; a game without a smoke test; the
fast clock honoured without the loopback rule; honoured from a caller's header; a real build following 4×; the
score compared mid-count; the settings check matching the lobby card.

## Changes

- 2026-12-20: drafted from the CI numbers above, for the owner.
- 2026-12-21: the owner's answers: one PR; (d) dropped; the speed measured (fastest that holds); a real-speed whole game for each of the 4 games in Chrome; 8 + 4 shards kept; the rename race fixed in the browser here; the smoke test ends at who won; no live-site check.
- 2026-12-21, while building (#75):
  - **The PR is #75**, not 74 (#74, Stacked's new pile every round, opened first); the files and notes say 75.
  - **The speed is 4×** (Decision 3), measured: 16× was tried locally and broke real moments, not just tests
    (Stacked's last reveal, 6.5 s, 0.4 s at 16×, passed before it could be read; Suit Yourself's 30 s turn, 1.9 s,
    ran out before a pick reached the room). 8× passed the full suite locally (Chrome and Firefox) and in CI's
    regular runs, but not 10 repeats on CI's iPhone: its traces show each click waiting 1–2 s for the page to be
    drawn (two frames the same), so Suit Yourself's turn (3.75 s at 8×) ran out, twice, before a tap landed, and
    the game paused; Stacked's 60 s to count (7.5 s) once ran out the same way. A 2 s click budget with retries,
    tried on the way, only hid it and was taken out. At 4× (a turn 7.5 s, counting 15 s): see the numbers below.
  - **P9: the room doesn't lose a Ready** (the room test passed before any change: 50 rooms, both at once, and 12
    one after the other). The cause was on the test side: Ready pressed before the room had the pick, so it was a
    Ready for the previous pick. Each game's helper now waits until the pick shows as picked, then presses Ready,
    then waits for the game's own settings (or Suit Yourself's table) within 10 s.
  - **How the clock works:** the room keeps a game clock (`gameTime = origin + (real − origin) × speed`, the
    origin when the room was made) for every game moment: rounds' starts, lock-ins, picks, time-outs, pauses and
    resumes; its alarms are set back on the real clock. Real time stays for limits, staleness, the photobooth, the
    lobby's roll and the 8-hour cap. The welcome tells both screens the clock (only in a fast room), and the tests'
    own build follows it: the screens' moments come from the room's game time, their own waits (a reveal's pause,
    a slide) are divided by the speed.
  - **P1, Suit Yourself:** its deck is random, so a whole game can't be played to on purpose. Its real-speed play is
    the opening and a turn (and, after the review, a miss handing over and a reload mid-game); its smoke test plays
    a turn, then reaches who won by rewriting the room's messages, as its who-won tests already did (#61).
  - **P5:** Stacked's 3-2-1 timing (#73) is Chrome only, as all `@game` tests.
  - **The fast tests skip moments that pass in a blink** on the fast clock (the 3-2-1, the pile, Dialed In's deciding reveal):
    the real-speed whole games still check each one.
  - **P8:** the banner is held at the middle of its fade while it's checked (`expectAccessible(…, { still })`), so
    its real colours are measured, and the check fails if there's nothing to hold (after the review).
  - **Stacked's smoke test on CI's Safari:** the last round's reveal (6.5 s: 0.8 s at 8×, 1.6 s at 4×) was gone before it was read;
    it's read before the fit checks.
  - **P7 on CI's Safari and iPhone:** a page behind the other one isn't drawn, so its score's count-up stood still
    (1.0 of 1.4). Each screen is brought to the front before its score is read.
  - **Decision 6:** after a "too quickly" refusal the browser sends your latest name again 1.1 s later if the room
    still has another, up to 3 times a change (a room that keeps refusing: no endless messages); however late the
    refusal comes back (after the review: a slow network).
  - **Colour Match's best of 7** (on the fast clock) flaked once on this PR's CI: it changed three settings 0.3 s
    apart, and the room ignores a second change within 250 ms of the last reaching it, so on a busy machine one was
    lost and Ready stayed off. Each choice now waits until the room has it, as the other settings helpers do.
  - **Stacked's counting keys on CI's iPhone:** a key pressed the moment counting opened was sometimes lost (the
    count stayed 0). The game set up its key listener after the screen was drawn, so a key in between reached the
    last screen's listener; on CI's iPhone, frames came 1–2 s apart. It's now set up before the screen is drawn
    (`useLayoutEffect`). No unit test can show the gap (the test renderer runs both at once); the evidence is CI's.
  - **Not fixed here (outside the spec's list):** video.spec's "camera problems" tests on CI's Safari
    (`NotAllowedError`/`NotReadableError` … Try again) needed a retry in 3 of this PR's runs; nothing here touches
    the camera.
  - **P10:** the one-off repeat job is `.github/workflows/repeat75.yml`, removed before merging.
  - **After the review** (independent, from the code and this spec): Suit Yourself's "a miss hands over" and "a
    reload mid-game" moved to real speed (a turn of a few seconds could time out under them); Colour Match's Lock-in press follows
    the clock (at 4× the room's 1 s grace is 0.25 s), but the screens' tenth-of-a-second ticks stay real (ticking 4×
    as often would load CI's slow iPhone), so time's up with a guess moved is tested at real speed only; one more room
    test each for Suit Yourself's picks and its time-out alarm on the fast clock; the lane check fails on any skip
    inside a game's file. Left at real speed on purpose (test-only, cosmetic): Suit Yourself's turn banner (1.7 s)
    and Stacked's 0.32 s slide.

## As built: the numbers (P10, P12)

**5 CI runs in a row on the final code** (run 50762349086, attempts 1–5, 2026-12-21; the one-off repeat job already
removed, so nothing else was running):

| Run    | Slowest browser shard | Slowest camera/sound shard | Whole run            | Retries                                                 |
| ------ | --------------------- | -------------------------- | -------------------- | ------------------------------------------------------- |
| 1      | 267 s (5/8)           | 264 s (1/4)                | 280 s                | none                                                    |
| 2      | 279 s (6/8)           | 251 s (1/4)                | 349 s                | 1: video.spec "camera problems" on Safari (not touched) |
| 3      | 294 s (8/8)           | 274 s (1/4)                | 305 s                | none                                                    |
| 4      | 280 s (7/8)           | 257 s (1/4)                | 290 s                | none                                                    |
| 5      | 261 s (2/8)           | 268 s (1/4)                | 277 s                | none                                                    |
| Before | 352–424 s             | 246–295 s                  | 313–422 s (unqueued) | 15 in 8 runs                                            |

- **P12:** the slowest browser shard went from 352–424 s to **261–294 s** (−25 to −35%): under the 240 s target
  **not met**. The whole run is 277–349 s (4.6–5.8 min; 4 of 5 under 5 minutes). The camera and sound shard
  (251–274 s) is now about as slow as the browser ones. The next lever is balancing shards by time (out of scope).
- **P10:** none of this PR's tests needed a retry in the 5 runs. One existing camera test (video.spec:462 on Safari)
  needed one, as it did in 3 earlier runs of this PR. The one-off job ran each game file 10 times (and the rename
  test 10 times) in Firefox, Safari and iPhone at 4×, no retries: all passed (run 50755883766: 40/40 and 10/10 each).
- **Decision 3:** 4×. 8× and 16×: see Changes.
