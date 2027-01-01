# Dev log

A running diary of everything that went into Magnolia, **including the invisible work**: security,
testing, tooling, decisions and detours. Written so that, when it's time to record build-in-public
content, you can walk through it top to bottom and re-enact each step.

**How to use it for recording**

- Each entry says which **version to flip to** (a tag) and **what to show on camera**.
- To show the site at any point: ask Claude _"show me `<tag>`"_ (runs that exact version at
  http://127.0.0.1:3001 without touching your work), then _"next"_ / _"flip to `<tag>`"_. Or do it yourself:
  `git switch --detach <tag> && pnpm install && pnpm dev`, then `git switch main`.
- Screenshots of every PR live in [`docs/progress/`](progress/). The architecture and every decision are in [`docs/DESIGN.md`](DESIGN.md).
- Invisible work is shown through GitHub pages (Security tab, a PR's Checks, Releases) or the docs themselves.

Every PR adds its own entry here (newest at the bottom). Dates are when the PR merged (UTC).

---

## Phase 0: Design (before any code)

Everything below happened in conversation before the first line of code. The outcome is written up in
**[`docs/DESIGN.md`](DESIGN.md)** (architecture diagram, MVP scope, decision log with alternatives). For video, this
phase works well as a whiteboard / screen-share of `DESIGN.md` while you tell the story.

### 0.1 Reverse-engineering LDRbooth

**When:** 2026-11-29 · **Visible?** No

**What:** A deep-dive into a friend's photobooth app. FastAPI server that only (1) tracks 2-person rooms in memory,
(2) relays WebRTC setup messages, (3) referees the 4-shot countdown. No-framework TypeScript client where each browser
captures **both** video frames (its own and the partner's incoming one), then a canvas builds the strip.

**Weaknesses found:** partner frames come from compressed video (can be blurry, and the two strips differ); the
countdown starts whenever each browser hears the server (timing skew); no audio; STUN only (fails on strict networks);
in-memory rooms on a free Render instance that sleeps (~1 min cold start); fragile reconnects; no accounts or saved photos.

**Show on camera:** LDRbooth's live site and repo next to the list of weaknesses. "Here's what I liked, here's what I'd fix."

### 0.2 System design: what runs where

**What:** The core architecture questions and their answers:

- **What does the backend even do?** Since video goes directly between browsers, the server only introduces them,
  tracks who's in the room, and referees shared state. LDRbooth's FastAPI did exactly that.
- **Next.js backend vs a separate TypeScript server:** Next.js server functions are short-lived (request → response →
  gone) and can't hold WebSocket connections, so live rooms need a long-lived realtime server. Next.js's backend stays
  available for normal requests later (accounts, async activities).
- **Video: LiveKit vs raw WebRTC:** LiveKit (a managed media server) was the easy route, but its free tier is capped
  and it costs ~$50/month+ once real users arrive. For 1:1 calls, **peer-to-peer** WebRTC needs no media server at all,
  and its data channel also carries realtime messages and photos.
- **STUN vs TURN:** STUN (free) helps browsers find each other; TURN relays video when a network blocks direct
  connections (~10–20% of calls) and is the only part that costs bandwidth.
- **Rooms:** activity-level now (one code per activity), built so moving to platform-level (one room for a whole date)
  is cheap. With accounts later, paired couples won't need codes; codes stay for guests.

**Show on camera:** the architecture diagram in `DESIGN.md` §5; explain "video never touches our servers".

### 0.3 Cost: what's free and what isn't

**What:** Verified every free tier against official docs (a research agent fetched the pricing pages):
Cloudflare Workers/Durable Objects (daily limits, **fail instead of billing**), Cloudflare TURN (1,000 GB/**month** free,
a correction from an earlier guess), Vercel Hobby (free but **non-commercial only**), Render (sleeps after 15 min),
Supabase (pauses after a week idle), and TURN alternatives (Metered, ExpressTURN, Twilio, Xirsys, self-hosted coturn on
Hetzner/Oracle).

**Decisions:** website on Vercel, realtime server + TURN on Cloudflare (never sleeps, $0 until real traction, then ~$5/month).
Vercel → Cloudflare later is ~a day of work.

**Show on camera:** `DESIGN.md` §7's cost table. Story beat: "I almost picked LiveKit, then saw what it costs at scale."

### 0.4 Risks and obstacles

**What:** A risk review before building: financial (free tiers failing on a viral day, TURN abuse, pricing changes),
technical (Safari/iOS WebRTC quirks, different camera aspect ratios, device clock skew, two-person testing), architectural
(P2P tops out ~4 people, no Netflix watch-together due to DRM, two hosting vendors, Cloudflare lock-in, anonymous rooms,
React Native rewrite later, photos being sensitive data).

**Show on camera:** walk through the risks and how each was answered (most by how the code is structured).

### 0.5 Abuse guardrails

**What:** Listed everything that needs protecting and agreed a limit for each (17 items: rooms per day, wrong-code
attempts, room size, connection/message rates, message size, room lifetimes, TURN cutoff and credentials, video bitrate,
photo size, usage alerts). Tweaks from the discussion: per-day instead of per-hour room limits (dates are 2–4 hours and
bugs may need a fresh room), "X attempts left" messaging, room size configurable up to 4, long sessions allowed (Magnolia
doubled as a better video call than WhatsApp). All numbers live in `packages/shared/src/limits.ts`.

**Show on camera:** `limits.ts`. Story beat: "free tiers fail instead of billing, so limits protect availability; TURN can
bill, so it gets a hard cutoff."

### 0.6 MVP and ways of working

**What:**

- **MVP = the photobooth**, deployed, done well. Other activities after, reusing rooms/video/server. ("Is the MVP all the
  games?" No: launch sooner, learn from users, reuse the infrastructure.)
- **Process:** small PRs per piece of a feature (reviewable, easy to undo, focused security review); tests at every
  level from day one; versions = finished features (0.x until the MVP); screenshots and progress tags on every PR for
  recording; this dev log.
- **Product details decided along the way:** mic off by default with a mute toggle; host's date on the strip (timezones);
  half-shot mode previewed live in the cameras; each person sends their own full-resolution photo.

**Show on camera:** `DESIGN.md` §4 (MVP) and §11 (decision log): 14 decisions, each with the alternatives and the reason.

---

## 1. Project skeleton → `v0.0.0`

**When:** 2026-11-30 · **Tag:** `v0.0.0` · **Visible?** Barely (a placeholder page)

**What:** A pnpm + Turborepo monorepo: `apps/web` (Next.js), `apps/realtime` (Cloudflare Worker with one Durable
Object per room), `packages/shared` (room codes, message schemas, the agreed abuse limits in one file).
Tests from day one (Vitest, Workers-runtime integration tests, Playwright), GitHub Actions CI, README with a Git cheat sheet.

**Detours:**

- Packages' newest versions didn't all work together: Vitest 5 for Cloudflare's renamed test plugin,
  TypeScript held at 6.0 (ESLint's TS plugin rejects 7). ESLint started on deprecated 9, then was tested and moved to 10.
- First push to GitHub: password auth isn't allowed any more, so we set up the `gh` CLI. Checked that the new
  login only applies to github.com and that personal repos commit with the personal identity.
- Learned what git worktrees are (why the code first appeared under `.claude/worktrees/`).

**Show on camera:** flip to `v0.0.0` (the plain "Magnolia" page); the repo's folder structure; the first green
CI run on GitHub (Actions tab).

**Numbers:** 21 tests at launch (12 shared, 1 component, 8 realtime server).

---

## 2. Home page → `v0.1.0`

**When:** 2026-12-01 · **PR:** #1 · **Tag:** `v0.1.0` · **Visible?** Yes

**What:** The first real page. Graph-paper background (faint squares, darker every 5), handwritten headings
(Caveat), pink/blue as the two partners' colours, an activity grid with Photobooth live and Draw Together,
Questions and Mini-games marked "Coming soon". 2 columns on phones, 4 on desktop.

**Show on camera:** flip `v0.0.0` → `v0.1.0` for the before/after. Hover the Photobooth card (pink shadow lift);
narrow the window to show the phone layout.

**Story beat:** design direction chosen from options (grid style, heading font, what pink/blue mean). Screenshot
review caught "Coming soon" tags overlapping the row above on phones.

---

## 3. Security baseline

**When:** 2026-12-01 · **PR:** #2 · **Visible?** No (rides along in `v0.1.0`)

**What:** CodeQL code scanning on every PR, Dependabot for vulnerable dependencies, `SECURITY.md` with a threat
model (what's at risk, example attacks, defences, status), a PR template with a security-impact checklist.
Turned on Dependabot alerts/fixes and private vulnerability reporting.

**Show on camera:** `SECURITY.md`'s threat table; the repo's **Security** tab; the PR template's security checklist on any PR.

**Story beat:** "Are those three tools really enough for security?" Answer: no, they're one layer of seven.
Talk through the threat model (room privacy, the free tier as a cost target, the TURN key, XSS…).

---

## 4. Versioning: release-please and the 1.0.0 surprise

**When:** 2026-12-01 · **PRs:** #3 (closed), #4, #5 · **Tag:** `v0.1.0` · **Visible?** No

**What:** release-please turns commit messages (`feat:`, `fix:`) into version numbers and a changelog. Its first
release PR wrongly proposed **1.0.0** with tags like `magnolia-v1.0.0`: the config put the package name in tags,
so it didn't recognise `v0.0.0`. PR #4 fixed the config (dry-run verified it now proposed 0.1.0), and merging
release PR #5 created `v0.1.0`.

**Decisions:** stay on 0.x until the MVP; one minor version per finished feature; the open release PR
(#8, "release 0.2.0") waits until the photobooth is done. For websites, versions are milestones (real web apps
use continuous deployment); proper release automation matters more once the mobile app exists.

**Show on camera:** the **Releases** page (`v0.0.0`, `v0.1.0`); closed PR #3 vs PR #4 for the bug and fix.

---

## 5. Photobooth lobby

**When:** 2026-12-01 · **PR:** #6 · **Tag:** `progress/06-photobooth-lobby` · **Visible?** Yes

**What:** `/photobooth` with **Create** and **Join** stacked on the left and illustrated sample strips (classic
and half-shots, drawn in SVG) on the right. Pop-ups (native `<dialog>`, bottom sheets on phones, Back/Esc close
them). Join has the name on top and a typo-friendly code box (auto `ABC-DEF`, explains `0/O/1/I`). Optional names
remembered on the device. A room page with code, copy/share, and a "waiting for partner" placeholder.

**Decisions:** pop-ups vs pages (pop-ups for short tasks, the room is a real page); booth choices (layout, shot style)
are a **group decision inside the room**, so Create stays one tap; the full booth flow designed:
Layout → Shoot → Pick → Frame → Done, with +2 extra shots and retakes.

**Show on camera:** flip to `progress/06-photobooth-lobby`: open both pop-ups, type `hhh ggg` (becomes `HHH-GGG`),
type a `0` to see the error, press Back to close a pop-up, open a room. Screenshots in `docs/progress/06-photobooth-lobby/`.

**Numbers:** 53 unit/component/integration + 11 browser tests.

---

## 6. Security fixes: the alerts nobody saw

**When:** 2026-12-01 · **PR:** #7 · **Visible?** No

**What:** "Did we run all the tests? Is security OK?" revealed **5 open alerts on `main`** that every PR check had
missed (PR scans only flag _new_ problems). Fixed: a false-alarm "biased random" in room codes (rewritten in a
provably unbiased form, plus a test proving every character is equally likely); 3 unpinned third-party GitHub
Actions (pinned to exact commits); a `ws` package DoS bug (dev-only, forced to the patched version). A follow-up in
#9 simplified the `ws` override so Dependabot recognised the fix.

**Process change:** every PR summary now includes **repo-wide** alert counts, not just the PR's own scan.

**Show on camera:** the Security tab's **closed** alerts; PR #7's table of alert → real risk → fix.

**Story beat:** a great "lesson learned" moment: green checks ≠ secure.

---

## 7. Test infrastructure

**When:** 2026-12-02 · **PR:** #9 · **Tag:** `progress/09-test-infra` · **Visible?** Mostly no (two text colours changed)

**What:** Coverage for every package with minimums that fail CI if coverage drops (realtime server 98%, shared 90%,
website 82%), with a coverage table on every PR's checks page. Browser tests now run in **Chrome, Firefox, Safari
(WebKit) and iPhone**. axe accessibility scans on every page. `docs/TESTING.md`: when to write tests and when a PR is
"tested enough". PR template gained an acceptance-criteria → tests table.

**Found on the first run:** the "You"/"Partner" labels were below the 4.5:1 contrast minimum, so the pink/blue text
colours were darkened slightly.

**Show on camera:** PR #9's **Checks** page (the coverage table in the summary; the 4-browser e2e job); `docs/TESTING.md`'s
"Is it tested enough?" checklist; flip `progress/06` → `progress/09` and zoom into the room labels for the contrast fix.

**Numbers:** 54 unit/integration tests · 47 browser test runs across 4 browsers · coverage 98 / 90 / 82%.

---

## 8. Design doc and dev log

**When:** 2026-12-02 · **PR:** #10 · **Tag:** `progress/10-design-devlog` · **Visible?** No (docs)

**What:** Wrote up the design phase we'd done in conversation as `docs/DESIGN.md` (goals, MVP, architecture,
costs, a decision log with alternatives) and started this dev log, backfilled from day one, so nothing gets
forgotten before recording. Every PR now adds an entry (PR template checklist).

**Also:** first "flip back in time" test, running `v0.0.0` side by side on port 3001 and flipping to the latest.

**Show on camera:** the two docs; the PR template's Docs checklist. Story beat: "I realised I'd forget the invisible
work, so I made the project document itself."

---

## 9. Real rooms on the server (the riskiest part so far)

**When:** 2026-12-03 · **PR:** #11 · **Tag:** `progress/11-realtime-rooms` · **Visible?** No (server only;
the website connects in the next PR)

**What:** The realtime server now really creates and runs rooms: `POST /rooms` (with a Turnstile bot check),
`POST /rooms/:code/check`, and the room WebSocket (names exchanged, host/guest roles, partner joined/left).
Every abuse protection from the design phase is enforced and tested:

- **Layered limits** (the "club entrance" analogy): Cloudflare's edge → format checks → origin allow-list →
  bot check → per-device limits → a generous per-IP backstop → the free tier's hard cap.
- **Wrong codes:** 5 per device, "No booth with that code", then "3, 2, 1 attempts left", then a 15-minute block
  that even a correct code can't bypass. Per network: **allow → challenge → block** (50 checks free, then each
  needs a quick human check up to 200, then blocked), so a whole campus keeps working while bots are stopped.
- **Rooms:** only server-created rooms can be joined; max 2, enforced inside the room so 3 people joining at
  the same instant can't all get in; empty rooms close after 10 minutes, sessions after 8 hours.
- **Seats:** every seat has a secret key, so dropping and coming back (any device) is seamless; the host can
  **Refresh room** (remove everyone, new code).
- **Flooding:** 30 connections/minute per network, 20 messages/second (bursts of 50), 16 KB message cap.
- **Privacy:** IPs and device IDs are only ever stored as salted hashes. The server fails closed if misconfigured.

**Story beats (lots of good material here):**

1. **"Does per-IP even make sense?"** Shared networks (schools, mobile carriers) put many people behind one IP, so
   per-IP limits alone would block innocent people, and bots rotate IPs anyway. That's how we got to layered limits.
2. **Tests that pass on the first try are suspicious.** We deliberately broke the security code 8 ways (mutation
   testing). 7 were caught; the survivor revealed an untested second line of defence, which now has tests.
3. **The coverage gate caught us.** New shared code wasn't tested in its own package, CI's minimum failed, and we
   added the missing tests.
4. **The security review found a race:** 120 simultaneous guesses all got answers instead of 50. We fixed it
   (count before looking up, in one step) and **proved the fix by running the new test against the old code**
   (120/120 → 50/120). Also: IPv6 homes get billions of addresses, so limits now apply per /64.
5. **Are the limits too strict or too loose?** We checked every limit against normal use vs abuse. All kept,
   except a debate about the 8-hour session (couples who sleep on call); kept at 8 for now, easy to raise.
6. **"What about an 80,000-student school on one IP?"** No fixed per-IP number fits both one home and a campus. The
   fix wasn't a bigger number but changing what happens at the limit: **challenge instead of block** (the same
   pattern logins use after failed attempts). A wrong number now costs real people a quick check, not a lockout.
   Room creation already needs a human check every time, so its backstop went from 100 to 2,000/day.
7. **"Can two rooms get the same code? Can two people both become host?"** Both are handled because each room
   processes one request at a time. We added tests that force a duplicate code and that race two joins.
8. **"$5 plan? I thought we weren't paying."** We aren't: the free plan fails instead of billing. Whether to pay
   $5/month to stay up on a viral day is a launch-time decision, now written down in the design doc.
9. **"Have we tested leaving and reconnecting?"** Partly, so we added tests for closing the tab, the host dropping
   and returning, the block really lifting after 15 minutes, keep-alives, and cleanup after both people leave.
10. **Running the 5-question checklist on our own PR** found four gaps: the host couldn't remove an unwanted guest,
    failed bot checks were free for attackers but cost us requests, a refused create still used up the person's
    daily rooms, and name changes could spam a partner's screen. All fixed.
11. **"Kicking is pointless if they have the code."** That led to **Refresh room** (remove everyone, kill the leaked
    code, new code for the host) and the question **"who even is the host?"** Answer: whoever created the room,
    proven by a secret host key, because "first to connect" let an intruder grab the role.
12. **"What if my laptop dies and I switch to my phone?"** First answer: the phone **knocks** and the partner taps
    "Let them in". Re-running the checklist on that found **knock spam** (pop-up after pop-up), so a "No" paused
    knocking for a minute. Built and tested…
13. **The tests found two of my own bugs**: counting every bot check up front throttled real people creating rooms
    at the same moment, and a host whose old connection still looked alive after a Wi-Fi drop was refused as
    "room full". Both fixed, with tests.
14. **…then cut the knock.** "If a code leaks, the room is cooked anyway, so why make the happy path ask
    permission?" Designing the no-ill-intent version first, then asking only "can a bad actor do anything worse
    than a leaked code already allows?", untangled it. Now people **just join**; every seat has its own secret key
    so Wi-Fi blips never swap roles; a new device takes the empty seat and the old key stops working. "Host" now
    means only "whose date is on the strip" and "can Refresh room". Deleting a whole feature (knocks, timeouts,
    cooldown, ~15 tests) made the design simpler and removed an accepted risk.
15. **The checklist's "many at once" question found a race in the new code**: two people joining at the same
    instant could overwrite each other's seat key. Fixed by doing all the slow work before reading the seats, and
    proven by a test that fails when a delay is slipped back in.

**Show on camera:** the test run (`pnpm --filter @magnolia/realtime test`, with test names reading like a spec);
the live smoke test output (an evil site refused, a real room created, the 4-3-2-1 countdown, then the block);
PR #11's tables; the before/after of the burst test. No UI change, so flipping versions shows nothing new here.

**Numbers:** 118 server tests (186 total) · server coverage 96% · 36 deliberate bugs (mutations), all 36
caught · 0 security alerts.

---

## 10. The website joins real rooms

**When:** 2026-12-03 · **PR:** #12 · **Tag:** `progress/12-web-rooms` · **Visible?** Yes

**What:** The website now talks to the real realtime server. **Create** runs a Turnstile human check and gets a
real code; **Join** checks the code with the server ("No booth with that code… 3 attempts left", then "Too many
tries. Try again in 15 minutes."); the room page connects live: your partner's name appears when they join,
"Reconnecting…" after a blip, and a screen for every way a booth can end (refreshed by the host, opened in another
tab, session over, seat taken, no such booth). The host gets **Refresh room** with a confirm pop-up. The lobby
shows **"You were in booth ABC-DEF · Rejoin"**. Colours now follow the seat (host pink, guest blue).

**Invisible work:**

- An activity-agnostic rooms layer (API client, storage, a connection class with reconnects) that video and future
  activities reuse.
- E2E tests now start their **own** website and realtime server, and run **two (or three) people** at once in
  separate browser profiles.
- A localhost-only server switch so test browsers (all on 127.0.0.1) don't trip the per-network limits, tested so
  it can't affect production.
- The 5-question review and mutation testing are now in `TESTING.md` and the PR template.

**Story beats:**

1. **"The tests hit our own rate limits."** Every test browser comes from 127.0.0.1, so one run would trip the
   per-network limits built for real networks. Instead of loosening the limits, a switch makes each test device
   count as its own network, and it only works on a localhost server.
2. **The two-person test found a real server bug on its first run:** renaming yourself right after joining was
   silently refused, because the server counted joining as a name change. The old server test had quietly worked
   around it by waiting a second.
3. **A busy network would have asked for the human check twice** (once in the Join pop-up, once on the room
   page). The pop-up's check now hands its "join pass" to the room page, and creating a room grants one too.
4. **The 5-question review on the website:** "many at once" caught that after a server restart every open booth
   would reconnect at exactly the same moments, so retries are now randomised (±30%). It also added a hint for
   someone switching devices who's briefly told "full".
5. **Mutation testing found two weak tests** (a double-start test that never really double-started, and a
   tampered-storage test that would pass even without the check). Both rewritten; 20/20 deliberate bugs caught.
6. **A flaky accessibility scan:** it sometimes ran while the Create button was fading in from "disabled", so the
   text looked low-contrast. The test now waits for the fade to finish.
7. **Testing it by hand found a fairness bug:** the host refreshed, the partner opened their (real) old link, and
   it counted as a wrong guess toward the 15-minute block. "An old link isn't a guess." Now a refreshed or ended
   booth leaves a 24-hour note, so old links say "This booth was refreshed / has ended" and use no attempts. Bonus:
   a retired code can't be handed to a stranger's new room while old links are still around. Mutation testing on
   it found one missing test (the host refreshing in the moment between your check and your connection).
8. **Hand-testing found a role swap:** both people pressed Leave, the host came back first and became the
   _partner_. Leaving deleted the seat key, so both returned as strangers. Leaving now keeps your key (only the
   Rejoin card hides). Every automated test had closed tabs instead of pressing Leave, which is why none caught it;
   there's now a test for exactly this.
9. **"How do we know it's safe?"** An **independent review** (a fresh agent given only the diff and the intended
   security model) found no security holes, but five reliability bugs: "Try again" could silently do nothing; a
   laptop waking from sleep could look connected for minutes (no ping watchdog); a hung connection could show
   "Opening the booth…" forever; an ad blocker blocking the human check was a silent dead end; and pressing Refresh
   twice could create two rooms. All fixed, each with a test, and each test proven by breaking the fix on purpose.
10. **"What are we missing?"** Two answers. First, no real-browser test of losing Wi-Fi, so we added one
    (Playwright can take a browser offline). It failed in all four browsers: the page took ~1 minute to notice,
    and used up its retries while offline. Now it listens for the browser's own offline/online signals:
    "Reconnecting…" at once, retries paused, back in the room ~2 s after the internet returns. Second, keeping
    your seat key after Leave meant a shared computer's next user could take your seat for hours. The owner's
    idea: keys expire after **30 minutes away** but renew while you're in the room. Free (browser-side only), and
    30 minutes outlasts an empty room (10), so roles still can't swap.
11. **A second, fresh independent review** (the first one's findings were already fixed) still found six things.
    The two that mattered: checks of a _real_ code were free, so one script with one code could burn the whole free
    tier; and a reconnect after a Wi-Fi blip went through the same check, so a server hiccup or a stranger guessing
    codes on the same mobile network could end your date. Fixes: every check now counts per network (50 free, then
    the human check, then blocked at 200), and anyone who's had a seat gets a **rejoin pass** for that booth, so
    reconnects skip the check entirely. Also fixed: the partner being told "they left" when you reconnected; dead
    connections keeping the booth "full"; blocked browser storage making the creator the guest; old codes left in
    storage and in page titles. Mutation testing showed two tests that couldn't reproduce their bug (the test
    runtime never delivers a dead connection's late "closed" event), so the tests now deliver it by hand.
12. **A third review, of the fixes themselves,** found that the new rejoin pass had reopened the very cost hole
    we'd just closed (a script seated once could reconnect all day for free), so rejoins are now capped at 20 per
    10 minutes per device per booth. It also found that a test called "pinging keeps your seat" never actually
    pinged, and a "left, then joined" flicker when someone came back after a silent drop. **Lesson on mutation
    testing:** a test that was already failing made two deliberate bugs look "caught", so the mutation script now
    refuses to run unless every test passes first.
13. **Walking through the happy path with the owner** turned up three tweaks: the Rejoin card could point at a booth
    that had already closed (it now shows for 5 minutes, matching how long an empty booth lasts, with no extra
    server requests); the empty-booth window went from 10 to 5 minutes ("if both left on purpose they'd make a new
    one"); and Refresh room now counts toward the daily room limit (one create plus 5 refreshes used to make 6 rooms
    for the price of 1). Also asked: "is pinging every 25 s too much?" No: it's the norm, answered by Cloudflare
    without waking the room, about 115 requests per 8-hour date.

**Show on camera:** flip `progress/11-realtime-rooms` → `progress/12-web-rooms`. Two windows (normal + incognito):
create in one, join from the other, watch "Sam is here!" appear on both; close a tab and watch "waiting…"; reopen
and click **Rejoin**; as host, **Refresh room** and watch the partner get "The host refreshed this booth"; type
wrong codes to show the countdown. Run `pnpm test:e2e` to show three browsers' worth of people joining each other.
Screenshots in `docs/progress/12-web-rooms/`.

**Numbers:** 337 unit/integration tests (153 server · 36 shared · 148 website) · website coverage 82% → 94% ·
101 browser test runs in 4 browsers · 69 deliberate bugs, all caught · 3 independent reviews (0 security holes;
reliability and cost fixes) · 0 security alerts.

---

## 11. Live video call

**When:** 2026-12-04 · **PR:** #13 · **Tag:** `progress/13-video-call` · **Visible?** Yes

**What (as merged):** Live video between the two of you. Press **Turn on camera** (only the camera is asked for;
sound too, muted to start, if you've allowed the mic for the site yourself), and once your partner has too, you
see each other: host on the left, guest on the right, everyone mirrored, the same picture on both screens. Camera
on/off, a speaking glow in each person's colour, clear messages for a blocked, missing or busy camera, "Couldn't
connect video · Try again", and "Tap to hear" if a browser blocks sound. Leaving or closing the page turns the camera light off. Video recovers on
its own after reloads, Wi-Fi drops and the partner leaving and coming back.

**How it works:** the video goes **directly** between the two browsers (WebRTC); the room only passes the small
setup messages between the two seated people, so the video never touches our servers and costs us nothing. Free
STUN servers help the browsers find each other. (The relay for strict networks is the next PR.)

**Story beats:**

1. **"Will it cost us?"** We checked Cloudflare's actual rules first: every 20 incoming messages count as 1 request,
   and there's a separate 100,000-writes-a-day storage limit. So setup messages never touch storage, and every seat
   gets 1,000 messages an hour (kept across reconnects). A booth can cost at most ~100 requests an hour.
2. **Per seat, not per room:** a shared room budget would let an intruder's flood get the real partner
   disconnected. Per seat, only the flooder is cut off.
3. **The 5-question review found a privacy gap in the first version:** if your partner (or a stranger with a
   leaked code) turned their camera on, your browser would set up the connection and share your network address
   without you clicking anything. Now it's **consent first**: nothing is sent until _you_ press Turn on camera,
   with a browser test that counts the messages (zero).
4. **A one-line bug hid behind its own safety net:** the call "failed gracefully" every time because the new link
   reported its status before it existed; the graceful-failure code then showed "Couldn't connect". Found by
   recording the actual messages between two browsers.
5. **Repeated tests found a Chrome-only race:** when both people pressed the button within half a second, Chrome
   failed about 1 in 3 times (both browsers "offered" at once). The standard fix wasn't enough, so we removed the
   race entirely: the host always starts and the guest only answers. 96 out of 96 repeated runs passed after.
6. **The independent review found 8 more**, mostly about cost: going over the message budget caused an endless
   reconnect loop (each one costing requests and storage writes); "3 video retries a minute" never actually stopped
   (real failures take 15–30 s); one shared "still joining" budget let a stranger block everyone's rejoins; one
   message every 10 s could keep a room awake all day (server time is the tightest free limit); an earlier click
   would send your camera to whoever took your partner's seat; the camera stayed on after the booth ended; and
   Google's STUN server saw every user's IP. All fixed, each with a test.
7. **The review also caught weak tests:** the privacy test only counted WebSocket messages, but network addresses
   are gathered by the browser's video connection, not sent over our socket. It now counts the video connections
   themselves (zero before your click). The "no storage writes" test compared contents; it now watches every
   storage call.
8. **Mutation testing:** 37 deliberate bugs in the server, message formats and call code (consent, budgets,
   wake-ups, takeovers, sessions, restart caps, quality cap, camera left on…), all caught, after one new test.
9. **An audit of the tests against the spec found 4 more bugs, all of which mutation testing had missed.** The
   question was "do the tests check what we promised, or what the code happens to do?" Two reviewers compared
   every test with the docs, and a third wrote 46 new server tests from the docs alone, without seeing the code
   (all passed: no new server bugs, and they're kept as `spec.test.ts`). The bugs:
   - **No sound from the guest.** Browsers deliver each of the partner's tracks separately, and we kept only the
     last one: video, no audio. The fake video connection in the unit tests always bundled them, and the browser
     tests only checked for moving pictures.
   - **The 120-wake-ups limit didn't work in production.** It lived in the room's memory, and Cloudflare unloads
     a quiet room after ~10 s: exactly the gap the slow-drip attack uses. The old tests wrote straight into that
     memory, so they could never notice. It now lives with each connection.
   - **The camera could turn on after the booth ended**, or after a stranger took the seat, if it happened while
     the camera prompt was open.
   - **Video could get stuck on "Connecting"** after the partner hit the 5-a-minute restart cap.

   Each fix started with a test that failed first (tests first from now on).

10. **Sound without video, built tests-first.** You can **Join with sound only** (the camera is never asked for),
    a missing or busy camera falls back to sound, and **Turn camera on** adds video later without reconnecting. The
    tests came first, written from the promises and failing (18 browser tests, then 49 unit tests). They measure
    real sound arriving (an audio meter on the partner's stream), not just that a track exists. A detail that
    mattered: only the host may start a setup, so the host's offer now always has a sound slot and a video slot,
    and a camera added later just fills its slot. 19 deliberate bugs in the new code, all caught (one only after
    a test was sharpened).
11. **"I can't hear anything" → a speaking glow.** Trying it, you couldn't tell whether sound was getting through,
    so each tile now glows in that person's own colour (pink, blue, or later whatever they pick) while sound is
    actually arriving (or, on your own tile, while your mic picks you
    up). The browser tests now check sound the same way you see it, including that the glow stops when the other
    person mutes, so a glow that's always on can't pass. On GitHub, Firefox heard nothing at all: its Linux
    machines have no sound device, so Firefox never starts its sound processing. CI now starts a silent virtual
    one. That made Firefox pass, and showed up a real flaw: the glow looked at only the latest 10 ms of sound every
    100 ms, and Chrome's test mic beeps for 20 ms every 500 ms, in step, so a run could miss every beep (a quick
    "hi" could be missed too). Each check now looks at all the sound since the last one. Retesting Firefox alone
    (27/27) also showed the earlier local failures were the overloaded machine, not the audio. 13 deliberate bugs
    in the glow, all caught (after one more test).
12. **One command, no reruns; no mirroring.** The camera-and-sound tests now run in their own lane (one at a time
    per browser, next to everything else, one automatic retry shown as "flaky"), so `pnpm test:e2e` is all you
    run: 3 full runs in a row, 160/160, with the laptop at load 29. And your own video is no longer mirrored: you
    see exactly what your partner sees (tested on both screens, including every parent element's transform).
    Two more attack tests: a partner's messages can never open your camera or mic, and with sound only the
    video slot sends nothing (both already held; now they're guarded).
13. **A product call: it's a photobooth, not a call app.** After trying it, the sound-only option felt wrong for the
    booth: the point is the video, and couples usually talk on WhatsApp or FaceTime anyway (that's how Digibooth
    gets used). So it's one button again, **Turn on camera**, mic muted, unmute if you like; no camera means "here's
    why, Try again". Measured first, to be sure audio wasn't the problem: 0 lost sound packets and under 0.1% of
    sound filled in over 20 s (the choppiness heard on one Mac is its two windows' echo cancellation fighting one
    mic and speaker). The browser already uses Opus, the same audio codec as WhatsApp and Discord. The tests came
    first again (the old sound-only ones removed, new ones pinning "no camera, no call"); 4 deliberate bugs that
    would bring sound-only back, all caught.
14. **Sound really is optional now.** Allowing the camera but blocking the mic used to fail with "Camera access is
    blocked (and mic)". Now the camera turns on without sound, and someone without a mic gets no mic button and
    no muted icon, on either screen: the "camera/mic" message gained a "has a mic" flag, checked on the server
    like everything else. Writing the test showed the old message format silently dropped unknown fields, so
    the flag would never have arrived without the format change. The "Your mic starts muted" line is gone: the
    button is about the camera. 6 deliberate bugs, all caught. Testing from a phone needs https, so it waits for
    an early preview deploy (not a tunnel from a work laptop).
15. **Camera first, for real: the mic is never asked for.** Turn on camera asks for the camera only. If you've
    allowed the mic for the site yourself (in the browser's settings), it's used, muted to start, so the sound
    code stays alive and tested while the booth's focus stays on video. The tests needed Firefox to count the mic
    as allowed (a test setting), or every sound test would have gone silent. The new browser test was written
    after the code this time, so it was checked by breaking the code on purpose ("always ask for the mic"): it
    failed, as it should.
16. **Mirroring, settled by a heart.** We'd removed mirroring so both people see the same picture, then previewed
    "everyone mirrored". The question that decided it: if each of you holds half a heart, which setting makes it
    whole? Because each screen shows you on the left, the halves must meet in the middle on two different screens
    at once, and only the usual way works (your preview mirrored, your partner sees you the right way round):
    each of you holds your half towards the other's tile. The browser test is that heart, using the real
    on-screen flips and tile positions; both other settings fail it.
17. **…and then settled again, by the photo strip.** The heart works with the Zoom setup, but its two screens are
    mirror images of each other, so the photo would match only one of you. The rule that decided it: what you
    see is exactly what the photo will be, for both people. So it's like a real photobooth: host on the left,
    guest on the right, everyone mirrored, on both screens. Each tile now says whose seat it is, and the browser
    test checks that both screens show the very same picture; the Zoom setup and "you always on the left" both
    fail it. Swapping sides (like stepping round each other in a booth) comes in the layout PR. The audit also found ~60 tests that
    read their expected numbers from the code's own constants (a wrong limit would still pass); the new spec tests
    pin the real numbers for the server.

**Show on camera:** flip `progress/12-web-rooms` → `progress/13-video-call`. Two windows: one turns the camera on
("Join the call to see and hear Alex" on the other), then the other: video both ways. Mute, camera off, leave and
come back, reload. Screenshots in `docs/progress/13-video-call/`.

**Numbers:** 551 unit/integration tests (230 server · 52 shared · 269 website) · 153 browser test runs in 4
browsers (video tests 144/144 on a 3× repeat) · 79 deliberate bugs, all caught · 1 independent review (8 fixes) ·
1 spec audit (4 fixes, 46 blind tests) · 0 security alerts.

## 12. Choosing the layout, and swapping sides

**When:** 2026-12-05 · **PR:** #14 · **Tag:** `progress/14-booth-layout` · **Visible?** Yes

**What:** The photobooth's first step, and the booth screen around it. Alone, you see your camera and the big
code to invite your partner; once you're both in, the code shrinks to a chip, the videos move left and a steps
panel appears on the right (Layout → Shoot → Pick → Frame → Done). Five layouts in two print sizes: strips
(**4-cut**, **3-cut**) and cards (**2-cut**, **Grid**, **Polaroid**). **Swap sides** to switch places like in a
real booth. Either person changes either; both screens always show the same thing, with a line saying who changed
what. You both press **Ready** to move on together (Shoot is a placeholder until its PR), and either can go Back.

**How it works:** the room is the referee. A click asks the room; the room's answer is what both screens show (no
guessing ahead), so they can't disagree. The choice is kept with each person's connection (no storage write per
change), and saved inside the existing "booth is empty" write when the last person leaves, so a reload, the room
being unloaded from memory, or both stepping out for a minute all keep it. Changes closer together than half a
second are ignored, so nobody can flicker their partner's screen and two clicks at the same instant can't fight.

**Story beats:**

1. **Decided with you first:** five layouts (you added the 2-cut: two photos stacked), either person can change
   them, Swap sides any time except mid-countdown, and the steps bar from now on.
2. **Tests first, all seen failing:** 12 server tests (3 already passed: they guard existing protections, like
   junk before hello closing the connection), 11 website tests, 3 browser tests in 4 browsers, and the layouts
   pinned as literal values.
3. **The "room unloaded" test was weak at first:** it built a fresh room but never sent anything through it.
   Rewritten so each change goes to a brand-new Room object: it has to remember the layout from the connections,
   not from memory.
4. **A browser test "failed" because the protection worked:** after Sam reloaded (in 0.2 s), Alex's Swap arrived
   318 ms after Sam's, inside the half-second gap, so the room ignored it. Faster than any person reacts; the test
   now waits that out, and a server test pins "after a reload, either of you can keep changing things".
5. **An older Firefox bug surfaced, and it was our own flood limit kicking an honest user.** "Partner leaves and
   comes back: video comes back" failed about half the time in Firefox, on `main` too (checked by running the
   same test there), so it came from #13. A separate investigation found why: Firefox sends about twice Chrome's
   network-address messages (a full set for the sound slot _and_ the video slot), and two video setups close
   together went over the room's burst limit, so the room closed the host's connection with "Too much
   activity". Two fixes, tests first: sound and video now share one network path (half the messages), and the
   website **paces its own messages** to 80% of the room's limit (extra ones wait their turn, in order), so an
   honest browser can never trip it, however many networks a machine has. The test replays the room's own limit
   against the website's send times. 12/12 in Firefox after.
6. **Cost:** a change is 1/20 of a request, no storage writes, at most one wake-up; a date adds about half a
   request. No new money risk.
7. **The independent review found 3 bugs and 2 weak tests** (each fixed with a test that failed first):
   - alone in the booth, your own connection being replaced (a network change, a second tab) forgot the layout;
   - clicking the layout that's already chosen counted as a change: it said "Alex swapped sides" and blocked
     the partner's next change for half a second;
   - the layout cards weren't a proper radio group for the keyboard (now one Tab stop, arrows move between
     them).

   Also decided: **Refresh room keeps the layout and sides**. The weak tests: the "no storage writes" spy was never
   shown to catch anything (it now must see the write when someone leaves), and the budget test passed before
   reaching any booth code (it now drives 1,001 real changes through the hourly budget).

8. **Trying it changed the screen.** You didn't like scrolling to the bottom for the main action, or the huge code
   once both of you were in. Now: alone, the code and your camera; together, videos left and the steps right,
   with a small code chip. The layouts got real names and sizes (strips print as a pair on 4×6, like a real
   photobooth; cards are a full 4×6 with bigger photos), and moving on became a **both press Ready** step. Tests
   first again; the screenshot of "Not ready" first came out grey, which was just the button caught mid-animation.
9. **A second independent review (of Ready) found 4 more bugs and 6 weak tests**, all fixed test-first:
   - a **Ready could land on a layout you never saw** (your partner switched it a split-second before your Ready
     arrived): Ready now says which layout you saw, and doesn't count if it has changed;
   - **Refresh room carried Ready and the step over**, so a new partner could skip choosing; now it doesn't
     (and you then decided to **remove Refresh room** altogether: leaving and creating a new booth does the
     same job; that's the next PR);
   - a partner whose connection had **silently died still counted as "here"** for moving on;
   - **screen readers** weren't told "Sam is ready" or about step changes, and keyboard focus was lost when the
     step changed.

   The weak tests passed for the wrong reason (for example, "alone, Ready can't move on" never had a partner
   press Ready, so it couldn't fail). With them fixed, the mutant that looked equivalent is now caught too.

10. **Trying it again, smaller touches (spec first this time):** no visible "Sam chose…" lines (obvious on
    screen; screen readers still hear them), **Swap sides only on the Shoot step** in the right panel, Leave booth
    and the code chip in one top row with the steps bar centred under it. Editing your name from your name tag
    waits for a later polish PR. The spec for this PR (`docs/specs/14-booth-layout.md`) was written down here too,
    the first one: from now on every PR starts with one.
11. **The panel didn't line up with the videos:** the layout cards were taller than the videos next to them. We
    measured instead of guessing: at laptop width the videos (and their buttons) are ~300px tall, the page being
    capped at 1152px wide so they don't grow on bigger screens. Five slim rows still didn't fit, so the layouts went
    into two columns (strips first, then cards), with Ready level with the video buttons. Side by side only from
    1280px wide; narrower windows stack like a phone (below that the videos shrink and it can't line up). The
    first version of the new test passed before any change: the grid stretches both boxes to the same height, so it
    now measures what you actually see. Then CI failed it (18px off in Chrome on Linux, where "4 photos · Strip"
    wrapped onto a second line): the fit had been exact on a Mac. So the panel now _can't_ grow the row (its height
    follows the videos), that text never wraps, the panel got a little wider, and the test also checks that
    everything inside fits (nothing scrolls, no row wraps) after the real fonts load.
12. **Smaller touches, a fourth try:** the "Sam is here!" line went (screen readers still hear it): your partner's
    empty tile now says **"Waiting…"** on its name tag, then their name when they join. The **Ready button stays
    still** when pressed: one fixed size for "Ready" and "Not ready" (their styles were 4px apart in height), with
    "Waiting for Sam…" on a line under it whose space is always kept. Bigger layout cards were tried as a preview:
    they don't fit at 1280px (Ready gets cut off), but would on 1440px+ screens if the page grew wider there. A full
    run once failed 48 Safari tests at "Create booth" while the Mac was busy (5 minutes instead of 1.6); the same
    tests passed alone, and the full run passed again. On CI the new "Ready stays still" test needed one retry in
    Firefox: buttons lift 2px while hovered (over 0.15 s), and the mouse was still on it. The test now measures at
    rest (mouse moved away, transitions finished): 40/40 across the 4 browsers, and its 4 deliberate bugs are still
    caught.
13. **Your partner leaves mid-shoot:** trying it, you stayed swapped and pink, and Sam came back straight into
    Shoot. Is that right? Yes (decided together): a dropout mid-shoot shouldn't lose your photos, Back is one click
    away, and colours follow the person, not the side. It was only implied by the spec, so now it's written down
    (P14) with a browser test of exactly that (40/40; 4 deliberate bugs caught: resetting the booth, the step or
    the sides on leave, and colours following the side). For Shoot: a dropout mid-countdown should stop it.
14. **The very first tests sometimes needed a retry on CI** (2 of the last 12 runs): "Create booth" never moved
    on, always ~20 s into the run. The servers count as up when `/health` answers, which loads neither the rooms
    nor the rate limiters, and storage starts fresh each run, so the first create could outlast the test's wait.
    Now a warm-up creates one throwaway booth before any test, and CI keeps the report on every run (it only kept
    it on failure, so a retried test left nothing to look at).

**Numbers:** 622 unit/integration tests (260 server · 70 shared · 292 website) · 181 browser test runs in 4
browsers (rooms + layout 204/204 on a 3× repeat; the Firefox rejoin test 12/12, was ~50%) · 68 deliberate bugs, all
caught · 2 independent reviews (7 bugs, 8 weak tests) · 1 threat review · 0 security alerts.

## 13. Booth polish: your name on your tag; Refresh room removed

**When:** 2026-12-05 · **PR:** #15 · **Tag:** `progress/15-booth-polish` · **Visible?** Yes

**What:** You change your name right where it's shown: click your own name tag ("You (Alex)"), type, Enter (or
click away) to save, Esc to cancel. Your partner sees it straight away. The "Your partner sees you as… · Edit name"
line under the booth is gone. **Refresh room** is gone too, from the website and the server: a code that leaked
now means Leave booth and create a new one (the same bot check and daily limits a refresh had). On screens 1440px
and wider the page grows, so the videos and the layout cards get bigger. Spec: `docs/specs/15-booth-polish.md`.

**Story beats:**

1. **Spec first, and paused for the user to read it.** Three questions (clicking away saves; bigger cards on
   1440px+; no extra hint after Leave): the recommendations were agreed. The waiting screen (the big code, the
   share link) is noted for a later change.
2. **Removing Refresh room was more than a button:** it reached into the protocol (`refresh-room`, `room-moved`,
   two close codes), the server (making rooms, counting them, moving people, a "refreshed" note for old codes,
   a network-limiter lookup on every connection, kept only for it), the lobby's messages and two "you were moved /
   removed" screens. All gone; a `refresh-room` message is now "Unrecognized message.", and old codes only answer
   "ended" or "not found". Nothing was deployed, so no live booth depended on it.
3. **The accessibility check caught a real problem:** the tag shows "You (Alex)" but was named "Edit your name
   (Alex)". Voice-control users say what they see, so the name must contain it: now "You (Alex), edit your name".
   Then the camera tests caught that the new button had hidden "muted" from screen readers: back, once.
4. **The independent review found three real bugs**, all fixed test-first:
   - **Invisible characters weren't removed from names**, though promised (and the server uses the same
     cleaning): a zero-width space made a blank tag, a right-to-left override could flip text. Now removed (zero-
     width characters, direction controls, soft hyphens, C1 controls, blank "filler" letters); an all-invisible
     name is empty. The joiner inside emoji like 👩‍❤️‍👨 stays, so couples' emoji stay whole.
   - **An unfinished edit was lost** when the screen changed under it (your partner arriving, sides swapping):
     now it's saved, as if you'd clicked away.
   - **The one-change-a-second wait counted from the wrong moment** (when the name was queued, not when it left
     behind other messages), so a quick second rename could still be refused: now it counts from when it really
     left, plus 0.1 s for the network. The first try at its test passed before the fix (it waited 5 s), so it was
     rewritten to rename again the moment the first one left: 63 ms apart before, 1.1 s after.
   - Also: emoji now count as one character in the box (the browser's own limit counted them as two), and the
     promises without tests got them (Space on the tag, focus after clicking away, a reconnect or the booth ending
     while a rename waits).
5. **Desktop Safari hung once more on a busy Mac** (load average ~18): the fake bot check never loaded, so 33
   Safari tests timed out at "Create booth". It's not this PR's code (the lobby is untouched, and it happened
   before #15 too), but it's a real hole in the test setup: written down as a known gap for its own small PR.
6. **CodeQL caught a slow-regex trap in the new name cleaning:** trimming joiners and spaces off both ends with a
   pattern took **2.2 s** on one huge name full of tabs (a denial-of-service risk for code the server runs). The
   server already caps names at 200 characters first, but the cleaning is shared, so it's now a plain scan: a test
   with 200,000 tabs, spaces and joiners must finish in under 0.2 s (it failed with the old pattern).
7. **Trying it: the tag had empty space after the name** (the pencil was invisible but still took room). Now the
   tag fits the name and widens to show the pencil on hover or focus; a test measures the space before and after
   the name (16 px extra before, equal after). The box keeps just your name, not "You (…)", so what you type is
   exactly what your partner sees.

**Numbers:** 637 unit/integration tests (248 server · 85 shared · 304 website) · 185 browser test runs in 4
browsers (the touched ones 270/270 on a 3× repeat) · 34 deliberate bugs, all caught (2 tests sharpened to catch
them) · 1 independent review (3 bugs, 6 untested promises, 1 weak test, all fixed) · CodeQL: 1 slow regex, fixed · 0 security alerts.

## 14. Reliable browser tests, and specs for everything before #14

**When:** 2026-12-05 · **PR:** #16 · **Tag:** `progress/16-test-reliability-and-specs` · **Visible?** A little (a
stuck human check now says so; pop-ups start on the right field; mangled links get our page)

**What:** Going back to fix things. The browser tests no longer depend on a trick Safari sometimes fumbles; every
PR from #1 to #13 now has a spec; and every promise in them that no test proved has a test now. Two of those
tests found real bugs, fixed here. Specs: `docs/specs/16-test-reliability-and-specs.md` and #1–#13 in
`docs/specs/README.md`.

**Story beats:**

1. **The Safari mystery:** twice, 33–48 Safari tests failed at once on a busy Mac, always stuck at a greyed-out
   "Create booth". The tests swapped in a stand-in for Cloudflare's human check by intercepting the browser's
   request, and Safari sometimes never finished that hand-off; with no load and no error, the page waited forever.
   Now the stand-in is a tiny local server the test build loads by address, and the page itself gives up after
   **15 s** with "The human check couldn't load…" and Try again (real visitors on a bad network could hit that
   too). **Try again** first failed in Chrome: it reused the stuck request, so retries now ask for a fresh copy.
2. **The real-widget test broke on the way:** Cloudflare's widget won't start from any address but its own, so
   that one test asks the (test) page for Cloudflare's script directly; on the real site the switch can only pick
   Cloudflare's address anyway.
3. **Proof:** the full suite 3× in a row, 255/255 every time, the third with every CPU core kept busy (load
   average **132**, against the ~18 that used to break Safari).
4. **Specs for #1–#13**, written from each PR's description, DESIGN and the tests, with "Changed since" where later
   PRs changed things (Refresh room came in #12 and went in #15; the name started going to the room in #12). Three
   helpers drafted them in parallel; they found **~35 promises no test proved**, and three more helpers wrote
   those tests (server, website, browser), named after their promise (`"#11 P22: …"`).
5. **Two real bugs found by the new tests:** opening Create or Join didn't put focus on the first field (React
   focused it a moment before the pop-up opened, and opening then moved focus to the Close button; on a reload,
   your remembered name arriving late didn't move focus to the code box either, and Firefox reports the name
   field's autofill hint differently, which the first fix missed); and a booth link with a broken %-code showed
   Next.js's bare "400 Bad Request" page before ours could run (now a small proxy step shows our page).
6. **Spec vs code:** #12 said a dead connection is noticed at ~50 s; the code (and the new test) say ~75 s (the
   third ping). The spec was corrected; the behaviour is fine.
7. **Deliberate bugs:** one survived because the test sent messages 9 s apart for a 10 s rule (a 9 s rule passed
   too): now 9.9 s. Another was harmless by design (a switch that can only pick Cloudflare's address), so the
   extra condition went.

8. **The independent review** found nothing serious, and one cheap safeguard worth adding: a production build
   now **refuses to start** if the test-only script address is set (a deploy that copied the test settings by
   mistake would otherwise load a script from elsewhere); a real `next build` with it set stops with a clear
   message. The broken-link step now runs only on booth links containing a "%".
9. **The last Safari hang, investigated (the user asked for it non-flaky, not retried):** Safari alone never froze
   (6/6 runs), nor did all four browsers together (6 more). But two runs failed before any test, in Chrome: under
   heavy load the **dev server** took over a minute to build a page the first time, and until then its buttons
   were drawn but dead. Every mass Safari failure had been local, on that dev server; CI always tests the
   production build and never froze. So the local runs now test the **production build** too (seconds to build
   once cached). Proof: 6 full runs in a row, 255/255 each, with every core busy (load 140) and with the unit
   tests running alongside; and a run takes ~77 s instead of ~108 s.
10. **Two more flaky tests on CI, both test races, not the site:** the "partner comes back" test read a tile's
    colour at the instant the screen rebuilt (a replaced tile reads blank); it now waits for the colour. And
    CodeQL flagged a test checking "the address contains challenges.cloudflare.com" instead of the exact host.

11. **Trying it:** the user asked for Join to start on the code box whether or not a name is remembered (the
    code is the one thing you must type). Simpler too: the "move focus once your saved name loads" code, and its
    Firefox workaround, went.

**Numbers:** 685 unit/integration tests (261 server · 90 shared · 334 website) · 255 browser test runs in 4
browsers, 9× in a row locally (under full CPU load and alongside the unit tests too), on the production build · ~35 untested promises from #1–#13 now tested; 2 real bugs found
and fixed · 16 deliberate bugs: 15 caught, 1 harmless by design (that code went) · 1 independent review · 0
security alerts.

## 15. The Shoot step: Get ready, and taking the photos

**When:** 2026-12-06 · **PR:** #17 · **Tag:** `progress/17-shoot` · **Visible?** Yes: the heart of the
photobooth

**What:** Once you've both chosen a layout, **Get ready** (1 by 1 or automatic, a 3/5/10 s timer), then **the
shoot**: the same countdown on both screens, a flash, and each of you takes your own photo at the same moment, a
few extra so Pick has a choice; then straight to Pick. Your partner's half is a preview from their video until
#19 sends the real one. Spec: `docs/specs/17-shoot.md`.

**Story beats:**

1. **The room as referee, with no timers:** a shoot is a start time and a count; which photos count is worked out
   whenever anyone asks. So a 60 s shoot costs a handful of messages and never keeps the room awake. A stop counts
   a photo only if it came at least 1 s after it, so both screens always end up with the same photos; Swap sides
   is refused in the last second before a photo, and each photo keeps the sides it was taken with.
2. **Designed while trying it, a lot:** the spec's Changes log has fifteen rounds. Timer then no timer then a
   timer again (3 s default, 1 by 1 default); Halves and Full, then Halves only (Full looked worse); six layouts,
   then four (4 cut, Grid, 2 cut, Polaroid), drawn like the user's reference tiles; no retakes (the extras are the
   retakes); no card preview while shooting; cameras and photos sized to fit one screen; Back in the panel;
   Select / Deselect; Leave asks first; the camera and mic as icons on your tile; the waiting room split off as
   #18.
3. **Bugs found on the way, each with a test first:** the room's 90 s "gone quiet" rule can't catch a dropout in a
   60 s shoot (the staying browser reports a failed video connection instead); a layout picked within half a
   second of Back was ignored (the anti-flicker gap is now per kind: layout, sides, step); after a 1 by 1 photo
   the Take photo button vanished until the room's next message; leaving the booth lost your photos (now kept in
   this browser's IndexedDB), and the first version of that lost your half (two saves raced; now one
   read-and-write); on a phone the name tag sat over Try again; "Your partner left" forgot their name.
4. **A flaky cause, fixed at the cause:** four browser tests hung at "Creating…". The test server was still
   checking the human check with Cloudflare over the internet (up to 5 s); now it checks the local stand-in, and
   only a `http://127.0.0.1` address is ever accepted for that. The whole suite went from 2.4 to 1.6 minutes.

**Numbers:** shared 111, realtime 292, web 382 unit and integration tests; **259** browser tests (the shoot's 4
run 3× in a row, booth-layout 3× in all 4 browsers); **22** bugs planted, **21** caught (the 22nd was a redundant
check, removed); 1 independent review: **7** findings (1 high: photos wiped on Pick), all fixed with a test first;
threat review: no new money risk (a shoot is a handful of messages, no storage writes, no timers).

## 16. Pick: your photos sent to your partner, then choosing them together

**When:** 2026-12-06 · **PR:** #18 · **Tag:** `progress/18-pick` · **Visible?** Yes

**What:** Each photo now goes straight to your partner's browser as it's taken (the same direct connection as the
video, nothing through our server), so your partner's blurry preview becomes their real photo. Then **Pick**: your
card in the layout's shape, its empty slots, your cameras (small) and all the photos; drag the ones you want onto
the card (or click a photo, then a slot); one card for you both, and both press Next. Spec:
`docs/specs/18-pick.md`.

**Story beats:**

1. **Sending and Pick became one PR** (the user's call: sending only matters once you can pick), and the order
   changed: Style + Download next; the waiting room, the redesign and the cursor towards the end.
2. **A data channel agreed in advance:** both browsers make the same channel (id 0) when the video connection is
   set up, so it's in the first setup and nobody has to offer one. Each says what it holds; each sends what the
   other is missing, including your own halves back if you come back on a new device.
3. **The bad partner, again:** everything arriving is checked (counted photos only, 2 MB, 1920×1080, real JPEGs,
   2 copies). The independent review found the sharpest edge: the size was checked only after the browser had
   opened the picture, so a small file claiming 65535×65535 could have frozen the tab. Now the JPEG's own header is
   read first. It also found that a partner could resend forever, slip "your half" in while your own was landing,
   and that a photo dropped by a Stop and taken again was never re-sent. All fixed with a test first.
4. **A fix that broke something, caught by a test:** "send a dropped photo once more" made photos go twice, because
   a "have" message sent mid-way looked like a drop. Now each browser also says how many photos it has finished
   with.
5. **The screenshots caught a layout bug:** the card was 0 px wide (its width was a % of a column that sized to
   it, the same trap as #17's shoot stage). Now it's sized from the screen.
6. **The cameras stay on Pick:** without them you'd lose your partner's video and sound while choosing.
7. **After trying it (the user):** clicking a photo puts it in the earliest empty slot (on a full card, select it
   and then the slot it replaces), and the card became the main thing: on the right, as tall as the left column
   of cameras and photos (two per row), so the columns end level.
8. **Then drawn like a real strip, at its real proportions:** the card had a print's shape (a 2×5 in strip) with a
   lot of empty space; now it's drawn from its photos: a thin border and gaps, plain white with a black outline
   (the reference was for the border's size; the look comes with Style), "Magnolia" bottom left and the date
   bottom right. **The card is the main thing:** it's sized first, as big as the screen allows, and the cameras
   (in the photo's shape, as on the shoot screen) and the shots sit beside it, so the 4 cut strip's photos are
   about 1.5× the shots. Then both columns the same height in every layout (the user): the strip got its height
   by moving Next under the shots (only there: elsewhere it took the cameras' height); the Grid card a little
   bigger; a slightly taller band so Magnolia and the date read. Then no hint line (the empty slots say "Click or
   drag a photo here") and tighter gaps at the top, for a taller strip; the Polaroid's one slot is replaced by a
   click. Last: the cameras at three quarters width on the 4 cut and the Grid (their shots about 18% bigger,
   the cards unchanged), and the steps bar moved up into the top bar with Leave booth and the booth code (on every
   step), which gave the strip another ~50 px.

**Numbers:** shared 134, realtime 310, web 452 unit and integration tests; **260** browser tests (Pick and the
shoot 3× in a row); **46** bugs planted, **46** caught (two redundant checks removed, three tests sharpened); 1
independent review: **6** findings (2 high), all fixed with a test first; threat review: no new money risk
(photos never touch the server; a Pick move is 1/20 of a request).

## 17. Style and Download: choose the frame together, then each keep the card

**When:** 2026-12-06 · **PR:** #19 · **Tag:** `progress/19-style` · **Visible?** Yes

**What:** After Pick, **Style**: your card in one of 8 styles (plain colours, or Gradient: a pink-to-blue blend
of your two colours), chosen together from a row of preview cards; both press Done. Then **Your card is ready**:
each of you downloads your own copy, a JPEG drawn in your browser from the full photos, exactly the card on
screen, even if your partner has left; and both press Go again for another round. The photobooth now works from
start to finish. Spec: `docs/specs/19-style.md`.

**Story beats:**

1. **Frames kept basic (the user):** White and Black, plus the reference strip's idea taken further: Ours is the
   blend of each person's colour (host pink, guest blue today; the colours you choose, later).
2. **The date is the host's (the user):** so both copies match, even across time zones. The host's browser tells
   the room its date; the room only takes it from the host, only if it's today somewhere on Earth and a real date.
3. **Writing the tests caught a promise that couldn't hold:** the print shapes first written into the spec (2:5,
   3:2…) aren't the cards on screen, which are drawn from their photos. The spec changed: the download is exactly
   the card you see, so its sizes follow from it (1200 × 2836 for the 4 cut). One set of measurements now draws
   Pick, Style and the download.
4. **The independent review:** no blocking bugs; it found that the photos opened to draw the card were never
   released (a few Downloads could run an iPhone out of picture memory), that Pick's Next after midnight would
   change the date (now it's the day of the shoot), and that the real-date check had no test the time window
   couldn't hide (Nov 31 on Nov 30). All fixed with a test first.
5. **Mutation testing found a weak test:** comparing files with `toEqual` sees any two as equal, so swapped
   halves passed; now they're compared by identity. And one redundant check removed (a lost photo is never "here").
6. **After trying it (the user):** Ours became Gradient, and the 3 swatches became 8 styles shown like the user's
   reference: small cards previewing your card in each style, in a row that scrolls sideways. Go again on the
   Done screen (both of you, back to Layout with the same layout). And the Done screen stays yours if your
   partner leaves: you could only ever be sent back to "invite your partner" before, but the card is already in
   your browser. The screenshots caught the Grid's wide previews spilling out of their cards.
   Then (the user again): sideways scrolling hid the Grid's styles behind the card, so they now scroll up and
   down in the space under the cameras; the cameras are one size on Pick, Style and Done for every layout (they
   had been sized per layout to make the columns end level), measured in a real browser; Go again only appears
   once you've downloaded; and Pick's card lost its Magnolia and date (they come with the style). The user
   then noticed the 4 cut strip had got shorter and the Grid card bigger: moving Next below everything and
   rebuilding the layout had undone #18's tuning. Both restored, now held by a real-browser measurement.
7. **A second independent review** of everything after the first: three real bugs. A double-clicked Done
   could land on the Done screen and count as Go again (then your partner could start a new round before
   you'd downloaded): Go again is now its own message. A lost photo left you both stuck on Done (no Download,
   so no Go again): it now shows straight away. And Go again was the first time the photo exchange started
   over after photos had been sent: a photo still arriving got an honest partner cut off, and after 5–7
   rounds the message cap would have too; now it's let through and dropped, and the cap is per round. Also
   the style previews shrank to almost nothing on phones, and two status lines weren't read aloud. All fixed
   with a failing test first.
8. **A flaky accessibility scan fixed at its cause:** the Join pop-up was scanned while its button was still
   fading in from "disabled"; it now waits, as the Create pop-up's already did.

**Numbers:** shared 167, realtime 338, web 501 unit and integration tests; **264** browser tests (Style and Pick
3× in a row); **45** bugs planted, **45** caught (one test sharpened, one test added, one redundant check
removed); 2 independent reviews: **8** findings, 7 fixed (one is your call: Gradient's white text contrast); then **7** more (3 bugs), all fixed; threat
review: no new money risk (the card never touches the server; a frame change is 1/20 of a request).

## 18. The lobby: meet, choose, ready up; your own colour

**When:** 2026-12-07 · **PR:** #20 · **Tag:** `progress/20-lobby` · **Visible?** Yes · **Version:** 0.2.1

**What:** A room now starts in the **lobby**: your cameras, big; "What shall we do?" with the activities as
cards (the Photobooth, and three marked Coming soon); both press Ready to start. One top bar on every room
screen (Leave room, the steps, the room's code, which you click to copy). You each choose your own colour from
8 (never the same), only in the lobby, with the 🖌 on your video; it shows on your tag, your outline, the
Gradient card. If your partner drops out mid-activity you stay where you are. Spec: `docs/specs/20-lobby.md`.

**Story beats:**

1. **The spec took the most rounds yet, with sketches for the first time:** a waiting room became the lobby;
   the activities went from a row under the cameras, to a panel on the right like Layout, and back to the
   row (bigger cameras matter more while there are only four activities); the code itself became the copy
   button; and your partner dropping out stopped sending you back to the invite screen.
2. **Writing the tests found a wrong example in the spec:** Gradient's text "would be ink for pink and blue".
   Working out the contrast, white reads at about 3.6–3.9:1 on them and pink's ink at 1.7:1, so the user's
   rule ("whichever reads better") keeps white; light pairs like Yellow and Teal get the ink.
3. **The cursors were built, then removed:** your partner's pointer needed its own channel (the photo channel
   closes on anything it doesn't expect, which is how it stays safe), so it got a second pre-agreed one on the
   same direct connection, unordered and never resent. It worked in two real browsers, but after trying it the
   user didn't like seeing the other person's cursor, or a custom one of their own: both came out of the PR,
   with their tests. Also after trying it: no Share button in the lobby, and copying shows just a ✓ in place
   of the copy icon (no "Copied!" text).
4. **A privacy promise caught a bug before it shipped:** keeping names with the booth state (so a reconnect
   mid-activity keeps your name) would have written them to storage when the last person left, against #11's
   "no names stored". The saved copy now has its names removed.
5. **Older tests changed because the spec did,** each noted in its Changes log: renaming mid-shoot (now
   refused), the alone screen (you now stay on your step), the big code, Copy code and Leave booth.
6. **The independent review** found real bugs, all fixed with a failing test first:
   - a colour click the room dropped (inside its 250 ms gap, by network timing) stayed wrong on your own screen
     for the whole session: the room now always answers, saying what it refused;
   - a name still waiting to be sent when the activity started was refused but stayed on your tag;
   - rejoining without your key mid-activity could bring a new colour;
   - Swap sides worked in the lobby;
   - the colour panel was cut off by the video's rounded clip on phones (a phone-size test now looks);
   - screen readers heard "Sam went back" when you both started the Photobooth;
   - the lobby cameras could shrink to nothing on a short screen.
     One finding didn't hold up: zod already counts an emoji as one character, so 24-emoji names were fine (the
     test stays as a guard).
7. **Mutation testing found one survivor:** a second "is it your partner's colour?" check in the room that the
   first already covered; the two were merged, which also saved a read.

**Numbers:** shared 184, realtime 384, web 565 unit and integration tests (after taking the cursors out); **292** browser tests (the lobby, layout and rename specs 3× in a row: 183 runs); **44** bugs planted, **44** caught (first pass 35 of 36: the survivor was a duplicate check, merged), then **5 of 5** for the last changes (no Share, the tick, the colour order); 1 independent review: 12 groups of findings, 7 real bugs fixed with a failing test first, 1 that didn't hold up; threat review: no money risk (no storage writes; the cursor never touches the server).

## 19. Faster, steadier CI (housekeeping)

**When:** 2026-12-07 · **PR:** #24 · **Visible?** No (nothing changes in the app; no new version)

**What:** The browser tests now run on four GitHub machines side by side instead of one: three share the
everyday tests (every test still runs once in each of its browsers), and the camera and sound lane gets its own
(it runs one test at a time on purpose). The downloaded browsers are kept between runs. The one test that waited
15 real seconds now moves the page's clock forward instead (and checks 14 s too). The realtime tests get a 15 s
limit instead of 5, and Dependabot stops proposing major `@types/node` updates.

**Story beats:**

1. **Two bots opened PRs after #20:** Release Please's 0.2.1 release (merged), and Dependabot's weekly updates.
   One update failed CI, but not because of the update: a test making ~50 requests took 6.1 s on GitHub's
   machine (1.5 s on a laptop) against a 5 s limit. The other (`@types/node` 26) was closed: we run Node 24.
2. **Where CI's 12 minutes went:** 8 of them were the browser tests queuing on one small machine (four browsers,
   about two tests at a time), of which the camera lane, one test at a time, was about 3 and a single 15 s wait
   (in four browsers) about 1; nearly another minute was downloading browsers. Nothing needed deleting.
3. **Faking the clock kept the test honest:** planting a 10 s or a 20 s wait instead of 15 s, the faster test
   still fails both.

**Numbers:** CI browser tests from about 12 minutes to about 4–5 (estimate; see this PR's run); the 15 s test
from about 15.5 s to under 1 s in each browser; 2 planted bugs, 2 caught.

## 20. Back to the lobby; rooms at /room/CODE

**When:** 2026-12-07 · **PR:** #25 · **Tag:** `progress/25-back-to-room` · **Version:** 0.2.2

**What:** After a photobooth round, the Done screen now has **Back to lobby** (left) next to **Go again**
(right). Both need the two of you: one press says "Waiting for Sam…", and Sam sees "Alex wants to go back to the
lobby". Alone, Back to lobby works on your own. In the lobby your names and colours are as they were and the
round's photos are gone. Rooms live at `/room/CODE` now (old `/photobooth/CODE` links still work, with a
permanent redirect), and the words say "room" wherever they mean the room. And a privacy gap from #19 is closed:
if someone new takes your partner's seat mid-round, your browser sends them none of that round's photos, and
accepts none from them.

**Story beats:**

1. **Both, or either?** The user asked whether Back to lobby should just go back at once. We kept "both of you":
   going back clears the round's photos, so one press could cost your partner a card they haven't downloaded.
2. **The room keeps one choice on the table.** A Ready on the Done screen now says which (Go again or Back to
   lobby), and pressing the other one resets it: so Alex's Go again and Sam's Back to lobby can't add up to a
   move.
3. **The new-person mark lives in the room, not the browser.** The browser already knew about a takeover (the
   call stops), but a reload would forget it. The room marks the seat in its state, so it holds after a reload;
   only the room can set it, and a new round clears it.
4. **Implementing found a gap the tests caught:** going back to the lobby didn't clear the round's photos from
   your browser (only Layout counted as "starting over").
5. **The independent review found four more,** all fixed with a failing test first: a stranger in your partner's
   seat could still _send_ you photos (replacing your partner's halves on your card); a photo already on its way
   out when the mark arrived was still sent; the Rejoin card still said "booth"; and a late Go again arriving on
   Layout counted as a Ready there (since #19). It also raised one product question for the user: a partner
   whose connection drops on the Done screen counts as "left" at once, so you could go back to the lobby alone
   and cost them their card.

**Numbers:** shared 184, web 582, realtime 406 tests; e2e 317 passed (touched tests 3×: 471 runs, no retries);
mutation testing: 25 planted, 24 caught (the survivor is a backup check two others duplicate; all three removed together: caught); 1 independent review (5 findings, 4 fixed, 1 for the user).

## 21. Sharper photos: a 1080p camera for the shoot

**When:** 2026-12-08 · **PR:** #27 · **Tag:** `progress/27-sharper-photos` · **Version:** 0.2.3

**What:** On the Shoot step the camera is asked for 1080p instead of 720p, so each half of a photo is 960 × 1080
(was 640 × 720), and every card is sized so each half lands on it dot for dot: 4 cut 2064 × 4876, Grid
4149 × 2614, 2 cut 2064 × 2510, Polaroid 2086 × 1434 (the Polaroid was stretching each half 1.73×). The call is
still sent at 720p with the same cap, and the camera goes back to 720p as soon as you're on Pick.

**Story beats:**

1. **Only for the shoot.** The first draft used 1080p for the whole room; the user asked whether it could be
   just for the shoot, so the camera works harder only for that minute. Switching the camera's size can make it
   freeze for a moment, so it happens on arriving at Get ready, before any countdown.
2. **The math, shown.** The user asked whether the cards were really exact or off by half a dot. A table in the
   spec shows each width is the smallest where a photo's space comes out at exactly 1920 × 1080; only the frame
   and the band are rounded, and now always down (the Grid moved from 4152 to 4149 wide).
3. **Chrome's test camera runs at 20 frames a second,** so "smooth video first" (under 24 fps at 1080p, back to
   720p) kept it at 720p: the rule working. The test camera now runs at 30.
4. **A shared camera can't change size.** Two pages of one browser share its one camera, and neither could switch
   it: so the e2e's partner now runs in a browser of their own (and two windows on one laptop stay at 720p).
5. **The e2e found a real bug:** after the last photo your screen shows Pick before the room's next message says
   so, and the camera stayed at 1080p on Pick. It now follows the step on your screen.
6. **The independent review found a worse one:** a phone held upright at 1080p gives a 1080 × 1215 half, taller
   than your partner's browser accepts: the photos would never have arrived. Every half is now shrunk to fit
   960 × 1080. It also found the call could keep a stale size on a browser that reports the new one late (now
   checked again 1 s later), and a switch that never finishes could block the next (now given up after 3 s).
7. **"How can I tell it's actually better?"** The user asked for a real test, not just sizes. Chrome can play a
   video file as its camera, so the test makes one: stripes exactly 1 dot wide at 1080p, and the same scene as a
   720p camera sees it. The detail kept on the downloaded Polaroid: **32.1 at 720p, 253.7 at 1080p** (of 255,
   about 8×). The first bar ("at least twice") let a card drawn 1% smaller pass, so it's now at least 200 and 4×.

**Numbers:** shared 186, web 612, realtime 406 tests; e2e 319 passed (camera, shoot, video and Pick tests 3×: 180
runs, no retries); mutation testing: 19 planted, 19 caught (three needed a sharper test first); sharpness 32.1 → 253.7; 1 independent review
(6 findings: 5 fixed, 1 judged harmless).

## 22. Design skills, and the design workflow (housekeeping)

**When:** 2026-12-08 · **PR:** #29 · **Visible?** No (no new version)

**What:** Before the UI revamp, five third-party Claude Code skills are copied into `.claude/skills/`, each pinned
to a commit and unchanged, with its licence: Anthropic's frontend-design, the official shadcn skill, Vercel's
web-design-guidelines and react-best-practices, and UI/UX Pro Max. `docs/DESIGN-WORKFLOW.md` says what each is for
and the steps every UI PR follows (brief → explore → mockups → spec → build → review → lock in).

**Story beats:**

1. **The user asked whether shadcn alone would make it look polished.** It won't: shadcn gives consistent,
   accessible building blocks, not a design. So the order is: a design direction first (3 clickable mockups to
   choose from), then shadcn to build it.
2. **Researching the popular skills, three rounds** (including ones the user found: UI/UX Pro Max, Taste,
   GSAP/Motion, Impeccable, and a Medium article's list), every skill's files read at the source: what it
   instructs, what its scripts do, its licence. Kept the five above; skipped Taste (landing pages, its own design
   system, a blocking hook), Impeccable (a prebuilt binary run by hooks on every edit), GSAP (not open source; not
   needed), Motion's AI Kit (remotely served guidance) and webapp-testing (we have Playwright).
3. **Copied, not installed:** no installer ran; each folder was downloaded at a fixed commit, its scripts read
   (UI/UX Pro Max's search is offline Python; shadcn's one script makes no network calls), then placed in the repo
   so it's project-only, pinned, and reviewed in this PR. Vercel's repo has no licence file but declares MIT in its
   README: noted beside each copy.
4. **The article's claims, checked:** web-design-guidelines no longer fetches its rules on each run (it's pinned),
   and Taste Skill's "dials" moved; the dial idea (variance, motion, density) was kept as a way to steer the
   mockups.

## 23. The new look (Fusion), dark mode, picking together

**When:** merged 2026-12-10 · **PR:** #30 · **Tag:** `progress/30-ui-revamp` · **Version:** 0.2.4

**What:** Every screen in the look the user chose over 9 rounds of mockups: soft lilac surfaces on the graph
paper, yellow pressable buttons, rounded pills, a frosted top bar, a halo that pulses when someone talks, and dark
mode. In the lobby each of you now picks (your dot, theirs; "Go to Sam's pick"), your name, colour and local time
live in one menu on your tag, and the room code is the copy button. Random and the group tabs are built and wait
until there are activities to use them. Spec: [`docs/specs/30-ui-revamp.md`](specs/30-ui-revamp.md).

**Story beats:**

1. **Nine rounds of mockups** on a throwaway branch (Airmail, Booth, Scrapbook, Playdate, Toybox, Dusk… then
   Fusion, refined five times). What stuck: Playdate's dot tags and press, Toybox's legible code and press,
   Dusk's shaded well, yellow buttons, the high-contrast "selected" look, Caveat for the logo only. The halo won
   over the underline once the mockups showed both while someone talks.
2. **The spec's sketches are the mockups' screenshots** (the user: "true to the sketch"); camera off became the
   same simple person outline, in a tint of their colour.
3. **"Build Random and the tabs now, and hide them"** (the user: designed already, so not forgotten). That needed
   each person's own pick on the server, so it came too: the room chooses Random (secure random, never the
   browser), once per room every 3 s, and picks and Ready wait the 2.5 s roll out.
4. **Local time, but only an offset:** the browser already knows it (no permission, no location), so only
   "+540" is sent; on by default, one switch to hide it. A late find: the room saved it when everyone left, like
   names used to be; now it's removed first (test first).
5. **The accessibility check caught our own new tag:** "Edit your name and colour (Alex, Pink)" didn't start with
   what it shows, so voice control ("click You Alex") broke a #15 promise. Now "You (Alex), edit your name and
   colour". It also caught the room chip reading "RoomQPG-ZBZ" (a missing space).
6. **The independent review found a frozen lobby:** a Random roll restarted (and then stopped forever) whenever
   any other update arrived mid-roll, e.g. Sam renaming. Keyed on the roll's start now, and on the room's clock
   (a browser 30 s slow would have rolled for 32 s). Also: quick double changes of your time or pick were being
   dropped by the room's 250 ms gap (your partner could still see a time you'd switched off): they now wait their
   turn. And the "Coming soon" pills failed contrast; the radio groups got arrow keys.
7. **Fewer shadcn parts than planned:** only the Popover (the tag menu) came from shadcn; our own buttons,
   inputs and dialog already passed the accessibility checks with tests, so they were restyled, not replaced
   (spec changed, said so).
8. **Round 2, after the user tried it:** the list was bigger than the text you read (now the panel is), Layout
   and the shoot didn't follow the lobby's pattern (now they do, with a picture of the card), the halves'
   halos overlapped, the countdown covered your faces (a see-through number and a draining bar, chosen from a
   preview), the date shared the logo's font (Gaegu, chosen from six), the local time distracted while posing
   (lobby only), and a bug: going back to the lobby forgot everyone's local time. The tests then caught two more:
   6 photo slots pushed the page sideways at 1280, and a flaky focus test (it now waits for the menu).
9. **Round 3:** Layout and Style became "pick like the lobby" (your dot, theirs, Go to their choice) on the
   server too; Pick shows who placed each photo; Pick, Style and Done share one arrangement so the cameras never
   move; the shoot's photos moved left. The tests caught the cameras jumping 28 px when the shoot started (two
   title rows of different heights), and phones losing your name; mutation testing caught a test where the mover
   and the placer were the same person. The user's next tweaks (select while you differ, previewing your own pick,
   style thumbnails) go in the next PR.
10. **Locking the look in:** screenshot comparisons, light and dark, laptop and phone. Fonts render differently
    on a Mac, so the reference pictures come from CI's Linux machine.

**Numbers:** shared 203, web 655, realtime 431 tests; e2e 340 passed in every browser and lane, and the 7 changed
e2e files 3× (801 runs; the one failure, an accessibility check run while the tag menu was still fading in, fixed
in the test, then 30/30); mutation testing: 41 planted, 41 caught; reviews: 1 independent (8 findings, all fixed
with a test first), web-design-guidelines + react-best-practices (the real ones fixed; the rest in TESTING's known
gaps); the e2e run found 4 more (the lobby scrolling, a pick lost before the room answered, the phone tile's Try
again under the tag, the chip's missing space): all fixed.

## 24. Polish before 1.0: wording, even spacing, Select while you differ

**When:** merged 2026-12-10 · **PR:** #32 · **Tag:** `progress/32-polish` · **Version:** 0.2.5

**What:** The user tried #30 end to end and listed what still felt off. New words everywhere ("Be together,
wherever"; "Snap"; "1/6"; "Sienna is looking at Classic"), four activities (Doodle, Word Chain, Colour Match coming
soon), even gaps under every button, a shoot screen that holds still with a countdown bar that drains in one
smooth sweep, no going back from the shoot, slimmer gaps inside the Grid card, a shorter Polaroid band, local time
off until you turn it on, and Select that works while you two differ. Spec: [`docs/specs/32-polish.md`](specs/32-polish.md).

**Story beats:**

1. **Mockups first, but real ones:** the user asked whether to see mockups before the code. Instead of drawings,
   the changes went onto a throwaway branch (`exp/polish-mockups`) and a script took screenshots of every screen
   with two pretend people (Noah and Sienna), so the spec's pictures are the real thing. Three rounds of
   corrections followed (Card Streak dropped; "picked" read too much like "selected", so "is looking at"; card
   thumbnails for the styles were too small to tell apart, so back to colour squares, now rounded so they aren't
   mistaken for the people's dots). Then the real branch: the tests first (48, all seen failing), then the
   mockup's code brought across.
2. **"Select while you differ" needed the room, not just the screen:** a Select is now for your own pick and
   counts even if your partner is on another one; changing your pick clears only your own; if you've both
   selected different ones, the room clears both and says so (`clash`) until either of you picks or selects
   again. Ten older room tests said the opposite (a change cleared both; Back from Get ready worked): each was
   updated to the spec and says so in its name.
3. **Why gaps looked uneven:** the "selected" ring was drawn outside the item, eating 2 px of the gap above and
   below, and the yellow buttons' raised edge (5 px) ate into the gap under them. Rings are now outlines inside the
   item; every gap under a button counts its edge (12 px on Done, 6 px under Ready).
4. **The choppy countdown bar** restarted every second (a new bar per second); it's now one animation over the
   whole countdown, started where the countdown is, so a late arrival joins it midway.
5. **A screen-reader label lost in the mockup** (the line under Select) was caught by the older tests while
   updating them: put back.
6. **Round 4, after the user tried the PR:** another round of mockups on its own throwaway branch. The big one
   was a rule for how things react, worked out with the user screen by screen: buttons that do something sink by
   their edge; things you choose from or open shrink a little (so a list's gaps never move); "selected" is a gold
   ring, not a yellow fill; plain links only darken. Under that, every raised edge became 4 px (yellow ones were 5,
   so a button grew as it turned yellow). Also: the code box never hints at which characters codes use, even while
   you type; the room chip copies the code or the link; Lobby vs Again on Done is a clash like Layout's.
7. **Stopping a shoot used to throw away the newest photo** if it was under a second old (the room's rule, so both
   browsers surely have it). With "tap a photo to stop" that meant tapping a photo could delete it. Now Stop and
   tapping both wait out that second before telling the room, and your countdown freezes straight away. The user
   wants both screens to freeze at once too: that became #34 (#33 was the automatic 0.2.5 release).
8. **The code-scanning alert from #30** (the dark-mode script built from a value): the key is now written
   plainly, and a test checks it's the same key.

**Numbers (round 4):** shared 208, web 720, realtime 456 tests; e2e 380 in every browser and lane, the 6 changed e2e files 3× (141 runs, all passed); round 4's mutation testing **13 planted, 13 caught**; the older tests' update caught a real bug (the room chip had lost its space again: "RoomGCC-TBD", flagged by the accessibility check). **Numbers (rounds 1–3):** shared 208, web 704, realtime 453 tests; e2e 374 in every browser and lane (the one failure, the new phone test asking Firefox for a camera permission it doesn't take, fixed in the test), and the 15 changed e2e files 3× (360 runs, all passed); mutation testing: **58 planted, 58 caught** (56 at first: a short name couldn't show Swap sides moving, and the theme check read the script's result rather than its source; both sharpened); 1 independent review: 2 real bugs (your pick's outline never drew in the lobby; Random and a partner leaving kept the clash), the phone overflowing at 390 px, "1/6" for screen readers, and a wrong claim in the spec (that a gap stops Select spam), all fixed or corrected with a test first; about 105 older tests updated to the spec, each marked "(changed by #32 Pn)".

## 25. Stop freezes both screens at once; faster, steadier CI

**When:** merged 2026-12-11 · **PR:** #34 · **Tag:** `progress/34-instant-stop` · **Version:** 0.2.6

**What:** Pressing Stop (or tapping a photo in a Timed shoot) now freezes both screens together, and the newest
photo is still kept. The browser tests run in Playwright's own image, on more machines side by side. Spec:
[`docs/specs/34-instant-stop.md`](specs/34-instant-stop.md).

**Story beats:**

1. **Why the stop waited:** the room kept only photos at least 1 s old, so #32 held your stop back until the
   newest photo was that old, and your partner's countdown ran on meanwhile. The 1 s was there so both browsers
   had taken their half. Now the room keeps every photo whose moment has come on its own clock, and a browser
   that hasn't taken its half yet (its clock a little behind) takes it when the stop arrives. A dropout or a
   camera turned off keep the 1 s rule: that person's half may never come.
2. **The red X on main after #33** was a test of ours, not the app: the press test took two equal readings
   _before_ the button had started moving as "finished" (only on the slow emulated iPhone). It now waits for the
   value it expects; 40 of 40 in four browsers.
3. **CI:** the step that installed the browsers' system packages once stalled for 13 minutes on Ubuntu's servers.
   In Playwright's image it's gone (setup about 55 s a job). The first run still took 5½ min on its slowest
   machine: Playwright splits tests between machines evenly by number, not by how long they take. More machines
   (free for a public repo): 4 for the main lane, 3 for camera and sound.
4. **The image is pinned by its sha256** (threat review): a tag can be moved; the sha256 can't. A step fails the
   run if its version stops matching `@playwright/test`.
5. **One test held a camera machine to 5½ min:** "the cameras are the same size on Pick and Style" did three
   whole photo shoots one after another (53 s locally; a test can't be split between machines). The three booths
   now run side by side in the same test: the same checks, 21 s.
6. **A false alarm while mutation testing:** the full browser run happened while bugs were being planted, so the
   new e2e test failed once; re-run alone 3× with no retries, all passed.

**Numbers:** shared 214, web 724, realtime 461 tests; e2e 380 in every browser and lane, the changed e2e files 3×
with no retries (24 runs, all passed), the press test 10× in four browsers (40 of 40); mutation testing **7
planted, 7 caught**; CI's slowest job **4:37** (was about 5–6 min, once 16), main browser tests at most 3:59, no retries.

## 26. Polish round 5: halo, countdown, colours, signal bars

**When:** merged 2026-12-11 · **PR:** #36 · **Tag:** `progress/36-polish-r5` · **Version:** 0.2.7

**What:** The user tried #32 and #34 and listed what still felt off. In dark mode the halo is the same pastel ring
as in light; the countdown's outline has no lines inside the numbers; the colours are Blue, Pink, Red, Green,
Violet, Baby Blue, Lime, Orange; the colour circles and the camera and mic buttons react like everything else;
the pencil always shows on your tag; your own video has no "Camera off" pill or muted icon; Layout's previews are
dark in dark mode; "Magnolia" and the date appear only on Done; and signal bars on your partner's tag say when
their picture is weak ("photos aren't affected"). Spec: [`docs/specs/36-polish-r5.md`](specs/36-polish-r5.md).

**Story beats:**

1. **Mockups first, in real code** (throwaway branch `exp/polish-round5`): four halos, sixteen countdowns, three
   kinds of "still sharpening", three ways to show the tag can be edited. The user chose; the screenshots are in
   the spec.
2. **Why the dark halo looked wrong:** it mixed each colour with the dark purple page in OKLCH, which also mixes
   the _hue_: green and lime came out teal, pink went purple. Mixing with white, as in light mode, keeps the hue.
3. **Why the countdown had lines inside:** Nunito (like most rounded fonts) draws some numbers from overlapping
   strokes, and a text outline traces every stroke. An SVG filter (the number grown by 3 px, minus the number)
   traces only the outer shape, so the same font comes out clean.
4. **Signal bars:** first "only while the call starts", then the user: "a general thing: when it's bad it shows
   up, when it's good, green then disappear". Thresholds discussed (no standard exists; big apps judge the
   network, not the picture): green is the full 720p at 20+ frames a second (not 30: a dim room slows the camera
   on perfect internet). A camera that can't do 720p would have shown yellow forever, so each browser now tells
   the other its camera's size, straight between them.
5. **A raw colour slipped in:** the bars' red, yellow and green were written as colour codes in a component; the
   #30 "colours only as tokens" test caught it (found by the helper updating the older tests). They're tokens now.
6. **After trying it:** the bars' note was cut off: the tag hides what doesn't fit (for long names), and the note
   was inside it; it's drawn above the tag now, with a test that it's outside. Layout's dark previews looked odd
   to the user, so they're white again (Pick's stay dark). Style starting on Black in dark mode was built and then
   dropped ("it can always start White"). The note now says weak, okay or good. The bars seemed to vanish too
   soon: an empty reading (the browser's statistics skip a beat) cleared them; now it changes nothing, and the
   2 s of green is tested to the half second. The local time switch had no hover or press; it does now.
7. **The ripple:** removing Yellow and Teal and deepening Blue and Green touched 14 older test files (every one
   marked "changed by #36").

8. **Whose connection?** The user noticed the bars always blamed the partner. A blurry picture can be your
   partner's upload, your download, or neither; each browser knows whether it's holding back its own picture
   (the browser's statistics say "limited by bandwidth") and now tells the other, so the bars go on the tile of
   whoever's connection it is ("Your connection…", "Sienna's connection…", both tiles when not known yet). Mocked
   up for every case first, including the Shoot step.
9. **The independent review found a real flood risk:** a modified partner browser sending thousands of tiny
   messages a second would have re-rendered the whole room for each one. Those values now stay off the screen's
   state and are read once a second; four smaller bugs fixed with it (each with a failing test first).

**Numbers:** shared 215, web 783, realtime 461 tests; e2e 396 in every browser and lane; mutation testing **32
planted, 32 caught** (one more was equivalent: the "camera off" check exists in three places, so removing one
changes nothing); 1 independent review (1 medium, 1 real bug, 4 small: all fixed with a failing test first; 1 left
for real devices); the look pictures for the lobby, colour menu and Layout remade by CI and checked.

## 27. Call quality that adapts (and the relay, designed and postponed)

**When:** merged 2026-12-11 · **PR:** #38 · **Tag:** `progress/38-call-quality` · **Version:** 0.2.8

**What:** Direct calls start at 720p (now capped at 2.5 Mbit/s, up from 1.5) and step up to 1080p (4 Mbit/s) by
themselves when the upload has room, and back down when it doesn't; your partner's video says "1080p" or "720p"
for 3 s when it steps. "Couldn't connect video" now says what to try. `docs/FILMING.md` tells the story from the
first idea, for filming. Spec: [`specs/38-call-quality.md`](specs/38-call-quality.md).

**Story beats:**

1. **The relay, worked out with the user, then postponed.** This PR started as the relay (TURN) for strict
   networks. The user pushed on every number: why a 5 s wait (ICE already tries direct first, so passes now come
   with the call), what a "pass" is, why stop at 750 GB of 1,000. The worst case had been miscounted (one pass's
   rate, not times the number of passes), and bits were mixed with bytes (1.5 Mbit/s is ~0.2 MB a second, ~1.44 GB
   per relayed call-hour both ways). The design grew a per-pass speed rule (60 MB a minute), 12 GB per network a
   day, 50 relayed passes at once and an 875 GB stop with the math written out. Then Cloudflare turned out to need
   a card for its relay, with no spending limit and no usage email for it, and the user postponed it ("until I know
   exactly what I'm doing"). The whole design is kept in the spec's "Later: the relay", with the extra safeguards
   the user asked for (the server deleting the relay key at the stop, a separate watchdog, the card's own limit).
2. **Quality numbers:** the browsers' own default (2.5 Mbit/s at 720p) for direct calls, which cost nothing; 1080p
   at 4; a 10 s wait after a step down (the user: "maybe 10 s instead of 15"); "1080p" / "720p" rather than "HD"
   (720p is HD too). Three label looks mocked up in real code (branch `exp/quality-label`); the user picked the
   dark glass pill, like the local time, no arrows.
3. **Measuring a real Chrome changed two numbers.** Chrome never reports much more upload than ~2.2× the cap it's
   sending at (5.1–5.6 Mbit/s at the 720p cap), so a 5 Mbit/s step-up sat on that ceiling: one real call stepped
   up, the next never did. It's 4.5 now (still above 1080p's 4). And a call's picture arrives tiny (180p) and
   sharpens over ~10 s, so the label never saw "720p" first and never said "1080p"; it now counts from 720p,
   where every call starts.
4. **A shared camera can't change size.** Two people in one browser (and two windows on one laptop) share one
   camera, which Chrome keeps at one size: the real-browser test now runs Sam in a browser of their own (as #27's
   did). One refusal had also turned 1080p off for the whole call; now it retries after 10 s, up to 3 times, and
   checks the camera again 1 s after a switch (some browsers report the new size late).
5. **The independent review** found the camera left at 1080p after a call ended at 1080p (then even off the
   Shoot step), the 3-refusal limit not cleared by turning the camera off and on, the label able to flash for
   Chrome's own brief dips (it now needs 2 readings and shows at most once every 10 s) and a hung speed reading
   stopping the stepping (given up after 2 s). All fixed with a failing test first.
6. **A #36 bug found while previewing:** asked to see every state, the preview showed the Shoot note never
   opening by itself on the development server (React's strict mode runs each effect twice there, and the first
   run used up the "once"). The real site was fine; fixed with a failing strict-mode test first.
7. **"Photos aren't affected" on Pick:** the user spotted it outside Shoot; #36 had put it on every photobooth
   step, but photos are only taken on Shoot, so it's Shoot only now.
8. **"Is it really ready?"** Trying it, the user saw Next.js's warning "a button cannot be inside a button": since
   #36, your own bars sat inside your tag, which is a button in the lobby (it opens your menu). The bars now sit
   just beside your tag in their own small pill, and every unit test now fails on invalid HTML nesting (React
   only warned in the console, so no test had noticed).
9. **"It takes a while to look good":** the user noticed every call starting blurry. Chrome starts each call at
   180p and enlarges it in steps over ~12 s, which is also why the connection bars showed red at the start of
   every call. Three fixes were measured in a real Chrome; telling the browser to keep the picture's size gave
   720p in half a second with the same amount of data ("balanced" was worse; a higher start speed changed
   nothing). Used for the first 10 s of a call and after each step up (the user picked 10 s over 5), then the
   browser's usual way. A real-browser test checks the first picture is 720p in Chrome and Firefox, and fails
   with the fix turned off.
10. **#27's own test changed:** "what Sam receives stays at most 720p on Shoot" isn't true any more on a fast
    laptop; Alex is on a phone in that test now (phones stay at 720p), so #27's promises are still checked.

**Numbers:** shared 215, web 852, realtime 461 tests; e2e 397 in every browser and lane (the new real-browser
test and the changed #27 test 3× each in Chrome and Firefox, 24/24); mutation testing **29 planted, 29 caught**
(one more was equivalent and replaced); 1 independent review (2 medium, 4 small: 5 fixed with a failing test
first, 1 kept on purpose: a reconnect shows "720p"); 3 label mockups.

## 28. Server limits that hold (hardening, part 1 of 3)

**When:** merged 2026-12-12 · **PR:** #40 · **Tag:** `progress/40-server-limits` · **Version:** 0.2.9

**What:** The realtime server can't be used up by one person any more. Each room may be kept awake at most 20
minutes an hour and 60 a day ("This room has been very busy. Please come back in N minutes."); asking for the bot
check costs no storage writes, and failed bot checks stop the network or device that sends them; connections are
capped per network per day; IPv6 is counted per household, floor and building; a brake at 90% of any daily
allowance stops new rooms while dates in progress carry on; test values are refused on the real site; and every
refusal (and every room's end) writes a log line with nothing personal in it. Spec:
[`specs/40-server-limits.md`](specs/40-server-limits.md).

**Story beats:**

1. **A second verification round.** After #38 merged (2026-12-11 22:44 UTC), five independent reviewers went
   over the whole app before the deploy. They found **3 high issues**. The hardening was split into three PRs:
   **#40** the server, **#41** what couples hit in the website, **#42** the deploy.
2. **The 9-second drip.** A "wake-up" only counted a message more than 10 s after the seat's previous one, so a
   message every 9 s kept a room awake all hour and never counted. Server time (13,000 GB-s a day) is the
   tightest free allowance: a room awake for an hour uses ~450 GB-s, so **4 such rooms** could use the whole day
   and take Magnolia down for everyone until 00:00 UTC (no bill: the free plan just stops). Now every message
   counts the time since the room's last one, at most 10 s (a burst of 100 messages in a second counts about 1 s).
3. **The user's decisions:** a **brake at 90%** of any allowance (no new rooms or code checks until 00:00 UTC,
   dates in progress carry on); **2,000 connections** per network a day; IPv6 counted per household, floor
   (**4×**) and building (**20×**), with a bot check rather than a block; **logs now, PostHog after the deploy**;
   room awake time **20 minutes an hour and 60 a day**, a best guess to tune on real logs.
4. **Two spec corrections before any tests.** A _missing_ bot check isn't counted: it's the website's normal first
   try on a busy campus, and counting it would pause the whole campus (only _failed_ ones count: 100 per network or
   5 per device in 10 minutes). And the brake isn't one shared object: asked on every check, that object would
   itself stay awake all day and burn ~80% of the server time. Each copy of the server keeps the figures in memory
   and reads Cloudflare's own at most every 5 minutes instead.
5. **Found while building:** a busy room would have been deleted after 5 empty minutes, so "Please come back in N
   minutes" would have pointed at nothing. A busy room now counts as empty only from when it opens again.
6. **Refusals got cheap.** Past 50 code checks, a check without a bot check used to be counted and given back (2
   writes); now it only reads. Junk connections to made-up codes write nothing; the room saves its details only
   when something changed and moves its alarm only earlier (each alarm set counts as a write). Tests prove it by
   comparing a counter's whole storage before and after.
7. **The first audit's leftovers:** a silent connection can't hold the hello slot against your partner; request
   bodies stop at 8 KB even without a size header; wrong codes count per device and network, so a stranger with
   your device ID can't lock you out; an old remembered colour (Yellow) no longer disconnects you; a takeover
   doesn't inherit the last person's local time.
8. **The independent review** (a fresh reviewer given only the spec and the code) found two highs, each fixed
   with a failing test first: a code check every 12 s kept a booth awake for free (only messages were charged),
   so visits now count too; and every new counter moved the limiter's cleanup alarm (a write each time), now set
   once. Also: 60 awake minutes now ends the booth (it said "come back in 22 hours" to a booth that ends at 8); a
   network stopped for made-up bot-check answers still lets a real person through; under the brake, a guest can
   still join the host who's waiting for them. The last one, wrong-code checks under the free 50 costing ~2
   writes each (a handful of addresses could still reach the brake), the user closed straight away: "just do it
   now, we can make that assumption and see what the logs say": 500 code checks per network a day.
9. **The ripple:** 22 older tests changed because #40 changed their numbers on purpose (30 code checks a minute,
   100 / 5 failed bot checks, wake-ups replaced by awake time, a newcomer replacing a silent one), each updated
   with a "(#40 …)" note. A shared test now accepts an unknown colour in hello.
10. **What's still possible, said out loud:** on the free plan, someone solving bot checks by hand for about **26
    rooms** (instead of 4) from different devices and networks can still use a day's server time. The brake stops
    new rooms at 90%; going further means a paid plan, left for after real numbers. The brake's analytics query and
    the counters' own server time can only be checked on the real Cloudflare (#42).

**Numbers:** shared 215, web 857, realtime 522 tests; e2e: 399 passed, twice (none flaky); mutations: 42 planted, 42 caught; reviews: an independent review (2 high, 4 medium, 3 low; all fixed but one small race), a threat review.

## 29. What couples could hit (hardening, part 2 of 3)

**When:** merged 2026-12-12 · **PR:** #42 · **Tag:** `progress/42-couple-hardening` · **Version:** 0.2.10

**What:** A shoot can't run without your camera any more: turning it off takes back your Ready, and once the
countdown starts your camera button is hidden until the shoot stops. Phones have mic and camera buttons on every
step. A camera that dies by itself counts as camera off. Back to lobby on Done waits 30 s for a partner whose Wi-Fi
blipped, so their photos aren't wiped. Plus a few small fixes found by the second review.

**Story beats:**

1. After #40 merged (2026-12-12 08:37 UTC), the website half of the second review: two highs. **Ready, then camera
   off:** the countdown took every photo without you, and Pick could never be finished (no Back there). **Phones:**
   past the lobby there were no mic or camera controls at all, so a phone that joined muted stayed muted.
2. The user tried the first one in two Chrome windows and decided the fix: camera off takes back your Ready, and
   "they can't turn it off mid shoot, unless they press stop". Lost photos stay lost ("that's why they have extra
   photos to retake"), so no way out of Pick was added.
3. **Mockups** (real code on `exp/couple-hardening-mockups`): A, the two round buttons on your tile (top right on
   phones), or B, your tag opens a small menu. The user went with A: one tap, always visible, the same buttons as
   on a computer; B's menu covered Ready.
4. **"Wdym it gets cancelled?"** The user's own try at dragging a photo already on the card worked. The real-browser
   test didn't: the image inside the slot started its own drag, which the card's "no saving" guard cancelled. The
   image no longer starts drags of its own.
5. **Stop, again and again:** with the video link down mid-shoot, Stop was sent on every screen update (6 times in
   the test). Now once per shoot, and based on the shoot as on your screen (over after its last photo).
6. **Back to lobby during a blip:** alone on Done, Back to lobby (a new round, this one's photos gone) worked the
   moment your partner's connection dropped. Now a dropped partner (not Leave) is remembered in your connection's
   record, and Back to lobby goes ahead only once they've been gone 30 s (an alarm does it if you pressed it
   before). Fixing it also fixed an old one: Leave was handled twice (the close after it counted as a dropout).
7. **Split:** the spec grew past one PR, so the partner-browser protections (the message budget, photo resends,
   keeping the first copy, huge or slow photos, the camera size flip-flop) became the next PR.

**Numbers:** shared 215, web 886, realtime 531 tests; e2e: 409 passed, none flaky, the changed files 3× in Chrome and Firefox (36 / 36); mutations: 23 planted, 23 caught (2 survivors in the first run led to sharper tests); reviews: an independent review (2 high, 3 medium, 2 low; all fixed), a threat review; plus the second review's 7 missing tests.

## 30. Going live (hardening, part 3 of 3)

**When:** merged 2026-12-13 · **PR:** #44 · **Tag:** `progress/44-deploy` · **Version:** 1.0.0

**What:** Everything ready to put Magnolia on the internet for free, with no card and no domain: the website is
now plain files on Cloudflare (no server per visit, so nobody can use it up), with security headers on every page;
the realtime server has no extra preview addresses, keeps our own log lines but not Cloudflare's per-request ones
(which record addresses with the device ID), refuses floods per address before anything that costs, and checks
that a bot-check pass was solved on our own site for the right thing. A real build refuses test values.
`docs/DEPLOY.md` walks through the deploy; `main` is protected on GitHub.

**Story beats:**

1. After #42 merged (2026-12-12 23:21 UTC), the deploy. The plan was Vercel for the website and Cloudflare for the
   server; the docs research found Vercel's free plan pauses the whole site when any monthly allowance runs out
   (1M requests), for up to 30 days. A script reloading the site could do that.
2. **"Why does everyone say Vercel?"** A long, good conversation: Vercel is best when pages are built on a server
   per visit (logins, dashboards, link previews); Magnolia's website is a "box" of the same files for everyone,
   with all the live work already on our own Cloudflare server. On Cloudflare static files are free and unlimited,
   and a bad day costs a day, not a month. The user chose Cloudflare, and then Cloudflare's own recommendation (a
   Worker that only serves static files) over Pages' prettier `pages.dev` address.
3. **Static export:** only the room pages needed a server, to read the code from the address. Now one static page
   reads it in the browser, a Cloudflare address rule serves it for every `/room/CODE`, old `/photobooth/CODE`
   links redirect there, and the small server step for broken `%` codes went away. The browser tests now run
   against the built files through Cloudflare's own local server, headers and rules included: 441 passed.
4. **Every browser test came from one address:** the new flood limit (300 a minute) tripped them all at once; the
   local-testing switch (only on your own machine) now covers it.
5. **The independent review:** with Cloudflare's test key, its bot check names a placeholder site, which would have
   broken `pnpm dev` (now skipped on your own machine only); `no-referrer` might stop the bot check knowing which
   site it's on (now `strict-origin`: still never the room code); IPv6 could rotate around the flood limit (a
   second one per /48); and the guide's order (deploy the server before its secrets).
6. **Said out loud:** without a domain, a flood is refused cheaply but still counts toward the 100,000 requests a
   day; only a domain with Cloudflare's firewall rule stops it before it counts.

**Numbers:** shared 215, web 910, realtime 545 tests; e2e: 441 passed on the static site (twice), the changed files 3× in Chrome, Firefox and Safari (855 / 855); mutations: 14 planted, 14 caught; reviews: an independent review (no highs, 3 mediums, all fixed) and the docs research.

## 31. Live (1.0.0)

**When:** 2026-12-13 · **Version:** 1.0.0

Magnolia went live on Cloudflare, deployed from the dashboard (Workers Builds: each merge to `main` builds and
deploys both parts by itself), not the terminal: the owner asked for click-by-click steps, now the first part of
`docs/DEPLOY.md`. Every field was questioned on the way ("why `magnolia-realtime` and not `magnolia`?", "why change
the default commands?", "are all these variables necessary, are we exposing anything?"): the answers are in the
guide. Before it, a five-reviewer audit of all the code; its launch-blockers that cost nothing to accept (being taken
down until midnight UTC, a couple getting stuck) were deliberately deferred by the owner and are written down in
SECURITY.md and the backlog. On the first deploy: the free plan accepted the flood limits, the brake's query worked
against the real account (21 requests, 0.5 GB-s of test traffic), and a whole date worked on two phones.

## 32. Pre-launch fixes (and the version number)

**When:** merged 2026-12-13 · **PR:** #48 · **Tag:** `progress/48-prelaunch-fixes` · **Version:** 1.0.1 (a patch: hardening, not a new feature; the owner)

**What:** What the pre-launch audit found and the owner deferred to go live, fixed before sharing the link. Fake
bot-check answers, refused checks and reconnects no longer write to storage (Cloudflare's in-memory limits count
them); the flood limit is 60 a minute per address, so one address alone can't use up the day; the daily check cap
actually works now and asks for a bot check instead of locking out a phone network; a stranger with the code can't
close a couple's booth; Ready waits for the video, so Pick can't get stuck; a partner can't swap your photos or make
you re-send them in a loop. And the version, small in the home page's corner.

**Story beats:**

1. 1.0.0 was live (#45, #46). "Now what?": the owner set the order (security, then analytics, the new activity
   last). The privacy page moved to the analytics PR: PostHog cookieless for everyone, after a long talk about
   consent banners (Europe must be asked first; Korea, China and India too; elsewhere a notice is enough) and why a
   time zone is a fair guess of where someone is. "Keep it simple": cookieless, no banner.
2. CI on `main` went red once after the release: a flood test crossed a clock minute (Cloudflare counts per clock
   minute). The owner didn't want a tiny PR for it, so it rides here.
3. Writing the spec found a bug the audit missed: the 500-checks-a-day cap started again with every 10-minute
   window, so it never took effect.
4. The owner questioned every number. "How did you work out a date is about 10 requests? Bad internet? 8 hours on
   the call?" Counted properly: about 6, the call itself 0, a drop up to 8 tries. And the day's 100,000 is about 70 a
   minute, so 60 (not 120) means one address alone can't take Magnolia down. "If I refresh, can I not rejoin?"
   (yes you can: the count only moved). "20 seconds stuck is way too long": no timer, Ready waits for the video.
5. "Show me in the browser, not screenshots": a clickable mockup page with the two questions on it.
6. The tests: Cloudflare's in-memory limits count on the real clock, so in the tests they're roomy and the real
   ones (read from `wrangler.jsonc`) are swapped in for the tests of those limits. A race appeared and was caught:
   an extra hash while choosing a seat let two people arriving at once both get the guest seat (moved earlier).
7. The independent review found two highs: a stranger's WebSocket "hello" still used the couple's time, and the
   IPv6 "3 calls, not 6" saving let refusals higher up write a new household counter each time (it's back to
   looking first). Also: the strangers' count lived only in memory, and a photo counted as sent when handed to the
   connection, not when it arrived. All fixed with failing tests first.

**Numbers:** shared 215, web 930, realtime 574 tests; e2e: 441 passed (twice: once with one Firefox colour test
flaky, then none), the affected specs 3× in Chrome, Firefox and Safari; mutations: 25 planted, 25 caught (18, then 7
for the review's fixes); reviews: the audit's findings, an independent review (2 high, 2 medium, 2 low, all fixed).

## 33. Stats, cookieless, and a privacy page

**When:** PR opened 2026-12-14 · **PR:** #52 · **Tag:** `progress/52-analytics` · **Version:** 1.0.2 (a patch:
nothing new for couples to do)

**What:** Stats with PostHog, cookieless: nothing kept on anyone's device, so no consent banner. Exactly 21 events,
each tied to a decision (where couples give up, how often the video fails, which photobooth options get used, what
goes wrong on which phones, whether real couples hit the limits), each property checked against an allow-list, never
a name, a code, a key, a photo or an address. A date's events are linked by a random booth ID. The server sends one
private, fake-proof summary when a booth ends. Plus "How was your date?" 👍 / 👎 at the bottom of the Done screen,
and a four-line privacy page linked under the version. Off until the PostHog keys are set: the app works the same.

**Story beats:**

1. "Which stats are worth it?" then "where did these come from? are they standard?" and "what are we missing?": every
   stat got a reason, and anything that wouldn't change a decision was dropped, including taps on "Coming soon" cards
   ("is it even worth it?") and a comment box ("most people skip it").
2. "Can people fake events?" The website's key is public (it has to be), so the counts that matter (booths, partners,
   costs) come from the server, with a secret key, into a second, private project.
3. The privacy page in the owner's own words, four lines, no GitHub or email. "Why no heatmap?": our screens are a few
   buttons, the funnel already says where people stop, and a heatmap would need the room's address (with its code).
4. The first real-browser run got no events at all: PostHog drops events from browsers that look like bots, and test
   browsers do. The filter stays on for the real site; only the tests' local stand-in turns it off.
5. The independent review found a high one: an error from an inline script (a browser extension) on the room page
   gives the page's own address as its "file", so the code would have been sent. Also: the call's quality lost its
   booth when leaving and wasn't sent when the tab closed, `hours_apart` was sent on each of the host's reloads, and
   the route looked at one end only. All fixed with failing tests first.
6. Mutation testing found two weak tests (a time-zone pair that gave the same answer both ways; the allow-list's
   file-name check never tested on its own); both sharpened.
7. PostHog's library was 126 KB (compressed) of mostly things we'd turned off; its slim build is 56 KB.
8. "What if they stay on call 8 hours, the room dies, and they're asleep on the site?" The date's length was only
   sent when the tab closed, so it would have counted the night (or nothing, if the phone killed the tab). Now it's
   sent when the room ends.

**Numbers:** shared 215, web 1,039, realtime 582 tests; e2e: 446 passed in the last full run (0 failed, 0 flaky; the two runs before found a test-picks-another-booth bug and a slow load, both fixed); the affected specs 3× in Chrome, Firefox, Safari and iPhone and in both camera lanes; mutations: 53 planted, 53 caught (48, then
2 after sharpening, then 3 for the room ending); reviews: a threat review and an independent review (1 high, 3 medium, 6 low; all fixed but one
low, written down: a reload mid-activity looks like leaving).

## 34. PostHog's US region, one project

**When:** PR opened 2026-12-14 · **Version:** part of 1.0.2

**What:** Setting PostHog up after #52 merged, nothing arrived. The account is in PostHog's US region and Magnolia
sent to the EU address, which quietly drops another region's events. The EU had been my assumption, not the owner's
choice ("I'm in Canada: why an EU account?"), and with nothing personal sent the region matters little, so Magnolia
now sends to `us.i.posthog.com`. The free plan has one project, so the website and the server share it.

**Story beats:**

1. The server's key was first saved under the website's name (`NEXT_PUBLIC_POSTHOG_KEY`), so the server had no key:
   renamed to `POSTHOG_SERVER_KEY`.
2. Still nothing. PostHog answers "Ok" even to a made-up key, so a test event was sent to both regions: only the US
   one arrived. The browser's address bar (`us.posthog.com`) confirmed it.
3. Two organizations (to keep the server's summaries fake-proof) vs one project: one, because fakes can't cost money,
   website events can be faked on any site anyway, and one dashboard puts everything side by side. A secret stamp on
   the server's summaries is the later fix.

**Numbers:** the three address tests changed first (seen failing), then the code; `pnpm check` green.

## 35. Colour Match, part 1: the rules on the server

**When:** PR opened 2026-12-15, merged 2026-12-15 · **Version:** part of 1.1.0 (released with part 3)

**What:** The second activity, built in three PRs from one spec (`docs/specs/55-colour-match.md`). This first part
is the referee: the shared rules (the settings, the room's colour, scoring with CIEDE2000, rounds and the winner)
and the room playing them out. Nothing on screen changes and the game stays Coming soon.

**Story beats:**

1. 18 rounds of mockups first (`exp/colour-match-mockups`): dots on the choices, the same three columns throughout,
   the glass bar's round pills, the recap chips in at most two rows, hex codes only on the reveal, six small
   animations kept for part 3. The owner then approved the spec.
2. The score is how different the colours look to a human eye (CIEDE2000), checked against 26 published reference
   pairs: 100 − 2 × the difference, one decimal.
3. Your partner's guess is never sent to you before you're both in: the room tells each of you only your own.
4. An older test caught that the match made each connection's record (the booth kept in every connection, no
   storage write) bigger than its 2,048-byte limit. Cloudflare's docs now say 16,384, but the game's state is
   kept only while you're in it, so the lobby and photobooth are as small as before.
5. Time's up: whatever the bars show is locked in by the browser; a stuck tab that sends nothing gets no answer
   (0), so a round can't hang. The independent review found the hard case: a connection gone silent without
   closing would have frozen the round for good. Now it's let go and the round waits for it to come back.

**Numbers:** shared 283, realtime 645, web 1,039 tests (new: 68 shared, 63 room); the new room tests seen failing
first (53 of 55 against the old room; the review's 4 too); e2e: 446 passed, twice (0 failed, 0 flaky); mutations:
27 planted, 27 caught (24, then 3 after sharpening); reviews: a threat review and an independent review (0 high,
2 medium, 6 low: the mediums and 4 lows fixed, one product question for the owner, one already accepted).

## 36. Colour Match, part 2: the screens

**When:** PR opened 2026-12-15, merged 2026-12-15 · **Version:** part of 1.1.0 (released with part 3)

**What:** The game on screen, as agreed in the mockups: the settings you agree on, the colour, the three bars,
the reveal with the hex codes, who won with the round-by-round chips, and the glass bar's pills and score. Still
Coming soon for everyone; a switch lets the owner play it locally first.

**Story beats:**

1. The owner, before building: "if no one touches it, give both 0 points, but only up to that last round". So a
   round nobody answers gives no points, untouched bars at time's up are no answer (a lucky random start can't
   win), and a match is never longer than N rounds. The owner also caught that "no points" alone could loop
   forever.
2. "Do we really test the photobooth for Colour Match?" Yes, once a PR: the two share the room, the booth and the
   lobby, and part 1's size bug was caught by a photobooth test.
3. Switching it on for the tests changed the lobby: with two games available, Random appears, and the lobby no
   longer fits 1280 × 800. Where Random goes is the owner's call, so a game switched on early doesn't count for
   Random yet; it's the first thing to decide in part 3.
4. The independent review found a lock-in that never reached the room left you stuck on "Locked in" forever; and
   two bugs from a lint fix (Again skipping the 3 s reveal; the colour flashing back when your partner returned).
   All fixed with failing tests first.
5. Trying it, the owner: "the yellow bars are choppy… if we already designed/coded it, implement it now". The
   mockup's animations came forward from part 3: the colour fades in, Lock in's press, the scores counting up, the
   +1 pop, the score's pulse, the chips rising, the colour gliding between screens, and a bar that drains smoothly
   (it had been redrawn ten times a second). Also brought back: the deciding reveal's "Alex wins the match!".
6. The local test servers read the git-ignored `.dev.vars`, so switching the game on there switched it on in the
   tests too: now pinned off in the test config.

**Numbers:** shared 289, realtime 651, web 1,088 tests (new: 49 web, 15 shared, 6 room); all seen failing first;
e2e: the new real-browser match test 3× in Chrome, Firefox, Safari and iPhone (36 passed); the last full run 450
passed, and the 9 that failed or flaked while the laptop slept passed on a rerun (79 of 80; the one left was a
timing bug in the new 7-round test, fixed, then 8 of 8); mutations: 23 planted, 23 caught (20, then 2 after
sharpening, 1 by the real-browser test); reviews: an independent review (1 high, 2 medium, 5 low: all fixed
but 2 lows, written down).

## 37. Colour Match, part 3: live

**When:** PR opened 2026-12-16, merged 2026-12-16 · **Version:** 1.1.0 (released the same day)

**What:** Colour Match is switched on: second on the home page, next to the Photobooth, with its own page (Create,
Join, and a round on a loop), rooms that start on the game you came from, Leave going home, Random in the lobby
panel's corner, "You get the point", its stats, and quiet tests.

**Story beats:**

1. Six mockup rounds with the owner (`exp/colour-match-live-mockups`), first with address-bar options, then a
   control panel ("why are we testing like this?"). The page's picture went through eight ideas to one: a whole
   round with no words or names, the bars staying put and starting from the last colour, only the colour squares
   fading, the winner taking turns.
2. Wording by the owner: "A memory game in every shade and form" (from "every shape and form") and "Remember the
   hue, mix it anew, see who's closer of you two". No full stops anywhere.
3. Random needed a home once two games were live; five places compared; the panel's corner. The owner spotted the
   panel changing before the roll landed, and the roll turning pink in dark mode (gold blended round the colour
   wheel).
4. The owner's Bluetooth headphones dropped into call mode during the tests. With the owner listening, a 20-second
   check per browser found Firefox: its echo cancellation opens the real microphone behind the fake one. Turned off
   in the tests (and every test browser muted); the owner confirmed it.
5. `pnpm check` had been reusing old room and website results when only the shared rules changed: four "only the
   Photobooth is live" tests looked green. Fixed in turbo.json, proven by a changed fingerprint.
6. The page picture crashed now and then in the real build: "Maximum call stack size exceeded", a round asking the
   round before it, all the way back, when the clock started large. Now worked out in a plain loop.
7. The independent review: with less motion the picture was empty; Create got stuck if the browser blocks storage;
   each match's summary was sent twice. All fixed with failing tests first.

**Numbers:** shared 290, realtime 652, web 1,150 tests (new: 44 web for part 3, seen failing first; older tests
that said "only the Photobooth is live" or "Leave goes to the Photobooth" updated with the spec); e2e: 468 passed
(0 failed, 0 flaky), the new and changed specs 3× in Chrome, Firefox, Safari and iPhone, the accessibility checks
5×; mutations: 22 planted, 22 caught; reviews: an independent review (0 high, 2 medium, 7 low: all fixed but the
cache's slower ordering, accepted).

## 38. Suit Yourself, part 1: the referee

**When:** PR opened 2026-12-16, merged 2026-12-16 · **Version:** 1.2.0 (a new activity: released when all three parts
are in)

**What:** the rules of a third game, refereed by the room, with nothing visible yet. Suit Yourself: take turns
calling the next card, four calls in a row to win (red or black, higher or lower, in between or outside, then the
suit), from one real deck reshuffled only when it must be. Also two Colour Match fixes: a tie at 0.0 gets nobody the
point, and best of 5 is the default.

**Story beats:**

1. The owner brought the game ("I want something different entirely"): four trials, a miss passes the turn, and
   the deck isn't reshuffled for the next player, "so if people were paying attention, they would know more red
   cards were played than black cards".
2. Equal cards became free passes ("they get to go again"), which raised a question: how many cards can one run
   use? Four trials plus at most 3 free passes on higher or lower and 3 on in between or outside: 10. So the room
   reshuffles at the start of a turn only when fewer than 10 are left ("just go with simple 10").
3. Equal turns: whoever goes second gets a rebuttal if the starter finishes first; both finish, a draw.
4. Eight mockup rounds (`exp/card-streak-mockups`), a playable game against a pretend partner. The name
   became Suit Yourself, "A card game of hunches, hearts, and high hopes" (the owner wanted the Oxford comma), and
   "Read the cards, trust your gut, four in a row before the cut". A site logo was tried for eight rounds and pinned:
   the trumpet lily only goes on the card backs for now.
5. Writing the spec turned up a cost trap: with a built-in 30 s timer, two people who walked away would have the room
   waking every 30 s forever, picking at random (the timer's wake-ups aren't messages, so the awake cap wouldn't
   stop them). Now 2 time-outs in a row by the same person pause the game until someone taps Continue.
6. The 30 s now start only once the screens have shown what just happened (the opening, a reshuffle, a card, a
   miss's sweep), so animations never eat into your time.
7. The deck's order never leaves the room: every copy a browser gets has an empty deck and a count; a test plays
   several picks and checks no undrawn card appears in any message.
8. The independent review found two clock bugs: Continue pressed while your partner was away started the clock
   without them (and could leave the game stuck when they came back), and after a time-out the next 30 s were dated
   from the end of the old ones instead of from when the room picked. Both fixed with failing tests first.
9. Two older tests needed updating with the spec: the lobby record's size margin (the empty game field took the
   longest-names lobby from about 1,490 to 1,512 bytes; Cloudflare's documented limit is 16,384, the test's old
   2,048 note was out of date, so the margin is now 2,000), and Colour Match's tests that assumed best of 3.

**Numbers:** shared 333, realtime 686, web 1,150 tests (new: 42 shared and 34 room for Suit Yourself, 1 shared for
Colour Match; all seen failing first, the room's 29 by timing out with no game to play); e2e: 468 passed (0
failed, 0 flaky; Colour Match's two browser tests now pick best of 3, 3× in every browser); mutations: 38 planted, 37 caught, 1 that can't change anything (outside made non-strict: a card equal
to an edge is always a free pass first);
reviews: an independent review (0 high, 2 medium, 3 low and some test gaps: both mediums fixed test-first, the
gaps tested, the lows written down).

## 39. Suit Yourself, part 2: the screens

**When:** PR opened 2026-12-16, merged 2026-12-16 · **Version:** 1.2.0 (released when all three parts are in)

**What:** the game on screen, carried over from the mockup (`exp/card-streak-mockups`): the table (the deck and
its count, the values row, the used pile's top card, the four places and their symbols), whose turn (the bar's pill
and dots, the camera lifting with a light round its ring, the banner), the short messages, the animations (the
deal and turn over, the shake and sweep, the fan, riffle and glide, the timer's drain), the cards (classic faces, the
off-white back with the gold frame and the trumpet lily, navy and gold in dark mode) and who won. Behind the preview
switch: nothing changes for anyone else until part 3.

**Story beats:**

1. The owner's ask: "ensure this time that we're really following the mockup to a tee… Make subagents to verify
   that". So the mockup's own components and CSS were carried over, not redrawn; only its pretend partner and local
   game were replaced by the room's state, with each change the room sends played out one at a time.
2. Carrying the mockup's timings over turned up a mismatch with part 1: its free pass takes 2.82 s on screen, but the
   room started the next 30 s after 2.4 s. The spec changed first (2.9 s), then the test, then the number.
3. The first real browser run: who won didn't fit 1280 × 800. The mockup's 96 px of bottom padding only made room
   for its options panel; the room keeps its own 20 px.
4. The moving light round your camera showed through a camera that's off (the real tile is see-through there; the
   mockup's placeholder wasn't): the camera now sits on the card's colour.
5. The project's rule of no raw colours in components meant the mockup's colours moved into named CSS variables,
   with the same values.
6. The room also sends a plain-text "pong" (its keep-alive): the browser tests that rewrite what a browser is told
   now pass it on untouched.
7. Two independent fidelity reviews:
   - **The code, line by line, against the mockup branch:** 17 differences. Fixed: your own time-out waited 0.3 s
     and dropped the deck's count late; with less motion the camera lift and the fan still moved; your picked button
     lost its hover. The rest are written down in the spec (the bottom padding, the colours, the timer waiting full
     where an animation is shorter than the room's allowance, "Paused" and Continue, choices only when the room will
     take them).
   - **The screenshots, side by side, at 28 moments** in light and dark, 1280 and 1200 wide: "very close to 'to a
     tee'". Fixed: your partner's timer vanished as soon as their pick showed (the mockup kept it under the gold
     ring). The rest are a hovered button in the mockup's shots, capture timing, and the room's wider code chip.
   - **Looking at the pairs again afterwards:** after "Right!" the mockup keeps the question and your gold ring
     until the message has shown; the real game had moved on as soon as the card landed. Fixed, with a test seen
     failing on the old way.
8. Turning the preview on for the browser tests made the lobby list five, and five older lobby-layout tests failed
   in every browser: Suit Yourself now takes Word Chain's place there (as part 3 will on the home page).
9. The owner tried the dev and found three things the tests hadn't:
   - **The opening stuck on "A fresh deck":** the dev server's React strict mode starts each screen twice, and
     the second start thought the opening had already played. The browser tests use the production build, which
     doesn't do that. Two tests now run it under strict mode.
   - **Random only ever landed on the two released activities:** the room left previewed ones out of Random (a #57
     choice). Now what you can pick, Random can land on.
   - **On a narrow screen each camera took the full width:** now the two sit side by side, small, above the table.
10. Then a nit: pressing different ones on who won (one Lobby, one Again) said nothing, and before you'd pressed,
    nothing said what your partner wanted. Now "You both need to pick the same one", and "Sam is ready to go
    again" / "Sam wants to go back to the lobby" (the photobooth's Done screen's words).

**Numbers:** web 1,197 tests (new: 47 for Suit Yourself, all seen failing first); e2e: 496 passed, 0 failed, 0 flaky (the new spec and the changed lobby test 3× in Chrome, Firefox, Safari and iPhone: 147 passed);
mutations: 30 planted, 29 caught (the 30th, the deck's count after a reshuffle, is set again at the same moment);
reviews: two fidelity reviews (code: 17 differences, 4 fixed, the rest written down; screenshots: 10, 1 fixed, the
rest explained; 1 more found comparing them afterwards, fixed).

## 40. Suit Yourself, part 3: live

**When:** PR opened 2026-12-16 · **Version:** 1.2.0 (the release, merged after this)

**What:** Suit Yourself for everyone: third on the home page in Word Chain's place ("A card game of hunches, hearts,
and high hopes"), its own page (`/suit-yourself`: "Read the cards, trust your gut, four in a row before the cut",
Create / Join, and the mockup's streak picture on a loop), live in the lobby ("Four right calls in a row: colour,
higher or lower, in or out, then the suit", about 5 minutes; Random can land on it), and its stats.

**Story beats:**

1. The stats, questioned by the owner: "Do we need stats like turns, shuffles, passes, timeouts? … is it actually
   useful or just noise". Only three would change a decision: how long games are (turns: the cost estimate), how
   often time runs out (is 30 s right; how often nobody's there) and win or draw. Shuffles, free passes and rebuttals
   were dropped ("I can revisit the stats we collect later").
2. Word Chain leaves the home page and the lobby, as in the mockup (the room still knows it, Coming soon).
3. Colour Match's browser test said Random "always lands on the other one: the Photobooth": true only with two live
   activities. With three it lands on either other one; the test now says so.
4. The preview switch comes off the browser tests: every Suit Yourself test now plays the live game.
5. Trying it, the owner found the lobby's line unclear ("in or out can be confusing, it's ambiguous") and didn't
   like the colon. Their own wording (202 characters) was cut off by the panel's two lines, so it's now the shorter
   form they picked: "Call the next card four times in a row, its colour, higher or lower than the first, in between or
   outside the first two, then its suit". A browser test now checks the line isn't cut off on a laptop.

**Numbers:** shared 334, realtime 686, web 1,223 tests (new: 22 web; updated with the spec: 3 shared, 1 room, 5
web, 1 browser); e2e: 512 passed, 0 failed, 0 flaky; mutations: 13 planted, 13 caught (one survived at first: the page's Create wasn't checked in the web tests, only in the browser; now it is).

## 41. Dialed In, part 1: the rules on the server

**When:** PR opened 2026-12-18, merged 2026-12-18 · **Version:** 1.3.0 (a new activity: released when all three parts are in)

**What:** the rules of a fourth game, refereed by the room, with nothing visible yet. Dialed In: a note plays for a
moment, each of you turns a dial to find it again by ear, closest gets the point. The room picks the note, keeps
the guesses hidden until both are in, scores them in cents and counts the match (first to 3 or 5).

**Story beats:**

1. The owner's idea, "Perfect Pitch": Colour Match with sound, inspired by dialed.gg's sound game. Sixteen
   questions came first (one slider or more? does your guess play while you move it? autoplay at the reveal? the
   call's sound?), then sixteen mockup rounds of a playable game with real sound (`exp/perfect-pitch-mockups`).
2. The sound: pure tones were "close but not perfect", so each note got a soft room around it. A missing
   `osc.start()` made one round's batch silent and threw errors.
3. The control: one slider became a knob, after the owner asked for "a solid dial where there's options around it",
   with its pitches spaced the way the ear hears them ("200 to 300 seems so much bigger than 300 to 400").
4. The name went from Perfect Pitch to Tuned In to Dialed In ("Wavelength" is kept for a later game).
5. The owner saw 244 Hz on 244 Hz score 99.9, so anything within 10 cents (a tenth of a semitone, about the smallest
   difference people hear) now scores 100. Then two 100s weren't a tie if one of you was closer.
6. The reveal's lines went comedic ("Are you cheating?", "Different postcode entirely"). Shown by score, the bands
   were lopsided (three of seven between 90.8 and 100), so they're now even score bands. Then two rules from the
   owner: never the same line as your partner's, and never your own last round's again in the same band.
7. "Did we make sure that random actually allows us to pick the new game?" (learning from Suit Yourself, whose
   tests never checked it): a room test now fixes Random's number and lands on every live game, Dialed In included.
8. Why the note never sits at the dial's very ends: an end would be a wall, so you could turn all the way and score
   100 without finding it by ear (the owner: keep the margin).
9. Writing the tests: a guess 10.2 cents off rounds to 100.0 at one decimal (the mockup does the same), so the
   test was wrong, not the code: written into the spec.
10. The independent review found nothing serious. It suggested two tests (Dialed In's messages can't touch a Colour
    Match room; leaving during the 3-2-1 or the note) and one clock shared by the room and the screens. All three
    were done.

**Numbers:** shared 389, realtime 765, web 1,223 tests (new: 55 shared and 79 room for Dialed In, all seen
failing first (the room's 68 by timing out with no game to play; 8 passed at once, rightly: Random and Coming soon
already worked through the shared list), 2 suggested by the review; updated with the spec: 4 shared tests that list
the activities and a new booth's fields); e2e: 512 passed, 0 failed, 0 flaky; mutations: 28 planted, 28 caught;
reviews: an independent review (0 high, 0 medium; 2 test gaps and 1 shared clock done, 2 notes written into the
spec).

## 42. Dialed In, part 2: the screens and the sound

**When:** PR opened 2026-12-18, merged 2026-12-19 · **Version:** 1.3.0 (released when all three parts are in)

**What:** the mockup's game for real: the settings and the sound check, the 3-2-1, the note behind the blur, the
knob, the reveal with its lines, who won with its moving waves, the partner's voice paused while you listen. Behind
the preview switch (on in the tests and the dev, not in production) until part 3.

**Story beats:**

1. The mockup's components carried over almost line for line (the sound engine, the strings and bars, the knob, every
   screen), its pretend partner replaced by the room; the options the owner never picked left out.
2. The lines moved into the shared rules (`dialedLine`), so the room and both screens agree: the guest's one along
   from the host's, turning each round.
3. Measuring against the mockup: the settings ran 48 px taller (the partner's "wants" lines, which the pretend
   partner never needed); they now sit over the mockup's own gaps, 3 px off. Ready is as wide as the mockup's.
4. The owner heard the notes through their Bluetooth headphones while the browser tests ran: Chrome and Firefox were
   muted, Safari can't be. Every test page now gets a silent stand-in for the browser's sound, checked in each test.
5. The code review (line by line against the mockup): a high one, the sound check's note playing on forever if the
   match started mid-test; the note's end on this browser's clock instead of the room's; a double tap leaving a note
   playing; Next round taller than the mockup's. All fixed, each with a failing test first.
6. The screenshot review (side by side, light and dark, 1280 and 1200 wide): the sound badge covering a real camera's
   "Camera off" chip, and its circle lost on a white tile; fixed. The small coloured numbers on who won are under
   4.5:1 for some colours, as on Colour Match's: left for the owner to decide.
7. Mutation testing found three tests that weren't looking closely enough (Page Up's step, time's up while the round
   stands still, the count-up mid-way); sharpened.
8. The whole browser suite caught what Dialed In alone couldn't: a fifth game in the lobby made it 20 px too tall for a
   1280 × 800 laptop (the mockup's lobby too: nobody had looked at it with five). The rows went from 48 to 44 px.
   And under load the room's one-change-every-250 ms rule ate a quick second settings press in the new test; it now
   waits, like Colour Match's.

9. The owner tried it on the dev: a new line ("adjust the dial to match the tone"), the strings still moving after
   Lock in, no empty pills in the glass bar (they read as rounds left), who won saying what your partner chose and
   when you chose differently (as Suit Yourself's), and a trophy beside First to 3 and 5. CI's iPhone caught the
   new test checking one screen during a 1 s note before the other's: both are checked at once now.

10. The owner, playing it: both guessed "243" and one got the point. The dial kept hundredths of a Hz nobody could
    see, and they decided. Now only the whole Hz shown counts. Seeing the scoring as numbers (Hz, not semitones),
    the owner chose an exponential score (halving every 300 cents off) over the straight line, which squeezed most
    guesses into 75–97; the lines' bands moved with it, both tables written into the spec. The reveal now says how
    far off each guess was ("+10"). Mutation testing caught one test too loose to notice the tie going back to the
    hidden cents (note 200, guesses 201 and 199): sharpened.

11. Then the owner: two 100s, one on the dot and one 1 Hz off, isn't fair either. 100 is now only exactly on the
    note. That needed every Hz to be reachable: an arrow press turned the dial 2–8 Hz, so the arrows now move exactly
    1 Hz. (A table slip on the way: Python rounds 6.25 to 6.2, JavaScript to 6.3; the test caught it.)

**Numbers:** Tests: shared 397, realtime 767, web 1,306. Browser tests: the full suite in 4 browsers, every failure fixed and the touched tests repeated 3× (123/123); CI runs it all again. Mutations: 48 planted, 47 caught, 1 equivalent (the reconnect stop timer: the screen change stops the note anyway). 2 independent fidelity reviews (line by line, screenshots side by side).

## 43. Dialed In, part 3: live

**When:** PR opened 2026-12-19, merged 2026-12-19 · **Version:** 1.3.0 (the release, merged after this)

**What:** Dialed In for everyone: fourth on the home page ("A listening game with all the twists and tunes", the
sound bars, blue; Doodle turns pink and moves to fifth), five tiles laid out 3 then 2; its own page (`/dialed-in`:
"Catch the tone, dial it in, closest ear takes the win", Create / Join, and the mockup's picture A2 on a loop), live
in the lobby (Random can land on it), and its stats.

**Story beats:**

1. Five games no longer fit four across. The mockup had settled it (round 4): at most 4 a row, as even as they can
   be, so 5 is 3 + 2, centred. Carried over with the owner's rule written as a test (1 to 9 tiles).
2. The page's picture was carried over line by line and checked against the mockup's screenshots at the same
   moments (light and dark): the same pixels, except the two scores. The mockup scored with the first, straight-line
   rule; the picture now scores as the game does since the owner's change in part 2 (85.7 became 66.3).
3. Stats: Colour Match counts "no answers" as rounds nobody won, but in Dialed In two bad misses win nobody too, so
   here it's rounds one of you didn't answer. Mutation testing showed the first test of it couldn't tell the two
   apart (its example rounds gave the same count either way); sharpened.
4. The room takes one Random roll from each person every 3 s and a roll plays for 2.5 s: the new browser test that
   rolls until it lands on Dialed In waits out the gap.
5. The preview switch comes off the browser tests: every Dialed In test now plays the live game.
6. The owner, trying it: on the page's picture the knob didn't follow the blue arrow, then jumped to it just before
   time's up. Its 450 ms glide was restarted on every frame, so it never got anywhere until the arrow stopped. The
   mockup had it too (its screenshots, taken frozen, couldn't show it). The knob now turns with the arrow while
   tuning, and in the game while you drag; it still glides for a click, an arrow key, and to the note.

**Numbers:** shared 397, realtime 767, web 1,342 tests (new: 36 web; updated with the spec: 5 shared, 3 room, 6
web, 2 browser); browser tests: the full suite (547 passed, 1 flaky on retry: a photobooth camera-halo test this PR
doesn't touch), the 4 new ones in 4 browsers ×3 (48/48); mutations: 14 planted, 14 caught (one survived at first,
above); 1 independent review (no bugs; 4 tests that claimed more than they checked, sharpened: the two lists
compared both ways, the picture's exact Hz and scores, a whole still reveal, nothing spilling sideways on a phone).
The page and home screenshots compared with the mockup's.

## 44. The lobby: Versus and Co-op, Random in the open tab

**When:** PR opened 2026-12-20 · **Version:** 1.3.1 (a fix release of its own, before Stacked)

**What:** the lobby gets ready for more games. The tabs are always there now, named for what kind of thing each
game is: All · **Versus** (Colour Match, Suit Yourself, Dialed In) · **Co-op** (Photobooth, Doodle coming soon).
Random moves to the right end of the tabs' row and picks only from the tab you're in, and both screens go to that
tab for the roll. On a big screen the list and the panel are as wide as the cameras.

**Story beats:**

1. The mockups came first, in the next game's mockup branch (rounds 9–11): names for the tabs (Versus and Co-op
   beat Head to head, Team up and others), three places for the tabs and Random, and two widths for the cards. The
   owner locked in the tabs on a row of their own with Random at its end, Random staying in its tab, and the cards
   as wide as the cameras.
2. Co-op has only one game you can play today, so Random there always lands on the Photobooth: the owner's call
   ("until Doodle comes out, perhaps it only lands on Photobooth"). The room needed a new rule for that (one
   available in the tab: that one, even if you're both on it), and a refusal for a tab with none.
3. The room now keeps each game's group, and a test checks its list against the website's, so Random can never
   land outside the tab you see.
4. Fitting 1280 × 800: the mockup's page was 12 px too tall. Measured in the real lobby, the same camera size fits
   with room to spare: the mockup's extra was its sixth pill (Stacked) filling the list to its cap. Written down for
   Stacked's lobby part. The old "no taller than the window" check can't say how much room is left (a page is
   never shorter than the window), so the new test measures the room under the cards for every pick.
5. The side-by-side comparison with the mockup (a reviewer who hadn't built it, 80 screenshots) found two things:
   the lobby still had the older, narrower page frame (8 px lower, the cameras smaller on a big screen), and
   mid-roll the tabs' dots jumped to where the roll would land, giving it away. Both fixed to match the mockup.
6. CI caught what the independent review had guessed: on a wide but short laptop (1536 × 864) the mockup's 2 : 3
   split left Linux's fonts no room, and three names were cut short (a Mac's narrower fonts hid it). The split now
   also waits for the cards to be wider than their minimum (spec Changes).
7. Mutation testing found a test that couldn't tell a roll running through the open tab's list from one running
   through all of them (only the tab's pills are on screen, so it looked the same); sharpened to check a pill is
   lit at every moment.

**Numbers:** shared 410, realtime 776, web 1,359 tests (new: 13 shared, 9 room, 17 web; updated with the spec: 2 shared,
5 web, 3 browser); browser tests: 14 new ones in 4 browsers (Chrome, Firefox, Safari, an iPhone-sized Safari skips
the laptop sizes); the full suite twice (the first: 12 failed, 4 of them #20's camera-size test, which the spec
changes, and 8 game tests that passed on the next runs on a busy laptop; the second: 592 passed, 0 failed); the
touched ones ×3 (288/288); mutations: 20 planted, 20 caught (one survived at first, above); 1 independent code
review (no bugs; 3 test gaps closed: a partner in another tab, the column boundary at 1,535/1,536 px, a short wide
screen); 1 side-by-side comparison with the mockup (80 screenshots, 2 defects fixed, the rest written in the spec).
The cameras: `calc(100dvh - 31rem)`; the lobby at 1280 × 800 is 792 px tall (8 px to spare), at 1440 × 900 892 px,
at 1920 × 1080 962 px.

## 45. Stacked, part 1: the rules on the server

**When:** PR opened 2026-12-20 · **Version:** 1.4.0 (a new activity: released when all its parts are in)

**What:** the rules of a fifth game, refereed by the room, with nothing visible yet. Stacked: a pile of cubes shows
for a moment, each of you counts it from memory (the hidden ones too), and the quickest and closest wins over 10
rounds. The room picks each round's pile from a fixed set of 3,000, keeps the counts hidden until both are in,
checks your browser's time, locks you in at 60 s, and scores time + 5 s a cube off.

**Story beats:**

1. Eleven mockup rounds (`exp/cube-count-mockups`): the owner found piles that fooled the eye ("it should be 7, it
   says 6", floating cubes, clumps that look joined, a row that could be 4 or 5), and each became a fairness rule.
2. Why a fixed set: the room's free plan allows about 10 ms of computer time a message, and the mockup's generator
   takes about 7 ms a pile with no upper bound. So the generator ran once, ahead of time (90 s for all 3,000), and a
   test checks every pile against all five rules (about 1.5 s). Picking one in the room costs about 1 µs.
3. The surprise: Hard round 7 (a 4 × 4 block two high, 4 missing) has only 5 fair piles in the whole world. Trying
   all 1,820 ways in all 4 places proved it, so the set repeats them; the owner decides whether to change the round.
4. Who knows your count when the 60 s are up? Only your browser. So it locks you in itself, and the room steps in
   only for a stuck tab (with 0). Sending every − and + would have been a dozen messages a second while held.
5. Seen failing first, one test caught a real gap before any Stacked code existed: a Ready naming Stacked's level
   could start a Dialed In round. Dialed In and Colour Match now ignore Stacked's Readys.
6. The independent review: no high findings. It found that "locked in by the 60 s" was guessed from the time (wrong
   both ways), and that a stopwatch's fraction of a ms would have been refused; both fixed test-first. Its point
   that rules 1–4 are checked by the code that made the piles was borne out by mutation testing: a more lenient rule
   4 and a one-sided rule 3 passed, until tests written from each rule's definition, at its edge, were added.
7. For the owner: a pattern round has the same answer every game (Hard round 9 is always 21).

**Numbers:** shared 500, realtime 848, web 1,342 tests (new: 103 shared (55 rules, 48 piles) and 81 room for
Stacked; seen failing first: 61 shared (40 passed at once, rightly: the table and the schemas were the contract), 71
of 75 room (64 by timing out with no game to play; 4 passed rightly: Coming soon and refused values); 5 added from the
review; updated with the spec: 4 tests that list the activities and a new booth's fields, 1 web test of the two
lists); e2e: 548 passed, 0 failed, 0 flaky; mutations: 20 planted, 19 caught (2 survived at first and were fixed by
sharper tests; 1 left: rule 2 trying only a slide of 1, which no pile up to 3 × 3 × 3 or 4 × 4 × 1 can tell apart,
searched exhaustively); the set: 3,000 piles, 87 KB of code (55 KB of digits, 14 KB compressed), loaded in about
0.6 ms, about 1 µs to pick and read a pile, a whole game's state 3.3 KB; reviews: an independent review (0 high, 2
medium: the rules' test strength (sharpened) and the fixed pattern answers (for the owner), 5 low done or written
down). The contract (types, messages, pile format) was pushed first, as `feat(wip): stacked contract`, so the
screens could start from it; changed since only by adding `round.auto` and allowing a fraction of a ms.

## 46. Stacked, part 2: the screens

**When:** PR opened 2026-12-20 · **Version:** 1.4.0 (a new activity: released when all its parts are in)

**What:** the mockup's game for real, in a room for two: the settings, the 3-2-1, the pile in place or flying, the
counter on F, J and Space, the padlock and the "Locked in" chip on the camera's edge, the reveal's sums counting up,
the round pills in the glass bar, the last round, who won with its ten tiles. Behind the preview switch (in the
lobby only where it's on; never in production) until part 3.

**Story beats:**

1. The mockup's components carried over line by line (the cube drawing, the balls, the window, the counter, the sum
   card, who won's tiles, their `cc-*` CSS), only the looks the owner picked; its pretend partner replaced by the
   room, its names and colours by each person's own.
2. Every moment comes from the room's start time on the room's clock, so both screens show the pile at the same
   moment and a reload lands where the game is. The browser adds only its own moments: "Both locked in!", the
   slides, the last round's 6.5 s.
3. Counting sends nothing: a held + or 60 key presses, then one Lock in. A test says so.
4. The code review: the pile jumped when your partner stepped away mid-look (its animation restarted from a new
   point); a second game skipped its first slide; a reload on who won replayed the last round's 6.5 s; the 60 s
   lock-in was lost if the connection dropped that second; F and J didn't work on other keyboard layouts. All fixed,
   each with a test seen failing first. Fixing the first one found a second: back from a pause, the screen read the
   clock a moment late and flashed the 3-2-1 again.
5. The fidelity review, by a reviewer who hadn't built it: the mockup and the real game side by side (light and dark,
   1280 and 1200 wide, every moment including a real draw: ten rounds of 60 s), and line by line. No unintended
   difference; the Next button looked darker in the screenshots because the test left the mouse over it.
6. A sixth game made the lobby 12 px too tall for a 1280 × 800 laptop. Making it fit is a lobby decision (part 3),
   so Stacked's browser tests now run on their own copy of the website and room with the switch on, and every
   other test sees the lobby as it is today.

**Numbers:** shared 513, realtime 857, web 1,426 tests (new: 66 web for Stacked's screens, seen failing first: 56 of
58 before any screen existed (2 passed rightly: Next never at the last round, and nothing in the lobby with the switch
off); the 8 added from the review each seen failing; updated: the lobby's two-lists check, with the switch on and
off); browser tests: the full suite in 4 browsers (606 passed; 2 failed, both the lobby's Random test reading a local
preview setting, fixed and passing 108/108 with the lobby's tests ×2 in 3 browsers), Stacked's in 4 browsers ×3
(47/48: once on Safari 10 key presses weren't counted, not seen again in 12 more), then, to make CI quicker, one
whole game in Chrome only (one of you at each size) and a round in every browser (Chrome and Firefox ×2 locally:
14/14); mutations: 27 planted, 27 caught
(one earlier survivor, the 60 s lock-in's time, was equivalent and was replaced by one that tests the moment); 2
independent reviews (code: 0 high, 2 medium (the pile after a pause, fixed; the 3-2-1's "3" short after Next, written down) and 4 low, fixed; fidelity: no unintended
difference, 1 screenshot artefact retaken, the tie's two dots for the owner).

## 47. More machines for the browser tests

**When:** PR opened 2026-12-20 · **Version:** none (CI only, nothing on the site changes)

**What:** CI's browser tests split over 8 machines instead of 4, and the camera and sound tests over 4 instead of
3, so a PR's checks finish in about 5 minutes instead of 7–14. $0: the repo is public, so GitHub's machines are
free, up to 20 jobs at once (a run now uses 16: lint 1, look 1, browser 8, camera and sound 4, CodeQL 2).

**Story beats:**

1. Why now: on `main` the slowest part took 7.7 minutes (each of the 4 took 6–8), and Stacked part 2's PR took
   up to 14. Waiting on CI was the slowest step of every PR.
2. The catch: `main`'s required checks name each part ("… 1/4", "… 1/3"). Renamed parts would leave those
   checks waiting forever, so the owner updates the "Protect main" ruleset with this PR.

**Numbers:** this PR's own run took 5.6 min (`main`'s last: 7.8 min). Browser parts 3.2–5.2 min (`main`: 6.1–7.7
min), camera and sound parts 2.6–4.5 min (`main`: 2.7–6.2 min); lint 3.9 min, look 1.2 min. Jobs a run: 16 (was 11),
of GitHub's 20 at once. Tests unchanged, all passed.

## 48. Stacked, part 3: live

**When:** PR opened 2026-12-20 · **Version:** 1.4.0 (the release, after this)

**What:** Stacked for everyone: fifth on the home page ("A counting game that piles on the pressure", the cubes,
pink; Doodle turns blue and moves to sixth), six tiles laid out 3 and 3; its own page (`/stacked`: "Stack it up, count
it down, sharpest eye takes the crown", Create / Join, and the mockup's picture of a round on a loop), live in the
lobby's Versus tab and All (Random can land on it), and its stats (`stacked_done`).

**Story beats:**

1. The lobby's PR had predicted it: with a sixth pill the lobby scrolls 12 px at 1280 × 800. Seen failing first (812
   of 800), then fixed the way #67's notes said: the cameras 0.75 rem shorter (389 × 292 each), the page exactly 800
   tall at every pick. The other way (a lower cap on the list) would have cut the sixth pill, and the mockup shows
   all six whole.
2. The page's picture is the mockup's own code, piles and timings: part 1's generator makes the same five piles from
   the same seeds (checked pile by pile against the mockup's). Its sum card is the mockup's small one, kept in the
   picture's file: part 2's is the game's.
3. A test-only surprise: jumping the fake clock 14 s in one go left the sums' count-up running with stale numbers
   (47.4 s for a 2.4 s total): React only redraws between steps. Stepping a tenth of a second at a time (the
   picture's own tick) fixed the test, not the picture.
4. Stats: `stacked_done` names the level, how many rounds each of you got exactly, each round's two misses and times,
   a draw and the 60 s lock-ins; no counts, piles, names or codes. The review tightened its allow-list (exactly 10
   rounds, no leading zeros); mutation testing then showed a leading-zero test that couldn't fail, sharpened.
5. The reviews: the code review (no high) found the picture ticking on in a hidden tab; the fidelity review diffed
   every screenshot pair against the mockup pixel by pixel and found no unintended difference, only that the still
   reveal (less motion) eased its rows open as it landed. Both fixed test-first.
6. While it was built, the PRs below it moved twice (part 1 onto the merged lobby, part 2 onto part 1, then part 2's
   preview copy of the servers for its own tests); this one was moved with them, and with Stacked live the preview
   copy goes again.
7. The owner's calls on part 2's notes: the tied round's two dots stay; the "3" gets its whole second. The room
   starts the next round 0.72 s after the second Next, once the reveal has slid away, and the first 0.5 s after the
   second Ready. Measured every frame in Chrome, the 3 was on screen 0.67 s after Next and 1.0 s after Ready; now
   about 1.4 s and 1.5 s, a second of each fully in.
8. A full browser run made the owner's Bluetooth headphones go quiet: Playwright's Safari has no fake mic or mute,
   so a camera test opened the Mac's real microphone and the headphones switched to call mode. Stopped at once;
   from now on the laptop runs Chrome and Firefox only, and CI runs Safari, iPhone and the sound lane.

**Numbers:** shared 513, realtime 862, web 1,465 tests. New for going live: 37 web and 3 room (seen failing first: 33
of 36 web (3 passed rightly: 6 tiles were already 3 and 3, and Create from any page remembers its game), all 3 room).
New for the 3's whole second: 4 room (3 seen failing; a lock-in in the gap passed rightly), 2 web (passed rightly: the
screen already followed the room's start) and 1 browser (seen failing: the 3 on screen 0.67 s after Next, then 1.0 s
after Ready). Updated with the spec: 5 shared, 7 room, 14 web, 9 browser. Browser tests in Chrome and Firefox only
(the laptop's rule since the headphones): the full suite 295 passed after the last change (294 and 296 before it),
Stacked's and this PR's ×3 (57 passed, 3 Chrome-only skips), and earlier in 4 browsers ×3 (615/615); Safari, iPhone
and the sound lane on CI. Mutations: 20 planted, 20 caught (one survived at first, sharpened; the lobby's fit and Stacked going live among them). 2 reviews (an
independent code review: 0 high, 3 medium (docs, the colours' test, the count-up for the owner), 6 low; a fidelity
review: no unintended difference, 1 less-motion fix).

## 49. Faster, steadier browser tests

**When:** PR opened 2026-12-21 · **Version:** 1.4.1 (a `fix:`; nothing on the site changes for people)

**What:** CI's browser tests do less repeated work and stop failing at random. Each game's whole games, reloads and
screen sizes run in Chrome only; one short smoke test of each game (start, a round, who won) runs in Chrome, Firefox,
Safari and iPhone. Most game tests run on a test-only fast clock (the room's games 4× faster), with two locks the
real site never meets. The flaky tests were fixed at their causes, and a rename that could be lost on a slow network
now always ends with your latest name.

**Story beats:**

1. The numbers first: the slowest machine took 352–424 s, and 15 tests had failed or needed a retry in 8 runs. The
   four games' files were 46% of the browser time, mostly Safari and iPhone repeating Chrome.
2. Every flaky test had a cause in the test: a 30 s budget for a setup that took 22 s on a busy iPhone, a score read
   while it was still counting up, a contrast check on a banner mid-fade, a "we're in the settings" check the lobby
   also passed. The room test written to catch a lost Ready passed: the test pressed Ready before the room had its
   pick.
3. The fast clock: the room keeps a game clock that runs faster from when it was made, sets its alarms back on
   the real clock, and tells both screens; the tests' own build follows it. It's on only with a test-only setting
   **and** a server reached on this machine; tests try the real address, forged headers, odd values and the guest.
   How fast was measured: 16× broke real moments (Stacked's last reveal gone before it could be read); 8× passed
   everywhere but 10 repeats on CI's iPhone, whose traces showed each tap waiting 1–2 s for the page to draw, so a
   3.75 s turn ran out before a pick landed. A retry loop tried on the way only hid that and came out; 4× it is.
4. CI's Safari kept the surprises coming: a page behind another one isn't drawn, so its score stood still partway
   (7.5 of 10.7); the screens are now compared on the number each counts up to, and Chrome checks it gets there.
   Stacked's last reveal on the fast clock was gone before the fit checks.
5. The review found two Suit Yourself tests a fast turn could quietly time out under (now real speed), a banner
   check that could check nothing (now it fails), a rename retry that gave up on a slow network, and a room's fast
   clock tested for Colour Match only (room tests for Suit Yourself's picks and time-out added).
6. Two more causes CI's iPhone showed on the way: Colour Match's best of 7 changed three settings 0.3 s apart, and
   the room ignores a second change within 250 ms (each now waits for the room); and Stacked set up its counting keys
   after the screen was drawn, so a key pressed the moment counting opened could be lost (now before).

**Numbers:** 5 CI runs in a row on the final code: slowest browser shard 261–294 s (was 352–424 s; the 240 s target
not met), camera and sound 251–274 s, whole run 277–349 s (4 of 5 under 5 min). None of this PR's tests needed a
retry; one existing Safari camera test (video.spec:462) needed one, once. The one-off ×10 job: every game file and
the rename test 10 times in Firefox, Safari and iPhone, all passed. Tests: shared 531, realtime 892, web 1,498 (new:
18 shared clock, 28 room fast-clock and 2 Ready-after-a-pick (50 rooms, 12 orders), 15 web clock, 7 lanes, 6
rename, 2 build checks; browser: 4 smoke tests, P9's settings check, the rename race). Seen failing first: the fast-clock room
tests and config check, the rename tests (the partner saw "L"), the slow-network rename, the 4× tests. Mutations: 32
planted, 31 caught (5 survived at first and their tests were sharpened; the one left is Suit Yourself's Again on the
fast clock, which no fast test plays for real). 2 reviews: a threat review (no gaps) and an independent code review
(0 high, 5 medium, 6 low: all handled).

## 50. Stacked, a new pile every round

**When:** PR opened 2026-12-21 · **Version:** 1.4.2 (a fix)

**What:** the owner's ask: "nothing to be repeatable". Every Stacked pile is now built live by the room, a new one
every round from a new secure seed, with its count as likely as any other in its round's range; pattern rounds pick
how many cubes are missing from a range too. The levels still get harder round by round. The 3,000 piles made ahead
of time are kept only as a rare fallback (under 1 in 1,000 rounds, tested), counted in the stats as `banked`.

**Story beats:**

1. The finding: the old generator stopped denting at its round's smallest count, so random rounds landed there
   40-58% of the time (Easy round 1 was 4 cubes 55% of the time), and every pattern round always had the same
   answer. Now Easy round 1 is 4, 5 and 6 cubes about a third each.
2. The problem: a whole pile could take 719 ms, and the free plan gives a wake-up about 10 ms, with a clock that
   stands still while code runs. The answer: the generator stops after a fixed number of checks (12, 4 or 2 by
   size) and picks up where it stopped on the next alarm, chained "now".
3. The owner's question, "How can we guarantee that the map will be ready?": the fastest possible round is 3.8 s,
   and 7 slices in that time is enough (measured on 1,000 games per level at that pace: none late); in practice the
   9 piles are built in about a second.
4. Starting each try near its count makes a Hard game 23 slices instead of 140. The owner's condition was that it
   stays genuinely random, so the spec's P12 table shows both columns honestly: the count just as even, up to a
   fifth fewer shapes on the small piles.
5. The room remembers the last 30 piles it showed (3 games) and never shows one again; forgotten when the room
   closes. It builds at most 1,000 slices an hour, and nothing while the brake is on.
6. CI: the statistics tests build 30,000 piles and took 10 minutes under coverage; they now run straight after the
   coverage run, without it, in about 30 s.
7. The independent review's high: a reload in a new tab lost the building's records (or rolled them back, so a
   round 1 already shown could come back). Seen failing in 3 tests, fixed: the newest copy now goes with the new
   tab.

**Numbers:** shared 637 (538 + the 99 statistics tests), realtime 918, web 1,498 tests (after rebasing onto #75), all passing. Seen failing
first: 10 shared, 16 of the 21 room tests (5 passed rightly: things the old room already didn't do), 3 web; the
review's fixes another 6 (3 for the reload, the brake's 40 log lines in 40 messages, the bank's memory, a slice
that really throws). Measured with the shipped code (1,000 per round, the laptop): a Hard game's 9 piles take 22.7
slices on average, 37 at most; a slice 2.3 ms at the 99.9th percentile, 2.6 ms at the most; the most checks any pile
took 40 (the give-up is 400). Mutations: 30 planted, 28 caught. Of the survivors, 1 showed a duplicate that did nothing
(removed); one more at first looked the same (the alarm kick) but was hidden by the test runner, so it is back with a
test; and 1 can't make a difference today (rule 5 on a one-high block: none hid a cube in 30,651). An
independent review: 1 high (the reload), 2 medium (two tests missing or too weak), 4 low; all fixed. Browser tests: Stacked's on the laptop in Chrome and Firefox (17 passed: whole games in Chrome, the smoke test in both, #75's lanes), the rest on CI. Still to do before merging: the preview deploy's check of the real alarm CPU time and the time between
chained alarms (P11).

## 51. Doodle, part 1: the shared page

**When:** PR opened 2026-12-22, merged 2026-12-23 · **Version:** none yet (behind the preview switch; 1.5.0 when part 3 ships, the
owner)

**What:** Doodle's first part: once you've both pressed Ready on it, a blank page you both draw on, live, with the
brush and eraser, sizes and colours, undo and redo (your own last 100), zoom and pan, your partner's pointer, and
Save as picture. The drawing goes straight between your browsers over its own data-only connection (no camera
needed), never through the room. Each browser keeps a copy of the page on the device, so a reload gets it back.
Behind the preview switch until part 3 makes Doodle live.

**Story beats:**

1. The owner's answers to the spec: no camera needed ("No need to warn it's fine"), undo 100, drawing while your
   partner is away; then, the same day, a copy on each device (IndexedDB, 8 MB, at most once a second, cleared on
   Leave, when the room ends and after 8 hours).
2. Built as a swarm: the shared rules (messages, the host-numbered list, the limits) first, then four slices at
   once in their own branches (the page engine, the connection and sync with the device copy, the screen from the
   mockup, the room), each tests first, joined up by the lead.
3. One order for both: the host's browser numbers every action and your own sit on top until their number comes
   back, so both pages always end the same; the two saved PNGs are byte-for-byte equal in the browser tests.
4. Cost: drawing sends nothing to the room (the browser tests record every message: only the keep-alive while
   drawing); setting up the connection is about 20 small messages. There's no relay yet, so nothing can bill.
5. The independent review's high: the screen replaced the page picture with one that held your own waiting strokes,
   so a reload could draw them twice. Seven more (a forged "own" Clear got past the checks, a catch-up could wait
   forever, heavy finished strokes weren't limited, waiting actions were lost on a reload, a resent action could be
   numbered twice, two lists grew without limit, a hello could reach a new person in an empty seat): all fixed, each
   seen failing first.
6. The fidelity check against the mockup, light and dark, 1280 × 800, 1200 × 800 and a phone: one bug, the top bar
   12 px low (a sticky bar inside Doodle's padded window), fixed; the rest matched by measurement.
7. The browser tests run on a second copy of the site with only Doodle switched on, as #71 did; the lane check
   holds it to the same lanes as a live game.
8. The owner tried part 1 and couldn't find Recent: it stayed hidden until you'd drawn with a colour that isn't a
   preset. Back to the mockup for two changes, both approved the same day: Recent is now 9 slots shown from the
   start (empty ones faint dashed outlines, filling from the left, newest first), and the eraser has its own size,
   with its own sizes pop-over (tap it again) and a small badge showing how big it rubs. The mockup had a bug worth
   carrying a test for: the brush's label briefly showed the eraser's size; here each tool always shows its own. The
   badge's look is the mockup's for now (the owner is still picking it), built as one small part to swap in. The
   fidelity check caught it too small: the first badge was the mockup's first try, while its screenshots showed its
   newer default, a dot in 3 clear steps; switched to that, and the owner then picked it (Steps) from the mockup's three.
9. Then CI failed the two-person smoke test on desktop WebKit, 3 of 3 on one machine: the drawer's page drew, the
   partner's stayed blank. Not the new code (the same build had passed WebKit, and passed on another machine in the
   same run). A test-only log of the connection, run on CI, showed the mechanism: without camera access WebKit hides
   its own addresses, so its pages only ever met through what Cloudflare's STUN told them (srflx to srflx), which
   depends on the machine's network looping back; Chrome and Firefox met directly. The owner picked the fix: the
   browser tests now use a local STUN stand-in on 127.0.0.1, and their build carries the connection's state, so a
   failure reads "never connected". A real build refuses both settings. The
   screenshot script's brush shot had been tapping the brush twice (closing its pop-over): fixed, and an eraser shot
   added.
10. The room tests' Stacked flake failed CI twice more after the WebKit fix. The cause was the tests' clock, not the
    room. It started at the real time, so the building alarms were due on the real clock and the runtime ran them by
    itself, sometimes after a test had moved the clock past the 60 s. The earlier fix's wait didn't notice, because
    the runtime keeps a past alarm at the real time. The clock now starts a year ahead, so the tests run every alarm
    themselves.
11. Then the photobooth's P20 failed on CI twice. Alex was told Sam's camera was off when Sam had closed the page,
    because a closing page can end its camera before its connection. A real tab can do the same, so the room now
    tells it as a leave when the camera off that stopped the shoot is followed by them going within 2 s.

**Numbers:** shared 744 + the 99 statistics tests, realtime 939, web 1,784, all passing (`pnpm check`). Seen
failing first: every slice's tests (slice c 79 of 83 against empty stubs; the 4 that passed are things a stub
rightly doesn't do), the 4 browser tests (no page before the parts were joined up), the joining-up's 6, the review's
fixes and the top bar. Mutations: 148 planted across the slices, the joining-up, the room and the review's fixes, 146
caught; 1 equivalent (it can't change anything) and 1 in dead code (removed). Browser tests on the laptop in Chrome
and Firefox: 289 passed (Doodle's 5 among them); Safari and iPhone on CI. Recent's 9 slots and the eraser's own
size: web 1,800 (16 more; the 23 new or changed ones seen failing first, and the new browser test failing on the old screen for having
no slots); Doodle's browser tests 18 of 18 in Chrome and Firefox, 3 times each; mutations 29 planted, 29 caught (26
against the unit tests, 3 on the slots' look against the browser test); three fresh fidelity checks (the last, the picked badge at 4 sizes, pixel for pixel). The WebKit fix: web 1,842 (42 more: the build guard,
the address rules, the signal, the stand-in's answers, the deploy files; seen failing first); mutations 18 planted, 18
caught; the browser test failing without the stand-in (ECONNREFUSED), and its per-browser check failing on Firefox,
WebKit and the iPhone lane when applied to the CI run before the stand-in; desktop WebKit confirmed on CI only, two
green runs. The Stacked flake: realtime 940 (1 more, "#80: the tests' own clock", failing every time before the fix with 9
piles unbuilt); the CI failure seen on the laptop before (1 of 12 runs of the file under coverage, 10 repeats each),
none after in 60 repeats of the whole file under coverage and 100 of the three tests under full CPU load. The P20 fix: realtime 949 (9 more, the 2 that show the bug seen failing first); mutations 10 planted, 8
caught, 2 equivalent.

## 52. Doodle, part 2: the pixel tools and pictures

**When:** PR opened 2026-12-23, merged 2026-12-23 · **Version:** none yet (behind the preview switch; 1.5.0 when part 3 ships, the
owner)

**What:** Doodle's paint bucket, colour picker, magic wand and Select (move, resize, turn, Delete), and pictures in by
Add picture, paste or drop, as the mockup. What they make is worked out once on your screen and sent to your
partner as pixels (the filled area, the picture), so both pages stay the same, pixel for pixel. Pictures are
checked and re-saved first (only pixels leave), at most 2 MB, and go only between your two browsers.

**Story beats:**

1. No new product decisions: P15 to P20 were agreed in #80's spec. Writing part 2's spec made them exact: four new
   kinds in the numbered list (fill, cut, pic, move), their bytes straight after their message, an area as counts
   or a 1-bit mask (either squeezed), and a heavy allowance (4 MB at once, then 1 MB a minute).
2. Built as a swarm again: the shared rules and the sync by the lead; the bucket's flood and the engine's painting,
   and the picture checks, each by its own builder, test-first; the screen carried over from the mockup by the lead.
   Seven findings from the review of #80's late changes were folded in first.
3. A small inflate of our own: the browser's can't be stopped part-way, so a squeezed "bomb" could cost a lot to
   read; ours stops at the real size (about 2 MB of work at most).
4. The fidelity check found the wand's tint and the selection's wash still the mockup's blue under your own (pink)
   outline: now all your room colour. The rest matched.
5. The independent review's high: Redo sent a 2 MB picture again without counting it, so four undo/redos by an honest
   partner cut the drawing off. Fixed (Redo is counted, and says "One moment" when it has to). Also: a picture pulled
   far off the page was one the wire refused; a wand click after a move worked on the page as it was before; the
   device copy dropped everything waiting when pictures filled it.
6. The threat review: empty or tiny pieces of bytes were kept and never counted (now every piece must be a whole
   16 KiB); a crafted fill cost the other screen tens of milliseconds and an honest undo on a page of 150 fills took
   1.7 s (now each area is read once and kept small: 0.7 ms); a GIF could claim a tiny size with a huge first frame.
   Nothing in part 2 can bill: there's still no relay.
7. The owner answered the two questions. Yes to a limit on a partner's fills, but gentler than suggested (no
   cut-off): their fills, cuts and moves now go on your page at most 5 a second after a burst of 5, and the rest wait
   in order (with everything after them) and go on as the budget allows. Nothing is dropped or reordered; at most 300
   things and 8 MB wait. A crafted burst of 50 slow-to-read fills now costs at most 10 reads in its first second and
   5 a second after; fills at 4 a second never wait. And a click on something lifted only places it, as built and as
   the mockup said.
8. Then the owner tried it: "like any other editing software". A selection now stays until you clear it (a click
   outside it with Select, a new one, Esc, or the new Ctrl/Cmd+D), and while it's there the brush, eraser, bucket
   and wand work only inside it. A line clipped to a box carries the box (a few bytes); one clipped to a wand
   selection carries its pixels as an area, a pixel action like a fill. No Move tool: with Select a drag inside
   moves it, and once placed it stays selected round the placed pixels. Undo changes the selection only when it
   undoes what made it.
9. The fresh reviews of that: the independent one found Undo kept count by hand, so two moves then two Undos (or a
   pinch in between) left the selection behind; it now asks the sync which action Undo takes, by its id. And a click
   with no drag lifted the selection, so placing it sent a move that went nowhere; now only a real drag lifts. The
   threat review found nothing to fix (a crafted clip is checked like a fill's; nothing can bill) and two tests to
   add. The fidelity check: no new look, but a placed turned box now shows as a wand selection does, now in the spec.
10. The owner's answer to the last question: an empty box is a selection too, to paint inside. A drag inside one moves
    the box itself (nothing to lift, nothing sent), and "Nothing to select there" is now only the wand's.
11. CI's coverage run is about 4 times slower than the laptop, and three fuzz and cost tests in a row hit the 5 s
    default there. All of them were measured at once: the cheap ones made cheaper (asserting the same), the inherently
    heavy ones given a budget with their measured cost in a comment, and the rule written in TESTING. Then a timed
    bound failed the same way (a whole-page flood, 15 ms plain, 1.15 s on CI against 1 s). Wall-clock checks were the
    root problem, so every one this PR added is now a count of work (pixels read, pixels put down, text made, bytes
    inflated, header steps), the same on any machine, each shown to catch a planted second scan or quadratic loop.
12. The owner tried it again: a click off the page (the grey round it) with Select or the wand now clears the
    selection, placing anything lifted first as one action. With the other tools it's as before. CI then hit #59's
    deck test hanging about 1 time in 25 (a shuffled game could end within its 6 picks); it now rigs its cards.

**Numbers:** shared 936 + the 99 statistics tests, realtime 950, web 2,193, all passing (`pnpm check`). Seen failing
first: every builder's tests, the screen's, the browser tests (on a deliberately broken build), each review fix and
the owner's selection changes. Mutations: 259 planted across the shared rules, the sync, the engine, the pictures, the
screen, the review fixes, the owner's fill limit, the clipped strokes, the selection and the work bounds, 250 caught, 9 equivalent
(they can't change a result). Browser tests on the laptop in Chrome and Firefox, 3 times each: Doodle's 30, all passing
but #80's "both saves are the same PNG" in Firefox (it fails on `main` too; Chrome only on CI).

## 53. Doodle, part 3: agreeing, the end, and live

**When:** PR opened 2026-12-23 · **Version:** 1.5.0 (a new activity; release-please's #81 is merged after this)

**What:** Doodle is finished and live for everyone. Clear the page and Paper need both of you (one asks, the other
agrees, Not now or Cancel); Finish needs both too, and opens the last look: the picture of what you drew, Save, Keep
drawing (back to the same page) or Lobby, each needing both, and "How was your date?". Doodle has its card on the home
page ("Draw on the same canvas to your heart's content"), its own page with a looping picture of two people drawing,
and its place in the lobby. The host's browser sends one `doodle_done` stat when the last look opens: counts only,
never the drawing.

**Story beats:**

1. No new product decisions: P21 to P28 were agreed in #80's spec. The part 3 spec made them exact: Clear and Paper
   travel over the drawing's own direct connection (the host's order decides every race, and the guest's browser
   checks it agreed to any clear or paper the host numbers), while Finish, Keep drawing and Lobby go through the room
   as Readys that name their screen, so a late one does nothing. No storage writes and no new alarms.
2. Built as a swarm of three: the requests over the channel, the public surfaces and the switch, and the lead's part
   (the room's Finish and last look, the stats, the screen's wiring). Each test-first, seen failing.
3. The browser test of the end found a real bug at once: after Keep drawing the page came back blank until the next
   change (the page's canvas is a new one). Now drawn straight away. The threat review found a cost one: a flood of
   changes on the last look could pile up 1600 × 1200 picture encodes on a phone; now one at a time.
4. The independent review's two real bugs, both in the requests: after your partner reloaded, about half the time
   their Clear and Paper asks were ignored for the rest of the page (their numbers start again at random; they now
   only need to grow on one connection), and an honest partner could be cut off when asks waited behind their fills
   or a busy connection and then arrived together (asks are now counted as they arrive, and leave at least 1.25 s
   apart). Also: Finish now needs the drawing connected, as the spec said, and a paper picked too soon keeps the
   pop-over open. Not fixed, written down for the after-games review: in every game, a partner's connection going
   quiet at the moment of the second Ready leaves both Ready and waiting.
5. The lanes: Doodle has two smoke tests in every browser (drawing, and the end), the only game with two, because its
   drawing goes directly between browsers without the camera and WebKit's path differs.
6. CI on `main` after #82 failed the room's "the card's date is the host's" tests at 23:58 UTC: their pretend clock
   started at the real time, so a run just before midnight expected two different days. The clock now starts at noon
   on a fixed day (shown failing first by pinning it to 23:59:59.9), and the rule is in TESTING.
7. The fidelity check (a fresh reviewer, the real screens against the mockup's) found two things: your partner's
   pick on the last look was too dark on the dark card, and on a phone the last look sat 12 px low. Both fixed.
8. #80 and #82 were both merged on 2026-12-23.

**Numbers:** shared 982 + the 99 statistics tests, realtime 981, web 2,354, all passing (`pnpm check`). Mutations: 101
planted across the requests, the surfaces, the room's Finish and last look, the stats, the screen's wiring and the
review and fidelity fixes, 99 caught, 2 equivalent (second guards whose first already holds). Browser tests on the laptop in Chrome
and Firefox, 3 times each: Doodle's and the touched specs, all passing.

## 54. No more flaky tests, faster runs

**When:** PR opened 2026-12-24 (#83 merged 2026-12-24) · **Version:** none (a `ci:` change; its app fixes go out
with the next release)

**What:** every flaky browser test fixed at its cause, never by waiting longer or retrying; then the run made faster
on fewer machines. Since #75, 35 of 64 CI runs needed a retry. Now no retries at all (one that failed the run while
fixing, then none); a quarantine with a 7-day expiry, enforced by a unit test and empty at merge; browser shards balanced by
measured time; the look in the unit job; the iPhone at its own size.

**Story beats:**

1. A read-only audit of every CI run since #75 (job times, each shard's report, five full traces) listed the flaky
   tests, and the owner set the rule: the cause, never a looser test. Built in two steps, measured after each.
2. Flaky tests that were really app bugs, each shown failing first:
   - a partner whose connection had gone quiet at the second Ready left both screens waiting (M2, now re-checked when
     they're heard from);
   - the website timed the room's 250 ms gap from when a change was queued, not sent, and a change refused as too
     quick was lost;
   - **a real bug players could hit:** in Colour Match, Dialed In and Stacked, two quick clicks on a setting left your
     partner seeing the first; your local time could be dropped the same way. Found by removing the tests' 300 ms
     waits that hid it;
   - the call started tiny on a busy machine; a saved Doodle differed per browser (Firefox's private PNG chunk);
   - on a phone the connection note ran off the screen.
3. The 1080p mystery: the step-up test missed 1080p 3 times in 30. A passive record of what Chrome said showed its
   upload estimate settles once and stays put while the call sends under its cap. The owner chose the fix: a call
   stuck at 720p raises its cap for 3 s, a few times at most, never on a relay or a phone. The first try (4 Mbit/s)
   didn't help, because Chrome only measures up to a cap above its estimate; at 6 Mbit/s it does.
4. Test-only causes, each written in TESTING: names that matched two buttons, reads mid-transition, a Select before
   the other screen showed both picks, WebKit stopping its address search once connected, a pretend clock that
   became the past one afternoon, flood tests that waited for a fresh minute.
5. Speed: the unit packages side by side (three heavy tests got time budgets), the look in the unit job, 7 browser
   shards by measured time plus 2 for camera and sound, CodeQL's workflow scan only when `.github/` changes,
   Random's landing rolls in Chrome only, picture loops on a fake clock, and fixed waits replaced by waiting for the
   real thing (a wait for "every animation" first waited out Stacked's reveal: it now waits for the screen coming in).
6. The independent review found no weakened test; its gaps (the quiet-seat fix in every photobooth step, "never
   twice", the spec's drift) were closed.
7. Step 3, measured per step before changing anything: every job pays ~70–80 s before its first test (the container,
   setup, the servers), and the tests are bound by the processor, so 3 at a time per machine (6 browser shards, 3
   camera ones) helped the camera lane most. Caching the Next build would save 3–4 s, so it wasn't done. Two more
   flakes on CI: the room's flood tests counted on the machine's clock (now stood still for the burst), and the bars
   on a busy sender, whose own processor shrank her picture: the owner kept the app as it is (a known limitation),
   and the test accepts exactly that, from the sender's own statistics; a planted "never hide" bug is still caught.

**Numbers:** 16 machines → 10 (plus CodeQL); retries 2 → 0; runs needing a retry 35 of 64 → none; a run's median
376 s → 340–409 s so far (P5's 300 s not met: the owner accepted about 5.5–6 min for now; the breakdown is in the
spec).

## 55. Two speeds

**When:** PR opened 2026-12-26 · **Version:** none (a `ci:` change; its app changes are test-only switches)

**What:** most pushes are work in progress, so a draft PR now gets a fast answer (two machines: the static checks,
the heavy tests and the look on one, the unit and integration tests with coverage on the other), and the full
browser tests run once it's marked ready, and on every push after. Merging needs a "Full browser tests" status that
only a gate job sets, and only when the full matrix passed on that commit. A PR into `main` that changes only docs
or the version skips the browser tests. Everything runs again every night.

**Story beats:**

1. GitHub counts a skipped job as passing, so skipping the browser tests on drafts would have let a draft merge
   untested. The answer: one commit status, set by a gate job from every job's result, that the ruleset requires;
   pending on a draft, failing closed on anything unexpected.
2. "Only docs" is an allowlist judged on the PR's whole diff against `main` (so a code push and then a docs push
   still runs everything), and only for a PR into `main`: the independent review spotted that a status belongs to
   the commit, so a docs-only pass against a stacked PR's branch would have carried over after a retarget.
3. The turbo cache in GitHub's free Actions cache: a website-only push replays the server's and the shared
   package's passes. A unit test finds every file a test reads outside its package and checks it's a cache input;
   the review found a shape it missed (a folder kept in a variable, `e2e80` reading every workflow), now covered.
4. The heavy number-crunching tests (the pile statistics, the 3,000-pile sweep, the stroke rate) run without
   coverage, and every test file still runs exactly once. Moving out three more files cost their modules over 5
   points of coverage, so they stayed covered; the minimums didn't move.
5. Less work in the full run: eleven server-decided tests in Chrome only (each checked, and listed with its reason),
   a 2-round Stacked smoke (a test-only switch the room takes only on the fast clock), and the photobooth's shoot on
   the fast clock. One style test (three booths at once) lost a photo twice on CI at the fast pace, even with the
   shoots taking turns, so it went back to real speed: its checks are sizes, not the shoot.
6. Proven on the real ruleset with a throwaway PR (closed unmerged): a draft was pending and blocked; marked ready it
   stayed blocked until the browser tests passed; a real failure blocked it; a new push blocked it again.
7. Mutation testing: 49 planted bugs in the gate's rules, the workflow and the cache inputs, 48 caught (the one left
   is a report step's condition).

**Numbers:** the draft lane (2 machines): 247 s cold, 183 s after a website-only change, 138 s after a docs-only
push (every package replayed from the cache). The full run (10 machines, 6 browser + 2 camera, measured faster
than 5 + 3): three consecutive green runs with no retries, 358 s, 359 s and 336 s (P5's 300 s not met; it was 340–409 s
after #84, on 10 machines too, but every push paid it). Browser test time 2,827 → 2,545 test-seconds; the Stacked
smoke 45 s → 13 s per browser; four style tests about half.

---

## 56. Doodle: no outline left after a magic-wand delete and a fill

**When:** PR opened 2026-12-29 (after 1.5.1) · **PR:** #91 · **Version:** a `fix:` (a 1.5.x patch, the owner picks)

**What:** the owner, playing live, drew something, selected it all with the magic wand, pressed Delete so the page
looked blank, and filled the page with the bucket: the old drawing's outline still showed, as specks of paper
through the fill. Now the wand also takes the faint "dust" next to its area (opacity 1 or 2 of 255), and the bucket
compares colours as you see them (premultiplied), so a blank-looking page fills as a blank page.

**Story beats:**

1. Measured before guessing: three lines drawn in real Chromium and Firefox as the app draws them, each wand-cut, then
   a fill at a corner. Both browsers left about 238 pixels of a line's **full colour at opacity 1 or 2** (e.g.
   `(255, 0, 0, 2)` for red), and the bucket skipped about 132 of them.
2. Two causes, both needed for the owner's bug: the soft-edge step stops at 1 % (alpha 3), so the faintest pixels
   stay after a Delete; and the bucket compared the browser's stored colour, where that dust is 257 away from empty
   (tolerance 48), so it treated the dust as a line and filled round it.
3. The fix keeps #82's numbers: premultiplied is exactly the old compare for opaque colours, and the dust ring is
   the wand's only (for a fill over a line it would make the fill a pixel wider).
4. The browser test first passed on the old code: a medium line in Alex's colour leaves no dust. Red at Thin, the
   measured case, leaves 58 pixels; that's what it draws now.
5. The independent review found a hole: premultiplied alone pushed near-opaque White out of the flood, which used up
   a ring of the soft edge, so a White line could leave an alpha-20 ring. Shown failing, then fixed: alike as stored
   **or** premultiplied, so nothing that joined before is lost.

**Numbers:** web unit 2,437 → 2,456 (+19, `pixels91`); 1 new e2e (Chromium 3 times and Firefox 3 times
on the laptop; Chrome on CI); 11 bugs planted, 11 caught (one survivor, dust at a corner, got its own test first); a
fresh-subagent check of the fix against the spec.
