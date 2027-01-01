# Testing

How Magnolia is tested, when to add tests, and how we decide a change is tested enough.
(How to _run_ the tests is in the [README](../README.md#testing).)

## When tests run

| When                  | Who / what                                 | What runs                                                                                                                                                                                                                                                                 |
| --------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| While building        | Developer                                  | Tests for the code being changed, re-run as you go                                                                                                                                                                                                                        |
| Before pushing        | Developer                                  | `pnpm check` (format, lint, types, all unit/integration tests with coverage) and `pnpm test:e2e`                                                                                                                                                                          |
| Every PR push         | GitHub Actions                             | The fast lane (#85): format, lint, types, the heavy tests, the repo-wide checks and the look on one machine; the unit and integration tests with coverage on another; plus CodeQL. A package nothing changed in replays its last pass (the turbo cache)                   |
| When a PR is ready    | GitHub Actions                             | Also the full browser tests in 4 browsers (6 machines for the everyday tests, 2 for the camera and sound lane), on marking it ready and on every push after. Merging needs them ("Full browser tests"); a PR into `main` that changes only docs or the version skips them |
| Every merge to `main` | GitHub Actions                             | Everything, nothing replayed, plus CodeQL on `main`                                                                                                                                                                                                                       |
| Every night           | GitHub Actions                             | Everything on `main`, nothing replayed; a red night opens (or comments on) one `nightly-red` issue                                                                                                                                                                        |
| Ongoing               | Dependabot, CodeQL weekly, secret scanning | Vulnerable dependencies, new security rules, leaked keys                                                                                                                                                                                                                  |
| Before merging        | A human                                    | Using the running app: does it look and feel right?                                                                                                                                                                                                                       |

## Kinds of tests

| Kind              | Tool                                         | Checks                                       | Lives in                             |
| ----------------- | -------------------------------------------- | -------------------------------------------- | ------------------------------------ |
| **Unit**          | Vitest                                       | One function on its own                      | `*.test.ts` next to the code         |
| **Component**     | Vitest + Testing Library (jsdom)             | One piece of UI and how it behaves           | `*.test.tsx` next to the component   |
| **Integration**   | Vitest in the real Workers runtime           | The realtime server and its Durable Objects  | `apps/realtime/test/`                |
| **End-to-end**    | Playwright (Chrome, Firefox, Safari, iPhone) | Real browsers clicking through the app       | `apps/web/e2e/`                      |
| **Two-person**    | Playwright, one browser profile per person   | Create/join/leave/rename with real servers   | `apps/web/e2e/rooms.spec.ts`         |
| **Accessibility** | axe (inside Playwright)                      | Contrast, labels, keyboard use (WCAG 2.1 AA) | `apps/web/e2e/accessibility.spec.ts` |
| **Media**         | Playwright, fake camera and mic, two people  | Real video and real sound arriving           | tests tagged `@media`                |

**One command runs everything** (`pnpm test:e2e`), with no rerunning things by hand. Tests tagged `@media` (two
people, fake camera and mic, measuring real sound) get their own lane: one at a time per browser (Chrome,
Firefox), next to everything else running in parallel, with one automatic retry that the report shows as
"flaky" (never hidden). Why: sound processing starves on a busy computer. Four at once next to the other browsers
on an overloaded laptop missed sound sometimes; alone, one at a time, they always passed (27/27, and 3 full runs
of 160/160 at load averages up to 29).

**On the owner's laptop, browser tests run in Chrome and Firefox only** (`pnpm exec playwright test
--project=chromium --project=firefox`, both muted by `--mute-audio` and the silence helper); CI runs the rest:
Safari, iPhone and the `@media` lane. Why (#73): Playwright's Safari has no fake camera or mic and no mute, so a
test that turns the camera on opens the Mac's real microphone, which switches Bluetooth headphones into call mode
and silences whatever else is playing. Seen once, during a full local run; CI's clean machines have no headphones.

**The browser tests run against the production build, locally as on CI** (`next build` into `.next-e2e`, then
`next start`; seconds once cached). Until #16 they used the dev server locally, which builds each page the first
time it's opened (over a minute on a busy laptop, with the buttons drawn but not yet working) and adds its error
overlay and live reload: every mass Safari failure happened there, never on CI. Proof: 6 full runs in a row,
255/255 each, including every core busy (load 140) and the unit tests running alongside; and a run takes ~77 s
instead of ~108 s.

**The human check in the browser tests is a local stand-in** (`apps/web/e2e/fake-turnstile-server.mjs`, on
127.0.0.1:3199, started by Playwright; the test build loads it via `NEXT_PUBLIC_TURNSTILE_SCRIPT_URL`). It used to
be swapped in by intercepting the browser's request to Cloudflare, a step desktop Safari sometimes never finished
on a busy Mac (33–48 Safari tests failing at once). Proof (#16): the full suite 3× in a row, 255/255 each time,
the third with every CPU core kept busy (load average 132). The one real-widget test (Chrome) asks the test page
for Cloudflare's own script.

**Promises are named in test titles** (`"#11 P22: …"`): `grep -rn "#11 P" apps packages` lists every test of a
spec. #16 added the tests the earlier specs were missing (see each spec's "Tested since #16").

**A warm-up before the browser tests** (`apps/web/e2e/global-setup.ts`): one throwaway booth is created through
the real lobby first. The servers count as "up" as soon as `/health` answers, which loads neither the rooms nor
the rate limiters; with fresh storage every run, the very first create on a CI machine sometimes took longer
than a test waits, so the first test or two needed a retry (2 of 12 runs). **CI keeps the Playwright report
(with traces of retried tests) on every run**, not only failed ones: a test that passed on its retry is still a
problem to find.
| **Static** | TypeScript, ESLint, CodeQL | Type errors, code smells, security patterns | runs on every check |

## When to write a test

1. **New behavior someone relies on → a test that fails if it breaks.** Use the lowest level that can prove it:
   logic → unit; one screen's behavior → component; a journey across pages or the server → e2e / integration.
2. **Every bug → first a test that reproduces it, then the fix.**
3. **Every rule or security boundary → test both sides and the attack.** E.g. the 30th room is allowed, the 31st
   is blocked, and a forged request is rejected.
4. **Every user journey → one e2e happy path plus its main failure paths.**
5. **New page or pop-up → add it to `accessibility.spec.ts`.**
6. **Don't test:** styling details (humans review those), third-party libraries, things TypeScript already guarantees.

**How the e2e tests run:** Playwright starts its own website (port 3100, built into `.next-e2e`) and realtime
server (port 8788, fresh state every run), so they never mix with `pnpm dev`. The realtime server uses
Cloudflare's always-pass Turnstile **test** secret and `LOCAL_DEV_IP_LIMITS_PER_DEVICE`, because every test
browser comes from 127.0.0.1 and would otherwise trip the per-network limits (the switch only works on a
localhost server; see `apps/realtime/src/identity.ts`). The browser side uses a stand-in Turnstile script
(`e2e/fixtures.ts`); `turnstile.spec.ts` checks the real widget once in Chrome.

**Progress screenshots:** `cd apps/web && SCREENSHOTS=../../docs/progress/<PR>-<name> pnpm exec playwright test screenshots --project=chromium --project=iphone`.

## Is it tested enough? (every PR)

A PR is tested enough when **all** of these are true:

1. Every acceptance criterion in the PR description has a test next to it (the table in the PR template).
2. Coverage didn't drop below the minimums, and any untested lines are deliberate (CI's coverage summary).
3. Risky code (input, server, limits, secrets) has "should be blocked" and abuse tests.
4. E2E passes in all four browsers (a game's `@game` tests in Chrome, its smoke test in all four: #75).
5. The accessibility scan passes for any new or changed page.
6. A human has used the change in the running app.

Coverage minimums live in each package's `vitest.config.ts`. Raise them when coverage improves; never lower
them to make a PR pass without saying why in the PR.

## The 5-question review (every PR that touches the server, limits, or rooms)

Before calling a PR done, ask these about **everything it adds**, imagining both a normal couple and someone
trying to abuse it. Fix what you find, or write it down as an accepted risk in `docs/DESIGN.md`.

1. **Can it cost us money or use up the free tier?** (requests, storage, TURN, third-party calls; what if a
   script does it 10,000 times?)
2. **Can it be used to find things?** (guess codes, learn who's using Magnolia, read someone's key or name)
3. **Can it bother or lock out the partner?** (spam their screen, kick them, take their seat)
4. **Will it still work when we grow?** (4-person rooms, accounts, more activities, the mobile app)
5. **What happens when many things happen at once?** (two people in the same instant, a server restart,
   everyone reconnecting together, two tabs)

For bigger PRs, also get an **independent review**: a fresh reviewer (or agent) gets the diff and the intended
security model, not our conclusions, so it isn't anchored on what we think is fine.

Then **mutation-test the risky parts**: break the code on purpose (skip a check, remove a limit) and make sure
a test fails. A deliberate bug that no test catches means a missing test.

## Ready to merge?

A PR is ready to squash-merge when all of these are true:

1. **It does what it promised:** every item in "What" has a test next to it (the acceptance-criteria table).
2. **You tried it yourself:** the main happy path plus two or three "what if"s, on desktop and phone if it's UI.
3. **All checks are green** on the PR's Checks tab.
4. **The tests catch deliberate bugs** (mutation testing), run only after every test passes.
5. **The 5-question review** was done, and for risky PRs an **independent review**.
6. **Known gaps are fixed or written down** (DESIGN.md: known risks, deploy checklist, later).
7. **0 repo-wide security alerts.**
8. **Docs updated:** devlog entry, screenshots, design decisions.
9. **You'd be OK if it went live as is**, or what's missing is planned for a named later PR.

You'll never be sure every edge case is covered; that isn't the bar. Merging to `main` is low-risk before deploy
(nothing is live, and any PR can be reverted).

## Known gaps and when they get covered

| Gap                                                                                                                  | Covered by                                                      | When                       |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------- |
| Video on Safari / iPhone                                                                                             | Hand-testing (Playwright's Safari has no test camera)           | Deploy PR (real devices)   |
| Layouts changing by accident                                                                                         | Screenshot comparison tests                                     | Once the booth UI settles  |
| Real iPhones, mobile data, strict networks                                                                           | Manual release checklist on real devices                        | Before v1.0                |
| Many users at once                                                                                                   | Load test against the realtime server                           | Before v1.0                |
| Attacks on the live site                                                                                             | OWASP ZAP scan + manual attack pass                             | Deploy PR                  |
| Bugs nobody thought of                                                                                               | Error monitoring in production                                  | At launch                  |
| Video, sound and the glow on Safari / iPhone; Safari's camera prompt; "Tap to hear"; the camera light going out      | Hand-testing on an iPhone and a laptop (the deploy checklist)   | Deploy PR (preview deploy) |
| Phones switching Wi-Fi ↔ mobile data mid-date; a phone locked over 90 s coming back to its seat                      | Hand-testing on real phones                                     | Deploy PR                  |
| In-app browsers (Instagram, WhatsApp) that block storage: the creator stays host                                     | Hand-testing                                                    | Deploy PR                  |
| The real Cloudflare human check on Safari/iPhone (the real-widget test is Chrome only)                               | Hand-testing                                                    | Deploy PR                  |
| Doodle over Cloudflare's real STUN (the browser tests use a local stand-in instead, #80)                             | Two real iPhones (Safari) drawing on a preview deploy           | Before Doodle is live      |
| Doodle's pictures on real phones (#82): HEIC-shot photos saved as JPEG, iOS canvas memory, paste on a phone          | Hand-testing on an iPhone and an Android phone (preview deploy) | Before Doodle is live      |
| Doodle's two saves byte-for-byte in Firefox (#80's test, Chrome-only on CI): two Firefox windows save one byte apart | Looking at why (Firefox's PNG encoder, or the drawing)          | Part 3                     |
| The brake's analytics query (#40): its field names are unverified (tests use a fake answer)                          | Checking it against the real account                            | Deploy PR (#42)            |
| The rate-limit counters' (`Limiter` objects') own awake time (#40)                                                   | Cloudflare's dashboard (not measurable locally)                 | Deploy PR (#42)            |

### #17 (the Shoot step)

- **The shoot in real browsers:** `e2e/shoot.spec.ts` (Chrome's fake camera, the `@media` lane): both screens
  count together and go to Pick; 1 by 1's button turns into Stop and back; Swap greys out at the "1"; a partner
  leaving stops it; a photo survives leaving and coming back (the only test of the real IndexedDB, which jsdom
  doesn't have: unit tests use a stand-in store).
- **The room's clock is faked** in the server and screen tests (`vi.spyOn(Date, "now")`, `vi.useFakeTimers`), so
  "10 s later" is exact and the 1 s boundaries (0.9 s / 1.0 s) are tested on both sides.
- **The human check in tests** is verified by the local stand-in (`/siteverify` on `127.0.0.1:3199`), not Cloudflare
  over the internet: that wait had hung "Create booth" past 5 s.
- **Known gaps:** Safari and Firefox have no fake camera in our lanes, so the shoot's browser tests are Chrome only.

### #52 (stats and the privacy page)

- **A stand-in for PostHog:** the browser tests' build has a pretend project key and sends its stats to the local
  stand-in (`apps/web/e2e/fake-turnstile-server.mjs`, on 127.0.0.1), which keeps them and hands them back at
  `/posthog-events`. Nothing reaches PostHog from a test. Only that address may replace PostHog's (a real build
  refuses it), and only there is PostHog's bot filter off: headless test browsers look like bots, so PostHog dropped
  every event (found by the first run of the whole-date test).
- **The leak test** (`e2e/analytics52.spec.ts`): a whole date in two browsers, then every event the stand-in got is
  searched for the code, both names and every value either browser keeps (seat keys, device ID); no cookies, nothing
  of PostHog's in storage.
- **The server's summary** is caught by mocking `fetch` inside the Workers runtime (`test/analytics52.test.ts`).
- **Gaps:** PostHog's own settings (discard IP, location off) are checked by hand at the setup; route detection
  (`direct`, `through-a-router`, `relay`) reads the browser's connection stats, tested with a pretend link only (the
  fake camera's calls are always direct); `page_speed`'s layout-shift number is only measured in real browsers.

### #48 (pre-launch fixes)

- Cloudflare's in-memory limits (`ratelimits` in `wrangler.jsonc`: FLOOD, BOT_FAILS, CHECKS, REJOINS and their
  `_WIDE` copies) count per clock minute on the real clock, which the tests' pretend clocks can't move. So
  `apps/realtime/vitest.config.ts` makes each one roomy in the tests, and adds a copy with the real numbers, read from
  `wrangler.jsonc` itself, as `<NAME>_REAL`. The tests of those limits swap it in (`callWith(realLimits("FLOOD"))`), or
  a stand-in that says no after N (`fakeLimit(10)`), so a refusal at a limit is tested without waiting a minute.
- `countingLimiters()` swaps in a LIMITER that records each counter call: "a refused check wakes no counter" is
  tested by the calls, not just by what's stored.
- Strangers' connections are tested through the WebSocket too (their "hello" mustn't use the couple's time), and the
  strangers' count across the room leaving memory (a fresh `Room` on the same storage).
- The photo channel: a copy "handed over" isn't "arrived"; the tests play a partner who never confirms, one who
  confirms then says "missing", and one who cuts copies off and reconnects.

### #44 (going live)

- The browser tests run against the **static site as Cloudflare serves it**: `next build` exports the files, and
  Cloudflare's own local server (`wrangler dev` with `apps/web/wrangler.jsonc`) serves them with the real address
  rules (`public/_redirects`) and security headers (generated `_headers`). `e2e/deploy44.spec.ts` checks the room
  links and the headers in Chrome, Firefox and Safari.
- Don't run the browser tests while `pnpm dev` is running: Next's build cache is shared (`.next`).
- `apps/realtime/test/deploy44.test.ts` reads `wrangler.jsonc` itself (no preview addresses, no per-request logs,
  the flood limits) and drives the flood limit for real (Cloudflare's local server has the rate limiter).
  The limiter counts per **clock minute** (windows start at :00), so a flood test that crossed :00 saw the count
  start again and the "one over" request pass (CI on `main` failed once this way, 2026-12-13). Each flood test now
  starts early enough in a minute to finish inside it (`freshMinute`, waits at most a minute).
- Known gaps: the real Turnstile only on the real site (DEPLOY's checks); the brake's analytics fields only with
  your token (`scripts/check-analytics.mjs`); whether the free plan allows the rate limiter only at the first
  deploy.

### #42 (what couples could hit)

- `apps/web/src/features/photobooth/RoomView.harden42.test.tsx`: the camera off / Ready rules, the camera button
  during a shoot, phones' buttons (by their classes: jsdom has no screen sizes), one Stop per shoot (a failed video
  link through a pretend link), the brake's screen. A pretend camera can now stop by itself
  (`FakeTrack.endByItself()` in `src/test/fakeMedia.ts`), as a phone call or an unplugged webcam does.
- `apps/web/e2e/harden42.spec.ts` (Chrome and Firefox, the camera lane): Ready then camera off, the countdown without
  a camera button, dragging a photo already on the card (it failed in a real Chrome before the fix), and a phone
  screen's buttons.
- Known gap: a camera stopping by itself can't be caused in a real browser test (`stop()` doesn't fire "ended"), so
  it's covered by unit tests only; Safari has no test camera, so the card drag there is checked by hand at the
  deploy.

### #40 (server limits)

- **One file per promise set:** `apps/realtime/test/limits40.test.ts`, one `describe` per promise (P1 to P10), in
  the Workers runtime like the other server tests.
- **Awake time on a pretend clock** (`vi.spyOn(Date, "now")`): a message every 9 s is cut at exactly 20 minutes
  awake, a burst of 100 messages in a second counts about 1 s, 60 minutes a day, and the "come back in N minutes"
  close.
- **"Writes nothing" is proved, not assumed:** a Limiter's whole storage is read as text before and after
  (`storage.list()`), so a tokenless check past 50, a junk connection or a refusal must leave it byte for byte the
  same. The room's own `storage.put` and `setAlarm` are spied on (wrapped inside the object) to count its writes
  and alarm sets, e.g. at most one alarm set when nothing changed.
- **Log lines** are caught by spying on `console` (`log`, `info`, `warn`, `error`): a line per limit that says no,
  the room-ended summary, and a check that no line contains the test's IP, device ID, room code or name.
- **Settings through the real entry point:** `worker.fetch` with an `env` override, for the brake (a fake read-only
  token, Cloudflare's analytics answered by a stubbed `fetch` with chosen figures: 89.9% open, 90% refused, 00:00
  UTC open again, unreadable figures) and for the real-site check (test keys and a short salt refused at a real
  address, accepted at 127.0.0.1).
- **The 8 KB hard stop** gets a streamed body (`ReadableStream`) with no size header: a 10 MB one is given up
  after fewer than 20 chunks (counted as the stream is pulled), both in `readJson` and through the API.
- **`pacedClock()`** (`test/helpers.ts`): #40 allows at most 30 code checks a minute per network, so tests making
  dozens of checks from one network use a pretend clock that moves 2.5 s on each `tick()` (restored by
  `vi.restoreAllMocks()`).
- **Older tests changed on purpose:** 22 tests whose numbers #40 changed (30 code checks a minute, 100 / 5 failed
  bot checks, wake-ups replaced by awake time, a newcomer replacing a silent connection) say so with a "(#40 …)"
  note; shared `lobby.test.ts` now accepts an unknown colour in hello.
- **Known gaps:** the brake's GraphQL field names are unverified until the deploy (#42); the `Limiter` objects' own
  awake time is only measurable on the real Cloudflare.

### #38 (call quality)

- **Pure rules, every boundary:** `quality.test.ts` feeds one fake reading a second (5.1, 4.2 and 3.9 Mbit/s, and
  exactly 4.5 and 4) and checks the second it steps; the label's 2-reading hold, 3 s and 10 s gap; phone
  detection; the development switch off in production.
- **The controller** (`call.test.ts`, #38): the camera really switching (the fake camera's size), Shoot keeping
  1080p, camera off/on, refusals (once, 3 times, a late size report), a call ending at 1080p, a reconnect, a hung
  reading.
- **Sharp from the start** (`e2e/quality38.spec.ts`, Chrome and Firefox): a real call's first picture is 720p
  within 3 s (it fails with the setting off: 180p).
- **Invalid HTML fails tests:** `vitest.setup.ts` fails any unit test where React warns about nesting (a button
  inside a button), since React only logs it (found by the user trying #38).
- **Real browsers** (`e2e/quality38.spec.ts`, Chrome): a call steps up by itself and the other screen shows
  "1080p" in the dark pill. **Sam runs in a second browser:** two contexts of one browser share one test camera,
  which can't change size (as #27 found). **Gaps:** stepping down needs a slow network (unit tests and the
  development switch by hand); Firefox doesn't report upload speed (stays 720p); real devices and networks come
  with the deploy.

### #36 (polish round 5)

- **Signal bars** are tested in three layers: the rules (`signal.test.ts`: every threshold at its boundary, the
  2 s delay, green then gone, a new picture), the readings (`peer36.test.ts`: a fake connection's statistics; the
  camera-size channel, with junk refused), and both tiles together (`polishR5.test.tsx`: fake readings a second apart for what you receive and send, which tile the bars go on, the note's wording, opening by itself once on Shoot at the top of the tile). In real browsers the e2e only checks the bars are gone once
  the picture is good: a weak network can't be made on demand there. **Gap:** real weak networks (phones on
  data) come with the deploy, including whether Chrome's "limited by bandwidth" also fires when our own 1.5 Mbit/s
  cap is the limit (it would blame the sender's upload too often).
- **Looks** are checked from computed styles in `e2e/polishR5.spec.ts`: the halo's colour equal in both themes,
  the countdown's `filter`, the 2 px lift, the colour circles' press and hover, the pencil without hover, Layout's
  previews in dark mode.

### #34 (instant stop, faster CI)

- **Which photos a stop keeps** is tested at the exact boundaries (on the moment, 0.1 s and 0.999 s after: kept;
  1 ms before: not) in shared `instantStop34.test.ts` and realtime `shoot.test.ts` ("#34 instant stop"), with the
  dropout and camera-off reasons keeping the 1 s rule.
- **A browser whose clock is behind or ahead** is faked in web `RoomView.shoot.test.tsx` ("#34 instant stop"): the
  room's stop arrives 0.1 s before this browser's photo moment (it takes the photo then), or 0.1 s after a photo
  the room didn't keep (it's thrown away).
- **Both screens freeze together:** `e2e/polish32r4.spec.ts`'s P46 (two real browsers, @media; was
  `instantStop34.spec.ts` until #84) checks the partner's countdown is gone within 0.5 s of Stop, and both keep the photo.
- **Press tests wait for the value they expect** (`settles`, up to 2 s) instead of "two equal readings in a
  row", which could be two readings before the press had started moving (it failed once on main, iPhone lane).
- **CI:** `.github/scripts/playwright-image.mjs` fails the run if Playwright's image and `@playwright/test`
  differ (checked by hand against a copy of the workflow with the wrong version).

### #32 (polish)

- **Spacing is measured, not eyeballed:** `e2e/polish32.spec.ts` measures the visible gaps (a button's box plus
  its raised edge, read from its computed `box-shadow`) between the lobby's items, under Ready, Select, Next,
  Download and Lobby / Again, and checks nothing outside an item draws a ring into the gap. It also checks Swap
  sides and the cameras don't move when you press Snap or during the countdown, and that the bar is one 3 s
  animation.
- **How things react is measured (round 4):** `e2e/polish32r4.spec.ts` reads the computed `transform` while the
  mouse is held down (an action sinks 4 px: `matrix(1, 0, 0, 1, 0, 4)`; a choice shrinks: `matrix(0.97, …)`), the
  raised edge from `box-shadow` (4 px, yellow or not), and the hover `filter`. Stop keeping the newest photo is
  checked by stopping right after a photo and seeing it stay.
- **Mockup screenshots:** `e2e/screenshots-32.spec.ts` lives on the throwaway branch only (it made the spec's
  pictures).
- **Known gaps:** the lobby's "Select while you differ" can't happen in the real app yet (one activity can be
  picked), so it's tested with a second pretend activity (`vi.spyOn(activityRules, "availableIds")`, realtime;
  a picker given two, web). The smooth bar's look is checked by its timing, not by eye.

### #30 (the new look, picks, Random, local time)

- **The look, locked in (P21):** `e2e/look.spec.ts`, its own lane (`--project=look`, Chrome, one at a time):
  screenshot comparisons of home, the Photobooth page, Create, the lobby (alone, together, picks that differ,
  your tag menu) and Layout, light and dark, at 1280 × 800 and 390 × 844. The clock and time zones are fixed;
  the room code and video are masked; reduced motion is on so nothing is caught mid-animation. A 1% pixel
  difference is allowed (anti-aliasing). **The reference pictures are Linux renders** (CI's machine): the lane
  skips itself on a Mac. CI's `look` job makes any missing picture and uploads it (`look-screenshots`): look at
  each, then commit it to `apps/web/e2e/look.spec.ts-snapshots/`. Once merged, the "Update screenshots" workflow
  (run by hand) remakes them all after an intended change.
- **Random needs two available activities, and there is one:** the room asks a small shared object
  (`activityRules.availableIds()`), and the realtime tests pretend more are available (`vi.spyOn`), as the tests
  already fake the clock; the website's picker is given a list with two. The chooser itself
  (`rollActivity`) is a pure function, tested with a fixed random number.
- **Tokens only (P1):** a unit test reads every component file and fails on a raw hex colour (the token file and
  the browser bar's colour are the exceptions).
- **Dark mode without a flash (P5):** the theme script is a string, run in a unit test against each case (your
  choice, the device's, nonsense); the e2e checks it's in the first HTML and that the class is there on load.
- **Two time zones (P11):** e2e opens Alex in Toronto and Sam in Seoul (`timezoneId`) and checks each sees the
  other's hour.
- **Known gaps:**
  - The group tabs have no arrow keys yet (they're hidden until there are 7 activities; add with them).
  - Round 2's layout promises (P23-P25, P30) are checked by position in `e2e/round2.spec.ts` (narrow list, wide
    panel; cameras centred, halves never overlapping, controls centred under them, no sideways scrolling).
  - Shoot, Pick, Style and Done aren't in the look lane (they need a camera and photos; the progress
    screenshots cover them): add when the media lane can run the look.
  - The browser bar's colour follows the device, not the ☾/☀ switch.
  - Two older patterns kept as they were (not new in #30): the mic and camera buttons change their names and are
    also `aria-pressed`; Download is disabled while the card is being made (focus moves).

### #27 (sharper photos)

- **The camera's size:** a pretend camera (`FakeTrack`) that has a size and a frame rate and obeys
  `applyConstraints`; unit tests check what's asked on each step, the 24 fps boundary, the call's shrink
  (`scaleResolutionDownBy`) for 720p, 1080p, smaller and upright cameras, the refit 1 s later and a hung switch.
- **The real thing:** `e2e/style.spec.ts` checks the camera's size on Layout, Get ready and Pick, and that what
  Sam receives is at most 720 tall. Sam runs in a browser of their own: two pages of one browser share one camera,
  which can't change size for one of them (so on one laptop with two windows, both stay at 720p). Chrome's test
  camera runs at 30 frames a second (`fps=30`; its default 20 is, rightly, too choppy for 1080p).
- **Sharpness, measured (P8):** Chrome plays a video file as its camera: a 1080p picture of stripes exactly 1 dot
  wide, and the same scene as a 720p camera sees it. Two people shoot a Polaroid with each; the test reads the
  downloaded card and measures the detail kept in Alex's half (the average difference between neighbouring dots,
  0–255): 32.1 at 720p, 253.7 at 1080p. It must be at least 200 and at least 4× the 720p figure (a card drawing
  its photos just 1% smaller fails it). A video-file camera always plays at its own size, so this test can't see
  the camera's switch: the other #27 e2e does.
- **Known gaps:** Safari and iPhone (no test camera): how fast their cameras switch, whether they report the new
  size at once, battery and heat: hand-testing in the deploy PR. `getSettings().frameRate` is the rate the camera
  was set to, not what it delivers in a dim room.

### #25 (Back to the lobby, room links)

- **Realtime:** `backToLobby.test.ts` walks a real pair through the shoot, Pick and Style to the Done screen, then
  checks both choices, one clearing the other, alone, a silent partner, refusals off the Done screen, what's kept
  in the lobby, no storage writes, and the room's `newPerson` mark (set by a takeover after photos, not by your
  partner's own key, not before any photo, cleared by Go again).
- **Web:** the Done screen's two buttons (order, lines, alone, the photos cleared in the lobby), and the photo
  exchange sending nothing to a marked seat (also after a reload). The existing tests' wording moved to "room".
- **E2E:** the old links' 308 redirect (and that malformed or odd-looking ones never redirect anywhere else), the
  tab title, and a real Back to lobby between two people (camera lane).
- **Known gaps:** a partner whose connection drops on the Done screen counts as gone at once, so Back to lobby
  works for you alone straight away (left as is by the user; their undownloaded card could be lost). The alone rule counts any connection in the seat, so a partner who dropped silently (not yet
  freed) keeps it "not alone" until their seat is freed; tested only at the room level.

### #20 (the lobby)

- **Through the lobby:** a room starts in the lobby, so the realtime helper `roomWithHost({ guest: true })`
  walks both through its Ready (the real flow) unless `lobby: true`; e2e has `startPhotobooth(page, sam.page)`.
- **The room's answers:** every refusal says what it was about (`error.about`), and the tests check the
  browser puts your colour or name back on a refusal with no other message (the review found a silently
  dropped colour could stay wrong on your own screen for the whole session).
- **Phone size:** an e2e checks the colour panel isn't cut off at 375 px (it was, by the video's rounded clip).
- **Known gaps:** the half-second gap between activity choices can't be tested black-box while only the
  Photobooth is available (a second activity's PR adds it); the ‹ › scroll buttons are tested with measured
  sizes faked (all 4 cards fit at real sizes); the lobby's camera size is measured at 1280 × 800 only.

### #19 (Style and Download)

- **Many rounds on one connection:** `photoExchange.test.ts` plays ten rounds of Go again on one channel, and
  a partner whose photo is half-way across when you go again (it must be let through, not cut off).

- **Drawing the card without a browser:** `cardImage.test.ts` draws on a pretend canvas that records every call,
  so the frame's colours, where each half lands, the cut-to-fit, the text and the JPEG settings are checked
  exactly; the screen tests use a pretend "make the card" and "save the file".
- **The real thing:** `e2e/style.spec.ts` takes two real Chrome browsers through a Polaroid shoot, Pick and Style,
  both press Done, and each downloads the card: the file is read back and its JPEG header must say 2086 × 1434 (#27; 2400 × 1650 before),
  with the same name (the host's date) on both; then both press Go again. A second test closes Sam's browser on
  the Done screen and Alex still downloads. A third measures the cameras in Chrome on Pick and Style for a 4
  cut, a Polaroid and the Grid: the same size (jsdom can't measure, so the unit tests only check it's one
  setting), the strip tall and the Grid at most half the width; and one at phone size checks the style
  previews are a real size.
- **Known gaps:** drawing on a real iPhone (memory, the download prompt) is untested until the deploy PR's
  hand-testing; the fonts on the downloaded card are checked by eye in the screenshots
  (`docs/progress/19-style/download-*.jpg`).

### #18 (Pick)

- **Two browsers in one test:** the photo exchange is tested with two real `PhotoExchange`s joined by a pretend
  data channel (`src/test/fakeDataChannel.ts`); the attack tests play a bad partner by hand on one end. The Pick
  screen tests put a real exchange on the partner's end too, so they test what actually crosses.
- **The real thing:** `e2e/pick.spec.ts` shoots a Polaroid in two real Chrome browsers and checks each partner's
  real half arrived over the real data channel, then drags a photo onto the card and both press Next.
- **Known gaps:** the JPEG header check is unit-tested with built JPEGs; real decoding limits (how each browser
  handles a malformed JPEG) are only covered by Chrome in e2e. Safari and Firefox data channels are untested until
  the deploy PR's hand-testing. Real IndexedDB for received photos is covered only through the e2e flow.

## Shared rules and the cache (#58)

`pnpm check` runs each package through turbo, which reuses a package's last result when its files haven't changed.
Until #58 it only looked at each package's own files, so a change to `packages/shared` alone showed the room's and
the website's old results. Their `typecheck`, `test` and `test:coverage` now depend on the shared package's
(`dependsOn: ["^…"]` in turbo.json), so they rerun whenever the shared rules change.

## Rigged decks and fixed randomness (#59)

Suit Yourself's room tests play over real connections, but a shuffled deck would make most rules untestable. A test
can **rig** the room's next cards (`rig()` in `apps/realtime/test/suitYourself59.test.ts` rewrites the deck in every
connection's record: setup only, never through a message), and **fix the room's random numbers** at 0 (`zeroRandom()`
spies on `crypto.getRandomValues`) where a time-out's random pick would otherwise decide the test. The shared rules'
tests pass their own seeded random numbers. Fairness itself is tested on the shared shuffle (each card first about
1 time in 52 over 26,000 shuffles); the room's own whole-number draw (no modulo bias) is checked by review, not by a
test (a known gap: its bias would be far too small to measure).

## Fitting the screen, measured from the bottom (#67)

"The page is no taller than the window" (`scrollHeight <= innerHeight`) proves nothing scrolls, but it can't say how
much room is left: the page is never shorter than the window. So the lobby's browser test (`e2e/lobby67.spec.ts`)
also measures the room under the cards (the window's bottom less the cards' bottom and the page's padding below
them) for every pick and while you differ, and checks it's never negative and under 1 rem: the cameras are as big as
the rest allows. Widths are checked at 1200, 1280, 1440, 1535, 1536 (and a short 1536 × 864), 1600 and 1920 wide:
the cards' edges, the 2:3 split and two columns from 1,536 px, and no name cut short (a pill's name wider than its
box). Known gap: phones keep their old layout and aren't measured here.

## Silent sound tests (#65)

Dialed In makes sound with the browser's Web Audio. Its browser tests (`apps/web/e2e/dialedIn65.spec.ts`) give every
page a silent stand-in (`apps/web/e2e/silentAudio.ts`), so nothing reaches the computer's speakers or headphones
(Chrome and Firefox were already muted by flags; Safari has none). Each test checks both pages are silent. The real
sound engine is tested in `tone.test.ts` against a pretend Web Audio that records what's built (the sine, the 70 ms
fade, the 1.4 s room, the volume); the screens' tests replace the engine with a recorder (what plays, when, at what
pitch, when it stops). Known gap: nobody's ears in CI; the owner listens on the dev.

## Fixed randomness for Random, and cents (#63)

Random's roll is the room's own random number, so to prove it can land on every live game (the owner, after Suit
Yourself: "did we make sure that random actually allows us to pick the new game?") the room test fixes that number
(`rigRandom()` in `apps/realtime/test/dialedIn63.test.ts`) and checks each game is landed on for certain. Dialed In's
scores are tested at the spec's own cents (10, 10.7, 100, 300, 600, 1,000, 1,200), made into pitches the same way
in the test (`up()`), never with the code's constants.

## Every pile, checked (#68)

Stacked's piles come from a fixed set, so its test checks all 3,000 of them (`packages/shared/src/stackedSet.test.ts`,
about 1.5 s): the five fairness rules, the round's range or pattern (every gap), the floor, and the balls. The rules
themselves are the mockup's, ported, and are tested against the owner's own known-bad piles from the mockup's proof
page (each one must be caught). Rule 5 (nowhere a cube could hide) is checked a second, slower way for 300 of the
piles: one more cube on each of the 25 spots must change the whole picture, not just its own hexagon. If the set is
made again, the same test checks it. Known gap: the rules are the mockup's own code, so a pile that fools the eye in
a way none of the five rules describes would pass, and rules 1–4 are checked by the same code that made the piles (the
independent review): a rule that's too lenient would pass its own piles. What stands against that: each rule must
catch the owner's own bad pile, mutation testing made a rule more lenient and the tests caught it, rule 5 has a
second, independent check, and the owner's eye on part 2's screens. One mutation survives: rule 2 trying only a slide of 1 (not
2 or 3); an exhaustive search of every pile up to 3 × 3 three high and 4 × 4 one high found none that only a longer
slide reveals, so it may make no difference for these sizes.

## Stacked's screens on the room's clock (#71)

Every moment of a Stacked round is worked out from the room's start time, so the web tests (`apps/web/src/features/
stacked/Stacked.test.tsx`) fake the clock and the animation frames, play the room with a fake connection, and step
through each moment: the 3-2-1, the pile's time, counting, the 60 s, "Both locked in!", the sum card's numbers at the
mockup's own milliseconds, the last round's 6.5 s. A pause (your partner away) is tested mid-pile, mid-count and at
the 60 s. The cost promise is a test too: holding + for 5 s and 60 key presses send nothing; only Lock in, once. The
browser tests (`apps/web/e2e/stacked71.spec.ts`) play whole games in two browsers, reading each pile's count off the
page while it shows, and check nothing scrolls at 1280 × 800 and 1200 × 800 at every moment. The fidelity review's
screenshots come from `apps/web/e2e/screenshots-71.spec.ts` (skipped unless asked; a draw takes 10 rounds of 60 s).

## A picture on a loop, every moment (#73)

Stacked's page picture runs on a 0.1 s clock, so its web tests (`apps/web/src/live73.test.tsx`) fake the clock, the
animation frames and the stopwatch together and step a tenth of a second at a time (one big jump would let the sums'
count-up run with stale numbers: React only redraws between steps). Each boundary of the 15.6 s loop is checked on
both sides (0.55 s and 0.65 s, and so on), each loop's outcome by its words and sums, and "off screen" and "hidden tab"
by the picture's HTML not changing. The fidelity review's screenshots (`apps/web/e2e/screenshots-73.spec.ts`) take
the real page and the owner's running mockup at the same moments with Playwright's fake clock.

## Timing the 3-2-1 on screen, in Chrome only (#73)

The owner wanted the 3 on screen a whole second. The room's start times (0.5 s after both Ready, 0.72 s after both
Next) are tested exactly in `apps/realtime/test/stacked68.test.ts`. A browser test (`apps/web/e2e/stacked71.spec.ts`)
also times the 3 frame by frame on a real screen: about 1.5 s after Ready and 1.4 s after Next, the strict bounds in
Chrome only, as the other real-speed checks. On CI's busy machines the iPhone's frames came up to 0.4 s late either
way (1.0 to 1.9 s), so the other browsers only check that the 3, 2 and 1 show in turn.

## Hidden numbers, checked exactly (#73, fixed flakiness)

Two room tests checked that your partner never sees your hidden answer by looking for its digits in the whole
message: Dialed In's guess (500) and Stacked's time (2345). Once in a while a timestamp held the same digits
(`"startedAt":1797830500334`) and the Dialed In one failed. Both now pick a value that's nowhere in the room's booth
yet, then check every number in the partner's booth, exactly, as well as the answer's own field. Mutation-checked: the
answer leaked into another number field (the room's code changed for the check, then put back) fails both.

## The mockup, side by side (#61)

Suit Yourself's screens had to match the mockup "to a tee", so besides their own tests they were checked twice by
reviewers who hadn't built them: once line by line against the mockup branch, once from screenshots of the mockup and
the real game at the same 28 moments (light and dark, 1280 and 1200 wide). The real game's screenshots were taken
in a real room, with one browser then told chosen states (the room's deck is random); the scripts aren't kept in the
repo. The browser test for who won does the same (it can't be played to on purpose); every other browser test is
real play. The web tests fake the clock and step each animation through.

## More machines for the browser tests (#72)

CI splits the everyday browser tests over 8 machines (was 4) and the camera and sound lane over 4 (was 3), so a
run takes about as long as its slowest part instead of 6–8 minutes a part. Every test still runs exactly once in
each of its browsers (Playwright's `--shard`), and the repo is public, so GitHub's machines are free (up to 20 jobs
at once; a run now uses 16). The required checks on `main` name each part ("… 1/8"), so changing the split means
updating the "Protect main" ruleset's required checks too, or merges wait for checks that never come.

## Games in Chrome, a smoke test everywhere, and a fast clock (#75)

**The lanes.** Each live game's file (Colour Match, Suit Yourself, Dialed In, Stacked) has exactly one `@smoke`
test, run in Chrome, Firefox, Safari and iPhone: two people start the game, play a round (or a turn) to its reveal,
and reach who won, on both screens. Every other test in those files is `@game` and runs in Chrome only. A lane check
in `pnpm check` (`apps/web/src/lanes75.test.ts`) reads Playwright's own list of what each browser runs and fails on
a test in a game's file with neither tag (or both), a `@game` test outside Chrome, a live game with no smoke test (or
two), or a skip inside a game's file (the list can't see one). **Doodle has two** (#83, `SMOKE_TESTS` in the lane
check): drawing together (`doodle80`) and its end (`doodleEnd83`: Finish by both, the last look with "How was your
date?", Keep drawing back to the same page, Finish again, Lobby). It's the only activity whose drawing goes directly
between the browsers without the camera, so WebKit's path differs (where Doodle broke before: Safari's hidden local
addresses), and the end has to be proved on Safari and iPhone too. It uses the local STUN stand-in and waits for the
connected signal, as `doodle80`'s does. **What it adds:** one test per browser, about 3 s in Chrome and 5 s in Firefox
on the laptop, so roughly 10 s per browser lane on CI (an estimate: CI's machines are about twice as slow).

**What only Chrome checks now** (a known, written gap): in the four games, every round after the first, every screen
size, reloads mid-round, time's up, Again, the fit at each moment, and the accessibility checks of each game screen.
Everything else (the lobby, rooms, the photobooth, the "goes live" pages, the accessibility of every other page)
still runs in all four browsers. A browser-only bug in a game's later rounds would show up on a real device first.

**The fast clock.** Tests that pass `test.use({ fastClock: true })` get a room whose game clock runs 4× faster, and
a website (the tests' own build) that follows it; everything else is real speed. How it fails closed is in
DESIGN.md §9. On the fast clock, moments that pass in a blink (the 3-2-1, the pile, Dialed In's deciding reveal) are
not checked; each game's real-speed game in Chrome checks every one, and so do the real-speed timing tests (Stacked's
3-2-1 frame by frame). Suit Yourself's real-speed play is its opening, a turn, a miss and a reload (its deck is random,
so its who won is reached by rewriting the room's messages, as since #61). Time's up with a guess moved is tested at
real speed only: the screens tick every real tenth of a second, 0.4 s of game time at 4×, close to the room's 1 s grace (0.25 s real). Since #85 P16 the photobooth's shoot follows the fast clock too: `style.spec.ts`'s shoots
use it (every check kept); its two #27 tests (the camera stepping up to 1080p, and the sharpness it gives) wait on the
camera's real time and stay at real speed, and so does P12 (three booths at once: a photo every 0.75 s on a shared CI
machine lost one, twice; its checks are sizes, not the shoot).

**Stacked's 2-round smoke (#85 P15).** Stacked's smoke test asks for a 2-round game (`window.__MAGNOLIA_STACKED_ROUNDS__
= 2`, from the test; the room takes it only on the fast clock) and checks every moment of its 2 rounds, Next into
"Round 2 of 2" (watched for from inside each page: on the fast clock the 3-2-1 is gone in under a second) and who won
on both screens. The real-speed whole game in Chrome still plays all 10. (Stacked's stats are off in the tests, as
every game's analytics, so a 2-round game's stats need nothing.)

**The flaky tests, at their causes.** A score is compared on both screens once it has stopped counting up, with each
screen brought to the front first (Safari doesn't draw a page behind another); the accessibility check holds a fading
banner at full strength (and fails if there's nothing to hold); "we're in the settings" waits for the settings
themselves, never the lobby's card of the same name, and Ready is pressed only once the pick shows as picked.

**Build once: not done.** Sharing one `next build` between the shards was measured and dropped: the build is
15–22 s a shard, and a separate build job would have to finish before any shard starts, making the run slower.

## Random, tested with statistics (#74)

Stacked's piles are now built live, so the tests can't check every pile the room will ever show. Instead they build
1,000 piles for every round of every level (30,000), exactly as the room does (in slices, each saved as JSON and read
back), from fixed seeds, so the statistics never flake: the same seeds give the same piles on every machine. Each pile
is checked against all five rules, its round's range or pattern, and its balls. The counts are checked with a
chi-square test (how far the counts are from an even split; each round's value must be under its 99.9% line, the
literal numbers from the spec) and each count's share within half to one and a half times an even share. Variety is
a floor of different piles per 1,000 for each round, 90% of what was measured. The three files (one a level,
`packages/shared/src/stackedMaker.<level>.test.ts`) run side by side in about 30 s, without coverage (under coverage
they took 10 minutes); the same command runs them right after the coverage run. The room's side (alarms, the bank,
the caps, the brake) runs in Cloudflare's own runtime (`apps/realtime/test/stackedRandom74.test.ts`) with the clock a
year ahead, so the test runner's real alarms never go off by themselves and every alarm is run and counted by the
test. Known gap: the CPU time of a slice on Cloudflare can't be measured in tests (the clock stands still); it's
counted in checks, measured on the laptop (2.6 ms at the most), and checked on the preview deploy.

## Two browsers drawing (#80; on the normal copy of the site since #83)

**The copy they run on.** Until Doodle went live (#83), the browser tests built the site twice: the usual copy and a
second one with only Doodle switched on (ports 3102 and 8791), as #71 did for Stacked. #83 removed it: Doodle's tests
(`doodle80`, `doodlePixels82`, `doodlePicture82`, the screenshots) run on the normal copy, whose build now carries
Doodle's two test-only settings (the connection signal and the local STUN stand-in, `NEXT_PUBLIC_E2E_SIGNALS` and
`NEXT_PUBLIC_E2E_STUN_URL`, in `playwright.config.ts`'s `webEnv`), so WebKit still connects through the stand-in; a
real build still refuses both (`buildChecks.ts`). The lane check (#75) holds Doodle to the same lanes as every live
game: its one `@smoke` test (two people draw, each one's stroke on both screens) runs in all four browsers,
its `@game` tests (the fit at 1280 × 800, 1200 × 800 and a phone; undo on both and identical 1600 × 1200 saves; a
reload of the guest then the host getting the page back) in Chrome only. No camera is needed, so none of them is in
the `@media` lane. Doodle's "goes live" pages (`e2e/live83.spec.ts`: the card to `/doodle` to a room on Doodle, on a
phone too; the loop on Playwright's paused clock; the lobby's tabs and Random) aren't one game's file, so they run in
every browser, as #73's.

**What they read.** The page's own pixels: how many aren't the white paper (the brush starts in your room colour),
on both screens. **The cost check:** every message both browsers send to the room is recorded from the start, and
while they draw nothing but the keep-alive goes (drawing never wakes the room).

**What only the unit tests check** (no real network can be made to misbehave on cue): a partner who floods, forges or
cuts off, a lost number, a catch-up that never comes, the device copy's limits and sweep (IndexedDB isn't in jsdom:
the same code runs against an in-memory store), and two real syncs talking over a pretend channel.

## A flake from Stacked's slices, fixed at its cause (#80)

CI failed twice in a row in `apps/realtime/test/stacked68.test.ts` ("a lock-in up to 1 s after the 60 s still
counts": the round was already gone). It was there on `main` too (the whole room suite under coverage, as CI runs it,
failed 2 of 5 times on the laptop). The cause: since #74 the room builds its piles one slice an alarm, chained "now";
the tests' `playing()` returned as soon as the round showed, so on a slow machine some slices were still waiting when
a test moved the clock 61 s on, and the next one ran the room's time-up and ended the round under the test (shown by
running that alarm by hand there: the same error, every time). Seen once more on `main` in the same runs, not yet
looked into: Suit Yourself's "the deck's order never reaches a browser" (`suitYourself59.test.ts`).

Two fixes didn't hold, and the second failed on CI twice more (the same test, and "the 60 s wait too" finding no
alarm). What was really wrong was the tests' pretend clock. It started at the real time, so every building alarm set
for "now" was already due on the real clock, and the runtime ran it on its own whenever it got round to it. Sometimes
that was after a test had moved the clock 61 s on: the alarm read the moved clock and ended the round. Running alarms by
hand (the first fix) could run one the runtime was already running. Waiting for no alarm due by the pretend clock (the
second) returned at once: the runtime keeps a past alarm at the real time, so it already looked later, before one slice
had run. That was shown failing every time by the new test "#80: the tests' own clock" (9 piles still unbuilt), and
the CI failure was seen on the laptop under coverage (1 of 12 runs of the file, 10 repeats each). It isn't the room's
bug: a real clock doesn't jump. The file's clock now starts a year ahead, as `stackedRandom74.test.ts`'s always has,
so no alarm goes off by itself; `playing()` runs the building by hand (`buildAll`), and the test checks every pile is
built and the next alarm is past the real clock. One test had been passing thanks to the runtime's own alarm (it reset
an earlier one): it now checks the room's alarm for round 1's 60 s is still set (the room only moves its alarm
earlier), runs it, then checks round 2's.

**The card's date near midnight UTC (#83).** `main`'s CI after #82 failed 4 of the room's "#19 P9: the card's date
is the host's" tests at 23:58 UTC ("expected '2026-12-24' to be '2026-12-25'"). The room wasn't wrong, and it didn't
read a different clock: the tests fake `Date.now` for the room too. The file's pretend clock started at the real time,
and each test read "today" (`utcDay()`) both before a pretend shoot (which moves the clock about 45 s on) and after it,
so a run just before midnight UTC expected two different days. Pinning the start to 23:59:59.9 UTC failed the same 4,
every time. The file's clock now starts at **noon UTC on a fixed day** and `utcDay()` is that day's date, so nothing
depends on the time of day the tests run; the two tests about midnight move the clock past it themselves (one new: a
date before the shoot still changes after midnight). The other tests that make a UTC date (`doodle80.test.ts`'s
ignored Ready, `style.test.ts` in `packages/shared`) don't depend on the time of day: the first expects the date
ignored, the second uses fixed times. Rule: **a test's pretend clock starts at a fixed time** (or a year ahead when the
runtime's own alarms must never fire), never at the real one, unless the test is about the real clock.

**A known cross-game issue: a stale seat on the second Ready (#83 review, not fixed).** Every game's both-Ready step
(the lobby, Colour Match, Dialed In, Stacked, the photobooth's Done, and Doodle's Finish) needs both seats fresh
(`isStale` in `room.ts`) when the second Ready arrives. If your partner's connection has gone quiet (not yet left) at
that moment, both Readys are kept but nothing starts, and nothing checks again when they come back: both screens wait
until someone takes theirs back and presses again. No test covers the comeback, as no fix is chosen yet. It's for the
after-games security and consistency review (all games at once), not one game's PR.

**Doodle's Recent slots (after trying part 1).** The browser test measures the 9 slots against the colour boxes
(the row's width, each slot's size, one row) and checks an empty slot's dashed outline is the text colour at 25 % in
light and dark: both colours are painted over white on a small canvas and compared, so it holds whatever colour
notation the browser reports. The eraser badge's tests check its 3 steps and where slider sizes land (up to 10, up to
30, above), with the owner's numbers (6, 8.5 and 11 px; 5, 7 and 9 on a phone), that it sits where the brush's badge does, and
that it has no colour.

**Doodle's connection in the browser tests (a local STUN).** Doodle needs no camera, and without camera access
WebKit (desktop Safari's engine, and the iPhone lane's) hides a page's own network addresses. So on CI its two pages
only ever connected through the addresses Cloudflare's STUN server reported, which depends on the machine's network
looping traffic back: one CI machine failed the smoke test 3 of 3 while the same code passed on WebKit elsewhere. The
preview build's Doodle now uses a local STUN stand-in (`e2e/fake-stun-server.mjs`: the one STUN answer browsers need,
on 127.0.0.1 only, started and stopped with the other test servers; a short script, not a package, so there's nothing
to install or pin), and the smoke test checks, from each page's own log, that no browser
got an address from an outside STUN server, that WebKit went through the stand-in (its only such address is
127.0.0.1, which only the stand-in reports), and that Chrome and Firefox connected from their own address (both skip
a STUN server on 127.0.0.1, and don't need one). A count of the stand-in's answers was tried first and was wrong for
Firefox (0, rightly), and can't tell browsers apart when tests run side by side. Its build also carries a test-only
`data-e2e-link` with the connection's state: each Doodle test waits for "connected" first (missing counts as a
failure), and its report notes each browser's candidate kinds and the pair it used, never addresses. A real build
refuses both settings (`buildChecks.ts`), and a test keeps them out of every deploy file. Real connections are
unchanged; desktop WebKit is confirmed on CI only (never run on the laptop). **The gap, plainly:** no browser test
connects Doodle through Cloudflare's real STUN any more (by design), so the way real people connect, Safari above
all, is covered only by two real iPhones drawing together on a preview deploy, on one Wi-Fi and on mobile data (the
Known gaps table above).

**The photobooth's P20 on CI (#80).** "your partner leaving mid-countdown stops it" failed on all 3 tries in two
runs (camera lane, shard 1/4). Each time Alex's page showed "Sam's camera is off, so the shoot stopped" with "Sam
left" under it. Only Sam's own page can send "camera off", and Sam never pressed it, so closing Sam's context ended
the camera track before the socket closed. That's a product bug: a real tab closing can do the same. The room tests
in `shoot.test.ts` reproduce it (camera off, then the connection closes): 2 failed first. The fix is in the room,
because it can't rely on the browser's order: a camera off that stopped the shoot, then that person gone within 2 s,
is told as a leave. There are also tests for the 2 s boundary, Stop, your partner's camera off, a camera off that
stopped nothing, and a newer shoot stopped by someone else or for another reason. Mutations: 10 planted, 8 caught.
The other 2 are equivalent: an unset time already compares false, and the sender's check of the reason is backed by
the leave's. Whether the Playwright 1.66 upgrade (#77) changed the order can't be told. Every run of this branch had
it, and `main` has had one camera-lane run on it (green). With the fix, the camera lane passed on CI with nothing retried (P20 on its first try).

The same machine's `analytics52.spec.ts:42` timed out once at 120 s and passed on its retry. It's a different
cause: Persephone's page shows Theodora's layout pick but "Waiting for Theodora", so Theodora's Select never
counted, and "1 by 1" never appeared. Only the passing retry's trace was kept, so Theodora's page can't be seen. It's
like #75 P9 (a Ready not counted, in the lobby), which the room was cleared of. Not fixed here; noted for the next
look.

**Doodle on the iPhone lane.** Each screen is brought to the front before a stroke and before its pixels are read
(Safari doesn't draw a page behind another, as #75 found), with a frame to draw in.

**Doodle's pixel tools in the browser tests (#82).** `e2e/doodlePixels82.spec.ts` (`@draw @game`, Chrome on CI)
draws on one screen and reads both pages' pixels in a 64 × 48 grid of counts and checksums: a fill, a pick, a move
and three pictures (Add picture's file chooser, a paste and a drop) must leave the two screens the same. The fill's
check for a halo counts near-white pixels inside the filled square (0). P20: every request and web-socket frame from
the drawer's page is watched while pictures go in; none may be over 8 KB or start like a PNG or JPEG. Each test was
seen failing on a deliberately broken build (no fill, small letters in "Picked", the corner sent instead of the
middle, every picture refused). Firefox ran them too on the laptop (3 times each, through a temporary config: its
lane skips `@game`). `e2e/doodlePicture82.spec.ts` runs our re-saving on a real JPEG with a GPS block in. A paste is
made up in the page (`ClipboardEvent` with the data put on it directly: Firefox leaves a made-up one's empty).

**Doodle's selection and fill limit (#82, the owner's answers).** The same file's "your selection" tests check that a
line drawn right across a selected box shows only inside it on both screens, the bucket fills only inside and the box
stays, the wand inside a box picks only the line's part inside, switching tools keeps it, Esc and Ctrl+D clear it, a
drag inside moves it and one outside makes a new one. `sync82rate.test.ts` sends a crafted burst of 50 slow-to-read
fills through two real syncs on fake timers: it counts what lands each second (5, evenly), never timing the reads,
so it holds under coverage on CI (an earlier version that timed them took 98 s there). In the browser tests, wait for a
dragged selection to show its lifted pixels ("What you selected") before pressing Enter: Enter only places something
lifted, and Firefox can be a moment behind. In `Doodle82sel.test.tsx`, a line inside a wand selection is tried until
it starts (`strokeWhenReady`): the selection's area is worked out in a moment, and a fixed wait was flaky under load.
Its fake sync keeps a small stack of your action ids, so Undo's "which move made this selection" is tested as the real
sync answers it (`sync82clip`'s "Undo says which of my actions it took back").

**Fuzz and cost tests need explicit budgets.** CI runs the unit tests under coverage about 4 times slower than a
laptop does, so a test taking 1.3 s here took 5.2 s there and hit vitest's default 5 s. Make a heavy test cheaper
first (a small patch where the page's size doesn't matter, masks built only over their box, a seeded generator, fewer
but well-chosen fuzz cases next to targeted edge cases), never asserting less. Where the work is inherently heavy (a
whole page is the point), give it an explicit timeout, with a comment saying what it measured here and on CI. To find
them: `vitest run --coverage --reporter=json --outputFile=d.json`, then list the tests over about 1 s. **Never assert wall-clock
time** (`performance.now()` or `Date.now()` against a number) in a unit test: CI runs them only under coverage, and
a whole-page flood that takes 15 ms plainly took 1.15 s there against its 1 s. Say the cost as **work** instead,
counted through a small test hook, so it's the same on any machine and still catches a second scan or anything
quadratic (each was mutation-tested by planting one):

- the flood (`floodArea`'s `work.reads`): pixels read, at most 3.25 a page pixel for a whole-page flood (3.0
  measured) and 1.25 for one inside a ring on a page of lines (1.10);
- an undo on 150 small fills: the pixels put down (`putImageData`) are exactly their boxes', 150 × 30 × 20, each
  drawn by its box, nothing read again;
- the device copy's size: the text `JSON.stringify` makes, under 4 KB for 7 MB of pictures (371 measured);
- a squeezed bomb (`inflateWork.bytes`): at most the cap, 1,920,001 bytes, inflated;
- picture headers (`pictureWork.steps`): never more steps than bytes, so never a hang.

**A test that plays a random game rigs the cards it depends on.** #59's "the deck's order never reaches a browser"
made 6 picks from a shuffled deck; about 1 time in 25 the game ended within them, the room refused the next pick, and
the test waited until its 15 s timeout (seen on #82's CI). It now rigs six black cards and guesses red, so each pick
misses and the turn passes; the rest of the deck stays shuffled, which is what it checks. A timeout in a test that
waits for messages is a hang to find, not a budget to raise.

There's no separate speed lane: nothing here needs a real-speed number that the work bound doesn't already promise.
The time budgets above are only so a heavy test isn't cut off, never what a test checks.

## No retries, a quarantine, and shards by time (#84)

**No retries.** A browser test runs once, on CI and on the laptop (`retries: 0`): a flake is a bug to find, never
something a retry hides. A failing test's trace is kept (`trace: "retain-on-failure"`). `failOnFlakyTests` stays on
CI as a guard: if a retry is ever added back, a test that needed it still turns the run red. No lane has its own
retries (`lanes75.test.ts` checks all of this). (#84 went there in two steps: one retry that failed the run after its
flakes were fixed, then none once they held.)

**The quarantine, an escape hatch with an expiry.** When a flaky test can't be fixed in the PR that finds it, it goes in
`apps/web/e2e/quarantine.ts`: the test's full name (as Playwright names it: file › describe › title), the GitHub issue
tracking its fix, the day it was added and the day it expires, **at most 7 days later**. A quarantined test is skipped in
the required browser jobs and runs in its own job (not required, only when the list isn't empty) 5 times over with no
retries, so how flaky it still is stays measured. `apps/web/src/quarantine84.test.ts` (in `pnpm check`, so on every
PR) fails once any entry is past its expiry, more than 7 days long, added in the future, without a link to one of this
repo's issues, listed twice, or naming a test Playwright doesn't list (renamed or gone). Use it rarely: the list is
empty almost always, and nothing stays in it past a week. Taking a test out is deleting its line.

**Shards by time.** Playwright splits a run into shards by counting tests, so one machine got 6 minutes of work and
another 2. `apps/web/e2e/shards.ts` gives each CI machine its share by time instead, from the times in
`apps/web/e2e/durations.json` (each test's median seconds on CI, skipped ones included): longest first, each to the
machine with the least so far, the same answer on every machine, every test exactly once (tests a line of the list
would pick together go together). A test not timed yet still runs, counted at its browser's median. The camera and
sound lane is balanced per browser: each machine runs one Chrome and one Firefox test at a time, so both get their
share. `apps/web/src/shards84.test.ts` checks every test is in exactly one shard (by Playwright's own matching), the
balance, the untimed and the tie cases, and that the times file is fresh (at most 10% of tests untimed).
**Refresh the times** after a green CI run, when many tests were added or changed: `pnpm --filter @magnolia/web
e2e:durations <run id>` (it downloads that run's reports with `gh` and rewrites the file; commit it).

**The iPhone at its own size.** 23 test files set a 1280 × 800 window (`test.use(laptopSize)`, `e2e/fixtures.ts`); on
the iPhone lane that made it Safari again at a laptop's size. There only their `@smoke` and `@phone` tests run now, at
the phone's own size, with the partner on the same phone (`partnerContext`). The games' smoke tests are new phone-size
coverage; at that size a page may scroll down, but never sideways. `@phone` keeps the phone-size tests in those files
(the pages' picture loops on a phone, the phone lobby and tag menu, Random's roll) and a new one: on a touchscreen a
tap leaves no hover lift or tint behind (`polishR5`), which was the touch branch of the laptop-size hover checks.
**What only laptop sizes check now** (a known gap): the iPhone engine no longer runs the laptop-size tests'
flows (Doodle's pictures and pixels, the lobby's tabs, the polish rounds' laptop layouts). Safari runs them all.

**Chrome only, by tag.** `@game` (each game's long tests, #75) and `@chrome`: only Random's two "can land on it"
rolls (`live66`, `live73`), where Random lands being the room's decision, tested in the room's own tests. The roll
itself shows in every browser (`live58`'s P15, `@phone` too). The lane check fails on any other `@chrome` test, on a
test that runs in Chrome only without a tag, and on Firefox and Safari not running the same tests.

**Waiting for the real thing.** Fixed waits for something to settle are gone where there's an event to wait for:
`still(locator)` and `settled(page)` wait for the element's or the page's animations to finish (`getAnimations()`,
endless ones left out), and the pages' picture loops run on Playwright's fake clock (`stopClock`, `tickUntil`)
instead of their real seconds. The ones that stay say why: a wait that proves something doesn't happen for a while
(Random keeps the pick until it lands; a stopped picture stays put), a room's deliberate gap (Swap sides, Random's 3 s),
and Dialed In's fit check while matching (its answer countdown is itself an animation, so "every animation finished"
would wait out the round).

**The flakes, at their causes** (each reproduced, then shown to hold 10 times over with no retries; WebKit, iPhone and
the camera lane on CI through a temporary job):

- `polish32r4` (Safari): "Ready" also matched "Not ready", so the test pressed Not ready twice; and the hover and
  edge were read mid-transition, or on a page Safari wasn't drawing. Exact names, `still()`, the page to the front.
- `analytics52`, `polishR5`'s Select: Select or Ready was sent before the room's echo of the last change, so it was
  for the old layout or settings (the room rightly ignored it). The tests wait for the echo on both screens.
- `lobby67` and `polishR5`'s halo: **the app's bug.** The room takes a pick, a layout, a style, a colour, a game's
  settings or your local time at most one per 250 ms, measured when each arrives; the website spaced them by when it
  queued them, and a refused one was lost (the room stayed on the older choice). Now the gap counts from when a change
  really leaves, and a change refused as too quick goes again after the gap, the latest only.
- `quality38` (Chrome's camera lane, 180p instead of 720p): **the app's bug.** The call switched to "keep the size"
  only once connected, so on a busy machine the video started at a low size and stayed there. It starts that way now.
- `doodle80` (WebKit): the pair was read once at "connected", before the browsers had chosen it, and the candidates
  before gathering ended. The pair is now polled from the browser's own stats, and the test waits for gathering's end.
  Then a third way, 1 in 10 on CI: WebKit stops looking for addresses once it's connected, so the second page can
  connect through the first page's stand-in address without one of its own. The check now asks what's promised: the
  pair used has the stand-in's address at one end, and no outside address anywhere.
- `doodle80` in Firefox ("both saves are the same PNG"): Firefox adds a private chunk to a canvas's PNG that differs
  per page (the pixels were identical). **The app** now saves only the picture's own chunks, so a save is the same
  picture in every browser.
- `video.spec`'s Try again (Safari): not caught failing in 51 runs; it now paints a first frame before the fake camera
  starts and says what it saw when it fails.
- `deploy44`'s flood tests: they waited up to 45 s for a fresh clock minute. They now flood until the first refusal,
  noting each answer's minute, and check the limit exactly for the refusal's minute (or within the answers that
  straddled two minutes).
- The style tests' clock (seen on this PR's CI): it started at noon on 2026-12-24, which became the past that afternoon,
  so the runtime ran the room's alarms by itself and ended a session. A year ahead now, as the rule above says.
- The games' settings (found removing the tests' 300 ms waits): **the app's bug.** Colour Match, Dialed In and Stacked
  sent a settings change straight away, and the room dropped one that came inside its 250 ms gap, so of two quick
  clicks your partner saw the first. They're paced and resent like the other choices now, the latest only; your local
  time too (the room used to drop it without a word; now it says so and the website sends it again).
- Select before both picks (camera lane, Firefox): one screen pressed Select while the other screen hadn't shown the
  last pick yet, so the two Selects were for different layouts. The tests wait for "You both picked" on every screen.
- Get ready on a phone scrolled sideways (camera lane, both browsers, when a busy machine made the connection
  "okay"): **the app's bug.** The connection note was up to 14rem wide on a tile narrower than that. It's capped at
  its tile's width now; a test makes the connection weak on purpose so the note always shows.
- `quality38`'s step-up to 1080p (Chrome's camera lane, 3 calls in 30): **the app's bug.** Chrome's estimate of your
  upload settles once, a second into the call, and stays put while the call sends less than its cap allows (the test
  now keeps a record of what Chrome said, read where the app reads it, watched only). Settled under the 4.5 Mbit/s
  step-up, a fast call stayed at 720p for good. A call stuck at 720p now raises its cap for 3 s so Chrome measures
  again, a few times at most (DESIGN, P11 of the spec). At 1080p's 4 Mbit/s that didn't help: Chrome only measures up
  to a cap above its estimate, so the probe's cap is 6. Proven with `--repeat-each=30` on CI.
- Stacked's and Dialed In's fit checks: waiting for "every animation finished" waited out a round's countdown and the
  reveal's pops (Stacked's smoke test 60 s instead of 37). `settled()` leaves out anything with more than 2 s to run,
  and Stacked's fit check waits for its screen coming in (`cc-enter`) only.
- The heavy unit tests (Stacked's rounds, Doodle's sync and area, and later the magic wand on an empty page, 5.9 s on
  CI): the three packages now run side by side, so these get explicit time budgets, as the fuzz rule above says, with
  what they took on CI written next to them.
- The room's flood tests (`join.test`, `limits40`; the unit job, once): the burst limit refills 20 a second on the
  room's clock, and on a machine busy running three packages at once, sending 51 messages took long enough for the
  bucket to refill, so the "one over" never came and the test timed out. Shown first with a clock that moves 60 ms per
  read. The clock now stands still for the burst (a fixed time), so the test counts messages, not seconds.
- `polishR5`'s "the bars settle" (camera lane, Chrome, once): Sienna's browser, on a busy machine, sent her picture
  at 540p for its own processor ("cpu"), so Noah's bars said "okay" past the 20 s. **Accepted behaviour** (the
  owner, 2026-12-25; DESIGN, signal bars): the test records what Sienna's browser said, where the app reads it, and
  accepts bars that stay only when, in the last 5 s, it said "cpu" or sent under 20 frames a second. Later CI runs
  showed the second more often: 8 to 13 frames a second at full size with the reason "none" (the owner widened it,
  2026-12-25). A sender at full speed with bars that stay still fails: a planted bug where the bars never hide was
  caught on CI, and again on the laptop in Chrome and Firefox after the widening (Sienna sending 29 to 30 frames a
  second at 720p).
- `booth-layout`'s ten window sizes (Safari, once, 3 tests at a time): the test pressed Select and Deselect at every
  size, 10 clicks, and took 23 of its 30 s in Safari; a busy machine ran it out. It now checks every size, then
  presses Select once and checks every size waiting: the same ten screens, two clicks.
- `colourMatch57`'s "nobody answers a best of 7" (Chrome, CI only: 17 of 30 on a temporary CI job, never on the
  laptop): **the room's bug.** A message that came just after a round's time was up, before the room's alarm had
  gone off (a busy machine), left the round's deadline out as already past and moved the alarm to the 8-hour cap, so
  the round never ended. Found by logging the room's alarms on CI. A deadline that's due and not yet handled is now
  kept, outside the alarm itself (`colourMatch55.test.ts`, shown failing first); Dialed In, Stacked and Suit
  Yourself share the code.
- `polish32`'s shoot test (Firefox, camera lane, once): **the app's bug.** Two photos clicked on Pick before the
  room answered the first both went to the "earliest empty" slot, slot 1, and the room keeps the first move to a slot,
  so the second was lost and Next stayed off. Pick now remembers the photos it has just sent to empty slots until the
  room's answer (or 2 s), so the second goes to slot 2 (`RoomView.pick.test.tsx`'s #84 tests, shown failing first;
  six mutants, five caught; the timer's same-photo guard survives, a narrow case).
- `polish32`'s phone note: a note could be redrawn between finding it and measuring it (the bars are read each
  second); the notes are measured in one read now.
- `suitYourself61`'s P12 sizes (Chrome, CI): they waited for "A fresh deck", which on the fast clock is up for only
  about 0.75 s, and a busy machine's steps after Ready took longer (the trace shows it there, then gone). They don't
  test the opening (the real-speed test does), so the 900 and 390 wide ones wait for the cameras and the 1200 one
  measures the table straight away, in the opening if it's still on.

**Fewer tests, the same checks (step 4 of #84).** A reviewer listed tests that checked what another test already
checks; the owner approved the high-confidence ones. A duplicate is merged (each of its checks moved into the test
that already builds the same room, then deleted) or removed once the test that still covers it has been read. Four
more run in Chrome only (the spec's P8 says each and why): the lane check's Chrome-only list is the one place a test
can be added to Chrome alone, and a `@chrome` tag on anything else fails it.

**Fewer tests, list 2 (#84).** The same rule as step 4, for the medium list the owner approved: several sizes in one
room resized between them (lobby67's P3), and camera-lane checks folded into the camera tests that already reach
that moment (polish32r4's P46 has instantStop34's and harden42's P2; polish32's shoot test has round3's P41). The
spec's Changes list each one and what, if anything, it no longer checks. A merged test names everything it checks
in its title, so a failure still says which promise broke.

**Two tests at a time on a CI machine (step 3 of #84).** Every browser lane runs 2 at once (Playwright's default)
on CI's 4-core machines. With 3, the machine ran out of processor: Safari, the heaviest browser, waited 1 to 8 s for
a page to be still before a click (the traces' "waiting for element to be visible, enabled and stable"), and once
didn't paint a page at all for 7 s, so a two-person test that takes 20 s there went past its 30 s without being
stuck. Capping only Safari at 2 wasn't enough (a Firefox game beside it was enough to starve it). That's the cause;
a longer timeout would only have hidden it. If tests start running out of time on CI again, look at how much runs at
once on a machine before anything else. (`lanes75.test.ts` checks the 2.)

**Caches (step 3 of #84).** None added. The Next build takes 3–4 s cold on CI, so caching it would save nothing and
could serve a stale build; pnpm's store is cached by `setup-node` as before, and the look's browsers by the
Playwright version (a new lockfile is a new cache). A cache must never hide a real failure: both are keyed on the
lockfile, and clearing one is deleting it under the repo's Actions → Caches.

## Two speeds, a cache, and the heavy tests on their own (#85)

**Two speeds.** A draft PR gets the fast lane only (two machines, a few minutes); its "Full browser tests" status
says pending, so it can't be merged. Marking it ready runs the full matrix too, and every push after that does. The
gate job sets the status from every job's result (`.github/scripts/two-speed.mjs`, tested in
`apps/web/src/repo/twoSpeed85.test.ts`): green only when the matrix ran and passed on that commit, or when a ready PR
into `main` changes only docs or the version (judged on the PR's whole diff against `main`, an allowlist: `*.md`,
`docs/`, the release manifest, a `package.json` whose only change is its version). Anything unexpected (a job
cancelled or skipped when it should have run, a PR into another branch) fails closed. A Firefox- or Safari-only
failure shows up when the PR is marked ready, not on a draft: the trade-off the owner chose.

**The turbo cache.** Each checks job restores its turbo cache from GitHub's Actions cache, so a push that changes
only the website replays the shared package's and the server's passes. A task's fingerprint is its package's files
plus its listed `inputs`; a test that reads a file outside its package must list it, and
`apps/web/src/repo/inputs85.test.ts` fails if one doesn't (it finds imports, globs, `join(__dirname, …)`, paths kept
in a variable, and folders that are listed). `main` and the nightly never restore it (`TURBO_FORCE`), so a wrong
replay is caught there at the latest. The repo-wide checks (`test:repo`: the workflow, the inputs) are never cached.

**The heavy tests, without coverage.** The pile statistics (`stackedMaker.{easy,normal,hard}`), the 3,000-pile
sweep (`stackedSet.bank`) and the stroke rate test (`sync82rate`) run in `test:heavy`, without coverage (it made them
several times slower). Every test file runs exactly once, in one run or the other (a unit test checks it), and the
coverage minimums didn't change; a file whose module would lose more than 5 points stays covered. On CI at most 4 test
workers run at once on a 4-CPU machine (`MAGNOLIA_VITEST_WORKERS`); the laptop is unchanged. `pnpm check` still runs
everything.

**Chrome only, since #85 P14.** Eleven tests whose outcome the server decides (room links, a leaked code, a name shown
as text, a layout choice kept by the room, the lobby's picks, the privacy page's text) run in Chrome only, each listed
in `lanes75.test.ts` with its reason in the spec. Anything about layout, focus, dialogs, hover, touch, the camera, the
page's security policy, offline, tabs or storage stays in every browser.

**Nightly.** GitHub turns a schedule off after 60 days without activity in the repo; the Actions page says so, and
any push turns it back on.

## Real browser pixels, measured before the fix (#91)

The wand-then-fill bug was confirmed in real Chromium and Firefox before any test was written: a throwaway script drew
lines as the app does (`drawStroke`'s round caps and curves), read them back with `getImageData`, and ran the real
`floodArea` on them. That gave the exact dust to test with: a line's full colour at opacity 1 or 2 (`(255, 0, 0, 2)`
for red), which `pixels91` builds by hand and by coverage. The 7.7 MB pages aren't checked in; the e2e test in
`doodlePixels82.spec.ts` ("#91 ...") is the real-browser check, and it draws **Red at Thin** on purpose: a medium line
in a darker colour leaves no dust, and the first version of the test passed on the old code. A known gap: the dust
was measured in Chromium and Firefox only (the test is `@game`, so CI runs it in Chrome).
