# 94: Rooms no longer lock after 20 minutes of play, with a warning before time runs out

**Status:** Draft (spec only, for the owner's review) · **PR:** #94 · **PR title:**
`fix: rooms no longer lock after 20 minutes of play, with a warning before time runs out` · **Tag:**
`progress/94-room-time-limit`

## Goal

The owner, playing live, usually during Stacked: "This room has been very busy. Please come back in about 40
minutes". Playing keeps a room awake almost non-stop, so #40's **20 awake minutes an hour** locked a couple out for
the rest of the hour after 20 minutes of play. This PR lets a room be awake for **2 hours** in all (the hour limit
effectively off), warns both of you **5 minutes before** that time runs out, and ends the room on a clear page when
it does. The time left comes from the server, which is the only one that knows it.

Words used below:

- **Awake time:** the server time a room uses (#40 P1). Each message the room gets, and each visit while someone's
  connected (a code check, a connection), counts the time since the room's previous one, **at most 10 s**
  (`awakeGapMs`). A quiet room sleeps, so the clock **stops while nobody does anything**: keep-alives are answered by
  Cloudflare without waking the room and count nothing.
- **Time left:** 2 hours minus the room's awake time so far, in whole milliseconds, never below 0.
- **The note:** the chip "5 minutes remaining in this room", centred under the top bar.
- **The timer:** the small pill in the top bar with a clock and the time ("4:54"), no words.
- **Goo:** the note turning into the timer as liquid blobs, through an SVG "goo" filter (metaballs: blurred shapes
  sharpened again so close ones melt together). The mockup's variant b.

## What we found

- `packages/shared/src/limits.ts`: `roomAwakeMsPerHour` = 20 min and `roomAwakeMsPerDay` = 60 min.
- `apps/realtime/src/room.ts` `chargeAwake`: each message charges `min(gap since the last, 10 s)`; each visit
  (`chargeVisit`) charges the full 10 s. Past 20 min in the hour, `busyUntil` is the hour's end and `closeBusy`
  closes everyone with "Room busy N" (code 4030): the website says "This room has been very busy. Please come back
  in about N minutes" and the booth stays locked until then. That's the owner's message.
- Past 60 min in the day window, `busyUntil` is the day window's end, 24 h after the room's first charge: always
  after the booth's 8-hour end, so `closeBusy` ends the booth ("Booth very busy", code 4008, retired as "ended"),
  and the website shows the plain "This room has ended". **This still holds at 2 h** (the day window is 24 h, the
  booth at most 8), so the day limit is in practice "2 awake hours per booth", and reaching it always ends the
  booth. Kept, with the new end page.
- The hour limit at 60 min is **not quite off**: a visit charges a full 10 s even if the room was already awake, so
  an hour of non-stop play with reconnects in it can pass 60 min "in the hour" near the hour's end (each reconnect is
  a code check and a connection: 20 s). It would then lock the room until the hour's end (seconds to a few minutes)
  with the old "very busy" page. See Decision D1.

## Sketches

Laptop (1280 × 800), the last 5 minutes, as in the mockup (round 3):

```
┌────────────────────────────────────────────────────────────────────────┐
│ Magnolia                              [Leave] [Room KUQ-VN4 ⛓] [☾]    │   top bar
└───────────────────(◷ 5 minutes remaining in this room)─────────────────┘   the note (6 s)
                               ↓ goo, 1.2 s
┌────────────────────────────────────────────────────────────────────────┐
│ Magnolia          (Stacked's 1…10)    [◷ 4:54] [Leave] [Room …] [☾]    │   the timer
└────────────────────────────────────────────────────────────────────────┘
        last minute:                      [◷ 0:59]  red, a gentle pulse
```

Phone (390 wide): the note centred under the bar; the timer hangs from the bar's bottom right.

```
┌──────────────────────────────┐
│ Magnolia   [⇥] [KQT-SG3 ⛓][☾]│
└───────────────────(◷ 0:59)───┘
```

The end page (both screens, and anyone opening the link later):

```
                 (◷)
   This room has reached its time limit
      Create a new room to continue
               [Return]                 → "/"
```

## Matching the mockup

Mockup branch **`exp/room-time-warning-mockups`** (commit `ff732cd`, round 3; never deleted), code in
`apps/web/src/features/mockup-room-time/`: `RoomTime.tsx` (`Note`, `Pill`, `PillPhone`, `TimeUp`, `PULSE_CSS`,
`NOTE_MS` = 6 s), `transitions.ts` (the `goo` branch of `runTransition`, `TRANSITION_MS` = 1.2 s, the reduced-motion
fade), and where they sit in `RoomView.tsx`'s top bar. The pages the owner chose from are round 3's screenshots
(lobby, Stacked and Doodle with the note (A), the timer (B) and the red last minute (B1), the end page, and the
transitions sheet; laptop and phone, light and dark). They're copied into `docs/specs/94-room-time-limit/` with
the build.

Carried over as they are: the note's words, chip and placement (laptop and phone); the timer's sizes, colours, clock
icon, `tabular-nums` and its `aria-label` ("About N minutes left in this room"); the phone timer's spot and look;
the red and `rt-pulse` (1.6 s) with its reduced-motion rule; the goo transition's shapes, timings and filter; the end
page's badge, words and button. Only the pretend countdown is swapped for the room's real time left. **Not carried
over:** the other four transitions, the toast (C), the Mockup controls panel and its localStorage switches.

## Promises

- **P1. A room may be awake 2 hours in all; the hour limit is effectively off.** `roomAwakeMsPerDay` = **7,200,000
  ms (2 h)**, `roomAwakeMsPerHour` = **3,600,000 ms (60 min)**; the booth's 8 hours (`maxSessionMs`), the 10 s
  `awakeGapMs` and how awake time is counted are unchanged.
  - Positive: a message every 9 s for **61 minutes** (about 61 awake minutes) leaves the room open, with no "very
    busy" close; so does 1 h 59 min of it spread over 3 clock hours.
  - Boundary: exactly 2 h of awake time: still open; the next message past it: the room ends (P5). In one hour,
    exactly 60 min: still open.
  - Attack / cost: a message every 9 s from someone alone (#40's drip) is cut off at 2 h of awake time (was 60 min),
    so one room costs at most ~900 GB-s of server time (was ~450). See the Cost section.
  - Unchanged: #40 P1's other cases (a burst of 100 messages in a second counts about 1 s; a stranger's looks don't
    use the couple's time, #48 P6).
- **P2. The room tells both screens the time left, only in the last 5 minutes, at no extra cost.** Once time left
  is **5:00 (300,000 ms) or less**, the room adds the time left to what it already does:
  - on the charge that brings it to 5:00 or less, a `time-left` message `{ ms }` to **every seated connection**;
  - on each later charge (a message or a visit), again, **at most one a second** (held in the room's memory only);
  - in `welcome` (`timeLeftMs`), for someone who joins or reconnects in the last 5 minutes.
  - Cost: **no alarms, no timers, no storage writes, no new incoming messages**: it's sent only while the room is
    already handling something, so it never wakes the room or keeps it awake. Outgoing WebSocket messages aren't
    billed as requests. At most ~300 small messages to each screen over the 5 minutes (one a second), usually far
    fewer (one per charge).
  - Negative: with more than 5:00 left, nothing is sent and `welcome` has no `timeLeftMs` (the wire is as before).
  - Boundary: 5:00 exactly: sent; 5:00 and 1 ms: not. A second charge within 1 s of the last update: no update; at
    1 s: one.
  - Attack: a client can't extend or set the time: nothing it sends changes the room's awake time except by using
    it; a `time-left` (or any unknown message) from a client is "Unrecognized message" and changes nothing; reloads
    and reconnects keep the room's awake time (it's kept in the connections and the room's details, as since #40).
    The only test hook (P8) works only on the browser tests' own servers.
- **P3. The note, then the timer (both screens).** When a screen first learns it's in the last 5 minutes (a
  `time-left`, or `welcome`'s `timeLeftMs`), the note **"5 minutes remaining in this room"** (exactly those words,
  with a clock icon) appears centred under the top bar, over the page (nothing moves), as in the mockup on laptop
  and phone. **6 s** later it turns into the timer with the **goo** transition (done within **1.2 s**). The timer
  shows only a clock icon and the time as m:ss ("4:54"); its accessible name is "About N minutes left in this room"
  (N rounded up, at least 1). On a laptop it's in the top bar before Leave; on a phone it hangs from the bar's
  bottom right. It shows on every step of the room (lobby, the photobooth's steps, every game, Doodle).
  - Boundary: the note shows once per page load: a reload in the last 5 minutes shows it again, then the timer (the
    mockup's order; see D4).
  - Negative: no note or timer with more than 5:00 left; none on the pages before you're in the room.
- **P4. The timer counts honestly: it counts down while the room is active and stops when it's quiet.** The screen
  shows `ms − min(time since that update arrived, 10 s)` from the room's latest update, rounded down to the second,
  never below 0:00. So while you're playing (the room hears something at least every 10 s) it counts down second by
  second like a clock; when both of you go quiet it **stops** within 10 s of the room's last update (the room has
  stopped counting too) and stays put until the next message, which re-syncs it to the room's own number. It never
  counts time the room didn't.
  - Positive: updates 1 s apart from 4:54 count 4:54, 4:53…; no update for 30 s: it shows (last − 10 s) and stays.
  - Boundary: at 0:00 it stays at 0:00 (red) until the room ends it (P5): the screen never ends the room itself.
  - Re-sync: a new update replaces the count (it may move by a second or so either way: network delay, a visit's
    10 s).
- **P5. The last minute is red.** Under **1:00** (0:59 and below), the timer turns red (the mockup's `destructive`
  colour) with the gentle pulse (`rt-pulse`, 1.6 s a cycle); with **prefers-reduced-motion**, steady red, no pulse.
  - Boundary: 1:00: not red; 0:59: red.
- **P6. When the 2 hours are used up, the room ends on its own page (both screens).** The room closes every
  connection with a new close code, **`timeLimit` (4031)**, and retires its code as **"time-limit"** (the same one
  write as today's "ended"). Both screens show: the clock badge, the title **"This room has reached its time
  limit"**, the words **"Create a new room to continue"** (no full stop) and one yellow button **"Return"** going to
  **"/"**. Anyone opening the room's link or code later (within the day an old code is remembered) gets the same page
  (the check answers a new problem, `room-time-limit`, HTTP 410, not counted as a wrong code). The room is forgotten
  on that browser, as for an ended room.
  - Negative: every other ending keeps its screen: "This room has ended" (8 hours, empty, #32), "Your seat was
    taken", "Open somewhere else", "Too much activity", "Lost connection", and "This room has been very busy" for the
    hour limit (if it ever fires: D1) and for strangers' looks at a full booth (#48 P6).
  - Boundary: the charge that takes awake time past 2 h ends it, whether it's a message or a visit.
- **P7. With prefers-reduced-motion, the note becomes the timer by a plain 300 ms fade** (the note fades out while
  the timer fades in; no blobs, no filter), and the last minute is steady red.
- **P8. A test-only head start, failing closed.** So the browser tests don't need 2 real hours, a room on the browser
  tests' fast clock (#75 P4: `E2E_FAST_CLOCK` exactly "true" **and** a loopback address) may ask at creation to start
  with some awake time already used, so that time left starts at one of **5:02, 1:02 or 0:12** (only those). On any
  other server, or any other value, it's ignored, with nothing said; the real site never has it (the same rule and
  tests as #75 P4 and #85 P15).

## Message limit check (the owner's item 5)

`seatMessagesPerHour` is **1,000 messages per seat per hour** (kept in memory, carried across reconnects); past it
that seat is closed with "Too much activity". Counted from the real code (every place the website sends a room
message, each game's timings in `packages/shared`), per seat, for an hour of non-stop play:

- **What counts:** every message that reaches the room once you're seated. **Keep-alives don't** (the bare `"ping"`
  every 25 s is answered by Cloudflare's auto-response and never reaches the room). Nothing is sent while you move a
  slider, the dial or Stacked's count; the games' 100 ms timers only redraw the screen; the paced choices (pick,
  layout, frame, settings, your time) go at most one per 350 ms, with at most 3 resends of a refused one.

| Activity                     | Messages                                                           | Round / cycle                       | Realistic an hour | Fastest honest an hour |
| ---------------------------- | ------------------------------------------------------------------ | ----------------------------------- | ----------------- | ---------------------- |
| Lobby                        | 1 per pick, Random or Ready                                        | as you click                        | 10–60             | ~150                   |
| Video setup (per connection) | announce, offer/answer, 2–8 candidates, end                        | once per (re)connection             | 5–15 each         | ~30                    |
| Photobooth (Layout → Done)   | ~12–25 a cycle (layouts, Readies, picks, frames; photos go direct) | ~2.5 min; fastest 45–60 s           | **~360**          | **~720–1,200**         |
| Colour Match                 | 2 a round (lock, Next) + settings, Ready, Again a match            | ~25 s; a sprint (see 1 s) ~5 s      | **~320**          | **~1,300–1,400**       |
| Dialed In                    | 2 a round + the same a match                                       | ~25–30 s; sprint ~8–9 s             | ~260–300          | ~750                   |
| Suit Yourself                | 1 a card on your turn + Again                                      | a pick every ~5.5 s, half the turns | ~330              | ~650–750               |
| Stacked                      | 2 a round, 10 rounds + Ready, Again                                | ~30 s; sprint ~12 s                 | ~240              | ~550                   |
| Doodle (the room only)       | its connection setup, Ready per Finish / Keep drawing / Lobby      | strokes go direct, never the room   | 10–20             | ~40                    |

(Round lengths combine the games' timing constants with assumed human think and reaction times: medium confidence.
The room's own summary line counts messages per room, the way to check this on real dates after launch.)

**Finding.** Normal play stays at **100–450 an hour**, well under 1,000. But two fast, honest sprints go over it:
**Colour Match mashed through at "see 1 s"** (~1,300–1,400) and **the photobooth cycled fast while trying layouts
and frames** (~1,000–1,200). Until now the 20-minute hour limit hid this: a room closed after ~20 minutes of play,
by which time a sprinting seat had sent only ~450–500. **With the hour limit off (P1), a sprinting couple could hit
"Too much activity" after about 45 minutes of Colour Match.** (Also, a seat's hour starts when it sits down, not
with the room's, so even before this PR a late-joining partner could reach ~850–1,000.)

**Proposal (not changed without the owner's OK, D3): 2,000 messages per seat per hour.** Cost: 2 seats × 2,000 =
4,000 incoming messages an hour = **200 requests an hour** per room (20 messages = 1 request), and a room is awake
at most 2 h, so **at most ~400 requests per room** in its life (was 2 × 1,000 × 1 h / 20 = ~100). The requests
allowance is **100,000 a day**: it would take **~250 rooms** at the flat-out maximum to use it, while server time
runs out at ~14 (the Cost section), so server time stays the first limit and the brake covers both. The per-second
flood limit (20 a second, bursts of 50) is unchanged. An honest sprint (~1,400) keeps about 30% headroom.

## Not in scope

- The other four transitions (drip, ripple, slide, bubble), the toast (option C) and the mockup's control panel.
- Changing `seatMessagesPerHour` (see the findings and D3; only with the owner's OK).
- A way to buy or add more time; any change to the 8-hour booth, the brake, or strangers' looks (#48 P6).
- Counting alarms' own server time as awake time (they're short and rare; unchanged since #40).

## Decisions

| #   | Question                                                                                                                                                                                                                            | Answer (and who decided)                                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| —   | The limits, the warning, the end page, time from the server                                                                                                                                                                         | 60 min an hour, 2 h in all, 8 h booth unchanged; note → goo → timer, red last minute, the end page's words (the owner, final, before the spec)                                                           |
| D1  | The hour limit at 60 min can still fire after an hour of non-stop play with reconnects in it (each visit counts a full 10 s), locking the room for the rest of the hour with the old "very busy" page. Keep it at 60, or remove it? | **Recommend removing the hour check** (truly off: the 2 h cap already bounds a room, and the 8 h booth bounds the window). Until you answer, the spec keeps your 60 min.                                 |
| D2  | At the cap, does the booth end (as today), or pause until some window resets?                                                                                                                                                       | Ends (the owner: "Keep that, with the new end page"). The day window (24 h) always outlasts the booth (8 h).                                                                                             |
| D3  | `seatMessagesPerHour` (1,000 per seat): fast Colour Match and photobooth sprints can pass it once the hour limit is off                                                                                                             | **Recommend 2,000** (~400 requests per room at most; server time still runs out first). Not changed until you say; if no, keep 1,000 and accept "Too much activity" for a sprinting couple after ~45 min |
| D4  | A reload in the last 5 minutes: the note again, or straight to the timer?                                                                                                                                                           | **The note again, then the timer** (picked as closest to the mockup, which always shows the note first; costs nothing). Tell us if you'd rather it go straight to the timer.                             |
| D5  | The timer's updates: on every charge, or at most one a second?                                                                                                                                                                      | **At most one a second** (builder's pick: the screen's count matches the room's to within a second, and a busy game doesn't send a reply for every message).                                             |
| D6  | The stats' `ended_by` for this case                                                                                                                                                                                                 | **Stays `busy`** (builder's pick: the stats keep one name for "used its awake time"; the server log too).                                                                                                |

## Cost and abuse (the 5 questions)

- **Cost.** Server time is the tightest free allowance: **13,000 GB-s a day**; a room awake for an hour uses
  **~450 GB-s** (128 MB × 3,600 s), so the whole site has about **28 active room-hours a day**. At the new 2 h cap,
  one room can use ~900 GB-s, so about **14 rooms** playing non-stop for their full 2 hours would use the day (at
  60 min it was ~28). Normal dates are far under that (a room sleeps ~10 s after its last message). The **brake
  stays at 90%**: at 11,700 GB-s, no new rooms or code checks until 00:00 UTC (rooms in progress carry on, and can
  each use at most what's left of their 2 h). Past 100% Cloudflare refuses requests until 00:00 UTC: **downtime,
  never a bill** (free plan, no card). Someone who wants to burn the day by hand now needs ~14 rooms' worth of bot
  checks and 2 hours of keeping each awake (was ~26–28 rooms at 1 hour): twice as easy, still hours of work, and the
  brake still stops it at 90%. The warning itself: **0 extra incoming messages, 0 wake-ups, 0 alarms, 0 writes**
  (P2); the end is the same one retire as today's "ended" (a delete, the note, its alarm). Requests: unchanged
  (100,000 a day; 20 incoming messages = 1 request).
- **Finding things.** Nothing new to find: time left goes only to seated connections (never a stranger still saying
  hello, never the code check); a stranger checking a code after the cap learns only "time limit" instead of
  "ended" (they already had the code).
- **Bothering the partner.** Awake time is the room's, so one person can use it up by keeping the room awake
  (either of you can, as since #40; a stranger can't, #48 P6). Both screens see the same warning and the same
  end. Nobody can add or hide time for the other (P2's attack case).
- **Growth.** The updates are per room and per charge, so they grow with play, not users; 4-person rooms get the
  same one-a-second update per connection. The 14-rooms-a-day capacity is the real limit: at 10× or 100× the users
  that's what runs out first (as the DESIGN's free-vs-paid note says, a launch-time decision).
- **Many at once.** Two screens, two tabs, a reconnect at 4:59: each gets the room's one number (from `welcome` or
  the next update); the room decides the end once, for everyone (closed, then retired, in one handler). Both of you
  pressing something at the instant time runs out: the first charge past 2 h ends it, the other message is never
  handled.

## Test plan

Tests first, shown failing; literal numbers from this spec, never the code's constants.

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | realtime `roomTime94.test.ts` (pretend clock): 61 min of a message every 9 s stays open; 1 h 59 min over 3 hours stays open; exactly 7,200,000 ms open, the next message ends it; 60 min in an hour open; shared `limits` literals (3,600,000 and 7,200,000 ms). #40's awake tests updated on purpose, each with a "(#94 P1)" note                                                                                                                                                                                                          |
| P2      | realtime `roomTime94`: no `time-left` and no `timeLeftMs` above 5:00; the one at 5:00 (boundary 5:00 and 5:00 + 1 ms) to both seats; later charges at most one a second; `welcome.timeLeftMs` on a reconnect; `storage.put`/`setAlarm` counted (spied) over the last 5 minutes: no more than without the warning; no alarm moved; a client's `time-left` is "Unrecognized message" and the time left is unchanged; reconnect keeps the time                                                                                                 |
| P3      | web component `RoomTime94.test.tsx` (fake timers): the note's exact words, then the timer after 6 s, "4:54"-style text with no words, the accessible name; both placements rendered; none above 5:00. e2e `roomTime94.spec.ts` (Chromium + Firefox locally, two people): the note on both screens, then the timer                                                                                                                                                                                                                           |
| P4      | web unit `roomTimeClock94.test.ts`: counts down with updates, stops 10 s after the last update, re-syncs, never below 0, never ends the room itself                                                                                                                                                                                                                                                                                                                                                                                         |
| P5      | web component: 1:00 not red, 0:59 red with the pulse class; reduced motion steady (the CSS rule); e2e: the timer red at a 1:02 head start after 2 s of play                                                                                                                                                                                                                                                                                                                                                                                 |
| P6      | realtime `roomTime94`: close code 4031 to everyone, retired "time-limit", a later check answers `room-time-limit` (410, not a wrong code); #40's "ends instead of come back in 22 hours" updated. web `RoomView` component: the end page's badge, exact title and words (no full stop), one "Return" to "/", other endings unchanged; `connection` unit: 4031 and `room-time-limit` end as "time-limit" and forget the room. e2e: both screens get the end page at a 0:12 head start; a reload shows it too; accessibility scan of the page |
| P7      | web component (matchMedia mocked): a 300 ms fade, no goo layer; e2e with `reducedMotion: "reduce"`: no goo filter in the page during the change                                                                                                                                                                                                                                                                                                                                                                                             |
| P8      | realtime: the head start only with `E2E_FAST_CLOCK` "true" and a loopback address, only the three values; shared `clock` unit; web `api` unit: only the test build asks                                                                                                                                                                                                                                                                                                                                                                     |

Mutation testing: one planted bug per promise (P1–P8), each must be caught. Then `/threat-review`, an independent
review of code against this spec, and a fresh-subagent mockup-fidelity check (laptop 1280 × 800 and phone, light
and dark) against round 3's screenshots.

## Changes

- 2027-01-01: written, before any tests.
- 2027-01-01: the message-limit check added (counted from the website's send paths and the games' timings; D3 proposes 2,000).
