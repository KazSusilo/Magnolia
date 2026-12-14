# 51: Analytics (PostHog, cookieless) and the privacy page

**Status:** Draft (round 2) · **PR:** #51 · **Tag:** `progress/51-analytics` · **Version:** a patch (1.0.2): nothing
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
screen); screenshots in `docs/specs/51-analytics/`.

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
| 14  | `photobooth_done`                                    | `booth`, `layout`, `frame`, `timer`, `one_by_one`, `retakes`, `lost`                                                                                        | Which options to keep, drop or default; how reliable the photo channel is                  |
| 15  | `keepsake_saved`                                     | `booth`, `activity`, `format`                                                                                                                               | Cards kept (vs made): the "it worked" moment                                               |
| 16  | `keepsake_failed`                                    | `booth`, `activity`, `reason`                                                                                                                               | Phones where saving breaks                                                                 |
| 17  | `date_feedback`                                      | `booth`, `thumb` (up, down)                                                                                                                                 | How it felt; tied to devices, lengths and problems                                         |
| 18  | `problem_shown`                                      | `problem` (the message's name: room-full, room-busy, too-many-attempts, challenge-required, busy-today, camera-blocked, video-failed, unsupported-browser…) | What people run into; with the server's logs, whether real couples hit the limits          |
| 19  | `script_error`                                       | `name`, `where` (file name), `message` (first 100 characters, numbers removed)                                                                              | Bugs nobody reports                                                                        |
| 20  | `page_speed`                                         | `page`, `load_ms`, `respond_ms`, `shift`                                                                                                                    | Slow phones losing people before they start                                                |
| 21  | `booth_ended` (from the server: P10)                 | `open_min`, `awake_s`, `messages`, `reconnects`, `ended_by`, `partner_came`                                                                                 | A date's real cost (the limits, the free allowance); a count of booths that can't be faked |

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
- **P9. The server's summaries go to a second, private PostHog project.** When a booth ends, the server sends one
  `booth_ended` (event 21) in the background, with a key kept as a server secret (`POSTHOG_SERVER_KEY`, typed by
  you in Cloudflare's dashboard), so nobody else can send them: the booth and partner counts are real. At most one
  per booth. Limit refusals stay in Cloudflare's logs (an attack could send millions).

## Not in scope

- "Came back another day" (needs storage on the device: not while cookieless).
- Session replay, heatmaps, automatic click capture, a comment box.
- Taps on "Coming soon" cards (no change to them; revisit when there's a second game).
- A weekly summary job in GitHub (the repo is public). The weekly view is a PostHog dashboard, set up together at
  the deploy; if PostHog's free plan can email it weekly, that's turned on too.

## Decisions

| Question                     | Answer (and who decided)                                                      |
| ---------------------------- | ----------------------------------------------------------------------------- |
| Cookieless, no banner        | Yes (the owner, 2026-12-13: "keep it simple")                                 |
| Which stats                  | The 21 events above (the owner, 2026-12-14: cards made and kept both counted) |
| Where PostHog keeps the data | The EU (chosen at sign-up; privacy rules are strictest there)                 |
| Feedback                     | 👍 / 👎 only, at the very bottom of the Done column (the owner, 2026-12-14)   |
| Coming soon cards            | Unchanged, not counted (the owner, 2026-12-14)                                |
| The privacy page             | The owner's four lines, no contact details (2026-12-14)                       |
| The server's summaries       | A second, private PostHog project (can't be faked)                            |
| A domain later               | Nothing to change for the stats (events name pages, not addresses)            |
| Version                      | A patch, 1.0.2                                                                |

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
  users. The server's project can't be faked (P9), and website events are cross-checked against real booth IDs.

## Test plan

| Promise | Tests                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1      | web `analytics.test.ts` (no key: nothing sent, nothing loaded)                                                                                   |
| P2      | web `analytics.test.ts` (the config: memory; replay, autocapture, surveys, flags, external loading off); e2e: storage unchanged after a date     |
| P3      | web `analytics.test.ts` (unknown properties dropped; address properties replaced); e2e: no event text contains the code, a name or the device ID |
| P4      | web unit tests per event at its moment (home page, RoomView, the call, Pick, Style/Done)                                                         |
| P5      | realtime: the booth ID made at creation, given in the welcome, random, not derived from the code                                                 |
| P6, P7  | web component tests; e2e: the privacy page and its footer link                                                                                   |
| P8      | web `analytics.test.ts` (the 301st event in a page load isn't sent)                                                                              |
| P9      | realtime: one `booth_ended` per booth, to the server's project, with no code or names; nothing without the key                                   |

## Changes

- 2026-12-13: drafted.
- 2026-12-14, the owner's round: no comment box (👍 / 👎 only, at the very bottom of the Done column); Coming soon
  cards unchanged and not counted; the privacy page in the owner's four lines, no contact details; the server's
  summaries to a private second project (fake-proof); cards made and kept both counted.
