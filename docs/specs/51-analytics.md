# 51: Analytics (PostHog, cookieless) and the privacy page

**Status:** Draft · **PR:** #51 · **Tag:** `progress/51-analytics` · **Version:** a patch (1.0.2): nothing new for
couples to do

## Goal

Learn where couples give up, how often the video fails (whether we ever need the relay, the one thing that can
bill), which activities and options they use, what goes wrong on which devices, and whether real couples hit the
limits, without storing anything on their device and without names, codes, photos or addresses. Plus the privacy
page that tells them so. Each stat is tied to a decision; anything that wouldn't change one isn't collected.

## Sketches

The home footer (only the home page links to it):

```
            made for connection ♥
                                              v1.0.2
                                             Privacy
```

The Done screen (after the download), once per date:

```
  How was your date?   [ 👍 ]  [ 👎 ]
  (after a tap)  Anything to add? (optional, no names please)  [            ]  [ Send ]
                 Thanks!
```

A "Coming soon" card on the home page, tapped:

```
  [ Doodle · Coming soon ]   →   "Noted! We'll build the ones you want most first."
```

(Mockups to be shown before building: the footer, the feedback, the Coming soon tap, the privacy page.)

## Promises

**How it's collected (P1–P5)**

- **P1. Off unless set up.** Nothing is sent unless the build has a PostHog project key (`NEXT_PUBLIC_POSTHOG_KEY`,
  public, like the Turnstile site key); without one (your machine, the tests) every call does nothing.
- **P2. Cookieless, nothing kept on the device.** PostHog runs in memory only (`persistence: "memory"`): no cookies,
  no local or session storage, so no consent banner (the owner, 2026-12-13). Each page load is a new anonymous
  visitor; a date is linked by P5. Off: session replay, automatic click capture, surveys, feature flags, anything
  loaded from PostHog's servers (`disable_external_dependency_loading`); the library is bundled with the site.
  - Test: after a whole visit with events sent, cookies, `localStorage` and `sessionStorage` hold nothing new.
- **P3. Never sent: names, room codes, seat keys, device IDs, photos, chat, IP addresses, the page's address.**
  - Every event's properties are checked against an allow-list (P4's table); anything else is dropped.
  - PostHog's own address properties (`$current_url`, `$pathname`, `$referrer`, `$host`…) are replaced by the page's
    name (home, photobooth, room, privacy): the room page's address holds the code.
  - IP addresses: PostHog's "discard client IP" project setting on, and its location lookup off (set at setup;
    checked by sending a test event and looking at it).
  - Attack/boundary test: a whole date on the room page; no event's text contains the code, a name or the device ID.
- **P4. Exactly these events** (and their properties; every event also has PostHog's device properties: operating
  system, browser, phone/computer, screen size, and the browser's language, e.g. `en`):

| Area                  | Event                                                        | Properties                                                                                                                                                  | Answers                                                                           |
| --------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Arriving              | `page_viewed`                                                | `page`, `ref` (a `?ref=` tag, letters/digits/dashes, ≤ 20), `from` (direct, social, search, other), `in_app` (instagram, tiktok, facebook, other, none)     | Where couples come from; how many open us inside apps that break cameras          |
| Getting together      | `booth_created`                                              | `booth`                                                                                                                                                     |                                                                                   |
|                       | `partner_joined`                                             | `booth`, `wait_s` (rounded: 10 s, 30 s, 1 min, 5 min, 15 min, longer), `arrived_by` (link, code)                                                            | Do invites work, and how fast? Link or typed code?                                |
|                       | `hours_apart`                                                | `booth`, `hours` (0–14, from both browsers' time zones)                                                                                                     | How long-distance couples really are                                              |
| The call              | `camera_result`                                              | `result` (allowed, refused, none, error)                                                                                                                    | How many fall at the first step                                                   |
|                       | `video_connected`                                            | `booth`, `connect_s` (rounded), `route` (direct, through-a-router, relay)                                                                                   | Whether we need the relay, and for whom                                           |
|                       | `video_failed`                                               | `booth`                                                                                                                                                     |                                                                                   |
|                       | `video_dropped` / `video_back`                               | `booth`                                                                                                                                                     | How rough real networks are                                                       |
|                       | `try_again_pressed`                                          | `booth`                                                                                                                                                     |                                                                                   |
|                       | `call_quality`                                               | `booth`, `best` (480, 720, 1080)                                                                                                                            | Whether the quality work pays off                                                 |
|                       | `date_ended`                                                 | `booth`, `minutes` (rounded)                                                                                                                                | How long couples stay                                                             |
| Activities (each one) | `activity_chosen` / `activity_started` / `activity_finished` | `booth`, `activity`, `seconds` (finished)                                                                                                                   | Most used; started but not finished                                               |
|                       | `activity_left`                                              | `booth`, `activity`, `step` (left mid-way)                                                                                                                  | Where in each activity people give up                                             |
|                       | `played_again`                                               | `booth`, `activity`                                                                                                                                         | Which ones people want more of                                                    |
| Photobooth choices    | `photobooth_done`                                            | `booth`, `layout`, `frame`, `timer`, `one_by_one`, `retakes`, `lost`                                                                                        | Which options to keep, drop or default                                            |
| Keepsakes             | `keepsake_saved` / `keepsake_failed`                         | `booth`, `activity`, `format` / `reason`                                                                                                                    | Do people keep what they made? Does saving fail on some phones?                   |
| Wanting more          | `coming_soon_tapped`                                         | `activity`                                                                                                                                                  | Which game to build next                                                          |
| Feedback              | `date_feedback`                                              | `booth`, `thumb` (up, down), `comment` (optional, ≤ 280 characters, typed by them)                                                                          | Why, not just what                                                                |
| Problems              | `problem_shown`                                              | `problem` (the message's name: room-full, room-busy, too-many-attempts, challenge-required, busy-today, camera-blocked, video-failed, unsupported-browser…) | What people run into; with the server's logs, whether real couples hit the limits |
|                       | `script_error`                                               | `name`, `where` (file name), `message` (first 100 characters, numbers removed)                                                                              | Bugs nobody reports                                                               |
| Speed                 | `page_speed`                                                 | `page`, `load_ms` (largest content shown), `respond_ms` (slowest tap to screen change), `shift` (layout jumps)                                              | Slow phones losing people before they start                                       |

- **P5. A date is linked by a booth ID, not the code.** The room makes a random 16-character ID when it's created
  and gives it to both of you; it says nothing about the code and isn't used for anything else.

**What it shows (P6–P8)**

- **P6. Feedback at the end.** On the Done screen, once per date per person: "How was your date?" 👍 / 👎; after a
  tap, an optional comment (≤ 280 characters, "no names please"), then "Thanks!". Skipping it changes nothing.
- **P7. Coming soon cards can be tapped:** "Noted! We'll build the ones you want most first." Counted once per card
  per page load.
- **P8. The privacy page** (`/privacy`, linked under the version in the home footer only): what's collected and why
  (this list, in plain words), what never is, where it goes (PostHog, in the EU; Cloudflare runs the site and the
  bot check; your partner's browser sees your internet address, because video goes directly between you), what's
  kept on your device (your name, a device ID, your photos; nothing for analytics), how long (PostHog keeps events
  a year), and how to reach us (a GitHub issue). About a screen long.

**Cost and the server (P9–P10)**

- **P9. Capped.** At most 300 events per page load (a bug in a loop can't use up the month); 1,000,000 a month free.
  Estimate: about 40 events per person per date, so about 12,000 dates a month. No card, so over it PostHog stops
  taking events; it can't bill.
- **P10. Each booth's summary goes to PostHog too:** when a booth ends, the server sends one `booth_ended` event
  (`open_min`, `awake_s`, `messages`, `reconnects`, `ended_by`, `partner_came`), from the server, in the background
  (no extra Worker requests: a request the room makes itself). At most one per booth ever opened, so it's bounded
  by the room limits. Limit refusals stay in Cloudflare's logs (an attack could send millions).

## Not in scope

- "Came back another day" (needs storage on the device: not while cookieless).
- Session replay, heatmaps, automatic click capture.
- A weekly summary job in GitHub (the repo is public). The weekly view is a PostHog dashboard (set up together at
  the deploy: the funnel, video failures, activities, problems, feedback); if PostHog's free plan emails it weekly,
  that's turned on too.

## Decisions

| Question                                   | Answer (and who decided)                                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Cookieless, no banner                      | Yes (the owner, 2026-12-13: "keep it simple")                                                               |
| Which stats                                | The list above, plus Coming soon taps, feedback, page speed, language, `?ref=` tags (the owner, 2026-12-13) |
| Where PostHog keeps the data               | _Recommended: EU (privacy rules are strictest there; it's the same product)._                               |
| A comment box with the 👍/👎               | _Recommended: yes, optional, 280 characters, "no names please"._                                            |
| Booth summaries from the server to PostHog | _Recommended: yes (one place to look; bounded)._                                                            |
| Version                                    | A patch, 1.0.2 (nothing new for couples to do; the owner's rule, 2026-12-13)                                |

## Cost and abuse (the 5 questions)

- **Cost:** PostHog is free to 1M events a month, no card (can't bill). The website's events go from the browser
  straight to PostHog: no Worker requests. The server's `booth_ended` is one outgoing request per booth (free).
  P9 caps a page at 300 events.
- **Finding things:** nothing in an event identifies a booth's code or a person (P3); the booth ID is random (P5).
- **Bothering the partner:** none. Feedback is private to us; the partner never sees it.
- **Growth:** at 10× (120,000 dates a month) the free events run out mid-month; then PostHog stops taking them
  until the next month (sampling can come then).
- **Many at once / abuse:** anyone can send made-up events to PostHog with the public key (true of every site's
  analytics): it can skew the numbers, not cost money. We read numbers with that in mind (a sudden spike from one
  device type is suspicious).

## Test plan

| Promise    | Tests                                                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| P1         | web `analytics.test.ts` (no key: nothing sent, nothing loaded)                                                                               |
| P2         | web `analytics.test.ts` (the config: memory, replay/autocapture/surveys/flags/external off); e2e: storage unchanged after a date             |
| P3         | web `analytics.test.ts` (unknown properties dropped; URL properties replaced); e2e: no event text contains the code, a name or the device ID |
| P4         | web unit tests per event at its moment (RoomView, call, PickStep/StyleStep, home page)                                                       |
| P5         | realtime: the booth ID made at creation, given in the welcome, random, not derived from the code                                             |
| P6, P7, P8 | web component tests; e2e: the privacy page and its footer link                                                                               |
| P9         | web `analytics.test.ts` (the 301st event in a page load isn't sent)                                                                          |
| P10        | realtime: one `booth_ended` per booth, with no code or names, only when the server has a key                                                 |

## Changes

- 2026-12-13: drafted.
