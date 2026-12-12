# 40: Server limits that hold (hardening, part 1 of 3)

**Status:** Implemented in #40 · **PR:** #40 · **Tag:** `progress/40-server-limits`

## Goal

Our realtime server runs on Cloudflare's free plan, with three daily allowances shared by everyone: **100,000
requests**, **13,000 GB-s of server time** (a room's server being awake) and **100,000 storage writes**. When any
runs out, Magnolia stops working for everyone until 00:00 UTC (no bill: the free plan just stops). Two audits
(2026-12-11) found ways for one person to use them up. This PR closes them, makes refusals cheap, protects dates
already in progress, and logs every refusal so the limits can be tuned on real traffic after the deploy.

Part 2 (#41) is what couples would hit in the website; part 3 (#42) is the deploy.

## Promises

**Server time**

- **P1. Rooms can't be kept awake by a drip.** Each message a room receives, and each visit while someone's
  connected (a code check, a connection), counts the time it keeps the room awake: the time since the room's
  previous one, at most **10 s**. A room may be kept awake at most **20 minutes in each hour** (counted from its
  first message) and **60 minutes in all**. Past the hour's 20 minutes, the room closes its connections with "This
  room has been very busy. Please come back in N minutes." (the website shows it), and it isn't removed while
  it waits. Past 60 minutes (or an hour's limit that would outlast the booth's 8 hours) the booth ends: "This room
  has ended", start a new one. Replaces "wake-ups per seat per hour", which a message every 9 s never triggered.
  - Attack: a message every 9 s from someone alone: cut off after 20 minutes awake. A code check every 12 s on
    your own booth: the same.
  - Boundary: 20 min of awake time: still open; one more message past it: closed. A burst of 100 messages within
    a second counts about 1 s, not 100 × 10 s.
  - Real use: a date's messages come in short bursts (picking, Ready, the shoot); the logs (P10) will show real
    numbers and these get tuned.

**Requests and storage writes**

- **P2. Saying "please do the bot check" is cheap, and repeat offenders are stopped.** Past **50** code checks
  from one network in 10 minutes, a check without a bot check is refused **without writing anything** (it reads
  the count instead of adding and giving back). Bot checks that **fail** are counted on their own: **100** in 10
  minutes from one network, or **5** from one device. That device gets no code checks and no room creation for 10
  minutes; that network, for 10 minutes, needs a passed bot check for every code check and new room, and its
  made-up answers are refused without being counted again (a campus or phone carrier's real people still get
  through). (A _missing_ bot check isn't counted: it's the website's normal first try on a busy
  network, and counting it would pause a whole campus.) Plus at most **30 code checks a minute** and **500 a day** per network (IPv6 floor 2,000, building
  10,000; reloads and reconnects with a rejoin pass don't count).
  - Attack: 25,000 tokenless checks used to cost 2 writes each (add, give back); now none. Made-up bot-check
    answers cost a write each until 100, then none. A limiter's cleanup alarm is set once (it used to move, a write,
    with every new counter).
  - Replaces: failed bot checks counted only per network (20 per 10 min), which let one person's broken browser
    block a whole campus (first audit).
- **P3. Daily caps, and junk costs nothing.** A WebSocket join is checked for a valid room code and device ID
  **before** anything is counted or saved. Connections per network: **30 a minute and 2,000 a day**. Someone
  coming back with a pass (the website's code check, or a rejoin into their own booth) **doesn't count** against
  the network (first audit: a campus Wi-Fi blip locked couples out). One seat may sit down at most **60 times an
  hour**. The room no longer saves its details or budgets when nothing changed, and sets its alarm only when the
  time changes.
  - Attack: badly formed codes or device IDs cost no writes; a well-formed made-up code is a wrong guess (counted
    like one: a code check and a wrong code); a reconnect loop is stopped at 60 an hour.
  - Real use: a date uses 5–20 connections; 2,000 a day per network leaves room for a busy campus.
- **P4. IPv6 can't make one person look like thousands.** For IPv6, every counted action (rooms created, code
  checks, connections, failed bot checks) adds to three counters at once: the household (/64, the limits above),
  its floor (/56: **4×** those limits) and its building (/48: **20×**). Over the floor or building limit, the
  action needs the bot check (room creation already does; past those limits it's refused). IPv4 is unchanged.
  - Attack: rotating through a /48's 65,536 households now hits the building's limit in about a minute.
  - Real use: a home is one household; a big shared network (a campus, a carrier) at worst sees a bot check.
- **P5. The brake keeps dates going.** Once Cloudflare's own figures for today reach **90%** of any allowance,
  the server stops **new** rooms and **new** code checks ("Magnolia is very busy today. Please try again after
  HH:MM.", the local time of 00:00 UTC), while everyone already in a room carries on, and so does joining a booth someone is
  already in (your partner waiting for you). Each copy of the server keeps
  the figures in memory and reads Cloudflare's usage analytics (a read-only token, set at the deploy) at most every
  5 minutes (not one shared object: asked on every check, it would itself stay awake all day, ~80% of the server
  time). Without the token (on your laptop, in tests) the brake is off. The query itself is written at the deploy
  (#42), where its field names can be checked against the real account (Cloudflare's docs don't list them); #40
  builds the brake and tests it with fake figures.
  - Boundary: 89.9%: open; 90%: new rooms refused; 00:00 UTC: open again.
  - If the figures can't be read: the brake stays as it last was (it never blocks on its own).

**Safety on the real site**

- **P6. Test values are refused on the real site.** When the server is reached at any address other than your
  own machine (`127.0.0.1` / `localhost`, on any device you work from), it refuses to run ("not configured") with
  Cloudflare's public test bot-check keys (`1x…AA`, `2x…AA`, `3x…AA`) or a salt shorter than 32 characters or
  equal to the example one.
- **P7. A silent connection can't block your partner from coming back.** A full room lets one extra connection in
  for 10 s to say hello (your partner back with their seat key while their old connection still looks alive). If
  a new one arrives while that slot is held by someone who hasn't said hello, the silent one is closed and the
  newcomer gets the slot (first audit).

**Small fixes**

- **P8.**
  - Request bodies are read with a hard stop at 8 KB, even when the size header is missing or lies.
  - A remembered colour the server doesn't know (e.g. Yellow, removed in #36) is ignored, and you get the seat's
    colour, instead of being disconnected.
  - Someone taking over a seat doesn't inherit the previous person's local time.
  - Wrong codes are counted per device **and network** together, so a stranger who learns your device ID can't
    lock you out from elsewhere.
  - The worst-case connection record stays under Cloudflare's 2,048-byte limit (tested).

**Seeing it on real traffic**

- **P9. A log line every time a limit says no:** `{"event":"limit","limit":"<name>","scope":"device|network|
floor|building|seat|room|global"}`, for every limit above and the existing ones (rooms per device and network,
  wrong codes, code checks, rejoins, connections, message speed, size and hourly budget, the hello timeout, the
  change gaps).
- **P10. A summary line when a room ends:** `{"event":"room-ended","openMin","awakeSec","messages","writes",
"reconnects","endedBy"}`, so the real cost of a date replaces the estimates.
- Neither line contains an IP, a device ID, a room code or a name (tested).

**Docs**

- **P11.** DESIGN §7 (the tightest allowance, the two request pools, alarms count as writes), the `limits.ts`
  comments, and the stale SECURITY.md rows (from the first audit) say what's true.

## Not in scope

- #41: the website (stuck on Pick, phone controls, a dead camera, dragging, partner abuse, the photo re-send cap,
  test gaps). #42: the deploy (`workers.dev` off, custom domain, the edge rate-limit rule, static room pages, a
  staging server, security headers, log privacy (device ID out of the WebSocket address), GitHub settings, the
  analytics token for P5).
- Measuring the rate-limit counters' own server time (only visible on the real Cloudflare: #42).
- Making server time impossible to use up: see Cost and abuse.

## Later: analytics (so the limits get tuned on real numbers)

What #40 gives, and what's left for after the deploy:

| When                      | What                                                                                                                                                                                                                                                                         | Answers                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| #40 (now)                 | Server log lines: P9 (each refusal) and P10 (each room's summary)                                                                                                                                                                                                            | Which limits fire and how often; what a real date costs (awake time, messages, writes)                             |
| #42 (deploy)              | Turn on Cloudflare's Workers Logs (`observability` in `wrangler.jsonc`) so the lines are kept and searchable; check its free daily cap and how long it keeps them; the read-only token for P5                                                                                | Without this the lines from #40 go nowhere                                                                         |
| #42 (deploy)              | Cloudflare's dashboard (no code)                                                                                                                                                                                                                                             | Daily totals against the three allowances                                                                          |
| After the deploy (own PR) | PostHog (free 1M events a month, no card; check again then): website events with no names, codes or IPs: booth created, partner joined, camera on, a shoot finished, a strip downloaded, the call's size (720p/1080p), "couldn't connect video" shown, a limit message shown | Where couples drop off; how often video fails (whether the relay is worth it); whether real couples hit the limits |
| About a week after launch | Tune the limits from the above: room awake time (P1), connections a day (P3), the IPv6 multipliers (P4), the brake level (P5)                                                                                                                                                | Write each change in this spec's Changes log                                                                       |

## Decisions

| Question                        | Answer (and who decided)                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Brake level                     | 90% (user, 2026-12-12)                                                                                         |
| Connections per network per day | 2,000 (user, 2026-12-12)                                                                                       |
| IPv6 wider groups               | /56 at 4× and /48 at 20× the household limits; over them, the bot check rather than a block (user, 2026-12-12) |
| Logs now, analytics later       | Server log lines in #40; PostHog after the deploy (user, 2026-12-12)                                           |
| Room awake limits               | 20 min an hour, 60 min in all (user, approved with the spec, 2026-12-12)                                       |
| Code checks per network per day | 500 (IPv6 ×4 / ×20), now rather than after the logs (user, 2026-12-12)                                         |

## Cost and abuse (the 5 questions)

- **Cost:** never a bill (free plan, no card, no relay). A refusal writes nothing (asking for a bot check, a
  stopped device or network, a full counter, a badly formed code). It still costs requests: 1 to the server and
  1–5 to the counters (IPv4: device + network; IPv6: device + household, floor, building), so a flood of refusals
  from one address is stopped only by the edge rate-limit rule at the deploy (#42). A counted IPv6 action writes
  its three counters (household, floor, building) instead of one, and a successful IPv6 room creation makes ~10
  counter requests (each level looked at, then counted). The brake reads Cloudflare's figures at most every 5
  minutes (outside our allowance).
- **Closed after the review (the user):** wrong-code checks under the free 50 cost ~2 writes each, so a handful
  of addresses could have used up the day's writes; a daily cap of 500 code checks per network (IPv6 floor 2,000,
  building 10,000) bounds it at ~1,000 writes a day per address. A couple uses 2–5; the logs (P9) show if real
  networks reach it.
- **What still can't be prevented on the free plan:** someone passing the bot check by hand for many rooms. With
  P1, each room can burn at most 60 awake minutes a day (450 GB-s), so using up the day's 13,000 GB-s takes about
  **26 rooms**, each needing a bot check, from different devices and networks (30 rooms per device, the network
  limits). Before #40 it took 4 rooms and 4 clicks. P5 then stops new rooms at 90%, but rooms already open keep
  their allowance. Going further would mean a paid plan or closing the busiest rooms at the brake: left for
  after real numbers.
- **Finding things:** nothing new to find; the logs hold no IPs, device IDs, codes or names.
- **Bothering the partner (accepted):** awake time is the room's, so someone with the code (a leaked code, or a
  partner) can use it up by connecting or checking over and over, closing the booth for the hour, or ending it.
  The way out is the same as for any leaked code: a new booth (a new code).
- **Bothering the partner:** P7 stops a stranger with the code from blocking your partner's return.
- **Growth:** at 10× the dates, the logs and Cloudflare's figures show it before the brake; the brake protects
  dates in progress either way.
- **Many at once:** counters live in Durable Objects (one at a time), so limits hold under races; each server
  copy reads the brake's figures on its own (a few reads per 5 minutes in all).

## Test plan

| Promise | Tests                                                                                                                                                        |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1      | realtime: a 9 s drip cut at 20 min; a burst counts ~1 s; 60 min a day; the message shown                                                                     |
| P2      | realtime: past 50 a tokenless check writes nothing (storage write count), 100 failed per network / 5 per device block, 30 a minute                           |
| P3      | realtime: junk codes write nothing; 2,000 a day; passes not counted; 60 seatings an hour; no write when unchanged                                            |
| P4      | realtime: rotating /64s inside one /48 hits the building limit; a lone household unaffected; IPv4 unchanged                                                  |
| P5      | realtime with fake figures: 89.9% open, 90% new rooms refused, rooms in progress carry on, 00:00 UTC open, figures unreadable                                |
| P6      | realtime: test keys and short salt refused on a real host, accepted on 127.0.0.1                                                                             |
| P7      | realtime: a silent connection is closed for a newcomer; a real hello isn't                                                                                   |
| P8      | realtime: no-length body over 8 KB refused; unknown colour falls back; takeover clears time; wrong codes per device+network; worst-case record < 2,048 bytes |
| P9, P10 | realtime: a line per limit; the room summary; no IP, device ID, code or name in any line                                                                     |
| P11     | docs                                                                                                                                                         |

## Changes

- 2026-12-12, before the tests: only _failed_ bot checks are counted (a missing one is the website's normal first
  try; counting it would pause a busy campus); the brake's figures are kept per server copy, not in one shared
  object (that object would stay awake all day); the analytics query is written at the deploy.
- 2026-12-12, after the independent review (each with a failing test first): visits (code checks, connections)
  count toward a room's awake time, not just messages (a check every 12 s kept a room awake for free); 60 minutes
  ends the booth instead of "come back in 22 hours" (it ends at 8 hours anyway); a network stopped for made-up bot
  check answers still lets a real pass through (campuses, phone carriers); a limiter's cleanup alarm is set once
  (a write saved per new counter); under the brake, joining a booth someone is already in still works (a date in
  progress); "any hour" is each hour from the room's first message; the cost claims corrected; still open: wrong-code
  checks' writes from many addresses (see Cost and abuse).
- 2026-12-12, the user: 500 code checks a day per network now, not later ("make the assumption now and see what
  the logs say").
