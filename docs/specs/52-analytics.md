# 52: Analytics (PostHog, cookieless) and the privacy page

**Status:** Implemented in #52 (agreed 2026-12-14) · **PR:** #52 · **Tag:** `progress/52-analytics` · **Version:** a patch (1.0.2): nothing
new for couples to do

## Goal

Learn where couples give up, how often the video fails (whether we ever need the relay, the one thing that can
bill), how the photobooth is used, what goes wrong on which devices, and whether real couples hit the limits,
without storing anything on their device and without names, codes, photos or addresses. Plus a short privacy page.
Each stat is tied to a decision; anything that wouldn't change one isn't collected.

## Sketches

The home footer (only the home page links to it):

```
            made for connection ♥
                                              v1.0.2
                                             Privacy
```

The Done screen's column, at the very bottom (under Download, Lobby / Again, the partner lines and "Don't forget to
download your card"), once per date per person:

```
  ──────────────────────────
     How was your date?
        [ 👍 ]  [ 👎 ]          → one tap →   Thanks! 💛
```

The privacy page (`/privacy`), the owner's words:

```
  Privacy
  • Your video, sound and photos go straight between you and your partner. They never touch our servers.
  • We track how Magnolia gets used, such as rooms created, connection issues and activities played, to make a
    better experience for everyone.
  • We never collect your name, your room's code, your photos or anything you say.
  • Nothing is stored on your device to track you.
```

Mockups: `exp/51-analytics-mockups` (`/mockup51`, `/mockup51/privacy`, and the feedback built into the real Done
screen), shown to the owner in the browser; the owner picked them as shown (one option each, with the privacy page in
their own words). Screenshots of what shipped: `docs/progress/52-analytics/`.

## Promises

**How it's collected (P1–P5)**

- **P1. Off unless set up.** Nothing is sent unless the build has a PostHog project key (`NEXT_PUBLIC_POSTHOG_KEY`,
  public, like the Turnstile site key); without one (your machine, the tests) every call does nothing.
- **P2. Cookieless, nothing kept on the device.** PostHog runs in memory only (`persistence: "memory"`): no cookies,
  no local or session storage, so no consent banner (the owner, 2026-12-13). Each page load is a new anonymous
  visitor; a date is linked by P5. Off: session replay, automatic click capture, surveys, feature flags, anything
  loaded from PostHog's servers (`disable_external_dependency_loading`); the library is bundled with the site.
  - Test: after a whole date with events sent, cookies, `localStorage` and `sessionStorage` hold nothing new.
- **P3. Never sent: names, room codes, seat keys, device IDs, photos, chat, IP addresses, the page's address.**
  - Every event's properties are checked against an allow-list (P4's table); anything else is dropped.
  - PostHog's own address properties (`$current_url`, `$pathname`, `$referrer`, `$host`…) are replaced by the page's
    name (home, photobooth, room, privacy): the room page's address holds the code.
  - IP addresses: PostHog's "discard client IP" project setting on and its location lookup off (set at setup;
    checked by sending a test event and looking at it).
  - Attack/boundary test: a whole date on the room page; no event's text contains the code, a name or the device ID.
- **P4. Exactly these events.** Every event also has PostHog's device properties (operating system, browser,
  phone/computer, screen size) and the browser's language (e.g. `en`).

| #   | Event                                                | Properties                                                                                                                                                  | Why it's worth it                                                                          |
| --- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | `page_viewed`                                        | `page`, `ref` (a `?ref=` tag: letters, digits, dashes, ≤ 20), `from` (direct, social, search, other), `in_app` (instagram, tiktok, facebook, other, none)   | Which posts bring couples; how many open us inside apps that block cameras                 |
| 2   | `booth_created`                                      | `booth`                                                                                                                                                     | The start of every date: what everything else is compared to                               |
| 3   | `partner_joined`                                     | `booth`, `wait` (under 30 s, under 2 min, under 10 min, longer), `arrived_by` (link, code)                                                                  | Do invites work, and how fast?                                                             |
| 4   | `hours_apart`                                        | `booth`, `hours` (0–14, from both browsers' time zones)                                                                                                     | Who the couples are: same city or across the world                                         |
| 5   | `camera_result`                                      | `result` (allowed, refused, none, error)                                                                                                                    | The first step; whether the ask needs rewording                                            |
| 6   | `video_connected`                                    | `booth`, `connect_s` (rounded), `route` (direct, through-a-router, relay)                                                                                   | Whether we need the relay (TURN), and for whom                                             |
| 7   | `video_failed`                                       | `booth`                                                                                                                                                     | The same decision; how many couples can't use Magnolia today                               |
| 8   | `video_dropped` / `video_back` / `try_again_pressed` | `booth`                                                                                                                                                     | How rough real networks are; whether reconnecting works                                    |
| 9   | `call_quality`                                       | `booth`, `best` (480, 720, 1080)                                                                                                                            | Whether the quality work matters on real connections                                       |
| 10  | `date_ended`                                         | `booth`, `minutes` (rounded)                                                                                                                                | How long couples stay                                                                      |
| 11  | `activity_started` / `activity_finished`             | `booth`, `activity`, `seconds` (finished: for the photobooth, a card made)                                                                                  | How many dates reach the end; cards made                                                   |
| 12  | `activity_left`                                      | `booth`, `activity`, `step`                                                                                                                                 | Which step to fix                                                                          |
| 13  | `played_again`                                       | `booth`, `activity`                                                                                                                                         | Whether people want more than one round                                                    |
| 14  | `photobooth_done`                                    | `booth`, `layout`, `frame`, `timer`, `one_by_one`, `retakes` (times the shoot was stopped and started again)                                                | Which options to keep, drop or default                                                     |
| 15  | `keepsake_saved`                                     | `booth`, `activity`, `format`                                                                                                                               | Cards kept (vs made): the "it worked" moment                                               |
| 16  | `keepsake_failed`                                    | `booth`, `activity`, `reason`                                                                                                                               | Phones where saving breaks                                                                 |
| 17  | `date_feedback`                                      | `booth`, `thumb` (up, down)                                                                                                                                 | How it felt; tied to devices, lengths and problems                                         |
| 18  | `problem_shown`                                      | `problem` (the message's name: room-full, room-busy, too-many-attempts, challenge-required, busy-today, camera-blocked, video-failed, unsupported-browser…) | What people run into; with the server's logs, whether real couples hit the limits          |
| 19  | `script_error`                                       | `name`, `where` (file name), `message` (first 100 characters, numbers removed)                                                                              | Bugs nobody reports                                                                        |
| 20  | `page_speed`                                         | `page`, `load_ms`, `respond_ms`, `shift`                                                                                                                    | Slow phones losing people before they start                                                |
| 21  | `booth_ended` (from the server: P9)                  | `booth`, `open_min`, `awake_s`, `messages`, `reconnects`, `ended_by`, `partner_came`                                                                        | A date's real cost (the limits, the free allowance); a count of booths that can't be faked |

Who sends what: both browsers send the activity's events; `partner_joined` and `hours_apart` are sent by the one who
joined, from the page where they got a new seat, so once a booth (a reload doesn't send them again). `route` is the
worse of the two ends (a relay at either end means the relay was needed). `call_quality` is sent when you leave or
close the tab. `script_error`'s `where` is one of our own script files, or `page` / `other` (an inline script's "file"
is the page's address, which on the room page holds the code). A page load's events stop at P8's cap; script errors
stop at 10 a page load. Known: a reload in the middle of the photobooth looks like leaving (`activity_left`), and its
`activity_finished` then has no `seconds`.

- **P5. A date is linked by a booth ID, not the code.** The room makes a random 16-character ID when it's created
  and gives it to both of you; it says nothing about the code and isn't used for anything else.

**What you see (P6–P7)**

- **P6. "How was your date?"** at the very bottom of the Done screen's column (under everything there), once per
  date per person: 👍 / 👎, one tap, then "Thanks! 💛". No comment box (the owner: most people skip it). Skipping it
  changes nothing.
- **P7. The privacy page** (`/privacy`): exactly the four lines in the sketch, linked under the version in the home
  footer only. No contact details (the owner, 2026-12-14).

**Cost and the server (P8–P9)**

- **P8. Capped.** At most 300 events per page load (a bug in a loop can't use up the month); 1,000,000 a month free.
  Estimate: about 40 events per person per date, so about 12,000 dates a month. No card, so over it PostHog stops
  taking events; it can't bill.
- **P9. The server sends its own summary of each booth.** When a booth ends, the server sends one `booth_ended`
  (event 21), with the project's key kept as a server setting (`POSTHOG_SERVER_KEY`, typed by you in Cloudflare's
  dashboard). At most one per booth. (Changed 2026-12-14: the same project as the website, since the free plan has
  one; so someone with the public key could send fake summaries too. A secret stamp on the real ones can come later.) Limit refusals stay in Cloudflare's logs (an attack could send millions).

## Not in scope

- "Came back another day" (needs storage on the device: not while cookieless).
- Session replay, heatmaps, automatic click capture, a comment box.
- Taps on "Coming soon" cards (no change to them; revisit when there's a second game).
- A weekly summary job in GitHub (the repo is public). The weekly view is a PostHog dashboard, set up together at
  the deploy; if PostHog's free plan can email it weekly, that's turned on too.

## Decisions

| Question                     | Answer (and who decided)                                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Cookieless, no banner        | Yes (the owner, 2026-12-13: "keep it simple")                                                                         |
| Which stats                  | The 21 events above (the owner, 2026-12-14: cards made and kept both counted)                                         |
| Where PostHog keeps the data | The US (the owner's account; nothing personal is sent, so the region matters little; changed from the EU, 2026-12-14) |
| Feedback                     | 👍 / 👎 only, at the very bottom of the Done column (the owner, 2026-12-14)                                           |
| Coming soon cards            | Unchanged, not counted (the owner, 2026-12-14)                                                                        |
| The privacy page             | The owner's four lines, no contact details (2026-12-14)                                                               |
| The server's summaries       | The same project as the website (free plan: 1 project; the owner, 2026-12-14)                                         |
| A domain later               | Nothing to change for the stats (events name pages, not addresses)                                                    |
| Version                      | A patch, 1.0.2                                                                                                        |

## Cost and abuse (the 5 questions)

- **Cost:** PostHog is free to 1M events a month, no card (can't bill). The website's events go from the browser
  straight to PostHog: no Worker requests. The server's `booth_ended` is one outgoing request per booth (free).
  P8 caps a page at 300 events.
- **Finding things:** nothing in an event identifies a room's code or a person (P3); the booth ID is random (P5).
- **Bothering the partner:** none: feedback is private to us.
- **Growth:** at 10× (120,000 dates a month) the free events run out mid-month; then PostHog stops taking them
  until the next month (sampling can come then).
- **Fake events:** the website's key is public (it has to be, to send from browsers: true of every site's
  analytics), so anyone can send made-up website events. That can skew those numbers, not cost money or reach
  users. Fake booth summaries are possible too (one project); website events can be cross-checked against the
  booth IDs in the server's summaries, and a secret stamp on those can come later.

## How the tests see it

The browser tests' build has a pretend project key and sends its stats to a local stand-in on 127.0.0.1
(`apps/web/e2e/fake-turnstile-server.mjs`, never PostHog), which hands them back for checking. Only that address may
replace PostHog's (`NEXT_PUBLIC_POSTHOG_HOST`, refused by a real build), and only there is PostHog's bot filter off
(test browsers look like bots to it).

## Test plan

| Promise | Tests                                                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | web `lib/analytics.test.ts` (no key: nothing loaded or sent; a blocker doesn't break anything), `features/stats/SiteStats.test.tsx`                                                                     |
| P2      | `lib/analytics.test.ts` (the config: memory; replay, autocapture, surveys, flags, heatmaps, outside scripts off; US); e2e `analytics52.spec.ts` (no cookies, nothing of PostHog's kept)                 |
| P3      | `lib/analytics.test.ts` (allow-list, values checked, address properties replaced, person data dropped, error messages cleaned); `analytics52.test.tsx` (CSP, build check); e2e: no event holds a secret |
| P4      | `features/call/call52.test.ts`, `features/rooms/roomStats.test.ts`, `features/stats/SiteStats.test.tsx`, `RoomView.style.test.tsx` (#52 block); e2e: a whole date's events arrive                       |
| P5      | realtime `test/analytics52.test.ts` (made at creation, in both welcomes, random); `roomStats.test.ts` (linked by it)                                                                                    |
| P6, P7  | `analytics52.test.tsx`; `RoomView.style.test.tsx` (the very bottom of Done); e2e: the privacy page and its link                                                                                         |
| P8      | `lib/analytics.test.ts` (the 301st isn't sent; dropped events don't count)                                                                                                                              |
| P9      | realtime `test/analytics52.test.ts` (one per booth, the US address, the server's key, nothing personal; nothing without the key; PostHog down: the booth still ends)                                    |

## Changes

- 2026-12-13: drafted.
- 2026-12-14, the owner's round: no comment box (👍 / 👎 only, at the very bottom of the Done column); Coming soon
  cards unchanged and not counted; the privacy page in the owner's four lines, no contact details; the server's
  summaries to a private second project (fake-proof); cards made and kept both counted.
- 2026-12-14, building it: `photobooth_done` lost `lost` (Pick already waits for every photo at full quality, so it
  would always be 0); `retakes` is the shoot stopped and started again (the extra photos are the other kind of
  retake, #17 P17); `booth_ended` carries `booth` (to cross-check the website's events); PostHog's bot filter stays on
  for the real site (only the tests' stand-in turns it off).
- 2026-12-14, the independent review (each fixed with a failing test first): an error from an inline script on the
  room page would have sent the code as its "file" (high); `call_quality` lost its booth when leaving and wasn't sent
  when the tab closed; `hours_apart` was sent again on each of the host's reloads (now the joiner's, once); `route`
  looked at one end only; error messages now also blank long key-like words and paths; every event asks PostHog not
  to look up a location; a reconnect while the shoot is stopped isn't a retake; React's development double start no
  longer loses the date's end; the server waits (at most 3 s) for `booth_ended`, after the room is retired.
- 2026-12-14, the owner's question ("8 hours, then the room dies, and they're still on the site sleeping?"):
  `date_ended` and `call_quality` are sent when the room ends for good (the 8 hours, it ended while you were away,
  you left), not only when the tab closes, which may be the next morning or never. A connection that gave up still
  waits (Try again may bring you back).
- 2026-12-14, after the merge, setting up PostHog: the owner's account is in PostHog's **US** region ("I'm in Canada:
  why an EU account?"). The EU was my assumption, not the owner's choice; with nothing personal sent (no cookies, IPs
  discarded, no names or codes), the region matters little, so Magnolia sends to `us.i.posthog.com`. And one project
  for both the website and the server (the free plan has 1): fake server summaries become possible but harmless;
  a secret stamp on them can come later.
- 2026-12-16 (#62, Suit Yourself live): `suit_yourself_done`, one a game from the host's browser: `booth`, `turns`
  (1–10,000), `timeouts` (0–10,000), `result` (win, draw). `activity` may be `suit-yourself`, `page` `suit-yourself`,
  and `activity_left`'s `step` `game`. Nothing about the cards (docs/specs/59-suit-yourself.md P20).
- 2026-12-19 (#66, Dialed In live): `dialed_in_done`, one a match from the host's browser: `booth`, `hear` (1, 3,
  5), `answer` (0 for no limit, 10, 20, 30), `first_to` (3, 5), `rounds` (1–9), `draw`, `no_answers` (0–9) and
  `scores` (each round's two, whole numbers 0–100, the host's first, at most 9 rounds). `activity` and `page` may be
  `dialed-in`; its steps are Colour Match's (`settings`, `round`, `reveal`). No notes or guesses
  (docs/specs/63-dialed-in.md P20).
- 2026-12-20 (#72, Stacked live): `stacked_done`, one a game from the host's browser: `booth`, `level` (easy, normal,
  hard), `perfects` (the rounds each of you got exactly, "7-5"), `off` (each round's two misses in whole cubes, 0–99,
  no sign), `seconds` (each round's two kept times to one decimal, 0.0–60.0), each exactly 10 rounds, the host's
  first, `draw`, `auto_locked` (0–10: rounds where the 60 s locked someone in). `activity` and `page` may be
  `stacked`; its steps are Colour Match's (`settings`, `round`, `reveal`). No counts, piles, names or codes
  (docs/specs/68-stacked.md P18).
