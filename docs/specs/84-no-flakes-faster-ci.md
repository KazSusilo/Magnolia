# 84: No more flaky tests, faster runs

**Status:** Built, in review · **PR:** #84 · **PR title:** `ci: no more flaky tests, faster runs` (a `ci:` change: no release) ·
**Tag:** `progress/84-no-flakes-faster-ci`

## Goal

Since #75, **35 of 64 CI run attempts needed at least one test retried** before going green, and a run takes a
median **376 s** on **16 machines**. A test that passes only on its second try hides real bugs (one of them is in
the room: M2 below) and makes every PR slower to trust. This PR fixes every open flaky test at its cause, then makes
the run faster on fewer machines, in two measured steps, so that **no test ever needs a retry** and a run takes
**about 5 minutes or less** on **at most 10 machines** (plus CodeQL).

Words used below:

- **Flaky:** a test that sometimes fails and passes when tried again.
- **Retry:** Playwright running a failed test again in the same job (CI has allowed 2).
- **Shard:** one machine's share of the browser tests. The run is as slow as its slowest shard.
- **Worker:** one of the 2 test runners on a machine.
- **Quarantine:** a short list of tests taken out of the required checks for a few days while they're fixed.
- **Required check:** a check the "Protect main" ruleset insists is green before merging, matched by its name.

## What we measured (before)

From a read-only audit of every CI run since #75 (job and step times from GitHub's API, test times from each shard's
Playwright report, 5 full reports with traces):

| Measure                            | Before                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| A run, first job start to last end | median **376 s**                                                                                                |
| Machines per run                   | **16**: 14 CI jobs (checks, look, 8 browser shards, 4 camera/sound shards) + 2 CodeQL                           |
| Retries allowed                    | 2 (`playwright.config.ts`), 2 more in the camera/sound lane                                                     |
| Attempts that needed a retry       | **35 of 64**                                                                                                    |
| Shard balance                      | slowest shard about 1.5× the mean; camera/sound shards hold one browser each, so one of their 2 workers idles   |
| Unit job                           | shared, then web and realtime one after the other (`^test:coverage`): shared done at +137 s, the rest at +271 s |

## Promises

### Step 1: the flakes, each fixed at its cause

Never by a longer timeout, a retry, or a weaker check. For each: reproduced first where possible (Chrome and Firefox
on the laptop with `--repeat-each`; WebKit, iPhone and the camera/sound lane from CI's traces), then shown to hold
with `--repeat-each=10` or more (on the laptop for Chrome and Firefox; on CI, through a temporary job, for the rest).

- **P1. M2, the room's bug: a stale seat at the second Ready.** Today, if your partner's connection has gone quiet
  (nothing heard for 90 s, not yet closed) when the second Ready arrives, both Readys are kept but nothing starts,
  and nothing checks again when they come back: both screens wait until someone presses again. Every both-Ready step
  has it (`room.ts`: the lobby, Layout, Style, Done, Colour Match, Dialed In, Stacked, the Shoot's steps, Doodle's
  Finish and its end). The fix: **when a quiet seat is heard from again (any message, or sitting back down), the
  room checks both-Ready again** and moves on exactly as if the second Ready had just arrived, for whatever step the
  room is on. Tested first in the room's own tests:
  - Positive: both Ready while Sam's seat is quiet past 90 s (in either order: the quiet one pressed first,
    or Sam pressed and then went quiet); Sam's next message (or sitting back down) starts the step, once, on both
    screens; in every both-Ready step.
  - Negative: nobody quiet: unchanged. Still quiet: nothing starts. A Ready taken back while the partner was quiet:
    nothing starts when they return. A Ready that no longer fits (the step, pick, round or settings moved on): nothing.
  - Attack / races: a returning seat can't start anything its partner didn't agree to (only Readys the room already
    holds count, re-checked against the current step); a burst of messages from the returning seat starts it once;
    the same seat key in two tabs; the partner leaving instead of returning.
  - Cost: no new alarm, no new message type, no extra storage write unless the step actually moves on.
- **P2. Every open browser-test flake fixed at its cause**, each with its cause written in TESTING.md:
  `polish32r4.spec.ts:38` (Safari: "Choose layout" after Ready → Not ready → Ready; the 250 ms hover read),
  `doodle80.spec.ts:169` (WebKit/iPhone: no pair recorded / not through the local STUN stand-in; failing on `main`),
  `quality38.spec.ts:90` (Chrome camera lane: first frame 180p, not 720p within 3 s), `polishR5.spec.ts:186`
  (Firefox camera lane: the talking glow), `analytics52.spec.ts:42` (the Done Select), `video.spec.ts:462` (Safari:
  no video after Try again), `lobby67.spec.ts:95`, Firefox's `doodle80.spec.ts:247` ("both saves are the same PNG",
  Chrome-only on CI), and the realtime `deploy44.test.ts` flood tests.
  - `quality38`'s promise (720p within 3 s) stays. If a busy machine really starts the video low, **the app is fixed**
    (the call starts at 720p), not the promise. If the cause is truly the test's, the evidence is written down.
  - `deploy44`'s flood tests stop waiting for a fresh clock minute (up to 45 s today, and an unmerged branch waited up
    to 60 s). Instead they flood until the first refusal, note each response's clock minute, and check that exactly
    the limit (60 a minute per address; 300 per IPv6 /48) was accepted in the refusal's minute. No waiting.
- **P3. Retries: 1, and a flake fails the run, then 0.** After step 1: `retries: 1` with `failOnFlakyTests: true` everywhere
  on CI (the camera/sound lane too): a test that needed its retry turns the run red, and the retry's trace is kept
  (`trace: "retain-on-first-failure"`: the first failure's trace, the one that says why; the report uploaded on every
  run). If three runs in a row hold with no flake, it goes to `retries: 0`. **Final: `retries: 0`** (traces kept on
  failure, `failOnFlakyTests` kept as a guard), the last three runs passing with it.
- **P4. The quarantine, an escape hatch enforced by code.** `apps/web/e2e/quarantine.ts` holds a list of
  `{ test, issue, added, expires }` (the test's file and title, the GitHub issue tracking its fix, and dates).
  - A listed test doesn't run in the required browser jobs; it runs in a separate **non-required** job, only when the
    list isn't empty, with `--repeat-each=5` and no retries, so its flakiness keeps being measured.
  - A unit test in `pnpm check` **fails on every PR** once any entry is past its expiry, if an expiry is more than
    **7 days** after its added date, if an added date is in the future, if the issue isn't a link to this repo's
    issues, or if the test named isn't one Playwright lists (a renamed test can't stay quarantined unnoticed).
  - The list is **empty** when this PR merges. TESTING.md says when to use it and that nothing stays in it past a week.

### Step 2: speed, and fewer machines

- **P5. A whole run in about 5 minutes or less:** median ≤ 300 s, first job start to last job end, over the three
  final green runs (before: 376 s).
  - **Where it ended (the owner accepted about 5.5–6 min at 10 machines for now, 2026-12-25):** not met. The runs at
    10 machines took 340–409 s. What's left, per job, measured on CI:

    | Part of a job                                   | Seconds | Why it stays                                                                                          |
    | ----------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------- |
    | Container start (browser jobs)                  | 21–29   | Playwright's image, with the browsers' system libraries; installing them on a bare machine is slower  |
    | Checkout, pnpm, Node, install                   | ~20     | The pnpm store is already cached                                                                      |
    | The servers starting (browser jobs)             | ~26     | Playwright starts them one after another; the Next build itself is 3–4 s, so caching it saves nothing |
    | A browser shard's tests (6 shards, 2 at a time) | 198–287 | Bound by the processor: 3 at a time had cut machine time only 1581 → 1463 s, and starved Safari       |
    | A camera shard's tests (3 shards)               | 156–213 | One test at a time per browser on purpose (sound and camera); the fixed waits add up to only ~10 s    |
    | The checks job: format, lint, typecheck         | ~51     |                                                                                                       |
    | The checks job: unit tests with coverage        | 189–265 | The three packages side by side, bound by the processor; varies run to run                            |
    | The checks job: the look                        | ~58     | Its browsers cached; their system libraries still installed (14 s)                                    |

    All the work is about 2950 machine-seconds; over 10 machines that's 295 s even if perfectly balanced, so 300 s
    needs less work, not better packing (a reviewer is listing redundant tests: step 4).
- **P6. At most 10 CI machines** per run (before: 14), plus CodeQL. CodeQL's `actions` analysis (the workflow files)
  runs on a PR only when `.github/` changes; on `main` and weekly it always runs. `javascript-typescript` runs always.
- **P7. Zero retries used** in each of the three final green runs (Playwright's flaky count 0 in every job).
- **P8. No coverage lost beyond what's written here** (P10 is the one stated change), and no seeded-state shortcuts.
  - **Step 4 (the owner, 2026-12-25): these now run in Chrome only** (tagged `@chrome`, on the lane check's
    Chrome-only list), each the room's or the server's decision, with nothing a browser draws differently:
    - a third person told the booth is full (`rooms`): the room refuses them (its own tests); the message is drawn in
      the dialog's error spot, which every browser still draws (`photobooth-lobby`'s bad-code test);
    - wrong codes counting down, then the 15-minute block (`rooms`): the room's and the server's counting (its own
      tests, `security.test.ts`, `BoothDialogs.test.tsx`); the same dialog spot in every browser;
    - the tab title, exactly "Room · Magnolia" (`rooms`): plain text, nothing to draw;
    - the old link's 301, an old link never sending you elsewhere (`rooms`), the 404 and the security headers
      (`deploy44`): plain requests, no browser at all.
- **P9. The work, done faster:**
  - The unit job runs the three packages side by side (`^test:coverage` dropped from `turbo.json`; turbo still
    reruns web and realtime when `packages/shared` changes, by a transit task, so #58's cache fix holds), and
    shared's Stacked statistics run (`stackedMaker`) alongside its coverage run instead of after it.
  - The look (screenshot comparisons) moves into the unit job: one machine fewer, on the same GitHub machine image its
    pictures were made on.
  - The browser shards are **balanced by measured time**: a small checked-in script assigns tests to shards from a
    checked-in durations file (Playwright 1.66 has `--test-list` but no balancing by time), every test exactly once;
    a test it hasn't timed yet still runs (at the median time). One documented command refreshes the file from a CI
    run's reports.
  - **Two tests at a time per CI machine (step 3, the owner, 2026-12-26):** every browser lane runs 2 at once
    (Playwright's own default), not the 3 step 3 first chose. With 3, the machine ran out of processor: in the
    traces Safari's clicks waited 1 to 8 s for the page to be still, and once it didn't paint a page at all for 7 s,
    so two-person tests (booth-layout's P14, doodleEnd83's happy path) went past their 30 s, neither stuck. Capping
    only Safari at 2 (the first try, 2026-12-25) wasn't enough: the happy path ran out again beside a Firefox game
    smoke and another Safari test. Fixed at that cause, not with a longer timeout. 3 instead of 2 had saved only
    about 8% of machine time (1581 → 1463 s). The camera lane was already one test at a time per browser.
  - The camera and sound lane stays on **every PR**; its shards hold Chrome and Firefox tests together so both
    workers work (still one camera test at a time per browser), proven on CI with `--repeat-each` before relying on it.
  - The picture loops (`live62:56`, `live66:77`, `live73:80`, `live73:97`) run on Playwright's fake clock if the
    pictures run on JS timers (as `live83:110` already does); otherwise the reason is written down.
  - Fixed waits (`waitForTimeout`) for settling, anti-flicker and hover are replaced by waits for the real event
    (animations finished, via `document.getAnimations()`; the partner's screen showing the change; a ready attribute).
    Any that stay say why in a comment.
  - Random's "can land on it" tests (`live66:94`, `live73:110`) run in Chrome only: where Random lands is the room's
    decision, tested in the room's own tests; the roll's display stays checked in every browser (`live58:49`,
    `lobby67:204`, `:237`, `live83:136`). The lane check enforces it.
  - The dead branch in `stacked71.spec.ts:227` goes.
- **P10. iPhone runs at the iPhone's size.** The iPhone lane no longer runs tests that force a laptop window
  (23 files set 1280 × 800: there the iPhone lane was Safari again, about 408 s a run). The games' smoke tests run on
  the iPhone **at its real size** instead (new phone-size coverage). The lane check enforces both. What's lost, said
  plainly: the touch / no-hover checks inside those laptop-size tests (`polish32r4:74`, `polishR5`'s `mouse()`
  branch) move to a phone-size test or are listed as lost.
- **P11. A fast call stuck at 720p asks again** (added by the owner, 2026-12-24, after `quality38`'s step-up test
  missed 1080p on CI). Chrome's estimate of your upload settles once, early, and then stays put while the call sends
  less than its cap allows; if it settles under the 4.5 Mbit/s step-up, the call stays at 720p for good (measured:
  3 calls in 30). So, from 10 s into a call at 720p with the estimate between the 720p cap (2.5 Mbit/s) and the
  step-up, the 720p cap goes up to 6 Mbit/s for 3 s at the same size, so Chrome measures again; the usual rule (over
  4.5 for 5 s) then decides. `stepUpOverBps` is unchanged.
  - Bounded: at most 3 probes a call (at 10 s, then 20 s and 40 s after the last ended); ended early when the
    estimate leaves that range or goes missing; a new call or the camera back on starts again.
  - Skipped: phones; a relay, or a route not known yet; an estimate under the 720p cap (a poor connection); after a
    step down in this call; once the camera refused 1080p.
  - Never steps a slow connection up: a probe never changes the size; only the usual rule does.
  - Cost: at most (6 − 2.5) Mbit/s × 3 s ≈ 1.3 MB more per probe, under 4 MB a call, directly between the browsers
    (free). No relay exists yet; if one did, these bytes would bill, which is why probes skip it.
  - Tested first in `quality.test.ts` (when it fires, its limits, what it skips, boundaries), `peer38.test.ts` (the
    cap, the route), `call.test.ts` (the wiring), and `quality38.spec.ts`'s step-up with `--repeat-each=30` on CI.

## Not in scope

- Building the site once and sharing it between shards (measured in #75: slower).
- Caching Playwright's container image (the audit: not worth it).
- Changing the ruleset's required checks: the owner does that from the names listed in the PR description.
- Running the camera/sound lane, Safari or iPhone on the laptop (owner rule: CI runs them).
- New features; any product change beyond M2 and a 720p start if `quality38` proves one is needed.

## Decisions

| Question                                | Answer (and who decided)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One PR or several?                      | **One PR, built in two steps** (flakes, then speed), CI measured after each, so the numbers are clear. (owner-approved)                                                                                                                                                                                                                                                                                                                                                                                                               |
| The goals                               | **No test ever needs a retry; a whole run about 5 min or less; at most 8–10 CI machines** (CodeQL's 2 extra is fine; its `actions` analysis only when `.github/` changes, if possible). (owner-approved)                                                                                                                                                                                                                                                                                                                              |
| How are flakes fixed?                   | **At the cause, never by loosening or retrying.** (owner-approved)                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Retries                                 | **`retries: 1` with `failOnFlakyTests: true` after step 1** (a flake turns the run red but leaves a trace); traces kept on failure; **`retries: 0` if it holds**. The final choice is written here. (owner-approved)                                                                                                                                                                                                                                                                                                                  |
| A test that can't be fixed in time?     | **Quarantine, enforced by code**: a checked-in list with an issue and an expiry ≤ 7 days; skipped in the required jobs, run in a non-required job (`--repeat-each=5`, no retries); a unit test fails every PR once an entry has expired; **empty at merge**; documented in TESTING.md. (owner-approved)                                                                                                                                                                                                                               |
| iPhone at laptop size                   | **Dropped**; the iPhone smoke tests run at the iPhone's real size instead; a touch/no-hover check kept somewhere covered, or what's lost said plainly. (owner-approved)                                                                                                                                                                                                                                                                                                                                                               |
| `quality38` (720p within 3 s)           | **Investigate; if a busy machine really starts low, fix the app** (start at 720p), never loosen the 3 s. If test-only, explain with evidence. (owner-approved)                                                                                                                                                                                                                                                                                                                                                                        |
| The camera/sound lane                   | **Stays on every PR**; fuller shards (Chrome and Firefox together), proven with `--repeat-each` on CI first (it can't run on the laptop). (owner-approved)                                                                                                                                                                                                                                                                                                                                                                            |
| M2                                      | **Fix it**, test-first in the room tests: when a quiet seat comes back, re-check both-Ready (and any other correct fix). (owner-approved)                                                                                                                                                                                                                                                                                                                                                                                             |
| `deploy44`'s minute                     | **No waiting for a fresh minute**: flood until the first refusal and count the refusal's minute exactly. (owner-approved)                                                                                                                                                                                                                                                                                                                                                                                                             |
| Speed items                             | Drop `^test:coverage`, run `stackedMaker` alongside; balance shards by measured time; fake clock for the picture loops; real-event waits; Random's landing in Chrome only (roll display everywhere); the look folded into the unit job; the dead `stacked71` branch removed. **Not** done: build once and share; cache Playwright's image. (owner-approved)                                                                                                                                                                           |
| Coverage                                | **No loss beyond what's stated; no seeded-state shortcuts.** (owner-approved)                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The games' settings lost inside the gap | **Fix it in the app, test-first**: paced and resent after the room's 250 ms gap like the other choices, the latest only; check every other client path to a gap-limited message. (owner-approved, 2026-12-24)                                                                                                                                                                                                                                                                                                                         |
| The bars on a busy sender (`polishR5`)  | **Keep the app as it is**: a partner whose own processor holds their picture back ("cpu") may show "Your connection: okay". The bars test accepts that outcome only when the sender's own statistics said, in the last 5 s, "cpu" or under 20 frames a second (widened by the owner the same day, after CI showed slow sending more often than "cpu"); bars that stay while the sender is at full speed still fail (mutation-tested, before and after the widening). Written in DESIGN as a known limitation. (the owner, 2026-12-25) |
| P5 at 10 machines                       | **About 5.5–6 min accepted for now**; P5 recorded honestly with the breakdown of what's left. (the owner, 2026-12-25)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `quality38`'s step-up (1080p)           | **Fix the app (option c)**: a call stuck at 720p briefly raises its cap so Chrome measures again, bounded, never on a relay, a phone or a poor connection; `stepUpOverBps` unchanged. (the owner, 2026-12-24)                                                                                                                                                                                                                                                                                                                         |

## Cost and abuse (the 5 questions)

- **Cost:** CI minutes are free for public repos; this uses fewer machine-minutes per run (16 machines → at most 10
  - CodeQL). The quarantine job runs only when the list isn't empty. A temporary repeat job used to prove the fixes
    is removed before merge. M2's fix adds no alarm, no new message and no storage write unless a step moves on, so a
    quiet room still costs nothing.
- **Finding things:** nothing new reachable; the test-only settings stay refused by a real build (`buildChecks.ts`).
- **Bothering the partner (M2):** only Readys the room already holds count, re-checked against the current step, so
  a returning partner can't start anything the other didn't agree to, and can't make it start twice.
- **Growth:** the shard balancer takes any number of tests; new tests run before they're timed.
- **Many at once (M2):** both pressing at once, the quiet one coming back in the same instant as a Ready taken back,
  two tabs with one seat key: tested in the room's tests.

## Test plan

| Promise | Tests                                                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | `apps/realtime/test/staleReady84.test.ts` (every both-Ready step; each order; negatives; races)                                                                                             |
| P2      | each flaky test itself, `--repeat-each=10+` (laptop for Chrome/Firefox; a temporary CI job for WebKit/iPhone/camera lane); `deploy44.test.ts`                                               |
| P3      | `apps/web/src/lanes75.test.ts` (the config's retries and `failOnFlakyTests`); CI runs                                                                                                       |
| P4      | `apps/web/src/quarantine84.test.ts` (expiry, the 7 days, the issue link, the test exists; the config skips listed tests in the required projects and runs only them in the quarantine mode) |
| P5–P7   | the three final CI runs, measured from GitHub's API and the Playwright reports (the table in the PR)                                                                                        |
| P8, P10 | `lanes75.test.ts` (every test still in at least the browsers it was in, except P10's stated change; laptop-size files not on iPhone; smoke tests on iPhone at its size)                     |
| P9      | `apps/web/src/shards84.test.ts` (every test exactly once, balance within a bound, unknown tests included, deterministic); `lanes75.test.ts` (Random's landing in Chrome only)               |
| P11     | `apps/web/src/features/call/quality.test.ts`, `peer38.test.ts`, `call.test.ts`; `e2e/quality38.spec.ts` `--repeat-each=30` on CI                                                            |

## Changes

- 2026-12-24: drafted.
- 2026-12-24, step 1 (each cause in TESTING.md): M2 fixed in the room (`recheckReady`). Two more app bugs found and
  fixed: the website timed the room's 250 ms gap from when it queued a change, not when it left, and a change the
  room refused as too quick was lost (`lobby67`, `polishR5`'s halo); `quality38`'s 180p start (the call kept its size
  only once connected; now from the first frame). Doodle saves only the picture's own PNG chunks (Firefox added a
  private one per page). The style tests' pretend clock moved a year ahead (it started at noon on the day it ran,
  and became the past that afternoon). WebKit's Doodle check asks for the stand-in on the pair used (WebKit stops
  gathering once connected). Proof: 14 machines, 396 s, zero flaky; the temporary job's WebKit, iPhone and camera
  runs 10 times each, all passing.
- 2026-12-24, **a real bug players could hit** (the owner: "fix it in the app"): in Colour Match, Dialed In and
  Stacked, two quick clicks on a setting inside the room's 250 ms gap left your partner seeing the first. The
  settings are now paced and resent like the other choices, the latest only; your local time too (the room dropped
  it without a word; it now says "too quickly" with `about: "time"`, and the website sends it again). Shown failing
  first (unit, room and a browser test: Best of 3 then Best of 7, Sam sees 7), then the tests' 300 ms waits that hid
  it were removed. **Every client path to a gap-limited room message, checked:** the activity pick, layout, frame
  and colour (paced, resent); names (resent since #75); the games' settings and time (now paced, resent); Ready,
  Select, Done, the games' locks, Suit Yourself's picks and Stop (no gap, by design: two at the same instant must
  both count); Random (a 3 s gap, refused with a notice: an action, not a choice, so never resent); Swap sides and
  Back (dropped inside the gap on purpose: a toggle and an action, against double clicks).
- 2026-12-24, step 2: 7 browser shards balanced by time, 2 camera/sound shards holding Chrome and Firefox; the look
  in the unit job; the three packages' unit tests side by side (three heavy tests got time budgets, 30 s, their CI
  times written beside them); CodeQL's workflow analysis only when `.github/` changes; the iPhone at its size
  (`@phone` and smoke tests; a new touch check: a tap leaves no hover behind). Kept on purpose, said in comments:
  Random's waits that prove nothing happens for a while, the room's deliberate gaps. Dialed In's fixed 700 ms and
  Stacked's waits now wait for the screen coming in (`settled`, which leaves out a countdown or the reveal's pops:
  waiting for those made Stacked's smoke test 60 s instead of 37).
- 2026-12-24, step 2's CI found three more, each fixed at its cause: a Select sent before the other screen showed
  both picks (the tests wait for "You both picked" on every screen); **on a phone the connection note ran off the
  screen** on a narrow tile (an app bug: now at most its tile's width; a test makes the connection weak on purpose,
  seen failing by 64 px first); and `quality38`'s step-up, P11 above (the owner chose the fix). A first probe at
  1080p's 4 Mbit/s cap didn't help (30 runs: the 3 calls stuck at 4.2–4.3 stayed stuck, Chrome measuring only up to
  a cap above its estimate), so the probe's cap is 6 Mbit/s.
- 2026-12-24, step 3 (the owner: "reach P5 at 10 machines or fewer by cutting the fixed cost and the camera lane"):
  measured every job's steps first. 3 browser tests at a time per machine (the camera and look projects still one
  at a time each), 6 browser shards and 3 camera shards (10 machines with the checks job), shards from a 3-at-a-time
  run's times. Not done, measured: caching the Next build (3–4 s cold), shortening the camera tests' fixed waits
  (~10 s in all). Two more flakes found on CI and fixed at their causes: the room's flood tests counted on the
  machine's clock (it now stands still for the burst), and the bars on a busy sender (the owner's decision above).
  P5 not met; the breakdown is under P5.
- 2026-12-25, step 4 (the owner approved a separate reviewer's high-confidence list, 22 items; the medium list and
  the dead-branch cleanups wait for the new times): tests that checked what another test already checks, merged
  (every check moved into the receiving test first) or removed (the "still covered by" test read first):
  - merged: lobby67's P2 into P3's tests at its 3 sizes; booth-layout's "both press Ready" and "a new booth"
    (Classic and host-left on both screens, now asserted directly for Sam too) into P9, and its "grows from 1440 px"
    into the sizes test; the rename's "who's here" line into rooms' tag test; polishR5's P8 into P1's dark room;
    round2's P30 into revamp's local time; round3's P41 into round2's P25; revamp's P15, lobby's P1/P3 and round2's
    P23 ("panel wider") into polish32's P10, P11; live66, live73 and live83's home grids into home.spec (card order,
    the columns, each card's line), and home's "every card is a link" into its grid test;
  - removed: revamp's P14 (polish32, lobby67); video's NotFoundError and NotReadableError cases (the same alert and
    Try again as NotAllowedError; their words in the unit tests); the camera lane's "each sees the other" (the next
    two tests); stacked71's one round (the whole game's first round); live62's first turn (suitYourself61);
    photobooth-lobby's card and short code, rooms' /room/CODE, deploy44's tidied and broken links (home,
    createBooth, photobooth-lobby, BoothDialogs);
  - Chrome only: the four in P8 above;
  - on a touchscreen only: polishR5's tap check (with a mouse it was P4–P6's hover checks again).
- 2026-12-26, list 2 (the owner approved part of the reviewer's medium list). Each check moved before its test
  went, or the test that still covers it read first:
  - merged: lobby67's eight P3 sizes into one lobby resized to each (lost: each size loaded fresh); booth-layout's
    Swap sides into P14's room; Suit Yourself's who won at 1280 and 1200 into the smoke and the 1200 test; Doodle's
    Not now into the Clear test's room; lobby's P4 (cameras 385+ wide, the same alone and together) into lobby67's
    1280 × 800 cameras test; lobby67's Random in Versus into its Random in Co-op room; round2's P24 preview into
    booth-layout's layout test (its 1280 × 800 positions are booth-layout's P2 at 1280 × 720 and the rest);
  - the camera lane: instantStop34 into polish32r4's P46 (your partner's countdown gone within 0.5 s, both keep the
    photo); round3's P41 into polish32's shoot test (the same cameras on Get ready and in the shoot; now with the 2
    cut, not the default); harden42's P2 into P46 (camera button gone in the countdown, back after Stop); video's
    own-tile glow into the partner-glow test (quiet while muted) and the colour test (glows once unmuted);
  - trimmed: photobooth-lobby's link-opened pop-up closing to 2 of its 6 rounds; "shared links" to its "No room
    here" step (lowercase links and /photobooth/nope are rooms.spec's P6 tests);
  - removed: lobby's P9 (gone and back on Layout): booth-layout's P14 checks the same on Shoot, rooms.spec closing
    the tab (lost: that exact combination);
  - skipped: M7, Doodle in the lobby's Co-op tab, Chrome only: no other browser test checks the Co-op list itself
    (lobby67's Random in Co-op only checks where it lands), so it stays in every browser. M2, M3, M5, M9 as the owner
    said.
- 2026-12-26, a Pick bug found by a final run: two photos clicked before the room answered the first both named slot
  1, and the room kept only the first (Next stayed off). Pick now remembers its own moves into empty slots until the
  answer or 2 s; tested first (four new tests, one guarding the clearing), five of six mutants caught. No new message.
- 2026-12-26, two tests at a time per CI machine (the owner): Safari alone at 2 (2026-12-25, chosen over a 60 s
  budget, which step 1 rules out) still let doodleEnd83's happy path run out of processor once in two runs (the
  trace: no paint for 7 s, a click waiting 7.8 s), so every browser lane is at 2 now (P9 above). The lane check
  demands it (seen failing first against 3).
- 2026-12-25, the bars (the owner): a stuck bar is also accepted when the sender sent under 20 frames a second in
  the last 5 s, not only for "cpu" (CI's records: 8 to 13 frames a second at full size, the reason "none"). At full
  speed it still fails: the planted never-hide bug was caught again in Chrome and Firefox. DESIGN's known limitation
  says "fewer frames or a smaller picture".
- 2026-12-25, step 4's CI found two more: **a room bug** (a message just after a timed round's time was up, before
  its alarm ran, moved the alarm to the 8-hour cap: the round never ended; found by logging the room's alarms on a
  temporary CI job, 17 of 30; fixed test-first for every timed game, at most one extra alarm per message while a
  deadline is due and not yet handled), and the phone note test measuring a note mid-redraw. The next run: Suit
  Yourself's P12 sizes waiting for the fast clock's 0.75 s opening note (they wait for the cameras now).
- 2026-12-24, the independent review: no test weakened without saying so. Acted on: P1 now tested in every
  photobooth step (Shoot, Pick, Style, Done's Go again) and a game's Next round, and "never twice" checked after
  more messages from both; the spec's trace setting and test path corrected; the times refresh takes only the
  required jobs' reports. Accepted: a second Ready that doesn't fit, sent while you're already Ready, replaces the
  remembered one, so that case doesn't recover (the real screens send Not ready between); a quarantined test is
  skipped in every browser; the lane check doesn't compare with `main`'s list (no test moved lanes here); "Your
  Doodle" is checked by the unit tests only (the browser helper waits for the picture so it works on phones).
