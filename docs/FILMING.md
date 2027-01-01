# Filming Magnolia: the story so far

This is the script outline for a video about how Magnolia was built, from the first idea to now, one chapter at a
time. Each chapter has a **Goal**, the **Key moments** worth telling, what to **Show on screen**, and **Where it's
recorded** in the repo, so every claim can be shown, not just told.

The public record is all in the repo: [`DEVLOG.md`](DEVLOG.md) (the story of each PR), [`DESIGN.md`](DESIGN.md)
(the decisions and why), [`docs/specs/`](specs/) (each PR's agreement, with its Decisions and Changes logs),
[`docs/progress/`](progress/) (screenshots), the `progress/*` tags (to run the site as it was) and the `exp/*`
branches (the mockup rounds, never merged). The raw mockup code beyond those branches and the chat history are
kept privately, outside the repo.

To run any point in time: `git switch --detach <tag> && pnpm install && pnpm dev`, then `git switch main`.

---

## Chapter 0: The first idea

**Goal:** A photobooth that two people in different places can use together in seconds, for long-distance couples,
growing later into drawing, questions and mini-games.

**Key moments**

- The first idea came from a friend's single-purpose photobooth app, LDRbooth. Taking it apart found what to keep
  (a tiny server that only introduces the browsers) and what to fix: blurry partner photos from compressed video,
  two strips that differ, countdown timing skew, a free server that sleeps for a minute, fragile reconnects.
- System design before any code: video goes **directly between the two browsers** (WebRTC), so it never touches
  our servers; a small realtime server (Cloudflare Workers, one Durable Object per room) only runs the rooms.
- "I almost picked LiveKit, then saw what it costs at scale": direct video for 1:1 calls needs no media server.
- Every free tier checked against the official docs. Cloudflare fails instead of billing; the relay (TURN) is the
  only thing that can bill, so it gets a hard cutoff.
- A risk review and 17 abuse guardrails agreed, all numbers in one file (`packages/shared/src/limits.ts`).
- **The MVP is the photobooth**, deployed and done well; other activities reuse the rooms, video and server.
- Ways of working: small PRs, tests at every level from day one, screenshots and progress tags on every PR.

**Show on screen:** LDRbooth's live site next to the list of weaknesses; the architecture diagram in `DESIGN.md`
§5 ("video never touches our servers"); the cost table in §7; `limits.ts`; the decision log in §11.

**Where it's recorded:** DEVLOG "Phase 0: Design" (0.1 to 0.6); `DESIGN.md` §1 to §5, §7 and §11.

---

## Chapter 1: A skeleton and a home page (#1)

**Goal:** A monorepo with tests and CI from day one, then the first real page.

**Key moments**

- The skeleton: `apps/web` (Next.js), `apps/realtime` (the Cloudflare Worker), `packages/shared`; 21 tests at
  launch. Newest package versions didn't all fit together (Vitest, TypeScript, ESLint 9 then 10).
- First push to GitHub: password login isn't allowed any more, so the `gh` CLI was set up.
- #1, the home page: graph-paper background, handwritten headings (Caveat), pink and blue as the two partners'
  colours, an activity grid with Photobooth live and the rest "Coming soon". Chosen from options (grid style,
  heading font, what pink and blue mean).
- Screenshot review caught "Coming soon" tags overlapping the row above on phones.

**Show on screen:** flip `v0.0.0` (a plain "Magnolia" page) to `v0.1.0`; hover the Photobooth card; narrow the
window for the phone layout; the first green CI run in the Actions tab.

**Where it's recorded:** DEVLOG entries 1 and 2; `docs/specs/01-home-page.md`; tags `v0.0.0`, `v0.1.0`.

---

## Chapter 2: The invisible setup (#2, #3, #4, #5, #7, #9, #10)

**Goal:** Security scanning, versioning, a test setup and a design doc, before the hard parts.

**Key moments**

- #2: CodeQL, Dependabot, `SECURITY.md` with a threat model, a PR checklist. "Are three tools enough for
  security?" No: they're one layer of seven.
- #3, #4, #5: release-please first proposed **1.0.0** (#3, closed). #4 fixed the config, and #5 created `v0.1.0`.
  Decision: stay on 0.x until the MVP, one minor version per finished feature.
- #7, "the alerts nobody saw": 5 open alerts on `main` that every PR check had missed, because PR scans only flag
  new problems. Fixed, and every PR now reports repo-wide alert counts. Lesson: green checks are not the same as
  secure.
- #9: coverage minimums, browser tests in Chrome, Firefox, Safari and iPhone, accessibility scans. The first run
  caught the pink and blue labels below the contrast minimum.
- #10: the design phase written up as `DESIGN.md`, and this project's dev log started: "I'd forget the invisible
  work, so I made the project document itself."

**Show on screen:** the Security tab (closed alerts); the Releases page; closed #3 next to #4; #9's Checks page
with the coverage table; `docs/TESTING.md`.

**Where it's recorded:** DEVLOG entries 3, 4, 6, 7 and 8; `docs/specs/setup-prs.md`; tags `progress/09-test-infra`,
`progress/10-design-devlog`.

---

## Chapter 3: The photobooth lobby (#6)

**Goal:** A `/photobooth` page to create or join a booth, with a room page waiting for your partner.

**Key moments**

- Create and Join as pop-ups (short tasks), the room as a real page.
- A typo-friendly code box: `hhh ggg` becomes `HHH-GGG`, and it explains `0/O/1/I`.
- Layout and shot style became a **group decision inside the room**, so Create stays one tap. The whole booth
  flow was designed here: Layout, Shoot, Pick, Frame, Done.

**Show on screen:** open both pop-ups, type a code, type a `0` for the error, press Back to close.

**Where it's recorded:** DEVLOG entry 5; `docs/specs/06-photobooth-lobby.md`; `docs/progress/06-photobooth-lobby/`;
tag `progress/06-photobooth-lobby`.

---

## Chapter 4: Real rooms on the server, the riskiest part (#11)

**Goal:** The realtime server really creates and runs rooms, with every abuse limit enforced and tested.

**Key moments**

- "Does per-IP even make sense?" Schools and mobile carriers put many people behind one address, so the answer
  became **layered limits** (the "club entrance" analogy).
- "What about an 80,000-student school on one IP?" The fix wasn't a bigger number but **challenge instead of
  block**: a quick human check, not a lockout.
- Mutation testing (breaking the code on purpose) found an untested second line of defence.
- The security review found a race: 120 simultaneous guesses all got answers instead of 50. Fixed, and the test
  was run against the old code to prove it (120 of 120 before, 50 of 120 after).
- "Kicking is pointless if they have the code" led to Refresh room, and "who even is the host?"
- The knock feature (a new device asks to be let in) was built, tested, then **cut**: "if a code leaks, the room
  is cooked anyway". Deleting a whole feature made the design simpler.
- "$5 plan? I thought we weren't paying." We aren't: the free plan fails instead of billing.

**Show on screen:** the server test run (test names read like a spec); the smoke test (an evil site refused, the
4, 3, 2, 1 attempts countdown, then the block); the burst test before and after. No UI change in this one.

**Where it's recorded:** DEVLOG entry 9 (15 story beats); `docs/specs/11-realtime-rooms.md`; tag
`progress/11-realtime-rooms`.

---

## Chapter 5: The website joins real rooms (#12)

**Goal:** Create, Join and the room page talk to the real server, with a screen for every way a booth can end.

**Key moments**

- "The tests hit our own rate limits": every test browser is 127.0.0.1, so a localhost-only switch makes each
  test device its own network, instead of loosening the limits.
- The two-person test found a real server bug on its first run (renaming right after joining was refused).
- Hand-testing found a fairness bug (an old link counted as a wrong guess) and a role swap (both pressed Leave,
  the host came back as the partner).
- Three independent reviews: no security holes, but reliability and cost fixes, including a rejoin pass that had
  reopened the very cost hole just closed.
- Losing Wi-Fi in a real browser: the page took a minute to notice; now "Reconnecting..." at once.

**Show on screen:** two windows (normal and incognito): create in one, join from the other; close a tab and
watch "waiting"; Rejoin; wrong codes for the countdown; `pnpm test:e2e` with several people joining each other.

**Where it's recorded:** DEVLOG entry 10; `docs/specs/12-web-rooms.md`; `docs/progress/12-web-rooms/`; tag
`progress/12-web-rooms`.

---

## Chapter 6: The live video call (#13)

**Goal:** See each other: video directly between the two browsers, consent first, costing us nothing.

**Key moments**

- "Will it cost us?" Cloudflare's real rules checked first; a booth costs at most about 100 requests an hour.
- A privacy gap in the first version: your browser shared your network address before you clicked anything. Now
  **consent first**, with a test that counts the video connections (zero before your click).
- A Chrome-only race when both pressed the button at once: removed by having the host always start.
- A spec audit found 4 bugs mutation testing had missed, including **no sound from the guest** and a limit that
  lived in memory Cloudflare unloads. Tests first from here on.
- Sound-only was built, then removed: "it's a photobooth, not a call app". **Camera first**: the mic is never
  asked for.
- Mirroring, settled by a heart (two halves meeting in the middle), then settled again by the photo strip: like a
  real photobooth, host left, guest right, everyone mirrored, the same picture on both screens.

**Show on screen:** two windows; one turns the camera on, then the other; mute, camera off, leave and come back,
reload; the speaking glow.

**Where it's recorded:** DEVLOG entry 11 (17 story beats); `docs/specs/13-video-call.md`;
`docs/progress/13-video-call/`; tag `progress/13-video-call`.

---

## Chapter 7: The booth screen and choosing the layout (#14)

**Goal:** The photobooth's first step: five layouts, Swap sides, both press Ready.

**Key moments**

- The room is the referee: a click asks the room, and both screens show its answer, so they can't disagree.
- An old Firefox failure turned out to be our own flood limit kicking an honest user; the website now paces its
  own messages to 80% of the room's limit.
- Trying it changed the screen: no scrolling for the main action, videos left and steps right.
- The panel didn't line up with the videos; measured instead of guessed, then CI on Linux was 18 px off.
- The first spec written before the code: every PR starts with one from here.

**Show on screen:** alone with the big code; together with the steps panel; a partner choosing Grid; Swap sides.

**Where it's recorded:** DEVLOG entry 12; `docs/specs/14-booth-layout.md`; `docs/progress/14-booth-layout/`; tag
`progress/14-booth-layout`.

---

## Chapter 8: Booth polish: your name on your tag; Refresh room removed (#15)

**Goal:** Edit your name right where it's shown, and remove Refresh room everywhere.

**Key moments**

- Removing Refresh room reached into the protocol, the server and two "you were moved" screens.
- The accessibility check: voice-control users say what they see, so the tag is "You (Alex), edit your name".
- Invisible characters in names (a zero-width space, a right-to-left override) are now removed, while couples'
  emoji stay whole.
- CodeQL caught a slow regex: 2.2 s on one huge name. Now a plain scan, tested with 200,000 characters.

**Show on screen:** hover and edit the name tag; the 1440 px layout with bigger cards.

**Where it's recorded:** DEVLOG entry 13; `docs/specs/15-booth-polish.md`; `docs/progress/15-booth-polish/`; tag
`progress/15-booth-polish`.

---

## Chapter 9: Reliable browser tests, and specs for the past (#16)

**Goal:** Fix the flaky Safari tests at their cause, and write specs for #1 to #13.

**Key moments**

- The Safari mystery: 33 to 48 tests stuck at once on a busy Mac. The bot-check stand-in moved to a tiny local
  server, and the page gives up after 15 s with a clear message.
- Proof under load: the full suite with every CPU core busy (load average 132).
- Specs written after the fact found about 35 promises no test proved; their new tests found 2 real bugs.
- The last hang was the dev server, so local runs now test the production build too.

**Show on screen:** the specs index; a test named after its promise (`"#11 P22: ..."`); the stuck human check
message.

**Where it's recorded:** DEVLOG entry 14; `docs/specs/16-test-reliability-and-specs.md`, `docs/specs/README.md`;
tag `progress/16-test-reliability-and-specs`.

---

## Chapter 10: The Shoot step (#17)

**Goal:** The heart of the photobooth: Get ready, a synced countdown, and each of you taking your photo at once.

**Key moments**

- The room as referee, with no timers: a shoot is a start time and a count, so a 60 s shoot is a handful of
  messages and never keeps the room awake.
- Designed while trying it: fifteen rounds in the spec's Changes log (timer or not, Halves vs Full, six layouts
  down to four, no retakes because the extras are the retakes).
- Leaving the booth lost your photos; now they're kept in the browser.
- A flaky cause fixed at the cause: the test server was calling Cloudflare over the internet.

**Show on screen:** Get ready for each layout, the countdown, the flash, the first photo.

**Where it's recorded:** DEVLOG entry 15; `docs/specs/17-shoot.md`; `docs/progress/17-shoot/`; tag
`progress/17-shoot`.

---

## Chapter 11: Pick, choosing photos together (#18)

**Goal:** Each photo goes straight to your partner's browser, then you choose them together on one card.

**Key moments**

- Sending and Pick became one PR (the owner's call: sending only matters once you can pick).
- The bad partner again: a small file claiming to be 65535 x 65535 could have frozen the tab, so the JPEG's own
  header is read first.
- A fix that broke something, caught by a test: photos sent twice.
- The screenshots caught a card 0 px wide.
- The card became the main thing, drawn like a real strip at its real proportions.

**Show on screen:** each layout empty and filled; dragging a photo onto the card.

**Where it's recorded:** DEVLOG entry 16; `docs/specs/18-pick.md`; `docs/progress/18-pick/`; tag `progress/18-pick`.

---

## Chapter 12: Style and Download, start to finish (#19)

**Goal:** Choose the frame together, each download your own card, and go again. The photobooth works end to end.

**Key moments**

- Frames kept basic: White, Black, and Gradient (a blend of the two people's colours).
- The date is the host's, so both copies match across time zones.
- Writing the tests caught a promise that couldn't hold (print shapes vs the card on screen): the download is
  exactly the card you see.
- A double-clicked Done could count as Go again; Go again is now its own message.
- Release 0.2.0 (#8), the release PR that had waited for the photobooth, merged after this.

**Show on screen:** the 8 styles, a Done screen, the downloaded JPEGs side by side.

**Where it's recorded:** DEVLOG entry 17; `docs/specs/19-style.md`; `docs/progress/19-style/` (with `download-*.jpg`);
tag `progress/19-style`.

---

## Chapter 13: The lobby: meet, choose, ready up; your own colour (#20)

**Goal:** A room starts in a lobby with the activities as cards, and each person picks their own colour.

**Key moments**

- The spec took the most rounds yet, with sketches for the first time.
- Partner cursors were built, worked in two real browsers, then removed after trying it.
- A privacy promise caught a bug: names would have been written to storage. The saved copy now has no names.
- The independent review found 7 real bugs (a dropped colour click stayed wrong all session, among others).

**Show on screen:** the lobby alone and together; the colour panel; a partner leaving.

**Where it's recorded:** DEVLOG entry 18; `docs/specs/20-lobby.md`; `docs/progress/20-lobby/`; tag
`progress/20-lobby`.

---

## Chapter 14: Housekeeping: faster, steadier CI (#21, #24)

**Goal:** Cut CI from about 12 minutes to about 4 to 5, without deleting tests.

**Key moments**

- A Dependabot update (#21) failed CI, but not because of the update: a slow test on GitHub's machines.
- Where the 12 minutes went: browser tests queuing on one machine. Now four machines side by side.
- One test waited 15 real seconds; now it moves the page's clock forward, and still fails if the wait is wrong.

**Show on screen:** a CI run before and after.

**Where it's recorded:** DEVLOG entry 19. No tag (nothing changes in the app).

---

## Chapter 15: Back to the lobby; rooms at /room/CODE (#25)

**Goal:** After a round, go back to the lobby together; clearer room links and wording.

**Key moments**

- "Both, or either?" Kept "both of you": going back clears the photos, so one press could cost your partner
  their card.
- A privacy gap from #19 closed: a stranger taking your partner's seat mid-round gets none of the round's photos.
- The independent review: a stranger could still _send_ photos onto your card. Fixed with a failing test first.

**Show on screen:** the Done screen's two choices; "Alex wants to go back to the lobby"; back in the lobby.

**Where it's recorded:** DEVLOG entry 20; `docs/specs/25-back-to-room.md`; `docs/progress/25-back-to-room/`; tag
`progress/25-back-to-room`.

---

## Chapter 16: Sharper photos (#27)

**Goal:** A 1080p camera only for the Shoot step, and cards sized so every photo lands dot for dot.

**Key moments**

- "Could it be just for the shoot?" (the owner): the camera works harder only for that minute.
- "Are the cards really exact, or off by half a dot?" A table in the spec shows the math.
- The independent review: a phone held upright gives a half too tall for the partner's browser, so photos would
  never have arrived.
- "How can I tell it's actually better?" A test camera playing 1-dot stripes: detail **32.1 at 720p, 253.7 at
  1080p** (of 255).

**Show on screen:** the downloaded cards from `progress/19-style` next to `progress/27-sharper-photos`.

**Where it's recorded:** DEVLOG entry 21; `docs/specs/27-sharper-photos.md`; `docs/progress/27-sharper-photos/`; tag
`progress/27-sharper-photos`.

---

## Chapter 17: The new look, Fusion (#29, #30)

**Goal:** Every screen redesigned, chosen from nine rounds of mockups, plus dark mode and picking together.

**Key moments**

- #29: "Would shadcn alone make it look polished?" No: it gives building blocks, not a design. Five design skills
  were researched, read at the source and copied in pinned; others skipped (a prebuilt binary run by hooks, a
  remotely served one).
- Nine rounds of mockups (Airmail, Booth, Scrapbook, Playdate, Toybox, Dusk, then Fusion refined five times).
  What stuck: yellow pressable buttons, a high-contrast "selected" look, the handwritten font for the logo only.
  The halo won over the underline once the mockups showed both.
- The spec's sketches are the mockups' screenshots ("true to the sketch").
- Random and the group tabs were built and hidden, so they aren't forgotten.
- Local time, but only an offset ("+540"), with no permission or location.
- The independent review found a frozen lobby (a Random roll that stopped forever).
- The look locked in with screenshot comparisons, made on CI's Linux machine.

**Show on screen:** the mockup rounds; `progress/27-sharper-photos` then `progress/30-ui-revamp`, light and dark.

**Where it's recorded:** DEVLOG entries 22 and 23; `docs/DESIGN-WORKFLOW.md`; `docs/specs/30-ui-revamp.md` and
`docs/specs/30-ui-revamp/`; `docs/progress/30-ui-revamp/`; branch `exp/ui-directions` (rounds 8 and 9 on top); tag
`progress/30-ui-revamp`.

---

## Chapter 18: Polish before 1.0 (#32)

**Goal:** Everything that still felt off after trying #30: wording, even spacing, a steadier shoot, Select while
you differ.

**Key moments**

- Mockups in real code: a throwaway branch and a script screenshotting every screen with two pretend people
  (Noah and Sienna).
- "Picked" read too much like "selected", so "Sienna is looking at Classic".
- Why gaps looked uneven: the "selected" ring and the buttons' raised edge were eating into them.
- Round 4: one rule for how things react (actions sink, choices shrink, "selected" is a gold ring).
- Stopping a shoot could delete the newest photo; the fix led to #34.

**Show on screen:** the spec's screenshots in order (home to leave); the round 4 pictures (`p-*`).

**Where it's recorded:** DEVLOG entry 24; `docs/specs/32-polish.md` and `docs/specs/32-polish/`; branches
`exp/polish-mockups` (rounds 1 to 3) and `exp/polish-round4`; tag `progress/32-polish`.

---

## Chapter 19: Stop freezes both screens at once (#34)

**Goal:** Stop freezes both screens together and still keeps the newest photo; faster CI.

**Key moments**

- Why the stop waited: the room kept only photos at least 1 s old. Now it keeps every photo whose moment has come,
  and a browser a little behind takes its half when the stop arrives.
- A step stalled for 13 minutes on Ubuntu's servers; now the tests run in Playwright's own image, pinned by its
  sha256 (a tag can be moved, a sha256 can't).
- One test ran three photo shoots one after another (53 s); now side by side (21 s).

**Show on screen:** two screens freezing together on Stop; CI's slowest job, 4:37.

**Where it's recorded:** DEVLOG entry 25; `docs/specs/34-instant-stop.md`; tag `progress/34-instant-stop`.

---

## Chapter 20: Polish round 5: halo, countdown, colours, signal bars (#36)

**Goal:** The last round of look fixes, plus signal bars saying when a picture is weak.

**Key moments**

- Mockups first in real code: four halos, sixteen countdowns, three ways to show the tag can be edited.
- Why the dark halo looked wrong: mixing in OKLCH also mixes the hue (green came out teal).
- Why the countdown had lines inside: rounded fonts draw numbers from overlapping strokes; an SVG filter traces
  only the outer shape.
- Signal bars: "when it's bad it shows up, when it's good, green then disappear".
- "Whose connection?" The bars always blamed the partner; now they go on the tile of whoever's connection it is.
- The independent review found a flood risk (a modified browser re-rendering the room thousands of times a second).

**Show on screen:** the spec's screenshots (halo, countdown, colours, signal bars); light and dark.

**Where it's recorded:** DEVLOG entry 26; `docs/specs/36-polish-r5.md` and `docs/specs/36-polish-r5/`; branch
`exp/polish-round5`; tag `progress/36-polish-r5`.

---

## Chapter 21: Call quality that adapts, and the relay that waited (#38)

**Goal:** Direct calls look as good as the connection allows, up to 1080p. The relay (TURN) for strict networks
was designed in full, then postponed.

**Key moments**

- The owner asked why the relay design wasn't tighter. We worked through the math together:
  - bits vs bytes: 8 bits make a byte, so 1.5 Mbit/s is about 0.2 MB a second;
  - an honest relayed call is about **1.44 GB per hour**, both directions together;
  - a pass (the relay's login) abused by a modified browser could push about 100 Mbit/s;
  - the first version of the worst case forgot to multiply by the number of passes, caught while working it
    through (about 2 GB per pass before it's caught, times 50 passes, is 100 GB).
- The design grew: a per-pass speed rule (more than **60 MB a minute** is cancelled), **12 GB per network per
  day**, at most **50 relayed passes at once**, and a monthly stop at **875 GB** (under the free 1,000 GB).
- Then a surprise: Cloudflare requires a card on file for its relay, with **no spending limit and no usage
  email**. The owner postponed the relay; the full design is kept in the spec under "Later: the relay".
- What shipped instead, for direct calls:
  - calls step between **720p (2.5 Mbit/s)** and **1080p (4 Mbit/s)** by the upload speed;
  - a "1080p" or "720p" label for 3 s when your partner's picture changes size: option A (a dark glass pill) of
    three mockups;
  - a clearer "Couldn't connect video" message with a tip (some networks block it; try another network).
- A surprise found by measuring in a real Chrome: the browser never reports much more upload than about **2.2
  times the cap it's sending at** (a 2.5 Mbit/s cap reports about 5.5). So the 5 Mbit/s step-up threshold sits
  just under that ceiling: set it higher and a call would never step up.

**Show on screen:** the three label mockups side by side; a call stepping up to 1080p and the label appearing;
the relay math in the spec; the "Couldn't connect video" message.

**Where it's recorded:** `docs/specs/38-call-quality.md` (Decisions, Changes, "Later: the relay");
`docs/specs/38-call-quality/` (label options A, B, C); branch `exp/quality-label`; DEVLOG entry 27; tag
`progress/38-call-quality`.

---

## Chapter 22: Server limits that hold (#40, hardening part 1 of 3)

**Goal:** Nobody can use up the free plan's daily allowances on their own and take Magnolia down for everyone.
Refusals cost almost nothing, dates in progress are protected, and every refusal is logged so the limits can be
tuned on real traffic.

**Key moments**

- A second verification round: five independent reviewers went over the whole app before the deploy and found
  **3 high issues**. The hardening was split into three PRs: **#40** the server, **#41** what couples hit in the
  website, **#42** the deploy.
- **The 9-second drip:** a "wake-up" only counted a message more than 10 s after the last one, so a message every
  9 s kept a room awake all hour without ever counting. Server time (13,000 GB-s a day) is the tightest
  allowance: **4 such rooms** could use the whole day and take Magnolia down until 00:00 UTC. No bill (the free
  plan just stops), but every date stops too. Now each message counts the time since the room's last one (at most
  10 s), and a room may be awake **20 minutes an hour and 60 a day**.
- The owner's decisions:
  - a **brake at 90%**: near any daily allowance, no new rooms, while dates already going carry on;
  - **2,000 connections** per network a day;
  - IPv6 counted per household, floor (**4×**) and building (**20×**), with a bot check rather than a block;
  - **logs now, PostHog after the deploy**;
  - room awake time 20 minutes an hour and 60 a day, a best guess to tune on real logs.
- Two corrections to the spec before writing any tests:
  - a _missing_ bot check isn't counted: it's the website's normal first try on a busy campus, and counting it
    would pause the whole campus;
  - the brake isn't one shared object: asked on every check, that object would itself stay awake all day and
    burn **~80% of the server time**.
- Found while building: a busy room would have been deleted after 5 empty minutes, so "This room has been very
  busy. Please come back in N minutes." would have pointed at nothing. A busy room now counts as empty only from
  when it opens again.
- The independent review found two holes the tests hadn't: a code check every 12 s kept a booth awake for free,
  and every new counter cost an extra write. Both fixed with a failing test first, along with three smaller ones.
- What's still possible on the free plan, said out loud: someone solving bot checks by hand for about **26
  rooms** (instead of 4) can still use a day's server time. The brake stops new rooms at 90%.

**Show on screen:** the spec's promises (P1 to P11) and Decisions; the drip test (`limits40.test.ts`: a message
every 9 s, closed at 20 minutes); the "This room has been very busy" screen; a log line from a refusal with no IP,
code or name in it; the math in the spec's "Cost and abuse".

**Where it's recorded:** the DEVLOG entry; `docs/specs/40-server-limits.md` (Decisions, Changes, Cost and abuse);
no mockups in this PR (nothing new to look at but one message); the `progress/40-server-limits` tag comes when it
merges.

## Chapter 23: What couples could hit (#42, hardening part 2 of 3)

**Goal:** No date gets stuck or spoiled in the website: a shoot always has both cameras, phones always have their
controls, and a Wi-Fi blip on Done doesn't wipe anyone's photos.

**Key moments**

- The owner reproduced the worst one in two browser windows: Ready, camera off, and the countdown took every photo
  without them, then Pick couldn't be finished. Their fix: camera off takes back your Ready, and the camera can't
  be turned off mid-shoot (only Stop ends it).
- "Lost is lost": no way out of Pick for missing photos, because the extra photos are the retakes.
- Mockups for phones: A (buttons on your tile) won over B (a menu behind your name).
- "Wdym it gets cancelled?": the owner's drag on the card worked by hand, but the real-browser test found the image
  starting its own drag. Small fix, and the test keeps it fixed.
- The spec grew too big, so it was split: the partner-browser protections are the next PR.

**Show on screen:** the two Chrome windows reproducing Ready + camera off; the mockups A and B on a phone; the
countdown with the camera button gone; Back to lobby waiting for a partner who dropped.

**Where it's recorded:** the DEVLOG entry; `docs/specs/42-couple-hardening.md` (Decisions, Changes) and its
screenshots in `docs/specs/42-couple-hardening/`; the mockup branch `exp/couple-hardening-mockups`; the
`progress/42-couple-hardening` tag when it merges.

## Chapter 24: Going live (#44, hardening part 3 of 3)

**Goal:** Magnolia on the internet, free, with nothing anyone does able to bill us or trap the site.

**Key moments**

- Vercel or Cloudflare? The research found Vercel's free plan pauses the whole site for up to a month when an
  allowance runs out. A long back-and-forth: "static" doesn't mean nothing moves; the "box versus kitchen"
  explanation; when Vercel would make sense (pages built per visit, like link previews). The owner chose Cloudflare.
- The website became plain files, served by Cloudflare's own local server in the tests too: 441 browser tests
  passed against it.
- The flood limit tripped every browser test at once (they all come from one address).
- The review: Cloudflare's test bot check names a placeholder site, so `pnpm dev` would have broken; IPv6 could
  rotate around the flood limit.

**Show on screen:** the hosting comparison (spec "Where things live"); `docs/DEPLOY.md`; the headers on a page;
then the deploy itself, done together after this PR merges.

**Where it's recorded:** the DEVLOG entry; `docs/specs/44-deploy.md` (Decisions, Changes); `docs/DEPLOY.md`; the
`progress/44-deploy` tag when it merges.

## Chapter 25: Pre-launch fixes, and the version number (#48)

**Goal:** close what the pre-launch audit found before sharing the link: ways one script could take Magnolia down for
a day, a stranger closing a couple's booth, and a couple stuck on Pick.

**Key moments**

- Live on 1.0.0, then "now what?": the owner laid out the order (security first, then analytics, the new activity
  last); the privacy page moved to the analytics PR, cookieless, after a long talk about consent banners, where the
  rules differ (Europe, Korea, China, India), and why time zones beat IP addresses for guessing.
- CI on `main` went red once: a flood test crossed a clock minute. Fixed here instead of in its own tiny PR.
- Writing the spec turned up a bug the audit missed: the 500-checks-a-day cap restarted every 10 minutes, so it
  never took effect.
- The owner's questions changed the numbers: "how do you know a date is 10 requests? bad internet? 8 hours?" led to
  counting them properly (about 6; the call itself is 0) and to 60 a minute, because the day's allowance is about 70
  a minute. "20 seconds is way too long" replaced Pick's timer with Ready waiting for the video.
- Mockups in the browser, not screenshots: a clickable page with the two questions on it.
- The independent review found two highs: a stranger's WebSocket "hello" still used the couple's time, and an IPv6
  shortcut brought back storage writes. Both fixed with failing tests first; 25 planted bugs, 25 caught.

**Show on screen:** the clickable mockup page (Ready's three states, the version); the home page's corner; Ready
greyed with "Waiting for the video to connect…"; the spec's Changes log (the questions, then the review).

**Where it's recorded:** the DEVLOG entry; `docs/specs/48-prelaunch-fixes.md` (Decisions, Changes) and its
screenshots in `docs/specs/48-prelaunch-fixes/`; the `exp/48-prelaunch-mockups` branch; the `progress/48-prelaunch-fixes`
tag when it merges. The raw mockup code and the chat history are kept privately, outside the repo.

## Chapter 26: Stats, cookieless, and a privacy page (#52)

**Goal:** learn where couples give up, how often the video fails (the one thing that could ever need the paid
relay), how the photobooth is used and whether real couples hit the limits, without keeping anything on anyone's
device and without names, codes or photos.

**Key moments**

- The owner asked which stats are worth it, then where the ideas came from ("are these just standard?"), and what
  was missing. Every stat got a reason; anything that wouldn't change a decision was dropped.
- Consent banners again: cookieless means nothing to consent to, so no banner for anyone. A VPN makes "which country"
  a guess anyway.
- "Can people fake events?" The website's key has to be public, so yes, but it can't cost money; the counts that
  matter come from the server, with a secret key, in a private project.
- The privacy page in the owner's own words, four lines, no GitHub or email ("I don't wanna advertise our GitHub").
  👍 / 👎 only ("most people skip a comment box"), at the very bottom of the Done screen.
- "Why no heatmap?" Our screens are a few buttons; the funnel already says where people stop, and heatmaps would
  need the room's address (with the code). Saved for the home page.
- Building it: the first real-browser run got no events at all. PostHog was dropping them because test browsers look
  like bots. The fix keeps the filter for the real site and turns it off only for the tests' own stand-in.

**Show on screen:** the mockup page in the browser (the privacy link, the feedback on the real Done screen); the
privacy page; a date ending with "How was your date?" then "Thanks! 💛"; the stand-in's list of events with no code
or name in it; the spec's list of 21 events and why each is there.

**Where it's recorded:** the DEVLOG entry; `docs/specs/52-analytics.md` (Decisions, Changes); screenshots in
`docs/progress/52-analytics/`; the `exp/51-analytics-mockups` branch; the `progress/52-analytics` tag when it merges.
The raw mockup code and the chat history are kept privately, outside the repo.

## Chapter 27: Colour Match, part 1: the referee (#55)

**Goal:** a second thing to do together with no camera needed: see a colour for a moment, make it again from memory,
and the closer guess gets the point. Part 1 builds only the rules on the server; nothing on screen changes yet.

**Key moments**

- The owner listed the rules, then 18 mockup rounds settled the look: both people's dots on each choice, a gold ring
  when you agree, Ready that can't be pressed until you agree ("I prefer this"), the same three columns
  throughout, round pills in the glass bar, recap chips in at most two rows, hex codes only on the reveal.
- "Honestly animations is really just a polishing thing": six small ones kept, built last (part 3).
- The score: how different two colours look to people (CIEDE2000), checked against published reference pairs.
- A test written for the photobooth months earlier caught the game making each connection's record too big.
- The independent review found a phone that loses signal without disconnecting would freeze the round; fixed so the
  round waits for it.

**Show on screen:** the mockup page and its controls panel; the spec's screenshots; the test run (CIEDE2000 pairs,
the hidden-guess tests); the PR.

**Where it's recorded:** the DEVLOG entry; `docs/specs/55-colour-match.md` (Decisions, Changes); screenshots in
`docs/specs/55-colour-match/`; the `exp/colour-match-mockups` branch; the `progress/55-colour-match` tag when it
merges. The raw mockup code and the chat history are kept privately, outside the repo.

## Chapter 28: Colour Match, part 2: the screens (#57)

**Goal:** the game on screen, exactly as agreed in the mockups, still hidden from everyone but the owner.

**Key moments**

- "If no one touches it, give both 0 points, but only up to that last round": the owner spotted that "no points"
  alone could make a match go on forever.
- "Is there any way I can test this?" Part 1 had nothing to click; part 2 adds a switch to play it locally, in two
  browser windows.
- "Do we still test the photobooth?" Yes, once a PR, because the games share the room and the lobby.
- Switching it on showed the lobby's next problem: two games bring Random, and Random doesn't fit yet.
- The independent review: a lock-in that never reached the room left the screen stuck on "Locked in".

**Show on screen:** a whole match in two windows (settings, the colour, the bars, the reveal with hex codes, who
won); the screenshots in `docs/progress/57-colour-match-screens/`; the mockup next to the real screen.

**Where it's recorded:** the DEVLOG entry; `docs/specs/55-colour-match.md` (Changes); the screenshots; the
`progress/57-colour-match-screens` tag when it merges. The raw mockup code and the chat history are kept privately,
outside the repo.

## Chapter 29: Colour Match goes live (#58)

**Goal:** switch the game on for everyone, with its own front door.

**Key moments**

- "When I press create room from Colour Match, my dot should be starting on Colour Match."
- The page's picture: from recap chips to a looping round, through eight ideas, the owner shaping it each time ("I
  don't love the idea of text… pictures describe everything").
- "Why are we testing like this? Can we not just make a control panel?" The mockups got one.
- Wordplay by the owner: "A memory game in every shade and form".
- The Bluetooth headphones: found live with the owner listening, Firefox first, then Chrome, then the fix.
- The check that had been quietly reusing old results.

**Show on screen:** the home page with two live games; Colour Match's page with its loop; the control panel and the
mockup rounds; the lobby's Random; the screenshots in `docs/progress/58-colour-match-live/`.

**Where it's recorded:** the DEVLOG entry; `docs/specs/55-colour-match.md` (P9–P17, Changes); the
`exp/colour-match-live-mockups` branch; the `progress/58-colour-match-live` tag when it merges. The raw mockup code
and the chat history are kept privately, outside the repo.

## Chapter 30: Suit Yourself, part 1: the referee (#59)

**Goal:** a third game, a card game of hunches and memory, its rules refereed by the room before any screen exists.

**Key moments**

- The owner's idea: "in order for players to win, they need to pass 4 trials in a row", and the deck isn't
  reshuffled between players, so memory pays.
- Free passes, and working out why 10 cards is the safe reshuffle point.
- Eight mockup rounds of a playable game against a pretend partner: the table, the card backs, whose turn, the
  timer, the wording ("A card game of hunches, hearts, and high hopes", with the Oxford comma).
- The logo search: eight rounds of lilies, then pinned ("this logo decision isn't really holding the MVP back").
- The cost trap found while writing the spec: an empty room auto-playing forever, and the pause that stops it.
- The independent review's two clock bugs.

**Show on screen:** the mockup played in the browser (the fan, the riffle, a free pass, a miss's sweep, the
rebuttal); the control panel and the eight rounds; the logo sheets; the spec's promises next to the room's tests.

**Where it's recorded:** the DEVLOG entry; `docs/specs/59-suit-yourself.md` (Decisions, Changes); the
`exp/card-streak-mockups` branch; the `progress/59-suit-yourself-rules` tag when it merges. The raw mockup code and
the chat history are kept privately, outside the repo.

## Chapter 31: Suit Yourself, part 2: the screens (#61)

**Goal:** the game on screen, exactly the mockup, now played for real between two people.

**Key moments**

- The owner: "ensure this time that we're really following the mockup to a tee… Make subagents to verify that".
- Carrying the mockup's timings over found the free pass took longer on screen than the room allowed.
- Who won not fitting the screen, because of the mockup's room for its own options panel.
- The light round the camera showing through a camera that's off.
- The two fidelity reviews: the code line by line, and 28 moments side by side in both themes and two widths.

**Show on screen:** the mockup and the real game side by side at the same moments (the fan, a deal, a miss and its
sweep, the hand-over banner, a free pass, the reshuffle, who won); two browsers playing a real game.

**Where it's recorded:** the DEVLOG entry; `docs/specs/59-suit-yourself.md` (Changes); the `exp/card-streak-mockups`
branch; the `progress/61-suit-yourself-screens` tag when it merges. The side-by-side screenshots and the chat history
are kept privately, outside the repo.

## Chapter 32: Suit Yourself, part 3: live (#62)

**Goal:** the card game for everyone: on the home page, its own page, the lobby, and a few honest stats.

**Key moments**

- The home page's new card, in Word Chain's place.
- The owner questioning the stats ("is it actually useful or just noise"), and cutting them to the three that would
  change a decision.
- The page's streak picture: real turns, a miss, then all four with the gold ring.

**Show on screen:** the home page to its page to a room that starts on Suit Yourself; the picture on a loop; the
stats question in the chat.

**Where it's recorded:** the DEVLOG entry; `docs/specs/59-suit-yourself.md` (P17–P20, Changes); the
`progress/62-suit-yourself-live` tag when it merges; then the 1.2.0 release.

## Chapter 33: Dialed In, part 1: the rules (#63)

**Goal:** a fourth game, a listening one: hear a note, turn a dial to find it by ear, closest gets the point. Its
rules refereed by the room before any screen exists.

**Key moments**

- The owner's idea, "Perfect Pitch", inspired by dialed.gg's sound game, and sixteen questions before any mockup.
- Sixteen mockup rounds of a playable game with real sound: the tone (a pure note in a soft room), the range, the
  slider becoming a knob, the strings and the blurred sound bars, the call's sound paused while you listen.
- The name: Perfect Pitch, Tuned In, then Dialed In.
- The lines on the reveal ("Are you cheating?", "Different postcode entirely"), the even score bands, and the
  owner's two rules: never the same line as your partner's, nor your own last round's.
- Two 100s aren't a tie if one of you was closer.
- "Did we make sure that random actually allows us to pick the new game?": the test that proves it.

**Show on screen:** the mockup played with sound (the 3-2-1, the blur, the dial, the reveal's lines); the control
panel shrinking round by round as things were locked in; the spec next to the room's tests.

**Where it's recorded:** the DEVLOG entry; `docs/specs/63-dialed-in.md` (Decisions, Changes); the
`exp/perfect-pitch-mockups` branch; the `progress/63-dialed-in-rules` tag when it merges. The raw mockup code and the
chat history are kept privately, outside the repo.

## Chapter 34: Dialed In, part 2: the screens and the sound (#65)

**Goal:** the mockup's game, played for real by two people, looking and sounding exactly like the mockup the owner
signed off ("I don't wanna see deviations from it").

**Key moments**

- The mockup's components carried over almost line for line, driven by the room's state instead of a pretend partner;
  the options never picked left out.
- Measured against the mockup at 1280 × 800: the settings 3 px taller, the reveal the same height, once each
  difference was found (the partner's "wants" pills moved over the mockup's gaps).
- The owner heard the notes through their Bluetooth headphones while the tests ran: Safari can't be muted, so every
  test page now gets a silent stand-in for the browser's sound.
- Two independent reviews, one by screenshots side by side, one line by line: the sound check's note could play on
  forever if the match started mid-test, the note's end was on the wrong clock, the badge covered a "Camera off" chip.
- The partner's voice paused from the 3-2-1 until the reveal, a badge on both cameras.

**Show on screen:** the mockup and the real game side by side (settings, the 3-2-1, the blur, the knob, the reveal,
who won's moving waves); `docs/progress/65-dialed-in-screens/`; a real match on two screens.

**Where it's recorded:** the DEVLOG entry; `docs/specs/63-dialed-in.md` (Changes, "Part 2, as built"); the
`exp/perfect-pitch-mockups` branch; the `progress/65-dialed-in-screens` tag when it merges. The raw mockup code, the
reviewers' screenshots and the chat history are kept privately, outside the repo.

## Chapter 35: Dialed In, part 3: live (#66)

**Goal:** the listening game for everyone: on the home page, its own page with the picture the owner picked, the
lobby (Random included), and its stats.

**Key moments**

- Five games: the home page goes from one row of four to 3 then 2, centred, as the mockup settled.
- The page's picture (A2) side by side with the mockup at the same moments: the same, except the scores, which now
  follow the owner's new scoring from part 2.
- Mutation testing catching a stats test that couldn't tell "no answer" from "nobody won".

**Show on screen:** the home page's five tiles; its page and picture on a loop; a room made there starting on Dialed
In; Random landing on it; `docs/progress/66-dialed-in-live/`.

**Where it's recorded:** the DEVLOG entry; `docs/specs/63-dialed-in.md` (P17–P20, Changes, "Part 3, as built"); the
`exp/perfect-pitch-mockups` branch; the `progress/66-dialed-in-live` tag when it merges; then the 1.3.0 release.

## Chapter 36: The lobby: Versus and Co-op (#67)

**Goal:** make room in the lobby for more games: tabs that say what kind of game each is, a Random that picks
within the tab, and cards as wide as the cameras on big screens.

**Key moments**

- Naming the tabs: rounds of mockups with Head to head, Team up and others; the owner picks **Versus** and **Co-op**.
- Where the tabs and Random go: in the list's box, a row without Random, or a row of their own with Random at the
  end. The owner picks the last.
- Random in Co-op can only land on the Photobooth for now, and that's on purpose.
- A 12 px surprise: the mockup's lobby scrolled at 1280 × 800, the real one didn't. The extra was the next game's
  pill, a note for later.
- The side-by-side check catching the page frame and the dots that gave the roll away.

**Show on screen:** the mockup rounds (tab names, placements, widths); the lobby at 1280, 1440 and 1920 wide;
Random rolling in Versus and landing; Random in Co-op landing on the Photobooth on both screens;
`docs/progress/67-lobby-versus-coop/`.

**Where it's recorded:** the DEVLOG entry; `docs/specs/67-lobby-versus-coop.md` (Decisions, Changes); the
`exp/cube-count-mockups` branch (rounds 9–11); the `progress/67-lobby-versus-coop` tag when it merges. Raw mockup
code and chat history are kept privately, outside the repo.

## Chapter 37: Stacked, part 1: the rules (#68)

**Goal:** a fifth game, a quick-eye one: a pile of cubes shows for a moment, you count it from memory (the hidden
ones too), quickest and closest wins. Its rules refereed by the room before any screen exists.

**Key moments**

- Eleven mockup rounds of a playable game against a pretend partner: the lilac cubes, the dotted floor, the balls,
  piles in place and flying, the counter on F, J and Space.
- The owner catching piles that fooled the eye ("it should be 7, it says 6", floating cubes, clumps that look
  joined, a row that could be 4 or 5), and the five fairness rules that came from them, with a proof page.
- Why the piles are made ahead of time: the room's free plan allows about 10 ms of computer time a message, and a
  fair pile takes about 7 ms to make with no upper bound. So 3,000 piles were made once and every one is checked by
  a test.
- A surprise: one round of Hard (a block two high with 4 missing) has only 5 fair piles in the whole world; trying
  every one of the 1,820 ways proved it.
- Who knows your count when the 60 s are up? Only your browser: so it locks you in itself, and the room only steps in
  for a stuck tab.

**Show on screen:** the mockup played (the 3-2-1, a pile flying, counting, the reveal's sums); the proof page with the
owner's bad piles; the set's file and its test checking all 3,000; the spec next to the room's tests.

**Where it's recorded:** the DEVLOG entry; `docs/specs/68-stacked.md` (Decisions, Changes, "Part 1, as built"); the
`exp/cube-count-mockups` branch; the `progress/68-stacked-rules` tag when it merges. The raw mockup code and the chat
history are kept privately, outside the repo.

## Chapter 37: Stacked, part 2: the screens (#71)

**Goal:** the mockup's game for real, in a real room with two people: nothing redrawn, every look the owner picked.

**Key moments**

- The mockup's components carried over line by line (the cubes, the window, the counter, the padlock, the sum card,
  who won's tiles), its pretend partner replaced by the room.
- Every moment timed from the room's start: both of you see the pile at the same moment, and a reload lands where the
  game is.
- The code review: the pile jumping after your partner stepped away mid-look; a reload on who won replaying the last
  round; the 60 s lock-in lost if the connection dropped that second. Each fixed with a failing test first.
- The fidelity review, by a reviewer who hadn't built it: the mockup and the real game side by side in both modes at
  two widths, and line by line. One thing looked off: a darker Next, the mouse left over it by the test.
- A draw, played for real: 10 rounds of 60 s each, both locked in by the clock.

**Show on screen:** the mockup and the real game side by side; a whole game in two windows; the sum card counting up;
who won for a win, a loss and a draw; the tests stepping through the clock.

**Where it's recorded:** the DEVLOG entry; `docs/specs/68-stacked.md` ("Part 2, as built", Changes);
`docs/progress/71-stacked-screens/`; the `exp/cube-count-mockups` branch; the `progress/71-stacked-screens` tag when it
merges.

## Chapter 38: Stacked, part 3: live (#73)

**Goal:** the counting game for everyone: on the home page, its own page with the mockup's picture of a round, the
lobby's Versus tab (Random included), and its stats.

**Key moments**

- Six games: the home page goes to 3 and 3, the newest pink and Doodle turning blue so the colours still alternate.
- The lobby with a sixth pill was 12 px too tall at 1280 × 800, exactly as the lobby's PR had predicted; the cameras
  lost 12 px so it fits again.
- The page's picture: the mockup's own code and piles, side by side with the mockup at the same moments.
- The review's catches: the picture kept ticking in a hidden tab, and the stats' allow-list took fewer than 10 rounds.

**Show on screen:** the home page's six tiles; the page and its picture on a loop (the 3-2-1, the pile, counting, the
reveal); Random in Versus landing on Stacked; `docs/progress/73-stacked-live/`.

**Where it's recorded:** the DEVLOG entry; `docs/specs/68-stacked.md` (P15–P18, Changes, "Part 3, as built"); the
`exp/cube-count-mockups` branch; the `progress/73-stacked-live` tag when it merges; then the 1.4.0 release.

## Chapter 39: Faster, steadier browser tests (#75)

**Goal:** the checks on every PR quicker and green every time, without more machines: whole games in Chrome only, a
short smoke test of each game in every browser, a test-only fast clock, and the flaky tests fixed at their causes.

**Key moments**

- The numbers first: where the 6–7 minutes went, and the 15 flaky or failed tests in 8 runs, read from the runs'
  own reports and recordings.
- Each flaky test had a test-side cause: a time budget too short for a slow phone, a score read while it was still
  counting up, a contrast check on a banner mid-fade, a "we're in the settings" check that the lobby also passed.
- The fast clock: the room's games 4× faster for the tests, with two locks the real site never meets (a test-only
  setting and a server on the same machine), and tests that try to break them.
- How fast? 16× broke the game itself (the last reveal gone before anyone could read it); 8× passed everywhere but CI's
  iPhone, where each tap waited a second or two for the page to draw and a turn was gone in 3.75 s; so 4×.
- Safari's surprise: a page behind another one isn't drawn, so its score stopped counting halfway.
- The rename race: your partner kept seeing your old name if your first change was slow on the way; the browser now
  sends the latest one again once the room's second has passed.

**Show on screen:** a CI run before and after (the slowest machine's time); a fast-clock game next to a real-speed
one; the lane check failing when a whole-game test is left in Firefox; the rename test with a delayed message.

**Where it's recorded:** the DEVLOG entry; `docs/specs/75-faster-tests.md` (the measurements, promises and Changes);
the `progress/75-faster-tests` tag when it merges.

## Chapter 40: Stacked, a new pile every round (#74)

**Goal:** the owner's ask, "nothing to be repeatable": every round a new pile, built live by the room, its count as
likely as any other, still getting harder round by round.

**Key moments**

- The finding: the old piles landed on their round's smallest count 40-58% of the time (Easy round 1: 4 cubes 55% of
  the time), and two rounds always had the same answer.
- The problem: a whole pile could take 719 ms, and the free plan gives a wake-up about 10 ms, with a clock that stands
  still. The answer: build in slices of counted checks, one an alarm, picking up where it stopped.
- "How can we guarantee that the map will be ready?": 7 slices per fastest-possible round is enough; measured on
  1,000 games per level, then the bank as a rare fallback (under 1 in 1,000, tested).
- The owner's condition: starting near the count must stay genuinely random. The honest table: up to a fifth fewer
  shapes on small piles, the count just as even, and 6× less work.

**Show on screen:** two games side by side, different piles every round; the spec's P12 table (with and without the
shortcut); the statistics tests running; `docs/specs/74-stacked-random.md`.

**Where it's recorded:** the DEVLOG entry; `docs/specs/74-stacked-random.md`; the `progress/74-stacked-random` tag
when it merges.

## Chapter 41: Doodle, part 1: one page for two (#80)

**Goal:** draw together on one page, live, from anywhere, without needing the camera, and both end up with exactly
the same picture.

**Key moments**

- The owner's answers: no camera needed (and no warning), undo 100, drawing while your partner is away, and then the
  same day a copy on each device so a reload keeps the page.
- Built as a swarm: the shared rules first, then the page engine, the connection and sync, the screen and the room
  in parallel, joined up by the lead.
- The independent review's high: the catch-up picture held your own unnumbered strokes, so a reload could draw them
  twice. Seven more findings (a forged "own" Clear, a catch-up that could wait forever, heavy strokes that weren't
  limited), all fixed test-first.
- The fidelity check: one bug, the top bar 12 px low; everything else matched to the pixel.
- Trying part 1, the owner couldn't find Recent (it only appeared after drawing with a colour that isn't a preset).
  Back to the mockup: Recent became 9 slots you can see from the start, and the eraser got its own size, its own
  sizes pop-over and a small badge. A mockup bug became a test: the brush's label must never show the eraser's size.

**Show on screen:** two browsers drawing, each stroke appearing on the other as it's drawn; a reload getting the page
back; the brush's pop-over with Recent's 9 empty slots, then the eraser's own sizes (the `exp/doodle-mockups` branch's
Recent options side by side); the two saved PNGs being byte-for-byte the same; `docs/progress/80-doodle/` next to the mockup.

**Where it's recorded:** the DEVLOG entry; `docs/specs/80-doodle.md`; the `progress/80-doodle` tag when it merges.

## Chapter 42: Doodle, part 2: fills, selections and pictures (#82)

**Goal:** the rest of the drawing tools, as the mockup: fill, pick a colour, select and move, and bring in pictures,
with both pages still ending exactly the same.

**Key moments**

- A fill worked out once, on the screen that made it, then sent as pixels: the other screen only paints it.
- A small inflate of our own, so a squeezed "bomb" is dropped after a couple of megabytes of work.
- A photo with its location in it goes in; what comes out the other side has only its pixels.
- The review's high: Redo resending a big picture uncounted, enough to cut an honest partner off.
- The threat review: tiny pieces of bytes that were kept forever; an undo that took 1.7 s, now under a millisecond.
- The owner's two answers: a gentle limit on a partner's fills (5 a second, nothing dropped), and keeping "a click on
  something lifted only places it".
- After trying it: "like any other editing software". A selection stays, your brush is clipped to it on both
  screens, and there's no Move tool: Select moves with a drag inside. Even an empty box is a selection you can paint
  inside.
- Trying it again: a click on the grey round the page with Select or the wand clears the selection, "like any other
  editing software".

**Show on screen:** two browsers: a house filled in yellow on one, appearing on the other; the wand picking a line,
dragged and turned with the angle chip; a box selected, then a line drawn right across it showing only inside, on
both screens; a picture dropped on the page ("Drop to add the picture"); the phone's
small bar of icons; `docs/progress/82-doodle-pixels/` next to the mockup's screenshots.

**Where it's recorded:** the DEVLOG entry; `docs/specs/82-doodle-pixels.md`; the `progress/82-doodle-pixels` tag when
it merges.

## Chapter 43: Doodle, part 3: agreeing, the end, and live (#83)

**Goal:** finish Doodle and switch it on for everyone: the things that change the page for both of you need both of
you, a last look at what you drew, and Doodle on the home page, its own page and the lobby.

**Key moments**

- "Alex wants to clear the page": one asks, the other agrees, over the drawing's own direct connection; the server
  never sees it, and a modified browser still can't clear your page without your Agree.
- Finish through the room, both of you; the last look: the picture, Save, Keep drawing or Lobby, and "How was your
  date?".
- The browser test of the end finding a blank page after Keep drawing, on its first run.
- The review's two request bugs: a partner who reloaded being ignored half the time, and honest asks bunched up behind
  fills cutting the drawing off.
- A test that failed only just before midnight UTC, and the rule it left: a test's pretend clock starts at a fixed time.
- Doodle's second smoke test, because Safari takes a different path when there's no camera.
- Going live: the home card, `/doodle` and its looping picture, Doodle in the lobby.

**Show on screen:** two browsers: Clear asked on one, the tinted "wants to clear the page" on the other, Agree, both
pages empty; Finish pressed ("Not yet"), then the last look side by side; Keep drawing back to the same page; the home
page's Doodle card to `/doodle` and its loop; `docs/progress/83-doodle-live/` next to the mockup's screenshots.

**Where it's recorded:** the DEVLOG entry; `docs/specs/83-doodle-live.md`; the `progress/83-doodle-live` tag when it
merges.

## Chapter 44: No more flaky tests, faster runs (#84)

**Goal:** a test that passes only on its second try hides real bugs. Fix every flaky test at its cause, never by
waiting longer or retrying, then make a run faster on fewer machines.

**Key moments**

- The audit: 35 of 64 CI runs needed a retry. The list of flaky tests, and the rule: find the cause, never loosen.
- Flaky tests that were really app bugs:
  - a partner whose connection had gone quiet at the second Ready left both screens waiting;
  - two quick clicks on a game's setting left your partner seeing the first;
  - a quick change the room refused was simply lost;
  - on a phone, the connection note ran off the screen.
- The 1080p mystery: Chrome guesses your upload speed once, at the start, and never looks again, so a fast call could
  stay at 720p for good. The test kept a passive record of Chrome's own numbers, the fix asked Chrome to measure
  again, and the first fix wasn't enough (it only measures up to the cap you give it).
- Retries cut to one, and a test that needed it turns the run red. A quarantine with a 7-day expiry that a unit test
  enforces, empty at merge.
- Shards balanced by measured time instead of by count; the iPhone run at the iPhone's own size; the look folded into
  the unit job.

**Show on screen:** the before and after table (machines, minutes, retries); a test failing on purpose against the
old code and passing after; the 30-times repeat job on CI; `e2e/durations.json` and the balancer's "All shards" line;
two browsers on a phone-sized window with the connection note inside its tile.

**Where it's recorded:** the DEVLOG entry; `docs/specs/84-no-flakes-faster-ci.md`; TESTING.md's "No retries, a
quarantine, and shards by time"; the `progress/84-no-flakes-faster-ci` tag when it merges.

## Chapter 45: Two speeds (#85)

**Goal:** most pushes are work in progress. Give them a quick answer (a few minutes on two machines) and keep the
full browser tests for when a PR is ready, without ever letting a PR merge untested.

**Key moments**

- The catch that shapes everything: GitHub counts a skipped job as passing. So the browser tests can't just be
  skipped on drafts; a small gate job sets one status, "Full browser tests", that the ruleset requires, and it says
  pending on a draft.
- What counts as "only docs": an allowlist judged on the whole PR, not the last push, and only for a PR into `main`
  (a status belongs to the commit, so one earned against another branch would carry over).
- The turbo cache: a push that changes only the website replays the server's tests. The test that keeps it honest
  finds every file a test reads from outside its package, and it caught one the first version missed.
- The heavy number-crunching tests run without coverage, on their own, and every test file still runs exactly once.
- Less work in the full run: eleven server-decided tests in Chrome only, a 2-round Stacked smoke, and the
  photobooth's shoot on the fast test clock.
- A throwaway PR to prove it on the real ruleset: draft (pending, blocked), ready (blocked until the browser tests
  pass), a planted failure (blocked), docs only (green).

**Show on screen:** a draft PR's checks with "Full browser tests: pending"; the same PR marked ready, the browser
shards starting; the merge button blocked, then green; a docs-only PR going green in about a minute and a half;
a turbo "cache hit, replaying" line; the mutation-testing tally.

**Where it's recorded:** the DEVLOG entry; `docs/specs/85-two-speed-ci.md`; TESTING.md's "Two speeds, a cache, and
the heavy tests on their own"; the `progress/85-two-speed-ci` tag when it merges.

## Chapter 46: Doodle: no outline after a wand delete and a fill (#91)

**Goal:** the owner, playing live, cleared a drawing with the magic wand and filled the "blank" page: the old outline
still showed. A blank-looking page must fill as a blank page.

**Key moments**

- Measuring before guessing: lines drawn in real Chrome and Firefox, read back pixel by pixel. What the wand leaves is
  invisible dust: a line's full colour at 1 or 2 out of 255 opacity.
- Why the bucket saw it: it compared colours as stored, where faint red is still "red", so it filled round the dust and
  left paper-white specks in the shape of the old line.
- The fix, in two small parts: compare colours as you see them, and let the wand sweep up the dust next to it.
- The browser test that passed on the old code (a darker, medium line leaves no dust), redone with Red at Thin.

**Show on screen:** the before and after crops (`docs/progress/91-doodle-wand-outline/`, six times zoomed: 58 specks,
then none); the failing tests, then passing; the mutation run's 8 of 8.

**Where it's recorded:** the DEVLOG entry; `docs/specs/91-doodle-wand-outline.md`; TESTING.md's "Real browser pixels,
measured before the fix"; the `progress/91-doodle-wand-outline` tag when it merges.
