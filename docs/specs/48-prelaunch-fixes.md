# 48: Pre-launch fixes (and the version number)

**Status:** Implemented in #48 · **PR:** #48 · **Tag:** `progress/48-prelaunch-fixes`

## Goal

Fix what the 2026-12-13 pre-launch audit found and the owner deferred to get live: ways one person with a script
could still use up a day's free allowance (Magnolia down until 00:00 UTC, never a bill), a stranger closing a
couple's booth, and a couple getting stuck on Pick. Plus the version number on the home page, so a bug report says
which version it was.

## Sketches

The home page footer (the only thing you'll see change, apart from the Ready button's line):

```
            made for connection ♥
                                              v1.0.0
```

Ready before the video connects:

```
  [ Ready ]  (greyed)
  Waiting for the video to connect…
```

Pick, when the link drops before your partner's photos arrive (the #42 "lost" look, straight away; they arrive if
the video comes back):

```
  [ photo 1 ][ This photo was lost ][ photo 3 ] …
```

## Promises

**The allowance (P1–P5)**

- **P1. A made-up bot-check answer writes nothing.** Failed bot checks are counted in Cloudflare's memory (a
  rate-limit binding, like the #44 flood limit), not in storage: 10 a minute per network (the same rate as today's
  100 per 10 minutes), 200 a minute per IPv6 /48. Only when a network goes over is one "stopped" row written; it
  lasts 10 minutes (as now), and a real pass still gets through (as now).
  - The per-device count (5 failures, then that device is stopped on any network) goes: made-up device IDs made it
    useless against scripts, and it let anyone who knew your device ID stop you everywhere.
  - Boundary: the 10th failure in a minute isn't stopped, the 11th is; after the minute, failures are counted
    from 0 again (unless stopped).
  - Attack: 1,000 fake answers from one address, each with a new device ID: at most one row written per 10 minutes.
- **P2. Cheap refusals first.** The per-minute limits (30 code checks and 30 connections a minute per network;
  ×20 per IPv6 /48) move into Cloudflare's memory too, checked before any network counter. A check or connection
  refused for the minute wakes no network counter and writes nothing (a connection's own device is looked up first,
  for its join or rejoin pass: reads only). A check only looks up a rejoin pass when the website says it holds a
  seat in that booth. On IPv6, a refusal at the floor or building writes nothing for the household (each level is
  looked at before any is counted).
  - Boundary: the 30th check in a minute is answered, the 31st refused, and after the minute it's answered again.
- **P3. Tighter flood limits.** 60 requests a minute per address (was 300), 300 a minute per IPv6 /48 (was 3,000).
  Why 60: the day's 100,000 Worker requests is about 70 a minute, so at 60 **one address alone can't take the
  server down** any more (at 120 it still could, in about 14 hours).
  - Real use (counted 2026-12-13): creating a booth is 3 requests (the browser's CORS check, the create, the
    connection), joining 3, a reload about 3, a dropped connection 1–8 tries over about 45 s; the call itself, of
    any length and any activity, is 0 (it runs over the open connection). The busiest real minute found: two
    people on one Wi-Fi both reconnecting, about 20. Every refusal logs `floodPerAddressPerMinute`, so the logs
    show if real people ever hit it.
  - Boundary: the 60th request in a minute is answered, the 61st refused (429); the 300th from one /48 answered,
    the 301st refused.
  - Truth (as in #44): without a domain, a refused request still counts towards the 100,000 a day, so two
    addresses still can; only a domain stops it before it counts.
- **P4. Rejoin passes can't be farmed.** A reload or reconnect into your own booth is counted in Cloudflare's
  memory (20 a minute per device per booth; bad internet makes up to 8 tries in 45 s), writing nothing. Past
  that you aren't locked out: you get a normal code check (as now). When your
  seat is taken over by another device (your seat key, #25), the old device's rejoin pass ends.
  - Boundary: the 20th rejoin in a minute uses the pass, the 21st does a normal check; a reload still gets you in.
  - Attack: 100 devices that once sat in a booth, each checking its rejoin pass in a loop: no rows written.
- **P5. The daily cap on code checks works, and doesn't lock out a phone network.** Today it restarts with every
  10-minute window, so it never takes effect (found while writing this spec). Now it counts the whole day: past 500
  code checks in a day, a network's checks each need a passed bot check instead of being refused. A script then
  needs a real human solve per check, while people sharing that phone network can still get in.
  - Boundary: the 500th check of the day needs nothing extra (under the other limits), the 501st asks for the bot
    check; with a pass it's answered; at the next day it needs nothing again.
  - The other limits stay: 50 checks in 10 minutes free, then a bot check, 200 in 10 minutes refused, 30 a minute.

**The couple (P6–P9)**

- **P6. A stranger can't close your booth.** Checking a booth's code (someone without a seat in it) wakes it, and
  today that counts towards the booth's 20 awake minutes an hour, so 120 checks in 20 minutes could end a seated
  couple's date. Now strangers (a code check, or a connection without a pass, including its first "hello") never
  use the couple's time. A full booth answers at most 30 strangers an hour; past that, only they are told "This room
  is busy, try again at HH:MM". The count is kept with the room's usage, so it survives the room leaving memory.
  - Boundary: the 30th stranger check of a full booth in an hour is answered ("full"), the 31st is told busy; after
    the hour, again; while a seat is free, nobody is turned away by this (your partner must always be able to join).
  - The couple's own "try again at" (if their own time runs out) isn't lengthened by the strangers' hour.
  - Cost: at most 30 wake-ups an hour per full booth from strangers (each a few seconds of server time).
- **P7. Pick never gets stuck.** (Today: on a network that blocks the direct link, the video never connects, but
  Ready only needs your own camera, so you shoot, the photos can't travel, and Pick waits forever.) Now Ready needs
  the video connected (and its photo channel open), not just your camera; until then the button is greyed with
  "Waiting for the video to connect…". If the link drops while your partner's photos are still on their way, the
  missing ones show as lost straight away, as when a camera dies (#42): you pick from the ones that are here. No
  timer.
  - Boundary: Ready greyed while connecting, pressable the moment the video connects, greyed again if it drops; a
    photo that arrives after the link comes back still shows up (replacing "lost"). After a reload into Pick, while
    the video is still connecting for the first time, nothing shows as lost (it's coming); if it fails, it does.
- **P8. Your photos aren't re-sent on every reconnect.** After Shoot each photo is sent once; after a reconnect,
  your partner's browser says which it's missing and yours re-sends those. Now a photo counts as sent once your
  partner's browser confirms it arrived, at most 2 times a round in all, and at most 4 tries a photo a round however
  they went (today the count restarts on each reconnect: up to about 28 MB of your upload each time). A send that
  dropped before arriving doesn't count against the 2, so flaky Wi-Fi still delivers it.
  - Boundary: a photo confirmed twice and "missing" again isn't sent a third time (your partner sees it lost and
    can retake); one cut off twice is still sent; a partner who never confirms gets 4 tries in all; a new round
    (Shoot again) starts the count again.
  - The same the other way: your browser accepts at most 2 whole copies and 4 started copies of a photo a round,
    so a partner can't make you download one over and over.
- **P9. Your partner can't swap a photo you already have.** Once you've received their photo N this round, another
  copy of N is ignored, so the card you download is what arrived first. A retake (the room drops that photo for
  both) still replaces it.

**Small things (P10–P11)**

- **P10. The version on the home page.** The home footer shows `v1.0.0`, small and grey, bottom-right; it's the
  top-level `package.json` version, which each release updates by itself. Not on the booth pages.
  - Note: between a merge and its release PR, the site shows the last released version.
- **P11. The flood tests don't depend on the clock.** They start early enough in a clock minute to finish inside
  it (`main`'s CI failed once on this, 2026-12-13).

## Not in scope

- The privacy page, the analytics and the OK / No thanks bar (the next PR).
- A domain and Cloudflare's firewall rule (the only thing that stops a flood before it counts).
- The partner protections still open (P8 message budget, P11, P12 from #42) and the after-launch list.

## Decisions

| Question                                                                                  | Answer (and who decided)                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drop the per-device bot-fail stop (5 then stopped on any network)?                        | Yes (P1): scripts dodge it, and it lets anyone with your device ID stop you. Owner, 2026-12-13                                                                                                                          |
| Flood limits                                                                              | 60/min per address, 300/min per /48, so one address alone can't use the day up (P3). Owner, 2026-12-13 (after asking how a date's requests add up)                                                                      |
| Rejoins                                                                                   | 20 a minute per device per booth, then a normal check (P4). Owner, 2026-12-13                                                                                                                                           |
| Past 500 checks a day on one network                                                      | Ask for the bot check, not refuse (P5). Owner, 2026-12-13                                                                                                                                                               |
| Strangers' checks per booth                                                               | 30 an hour, then only they are told busy (P6). Owner, 2026-12-13                                                                                                                                                        |
| Pick                                                                                      | No timer: Ready waits for the video; lost the moment the link drops (P7). Owner, 2026-12-13 ("20 s is way too long")                                                                                                    |
| The look (mockups in `docs/specs/48-prelaunch-fixes/`, branch `exp/48-prelaunch-mockups`) | **Picked as shown:** `v1.0.0` small and grey, bottom-right of the home page; Ready greyed with a grey "Waiting for the video to connect…" under it (`mockup-page-connecting-*.png`). Owner, 2026-12-13 ("This is okay") |

## Cost and abuse (the 5 questions)

- **Cost:** a refused check, connection or failed bot check costs no storage writes and no counter objects
  (P1, P2, P4); a stopped network writes one row per 10 minutes. Each refused request still costs one Worker
  request (no domain), now capped at 60 a minute per address.
- **Finding things:** unchanged (codes, wrong-code limits #11/#40).
- **Bothering the partner:** a stranger can't end your booth (P6); your partner can't swap photos (P9) or make you
  re-upload in a loop (P8).
- **Growth:** the in-memory counts are per Cloudflare location (that's how the binding works), so a spread-out
  attack gets more; the stored limits behind them still hold.
- **Many at once:** the binding counts are approximate under bursts (Cloudflare says so); the stored 10-minute and
  daily limits stay exact.

## Test plan

| Promise | Tests                                                                                                                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | realtime `prelaunch48.test.ts` (fake answers write nothing; the 11th in a minute stopped; a real pass still works)                                                        |
| P2      | realtime `prelaunch48.test.ts` (the 31st check in a minute refused without a counter object; IPv6 refused higher up writes nothing below; no rejoin lookup for strangers) |
| P3      | realtime `deploy44.test.ts` (settings and the 61st / 301st request)                                                                                                       |
| P4      | realtime `prelaunch48.test.ts` (rejoins write nothing; the takeover ends the old pass)                                                                                    |
| P5      | realtime `windows.test.ts` (the day carried across windows), `prelaunch48.test.ts` (501st asks for the bot check)                                                         |
| P6      | realtime `prelaunch48.test.ts` (31st stranger check told busy; the couple still seated; strangers' WebSockets; the room leaving memory; the couple's wait)                |
| P7      | web `RoomView.harden42.test.tsx` (Ready greyed until connected), `RoomView.pick.test.tsx` (lost when the link drops or fails; not after a reload)                         |
| P8, P9  | web `photoExchange.test.ts`                                                                                                                                               |
| P10     | web `app/page.test.tsx`                                                                                                                                                   |
| P11     | realtime `deploy44.test.ts`                                                                                                                                               |

## Changes

- 2026-12-13: drafted.
- 2026-12-13, the owner's questions: flood 120 → 60 a minute (one address can't use the day up), rejoins 5 → 20 a
  minute (bad internet), Pick's 20 s timer replaced by "lost when the link drops", P8 counts only full sends.
  Agreed.
- 2026-12-13, while building: the Pick sketch's "Shoot again" was wrong (Pick has no way back to Shoot, #18 P9):
  lost photos look as in #42, you pick from the rest, and they arrive if the video comes back. P2's per-minute
  limit covers code checks and connections without a pass together (a connection without a pass was counted in
  both before). The tests: Cloudflare's in-memory limits are roomy, with the real ones (read from `wrangler.jsonc`)
  swapped in for the tests of those limits.
- 2026-12-13, the independent review (fixed, each with a failing test first): a stranger's WebSocket still used the
  couple's time through its "hello" (now marked as a visitor's until it sits down); the IPv6 "3 calls, not 6"
  saving let a refusal at the floor or building write a new household counter each time (back to looking at every
  level first: the promise is now "refused higher up writes nothing below"); the strangers' count lived only in
  memory (now in the room's usage); P8 counted a send when handed to the connection, not when it arrived (now on
  the partner's confirmation, plus 4 tries in all); the receiving side's cap is also on copies started (4); the
  couple's "try again at" no longer includes the strangers' hour. Accepted: a couple past 20 rejoins a minute
  reconnects as if new, so on a full booth (their old connection not yet gone) it may count as one of the strangers'
  30 (very rare).
