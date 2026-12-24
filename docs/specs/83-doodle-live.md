# 83: Doodle: agreeing, the end, and live (part 3 of 3)

**Status:** Agreed (P21–P28 in [#80's spec](80-doodle.md), the owner, 2026-12-22); built, in review · **PR:** #83 · **Title:**
`feat: Doodle: agreeing, the end, and live` · **Version:** 1.5.0 when this ships (release-please's #81 is merged
after this) · **Tag:** `progress/83-doodle-live`

## Goal

Part 3 of Doodle, and Doodle goes live: the things that change the page for both of you need both of you (Clear,
Paper, Finish, and the last look's Keep drawing and Lobby), the last look with Save and "How was your date?", and
Doodle on the home page, its own page with its loop, the lobby and the stats, switched on for everyone.

The promises are **P21–P28 of [80-doodle.md](80-doodle.md)**, agreed by the owner with the rest of Doodle; they
aren't repeated here. This file adds what building them needs: how a request travels and is checked, the room's
part, the stats, what going live changes, the cost per session, and the test plan in detail. Anything visible is the
mockup's (`exp/doodle-mockups`, `0beead6`; "Matching the mockup" in 80-doodle.md), its copy verbatim.

## Sketches

The same screen as parts 1 and 2; Paper, Clear and Finish switch on. Requests sit at the top of the page:

```
 ┌────────────┐  ┌──────────────────────────────────────────────┐
 │    You     │  │   ┌──────────────────────────────────────┐   │
 ├────────────┤  │   │ Your partner wants to clear the page │   │ ← tinted in their colour,
 │  Partner   │  │   │        [ Not now ] [ Agree ]         │   │   ringed 2 px in it
 ├────────────┤  │   └──────────────────────────────────────┘   │
 │ B E S ↶ ↷  │  │  [Waiting for your partner to agree to       │ ← yours: one line, Cancel
 │ G I W P Z  │  │   finish  Cancel]                            │
 │ C A V [Not │  │                                              │
 │       yet] │  │                [Cleared for both of you]     │ ← toasts at the bottom
 └────────────┘  └──────────────────────────────────────────────┘
                  ↑ a pressed Finish: lilac, "Not yet"
```

The last look (computer; a phone stacks the picture, Save, then Keep drawing and Lobby side by side):

```
 ┌────────────┐  ┌──────────────────────────────┐  Your Doodle
 │    You     │  │                              │  [ Save        ]
 ├────────────┤  │   What you drew together     │  [ Keep drawing] ← yellow; pressed: lilac "Not yet"
 │  Partner   │  │   (the page, 4:3)            │  [ Lobby       ] ← lilac
 │            │  │                              │  Waiting for your partner…
 └────────────┘  └──────────────────────────────┘  How was your date?  ☆☆☆☆☆
```

## How it's built (the promises made exact)

### Clear and Paper: requests over the direct channel (P21–P23, D1)

- **Four new messages** on Doodle's channel, each naming the page (P1):
  - `ask`: "I'd like to {clear the page | change the paper to …}", with the asker's own request id (a number that only
    grows, starting at a random one as the actions' ids do);
  - `agree` and `no` (Not now): an answer to the partner's request, by its id;
  - `cancel`: the asker takes their own request back (Cancel, or picking the paper you already have).
- **One request of each kind at a time** (Clear, Paper), each way. A newer `ask` of the same kind replaces the waiting
  one, yours or theirs (P21: "the pop-up just comes again with the new words, no note"). Clear and Paper are
  independent (both can wait at once; the mockup shows both lines).
- **Both ask for the same thing** (both Clear, or the same paper): it's agreed. Pressing Clear (or the same paper)
  while your partner's same request waits is your Agree.
- **The host's browser referees** and puts it in the numbered list at the moment it's agreed (the host's order
  decides every race): it numbers a `clear` or `paper` action that **names the request it settles** (who asked, and
  its id), and sends it like any numbered action.
  - The host numbers it only when it has seen, itself, the request and an Agree: its own request and the guest's
    `agree`, the guest's request and its own Agree, or both asking the same.
  - **The guest's browser checks it agreed**: a numbered clear or paper from the host counts only if it settles a
    request this browser saw and agreed to (pressed Agree, or asked the same), or this browser's own request with
    exactly those words (the host's numbering is its Agree). Anything else is refused and counted toward P12's
    cut-off, so a modified host can't clear your page or change your paper.
  - **A request is settled once**: after its clear or paper is numbered, or it's taken back, replaced, declined or
    dropped, nothing can settle it again.
  - **Races, by the host's order:** your Cancel and your partner's Agree at the same instant: whichever the host saw
    first wins (an Agree after a Cancel counts for nothing; a Cancel after it was numbered is too late: the page
    clears on both). A newer paper request crossing an Agree for the older one: the same.
- **Only the guest's own records count** for "mine" (as #80's actions): a request id is the guest's only if the
  guest's browser made it.
- **The limits** (P12): at most **1 `ask` a second** per person (a second one within the second does nothing on your
  screen; arriving, it's ignored); a partner past twice that (3 in a second) is cut off as #80's other limits. An
  `agree`, `no` or `cancel` for no request that's waiting is ignored and counted as malformed (P7).
- **When it waits for nothing:** your partner leaves, the channel drops, or the page changes: every Clear and Paper
  request is dropped on both screens (each browser drops its own copy), with no message. Clear and Paper are disabled
  while your partner isn't connected, titled "Your partner needs to be here" (D11).
- **Clear agreed** (P22): the page is empty on both screens at that point in the list, "Cleared for both of you";
  what you were placing (a selection or a picture) is dropped, nothing sent; both undo lists start again (#80's
  ledger already does this for a `clear`). A stroke you're drawing carries on: it's numbered after the clear, so it
  lands on the empty page.
- **Paper agreed** (P23): the paper changes on both screens at that point, "Changed the paper to {paper} for both of
  you"; Ink flips to White on Night (and White back to Ink on White) for each person's own brush; nothing drawn is
  lost (the eraser shows the new paper). The pop-over's "Change the paper" reads "Asked" while your request waits.

### Finish, Keep drawing and Lobby: through the room (P21, P24, D1)

- The room's Doodle state gets its second screen: `screen` is `draw` or `done` (the last look). The page number is
  kept across both.
- **Finish** is a Ready on Doodle's screen (`set-ready` with `doodle: "finish"`): pressed, yours is Ready; both of
  you Ready and both here: the last look (`screen: "done"`), the Readys cleared. **Not now and Cancel** both send
  `ready: false` for it, and that clears both Readys (P21: "Not now drops the request on both screens").
- **Keep drawing and Lobby** on the last look (`doodle: "keep"` or `"lobby"`) work as the other games' Again and Lobby
  (#25, #59): both of you the same: done; different: both cleared, "You both need to pick the same one"; Not now
  clears your partner's. Keep drawing: back to `draw`, the same page number (the drawing and both undo lists kept:
  the channel and the sync stay open through the last look). Lobby: the room's lobby, Doodle picked for both, the
  page gone (its device copy cleared, P10). Alone (your partner left, or dropped at least 30 s ago): Lobby works on
  your own (#42 P13's rule).
- A Ready for Doodle is only for the screen it names (a late Finish on the last look, or a late Keep drawing on the
  page, does nothing). The rest of the room's rules hold (the seat's hourly budget, a leave clearing a Ready).
- **The last look** (P24) shows the page as it is, live: anything still arriving when you both finished lands on it,
  so both end the same. A stroke you were drawing is finished and sent as the last look opens. Nothing can be drawn;
  the pop-overs close. Save works as P13 (and sends `keepsake_saved`).

### The stats (P28)

- `activity_started` when Doodle starts, `activity_finished` when the last look opens, `activity_left` with `step`
  `draw` when you leave from the page (Leave, or the room ending, as for the other games), all with `activity`
  `draw`. Leaving from the last look sends no `activity_left` (like the other games' end screens, it isn't mid-activity;
  P28's `done` is already in the allow-list for the photobooth). The page `doodle`. Save on the last look: `keepsake_saved` with `format` `picture`.
- **`doodle_done`**, once per last look, from the host's browser only:
  - `minutes`: whole minutes since Doodle started on this browser (0–480; left out if it started before a reload);
  - `actions`: "host-guest", each the number of finished drawing actions (strokes, fills, cuts, pictures, moves; not
    undos, clears or paper) numbered on this page since the host's browser opened it, each 0–9999;
  - `pictures`: "host-guest", the pictures placed (`pic`), each 0–9999;
  - `paper`: the paper at the end, one of `white`, `white-grid`, `white-lined`, `night`, `night-grid`, `night-lined`;
  - `clears`: how many times the page was cleared (0–100).
  - Nothing else: no colours, points, pictures, names or codes. The allow-list (#52) holds exactly these keys and
    values; anything else is dropped before it's sent.

### Going live (P1, P25–P28)

- Doodle leaves the preview switch: it's available everywhere (the website's list and the room's), picked and rolled
  like any Co-op activity. `PREVIEW_ACTIVITIES` stays as the mechanism for future games, empty.
- The home card (P25), `/doodle` (P26, D13; the card's link), its loop (P27, the mockup's `Picture.tsx` carried
  over), the lobby's line (P28).
- The browser tests' second copy of the site (ports 3102 and 8791, #80) goes: Doodle's tests run on the normal
  copy (as #73 did for Stacked). Its test-only settings (the connection signal and the local STUN stand-in,
  `NEXT_PUBLIC_E2E_SIGNALS`, `NEXT_PUBLIC_E2E_STUN_URL`) move onto the normal test build, so WebKit still connects
  through the local stand-in; a real build still refuses both.

## Not in scope

As 80-doodle.md. Also: a real two-iPhone check over Wi-Fi on a preview deploy (the owner's step), the relay (#38).

## Decisions

All the product decisions are #80's (D1, D11, D12, D13, D14 and the rounds' picks). Made while writing this, closest
to the mockup and the spec (each also in Changes; none changes what you see):

| Question                                        | Answer                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Pressing Clear while your partner's Clear waits | Your Agree ("both ask for the same thing: it's agreed")                                          |
| What does "1 request a second" count?           | Asks only: a Cancel, Not now or Agree must never be held back                                    |
| `doodle_done`'s counts after the host reloads   | Counted from the reload (the device copy isn't changed for stats); `minutes` left out            |
| Finish's Cancel and Not now through the room    | Both are `ready: false` for Finish, which clears both Readys                                     |
| `activity_left` from the last look              | None: as the other games' end screens (it's finished, not left)                                  |
| A clash on the last look (one Keep, one Lobby)  | As the other games: both cleared, "You both need to pick the same one" (the mockup kept both on) |

## Cost and abuse (the 5 questions)

- **Cost, the room (Cloudflare Workers and Durable Objects, free plan: 100,000 requests a day in each pool,
  13,000 GB-s of server time a day, 100,000 storage writes a day).** Clear and Paper never touch the room (the
  channel). A session, per couple:

  | What (a session)                         | Room messages | Requests (20 messages = 1) | Storage writes | Alarms | Awake time                |
  | ---------------------------------------- | ------------- | -------------------------- | -------------- | ------ | ------------------------- |
  | Ready ×2 into Doodle                     | 2             | 0.1                        | 0              | 0      | 1 wake-up, ≤ 10 s         |
  | Doodle's connection setup (#80)          | 20–60         | 1–3                        | 0              | 0      | 1 wake-up, ≤ 10 s         |
  | Drawing, Clear and Paper (any amount)    | 0             | 0                          | 0              | 0      | 0 (the room sleeps)       |
  | Finish ×2                                | 2             | 0.1                        | 0              | 0      | 1 wake-up, ≤ 10 s         |
  | Keep drawing ×2 (each time)              | 2             | 0.1                        | 0              | 0      | 1 wake-up, ≤ 10 s         |
  | Lobby ×2 (or Lobby alone after 30 s)     | 2 (1)         | 0.1                        | 0              | 0 (1)  | 1 wake-up, ≤ 10 s         |
  | **A typical session** (one Keep drawing) | **~30–70**    | **~2–4 of 100,000**        | **0 (1)**      | **0**  | **5 wake-ups, ~6.4 GB-s** |

  Server time is the tightest: a wake-up is at most 10 s × 128 MB = 1.28 GB-s, so a typical Doodle session is about
  **6.4 GB-s of the 13,000 a day (0.05 %)**, about 2,000 sessions a day; the requests are about 25,000 sessions a
  day. No storage writes (the room's Doodle state lives in the connection records), and no alarms except the
  existing 30 s "Lobby alone" one (#42 P13). Doodle is still the cheapest activity on our server.

- **Worst case, a modified browser:** Finish, Cancel, Not now, Keep drawing and Lobby are room messages, held by the
  seat's 1,000 an hour (#40) and the awake brake (20 minutes an hour, 60 a day per room, #40): at worst 60 minutes,
  450 GB-s, a day per room, the same bound as every other activity. Requests over the channel cost the room nothing.
- **Cost, the relay (TURN):** still none (#38 not built). A request is about 80 bytes; at 1 a second, 0.3 MB an
  hour: nothing next to #80's table.
- **Finding things:** going live opens Doodle to anyone with a room, nothing more: the drawing still only travels
  between the two seated browsers that are both in Doodle (P11), and the stats carry only the counts above. Doodle's
  page (`/doodle`) is a page like `/stacked`; a room made there starts on Doodle, and needs the same code to join.
- **Bothering the partner:** requests at most 1 a second each way (3 cuts the drawing off); a newer paper request
  replaces the old one (no stacking pop-ups); a Finish toggled on and off flickers your partner's line at most as fast
  as the room's budget allows (each press is a message); nothing changes for both without your own Agree, and your
  browser checks that itself.
- **Growth:** at 10× or 100× the couples, the room's part grows only by the few messages above per session. The
  website's code for Doodle loads only on its step and its page.
- **Many at once:** both pressing Clear (agreed, numbered once); Agree and Cancel at once, Agree and a newer paper
  request at once (the host's order decides; settled once); both pressing Finish (the room, one at a time); one
  Keep drawing and one Lobby at once (both cleared, the clash line); Finish agreed while a stroke is still being drawn
  (it's sent, and lands on both last looks); two tabs (as #80: the room keeps one connection a seat).

**Attack table** (part 3's rows, each tested before the code):

| Risk                                                                 | What stops it                                                                                                                                                                                          | Tested by                        |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| A modified host settling a clear or paper change you never agreed to | The guest's own check: only a request it saw and agreed to, or its own, settled once (a determined modified host can still paint over the page, or send a whole page after a reconnect: P10 trusts it) | shared unit (requests, ledger)   |
| A modified guest numbering a clear or paper                          | Only the host numbers; a guest's clear or paper is refused (#80)                                                                                                                                       | shared unit (existing + new)     |
| An Agree replayed for an old, replaced or taken-back request         | Settled once; only the waiting request of its kind can be agreed                                                                                                                                       | shared unit                      |
| Request spam (pop-up flicker)                                        | 1 ask a second, sender and receiver; past 2× cut off; a newer paper request replaces                                                                                                                   | shared + web unit                |
| Answers for requests that don't exist                                | Ignored and counted toward the cut-off                                                                                                                                                                 | shared unit                      |
| Finish spam through the room                                         | The seat's budget and the awake brake (#40)                                                                                                                                                            | realtime (existing budget tests) |
| A late Finish on the last look, a late Keep drawing on the page      | A Ready names its screen                                                                                                                                                                               | realtime                         |
| The stats carrying the drawing (colours, pictures, names, codes)     | The allow-list's exact keys and values                                                                                                                                                                 | web unit                         |
| Going live: Doodle picked or rolled without the switch               | Available in both lists                                                                                                                                                                                | realtime, shared, web unit       |

## Test plan

Lanes as #80 and #75: shared and web unit (vitest), realtime (vitest in the Workers runtime), e2e (Playwright):
Doodle's long tests `@game` (Chrome), its `@smoke` tests in every browser, never `@media` (no camera needed). Browser
tests stay silent (`silentAudio.ts` on every context). No wall-clock time is ever asserted: tests count work
(messages, wake-ups, events) and use the fake clocks; every fuzz and cost test states its budget.

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P21     | shared `doodleRequests83` (the request rules as a pure model, host and guest: ask, agree, both ask, Not now, Cancel, a newer paper replaces, the same paper takes yours back, settled once, an Agree for a replaced or taken-back one, every race in both orders, 1 ask a second and 3 cut off, answers for nothing counted, dropped on a channel drop), fuzzed with a stated budget; shared `doodleLedger83` (a numbered clear or paper only with the guest's check); web `sync83` (the messages over a pretend channel, both browsers' pages identical after every race); web `Doodle83` (every pop-up's words, the tint, its contrast in every room colour light and dark (P21's table), Agree on the right, Finish's lilac "Not yet", "Your partner needs to be here") |
| P22     | shared and web (empty on both, the toast, the placing dropped, both undo lists restart, a stroke in progress lands after it); e2e `@game` (Clear asked, agreed, empty on both screens)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| P23     | web (the pop-over's draft and "Asked", the six names, the toast, the ink flip both ways); e2e `@game` (Paper asked, agreed, the same paper on both saved pictures)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| P24     | realtime `doodle83` (Finish both, Cancel and Not now clear both, Keep drawing back to the same page, Lobby, the clash, alone after 30 s and not before, a late Ready for the other screen ignored, a reload onto the last look, no storage writes and no alarms counted); web `LastLook83` (both layouts, the words, the status in the partner's ink, Save); e2e `@smoke` (Finish to the last look to Lobby, every browser), `@game` (Keep drawing keeps the page)                                                                                                                                                                                                                                                                                                         |
| P25–P27 | web (the card sixth, blue, the Brush, live, 3 and 3; `/doodle`'s words, Create and Join, Rejoin; the loop's numbers: 40 ms tick, 20,960 ms, done at 16,287 ms, the ripple's 900 ms, last frame equals first, still with less motion, stops off screen and hidden, silent); e2e (card to page to a room on Doodle; a phone)                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| P28     | web (Doodle in All and Co-op with its line, the lists agree, Random lands on it with its number fixed; the events; `doodle_done` once per last look from the host only, its exact keys and values, the allow-list drops anything else); realtime (picked and rolled with no switch); e2e `@game` (the events seen by the stats stand-in, no drawing in them)                                                                                                                                                                                                                                                                                                                                                                                                               |

Mutation testing: one planted bug per promise and per request rule (scripted). The fidelity check: a fresh reviewer
compares the real screens with the mockup's (each request, yours and theirs, in two partner colours; Finish pressed;
the last look, both picks and the clash; the home card; `/doodle` and its loop's frames; the lobby), light and dark,
1280 × 800, 1200 × 800 and a phone.

## Changes

- 2026-12-23: written for part 3; P21–P28 were already agreed in #80's spec (the owner: approved, carry straight on).
- 2026-12-23 (Clear and Paper, as built): the choices made while building, closest to the spec and the mockup:
  - **The messages:** `ask` carries `what` (`{k: "clear"}` or `{k: "paper", paper}`); `agree`, `no` and `cancel` carry
    only the request's id (one counter for both kinds, starting at a random number). A numbered `clear` or `paper`
    carries `req` (`by`, `id`): the request it settles. The host never sends `agree`: its numbering is its Agree.
  - **Your own taken-back request and the host's order:** the guest's own request stays settleable (once, with exactly
    its words) after you Cancel it or ask a newer one, until the host's order has passed it (a settlement of that kind,
    or the host's Not now): that's what makes "a Cancel after it was numbered is too late" end the same on both. Your
    partner's requests die on your side the moment their Cancel or newer ask arrives (ordered channel). At most the last
    8 of each are remembered.
  - **Both ask different papers at the same instant:** each screen shows the other's request ("Alex wants to…") and
    neither its own; the host's order then decides: the host's Agree settles the guest's (it's the one the host saw
    last), a guest's Agree for the host's one is for nothing. The pages never differ; only the pop-ups can, until one of
    you answers.
  - **"For no request that's waiting":** read literally: an answer for a request no longer shown (an honest race) is
    counted too; it's one count against the cut-off's 40 a second, so harmless.
  - **A catch-up after a clear or paper change:** a reconnect whose missed actions hold an agreed clear or paper change
    sends one whole page instead of the actions (a browser can't check a request it missed, and a whole page is already
    trusted, P10); a tail without one still goes as the actions. A host that reloaded catches up the same way.
  - **Requests travel in order with the drawing:** a partner's request messages wait behind their throttled fills (#82)
    like everything else, so a settlement never overtakes what came before it.
  - **Requests are taken only once both browsers are caught up** (an honest browser asks only then; earlier ones are
    counted as malformed); Clear and Paper are disabled, titled "Your partner needs to be here", until then and while
    you're cut off; the paper pop-over closes.
  - **1 ask a second** is shared by Clear and Paper (per person, as "at most 1 `ask` a second per person"): asking Clear
    within a second of asking for a paper does nothing. Asking what your partner's request asks is an Agree and isn't
    held to it; the paper you already have is a Cancel.
  - **Picking the paper you already have** (in the pop-over, while yours waits) takes yours back at once; the mockup's
    "Change the paper" stays disabled for the paper you have, so picking is the only way to say it.
  - **Clear pressed while yours waits** takes it back (the mockup's toggle; the button shows pressed).
  - **The toasts** "Cleared for both of you" and "Changed the paper to {paper} for both of you" show for clears and
    paper changes agreed while the screen is open (not for one agreed before it opened). A clear also drops the page's
    starting picture (a catch-up's or the engine's merged base), so it's empty everywhere.
  - **The ink flip** is the mockup's: on an agreed Night paper, your brush's Ink becomes White; on White, White becomes
    Ink; any other colour stays.
  - **`stats()`** counts what the list took (`ok`) as it got its number on this browser: strokes, fills, cuts,
    pictures and moves (an undone one stays counted, a redo is a new one, a resent copy isn't counted twice, a refused
    one isn't counted), pictures (`pic`) and clears; a whole-page catch-up adds nothing; the paper is the current one.
- 2026-12-23 (going live and the public surfaces, as built): the choices made while building, closest to the mockup:
  - The loop is the mockup's `Picture.tsx` as it is, split in two: its script and hands in `features/doodle/loop.ts`
    (with the picture's own colours, a drawing's and not the site's, so the components stay free of raw colours as
    #30 P1 asks) and its drawing in `DoodlePicture.tsx`. Left behind: only the mockup panel's `?pic=` moment (the
    tests and screenshots move Playwright's clock instead). You Blue, your partner Pink, the mockup's defaults (as
    Stacked's picture).
  - The pointer's "about 4 % overshoot" is the mockup's: a 4 % bump added near the end of the hand's own curve, which
    shows as about 1.7 % past the spot at its furthest (tested as both: the bump is 4 %, the furthest point 1.5–4 %).
  - The last frame equals the first as drawn (the white page, nobody on it); the page's hidden mask differs (the
    ripple's wipe is still defined while nothing is drawn under it), which changes no pixel.
  - Older tests that used Doodle as the "not available" example now use Word Chain, the one still Coming soon (the
    room's refusals, Random never landing on it). The website has nothing Coming soon now, so "a Coming soon card isn't
    a link / can't be picked" is held by the unit tests' own lists (ActivityCard, revamp30), not the real home page or
    lobby. A Random-in-All browser test that rolled until it landed on Dialed In now rolls in Versus (with six live, All
    has five others).
  - The look pictures (`e2e/look.spec.ts`, Linux) that show the home page or the lobby's list change with Doodle live
    (its card's link and line; its pill no longer "Soon"): to be redone with the Update screenshots workflow.
- 2026-12-23 (Finish, the last look and the stats, as built): closest to the spec and the mockup:
  - **No toast on the last look:** Save there shows none (the mockup's toasts sit on the page, which the last look
    replaces); the saved picture is the same 1600 × 1200 PNG as the toolbar's Save.
  - **`keepsake_saved` (format `picture`) on any Save,** the toolbar's and the last look's: each is a picture kept.
  - **The last look's picture** is made again whenever the page changes (what's still arriving lands on it), one at a
    time: changes while one is being made ask for one more, once (a flood of them never piles up 1600 × 1200 encodes on
    a phone). Only the newest is kept.
  - **A stroke still on its way when Finish is agreed** lands on both last looks, but the host's `doodle_done` is sent
    as the last look opens, so it may not count it (a small undercount, never a wrong page).
  - **Finish needs your partner** (80-doodle.md P21, "Clear, Paper and Finish need your partner"): while the drawing
    isn't connected, Finish and the Agree on your partner's Finish are off, titled "Your partner needs to be here"; a
    Finish you've pressed can still be taken back (Not yet, Cancel), and Not now always works. (Review L4: without it
    both could finish with the drawing down, and the two last looks could differ.)
- 2026-12-23 (the independent review's fixes): a partner that reloaded had its requests ignored about half the time
  (its ids start again at a random number: they now only need to grow on one connection); asks are counted as they
  arrive (not again when they go on after a partner's held fills), and leave at least 1.25 s apart (so asks that waited
  behind your own actions never go back to back and cut you off); a paper picked too soon after your last ask keeps the
  pop-over open with your pick. Not changed: a stale seat on the second Ready (every game's both-Ready step; see
  TESTING.md, for the after-games review).
- 2026-12-23 (the lanes): Doodle has two `@smoke` tests (drawing, and its end), the only game with two: its drawing goes
  directly between the browsers without the camera, so WebKit's path differs (TESTING.md).
- 2026-12-23 (the fidelity check: a fresh reviewer, the real screens against the mockup's, light and dark, 1280 × 800,
  1200 × 800 and a phone): fixed: your partner's pick on the last look was their light-mode ink on the dark card (now
  a lighter shade of it in dark, as the mockup's pink-ink); on a phone the last look sat 12 px lower (the hidden
  toolbar's box still took a gap). As the site does everywhere, the lines use your partner's name where the spec
  writes "your partner" ("Sam wants to finish"), "Your partner" only when there's no name (the mockup's own pictures
  use the name too). Left as they are (no mockup for them, low): a long "Waiting for…" line wraps on a phone with
  Cancel under it; two requests at once stack, each as wide as its words; a pressed "Not yet" in dark is close to
  Lobby's lilac (the mockup's two colours).
