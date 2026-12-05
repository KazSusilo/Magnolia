# #16: Reliable browser tests, and specs for the earlier PRs

**Status:** Implemented in #16 (in review) · **PR:** #16 · **Tag:** `progress/16-test-reliability-and-specs`

## Goal

Two housekeeping jobs before the Shoot step, neither changing what the couple sees day to day:

1. The browser tests should pass whenever the code is right, even on a busy laptop. Twice now, desktop Safari
   never got the tests' stand-in bot check, so "Create booth" stayed greyed out and 33–48 Safari tests failed.
2. Every merged PR should trace back to a written promise, like #14 and #15 do, so specs are written after the
   fact for #1–#13.

## Promises

**Part A: the browser tests don't depend on a fragile trick**

- **P1. The stand-in bot check is served locally by the test setup**, not by intercepting Cloudflare's address
  inside the browser (the step Safari sometimes never finishes). The website is told where to load it from at
  build time, for the test run only.
  - Negative: a normal build (and the real site) loads only Cloudflare's own script, from Cloudflare's address;
    a **production build refuses to start** if the test-only address is set (unless it's the test build): a
    deploy that copied the test settings by mistake fails loudly instead of loading a script from elsewhere. Tests
    check the default and the refusal.
  - The one test that uses the **real** Cloudflare widget (`turnstile.spec.ts`) keeps doing so.
- **P2. A bot check that never loads no longer leaves you stuck.** Today a script that fails says so ("The human
  check couldn't load…" with **Try the check again**), but one that never arrives (what Safari hit) leaves "Checking
  you're a person…" forever and the button greyed out; real visitors on a bad network could hit this too. Now,
  after **15 seconds** without it, the same message shows, now also mentioning your connection: **"The human check
  couldn't load. Check your connection, and if you use an ad or tracker blocker, allow challenges.cloudflare.com.
  Then try again."**
  - Boundaries: at 14.9 s still waiting; at 15 s the message; Try again starts a fresh load and a fresh 15 s; a
    script that arrives late (after the message) is used and the message goes away.
  - Applies everywhere the check appears (Create, and the busy-network check on Join and the room page).
- **P3. Proof:** the full suite (`pnpm test:e2e`) passes **3 times in a row** locally, at least once while the
  laptop is deliberately busy (a CPU load running alongside), with nothing failing or retried; and on CI.

**Part B: specs for #1–#13** (docs only)

- **P4. Full specs** (the same template as #14 and #15) for the PRs that built features: **#1** home page,
  **#6** photobooth lobby, **#11** realtime rooms and abuse limits, **#12** the website joining rooms, **#13**
  video call. Each is written from that PR's description, `DESIGN.md`, `SECURITY.md` and the tests, and says
  plainly that it was written after the fact. Every promise points at the test(s) that prove it.
- **P5. Short entries** (what it did, why, where it's tested) for the setup PRs: **#2** security checks,
  **#4** release tags, **#5** release 0.1.0, **#7** alert fixes, **#9** test setup, **#10** design doc and dev log.
  (#3 was closed without merging; #8 is the open automatic release PR.)
- **P6. Untested promises get tests, in this PR:** any promise from #1–#13 that no test proves gets one here
  (written from the promise, black-box where possible). If the new test fails, that's a real bug: it's fixed
  here too, with the failing run shown first. Each spec's test plan then points at the new test. Anything that
  genuinely can't be tested automatically yet (real phones, real networks) is listed in `docs/TESTING.md`'s
  known gaps with how it will be checked. Where a spec disagrees with today's code (something later PRs changed,
  like Refresh room), the spec says what changed and in which PR.
- **P7.** The specs index (`docs/specs/README.md`) lists #1–#16.

**Housekeeping**

- **P8.** The DEVLOG gets #15's merge date. No "Co-Authored-By: Claude" lines in this PR's commits or description
  (the user's preference from now on).

## Not in scope

- New features. Rewriting old commits (the "Claude" contributor on GitHub comes from past commits; only the user
  can decide to rewrite `main`).
- The Shoot step. The waiting screen redesign.

## Decisions

| Question                                                                                | Answer (and who decided)                                                                                                                                |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #16 and #17 in one PR?                                                                  | Yes (the user): neither changes the app.                                                                                                                |
| Stuck bot check: how long before saying so (P2)?                                        | **15 seconds.** Cloudflare's script is small; on a slow phone connection it can take a few seconds, so less than ~10 s would cry wolf. The user agreed. |
| Missing tests found while writing the old specs (P6): add them in this PR or list them? | **Add them in this PR** (the user: this PR is for going back and fixing things: test gaps, specs, promises without tests).                              |

## Cost and abuse (the 5 questions)

- **Cost:** none. Test setup and docs; P2 only adds a timer and a message in the browser. Try again loads one
  small script from Cloudflare (free).
- **Finding things:** none. The test-only script address is set only for the test run (P1's negative case).
- **Bothering the partner:** none.
- **Growth:** none.
- **Many at once:** pressing Try again repeatedly loads the script once at a time (no pile-up).

## Test plan

| Promise | Tests                                                                                                                                         |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | e2e: the whole suite runs on the local stand-in (no browser-side interception left); a unit test: the default script address is Cloudflare's  |
| P2      | `Turnstile` unit tests (14.9 s / 15 s, failure, Try again, late load); e2e: a script that never arrives shows the message, Try again recovers |
| P3      | `pnpm test:e2e` 3× in a row (one under load); CI                                                                                              |
| P4–P7   | Review against each PR's description and tests; the index                                                                                     |
| P8      | DEVLOG; commit messages                                                                                                                       |

## Changes

- 2026-12-05: first draft, for the user to read before tests are written.
- 2026-12-05: agreed by the user: 15 seconds; promises without tests get their tests in this PR.
- 2026-12-05: while building: P2 reuses the existing "couldn't load" message and Try button (now with a 15 s limit and a word about your connection) instead of a new one.
- 2026-12-05: while building: the real-widget test asks the test page for Cloudflare's script (Cloudflare's
  widget won't start when loaded from another address); Try again asks for a fresh copy (Chrome reused the stuck
  request); the new tests found two real bugs, fixed here (pop-up focus; broken-% links got Next.js's 400 page).
- 2026-12-05: after the independent review: a production build refuses the test-only script address (unless it's
  the test build); a late error from a given-up script can't disturb the retry; the broken-link step only runs on
  booth links that contain a "%" (no extra work on every other booth page load).
- 2026-12-05: investigating the last Safari hang (the user: non-flaky, not retried): it came from the dev server
  (pages built on first visit, slow under load; its overlay and live reload), never seen on CI's production
  build. The browser tests now use the production build locally too (P1). P3 met: 6 full runs in a row, 255/255,
  including every core busy (load 140) and the unit tests alongside.
- 2026-12-05: after trying it: the user asked for Join to start on the code box whether or not a name is
  remembered (#06 P7 updated).
