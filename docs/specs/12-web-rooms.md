# #12: The website joins real rooms

**Status:** Implemented in #12 (written after the fact, 2026-12-05) · **PR:** #12 · **Tag:** `progress/12-web-rooms`

## Goal

Connect the website to the real rooms from #11: Create and Join reach the realtime server, the room page is live,
and a date survives Wi-Fi blips, reloads, sleeping laptops and busy networks, with a clear screen for every way a
booth can end. (Written after the PR was merged, from its description, `DESIGN.md`, `SECURITY.md` and the tests.
The promises describe **today's** behaviour; see "Changed since" for what #13–#15 changed.)

## Promises

**Creating and joining**

- **P1. Create:** the Create pop-up runs the human check (Cloudflare Turnstile) and the Create button waits for
  it. A refusal is explained and a fresh check is loaded for the next try. Success gives a real 6-character code;
  the host's seat key is saved in this browser and you land in the room, waiting. The creator also gets a join pass,
  so a busy network doesn't ask them for a second check.
- **P2. Join by code:** the Join pop-up checks the code with the server first, so mistakes stay in the pop-up:
  - 1st wrong code: "No booth with that code. Check it with your partner."; then "3 attempts left", "2 attempts
    left", "1 attempt left"; the 5th: "Too many tries. Try again in 15 minutes.", and during the block even a
    correct code is refused.
  - A full booth: "This booth is already full."
  - Success: the room page connects with the server's 2-minute join pass (the website treats it as 90 s, to be
    safe), so the code isn't checked or challenged twice.
- **P3. Join by link:** opening `/photobooth/ABCDEF` checks the code, then connects.
- **P4. Busy networks:** every code check (right, wrong or old codes) counts per network: 50 per 10 minutes need
  nothing extra, 51–200 need the human check, past 200 are refused. The check appears in the Join pop-up and, if
  needed, on the room page ("One quick check"). One person's own wrong codes are still counted separately (5 each).
- **P5. The room is live:** your partner's name appears when they join and goes when they leave (an unnamed
  partner is "Your partner"); renaming reaches them, even right after joining; a third person is told the booth is
  full and the two inside notice nothing.

**Seat keys in the browser**

- **P6.** A seat key is sent only inside the WebSocket `hello`, **never in a URL**. Keys are saved per room in
  `localStorage` and **forgotten after 30 minutes away** (renewed with every keep-alive while you're in the room, so
  never mid-date). Expired keys for other booths are deleted when the lobby or a room opens; tampered or corrupted
  entries count as no key. If the browser blocks storage (strict privacy settings, in-app browsers), keys are kept
  in memory for the visit, so the creator stays host. Room pages use a generic title ("Photobooth · Magnolia"), so
  the code doesn't end up in history or screen shares.
- **P7. Leaving keeps your seat:** Leave booth tells the room and returns to the lobby, keeping the key (only the
  Rejoin card hides). Coming back with the code puts you in your own seat; if both leave and the host returns
  first, everyone keeps their role. A reload keeps your seat and role.
- **P8. The Rejoin card** ("You were in booth ABC-DEF · Rejoin") offers the last booth you had a seat in, for **5
  minutes** after you were last there (as long as an empty booth lasts). Dismissing it keeps the key; a tampered
  entry is ignored. Browser-side only.
- **P9. Two tabs:** opening the booth in a second tab (or device, with the key) moves you there; the first tab
  shows "Open somewhere else" with **Use it here instead**, which takes it back with the same key.

**Staying connected**

- **P10. Drops:** an unexpected drop shows "Reconnecting…" while the room stays on screen, and retries after 0.5,
  1, 2, 4, 8, 10, 10 and 10 s, each ±30% (so a server restart isn't hit by every booth at once); then "Lost
  connection" with **Try again**, which shows progress and keeps retrying if its first try fails.
- **P11. Liveness:** pings every 25 s; once 2 have gone unanswered, the next ping time (~75 s, e.g. a laptop waking
  from sleep) counts as a drop, and so does no welcome within 15 s, instead of looking connected or "Opening…" forever.
- **P12. Offline/online:** when the device says it's offline, "Reconnecting…" shows at once and retries pause (no
  attempts used up); back online, it reconnects straight away (~2 s in the browser test), in the same seat.
- **P13. Rejoin pass:** once you've had a seat, reconnects and reloads skip the counted code check, so busy-network
  limits and challenges can't end a date: only that device and that booth, **20 per 10 minutes**, never past the
  booth's 8 hours; past the cap it falls back to a normal check. If a direct reconnect can't get in, the next try
  checks the code to learn why. Temporary answers (server errors, busy-network limits) are retried, never ending
  the date.
- **P14. Dead connections:** a seat not heard from (no message or keep-alive) for **90 s** stops making the booth
  "full" and is freed when someone else joins (not at 89 s). Keep-alives alone keep a quiet seat. The owner coming
  back with their key replaces it quietly: the partner is never told "left, then joined". A new device told "full"
  meanwhile sees "Just switched devices? Wait a minute, then try again." with Try again.

**Endings** (server-chosen endings never reconnect)

- **P15.** Each ending has its own screen:

  | What happened                                  | Heading                 | Ways forward                     | Seat key  |
  | ---------------------------------------------- | ----------------------- | -------------------------------- | --------- |
  | 8-hour session over                            | "This booth has ended"  | Create a new booth               | forgotten |
  | Opened in another tab or device                | "Open somewhere else"   | Use it here instead              | kept      |
  | Another device took your seat                  | "Your seat was taken"   | Create a new booth, Enter a code | forgotten |
  | Code never existed, or booth closed while away | "No booth here"         | Create a new booth, Enter a code | forgotten |
  | Old link to an ended booth                     | "This booth has ended"  | Create a new booth, Enter a code | forgotten |
  | Full (before you got in)                       | "Can't join this booth" | Try again, Enter a code          | n/a       |
  | Gave up reconnecting                           | "Lost connection"       | Try again                        | kept      |
  | Over the message budget (added in #13)         | "Too much activity"     | Try again (never automatic)      | kept      |

- **P16. Old links:** an ended booth leaves a note for **24 hours**: opening its link says "This booth has ended"
  and **doesn't count as a wrong code** (no countdown, no block), also over the WebSocket, but does count toward
  the network's check budget (P4). Codes that never existed still count as wrong. The code isn't given to a new
  room while the note exists; the note holds nothing about the room; after 24 hours it's deleted.
- **P17. Empty booths close after 5 minutes** (was 10): still there at 4 min 59 s, gone after 5 min; an occupied
  booth isn't closed.

**Everything else**

- **P18. Human check failures:** if Cloudflare's script can't load (often an ad blocker) or the check errors, the
  page says so and offers to try again. The real widget works (one Chrome test).
- **P19. Test-only switch:** `LOCAL_DEV_IP_LIMITS_PER_DEVICE` makes each test device count as its own network, only
  when set to exactly `"true"` **and** the server is reached at localhost/127.0.0.1; ignored on a real domain.
- **P20. Colours follow the person:** host pink, guest blue.
- **P21. Accessibility:** the lobby with the Rejoin card, both pop-ups (with their errors), the room (waiting and
  together) and "No booth here" pass the accessibility checks (axe).

## Not in scope

- Video (#13); the booth's steps (#14).
- A knock/approval step for newcomers (built in #11, cut); accounts and paired couples.
- Deploy-only items: Turnstile hostname check, moving the device ID out of the WebSocket URL, log privacy,
  Content-Security-Policy (DESIGN deploy checklist).

## Decisions

From `DESIGN.md`'s decision log (31–46):

| Question                          | Answer (and who decided)                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Where do seat keys live?          | `localStorage`, per room, never sent automatically like cookies (engineering)                                            |
| How long?                         | 30 minutes away, renewed while in the room (the owner's idea, over 8 hours or a "forget this device" button)             |
| Where are codes checked?          | In the Join pop-up, then the join pass on the room page (so wrong codes stay in the pop-up; busy networks see one check) |
| Test browsers all share 127.0.0.1 | A localhost-only switch, so tests exercise the real limits (engineering)                                                 |
| Turnstile in browser tests        | A stand-in everywhere, plus one real-widget test (engineering)                                                           |
| Reconnecting                      | Growing, randomised waits, then Try again (engineering, from the 5-question review)                                      |
| Old codes                         | A 24-hour "ended" note; no attempts used (after hand-testing: "an old link isn't a guess")                               |
| Leaving                           | Keeps the key (hand-testing found Leave swapping roles)                                                                  |
| Dead connections                  | Ping watchdog + 15 s welcome timeout; seats silent 90 s freed on the next join, no timers (independent reviews)          |
| Offline                           | React to the browser's offline/online events (the offline browser test failed in all 4 browsers first)                   |
| Which checks count per network?   | All of them (a known code could otherwise be hammered for free; independent review)                                      |
| Reconnects                        | A rejoin pass, capped at 20 per 10 min per device per booth (a seated script can't reconnect free forever; final review) |
| Empty booths, Rejoin card         | 5 minutes each (the owner's call)                                                                                        |

## Cost and abuse (the 5 questions)

- **Cost:** a code check is ~4–6 internal requests and every one counts per network (P4); rejoins are capped (P13);
  keep-alive pings every 25 s are answered by Cloudflare without waking the room (~115 requests per 8-hour date);
  reconnect retries stop after 8 tries. Seat keys and the Rejoin card are browser-only (free).
- **Finding things:** wrong codes are limited per device and per network; a WebSocket join without a pass counts
  like a check, so it can't be used to guess around the challenge; old links don't count as guesses but do count
  toward the network budget.
- **Bothering the partner:** reconnects don't show "left, then joined"; a leaked code can still take an empty seat
  (accepted: make a new booth); join/leave spam is capped at 30 connections per network per minute.
- **Growth:** per-network limits challenge instead of block, so big shared networks keep working; ±30% jitter
  spreads reconnects after a server restart.
- **Many at once:** two tabs: the newest wins; two newcomers racing for one seat: exactly one gets it; starting
  twice opens one socket; a check finishing after the page closed opens none.

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | `BoothDialogs.test.tsx` ("waits for the human check…", "creates the room on the server, keeps the seat key…", "explains a refusal and gets a fresh human check…"); `api.test.ts` ("remembers that this tab may join…"); realtime `join.test.ts` ("the creator gets a pass too…"); e2e `photobooth-lobby.spec.ts` ("create a booth…")                                                                             |
| P2      | e2e `rooms.spec.ts` ("wrong codes: counts down, then blocks for 15 minutes (even a correct code)", "a third person is told the booth is full"); `BoothDialogs.test.tsx` ("a wrong code stays in the pop-up…"); `api.test.ts` ("counts down wrong codes from 3", "join passes expire before the server's 2-minute pass does"); `connection.test.ts` ("right after creating/checking, it skips the second check…") |
| P3      | e2e `rooms.spec.ts` ("the partner can join straight from the shared link")                                                                                                                                                                                                                                                                                                                                       |
| P4      | realtime `rooms.test.ts` ("busy networks: allow → challenge → block", "correct codes count too…", "…but one person's own wrong codes are still counted separately"); `spec.test.ts` ("the 50th check is free…", "checks 51–200…"); `BoothDialogs.test.tsx` ("a busy network shows the human check…"); `RoomView.test.tsx` ("a busy network asks for the human check on the room page too"); `connection.test.ts` |
| P5      | e2e `rooms.spec.ts` ("create, share the code, partner joins…", "changing your name updates it for your partner"); `RoomView.test.tsx` ("shows your partner when they arrive and when they leave", "a partner without a name…"); realtime `join.test.ts` ("name changes reach the partner (even right after joining)…")                                                                                           |
| P6      | `connection.test.ts` ("the seat key never goes in the URL", "saves a new seat key from the welcome", "each keep-alive renews the seat key"); `storage.test.ts` ("forgotten after 30 minutes away…", "renewed while you're in the room…", "corrupted entries…", "expired keys for other booths are deleted…", "if the browser blocks storage…")                                                                   |
| P7      | e2e `rooms.spec.ts` ("leaving and coming back, and closing the tab", "both leave, the host comes back first…", "reloading keeps your seat and your role"); `connection.test.ts` ("leaving tells the room… but keeps your seat key"); `RoomView.test.tsx` ("Leave booth tells the room…")                                                                                                                         |
| P8      | `storage.test.ts` ("the Rejoin offer": 5 minutes, dismissed, tampered); `RejoinCard.test.tsx`; e2e `rooms.spec.ts` ("leaving and coming back…" clicks Rejoin; "both leave…": no card after Leave)                                                                                                                                                                                                                |
| P9      | e2e `rooms.spec.ts` ("opening the booth in a second tab moves you there…"); `connection.test.ts` ("'Use it here instead'… reconnects with the same key"); `RoomView.test.tsx`; realtime `seats.test.ts` ("joining from a second tab…")                                                                                                                                                                           |
| P10     | `connection.test.ts` ("an unexpected drop reconnects quietly", "waits longer between each try…", "spreads reconnects out by up to ±30%", "'Try again' after giving up shows progress…"); `RoomView.test.tsx` ("shows Reconnecting… after a drop…")                                                                                                                                                               |
| P11     | `connection.test.ts` ("a connection that goes silent… is replaced", "replies to pings keep the connection", "a connection that never lets us in… not left 'Opening…' forever", "sends keep-alive pings")                                                                                                                                                                                                         |
| P12     | e2e `rooms.spec.ts` ("losing the internet…", all 4 browsers); `connection.test.ts` ("when the device goes offline…", "back online: reconnects straight away", "back online mid-wait…")                                                                                                                                                                                                                           |
| P13     | realtime `join.test.ts` ("once you've had a seat, you can reconnect… without a check", "only for that device and that room", "rejoins are capped…", "a reload… isn't counted", "doesn't outlive the room's 8 hours"); `connection.test.ts` ("reconnecting skips the code check…", "if a direct reconnect can't get in…", "a temporary … answer is retried")                                                      |
| P14     | realtime `seats.test.ts` ("reconnecting doesn't confuse your partner": 6 tests); `spec.test.ts` ("a seat silent for 90 s is freed… (not at 89 s)"); `RoomView.test.tsx` ("a full booth offers Try again"); `connection.test.ts` ("a 'full' room you have a key for: connects anyway")                                                                                                                            |
| P15     | `connection.test.ts` ("the server closing the connection on purpose": session, replaced, seat taken, too busy, room closed, full; "when the check says no"); `RoomView.test.tsx` ("closed by the server (…) → …", "a booth that doesn't exist…", "an old link (room-ended)…")                                                                                                                                    |
| P16     | realtime `retired.test.ts` (all 10); `spec.test.ts` ("8-hour session…; then 410 room-ended; note gone after 24h"); `api.test.ts` ("old links to an ended booth explain what happened")                                                                                                                                                                                                                           |
| P17     | realtime `spec.test.ts` ("an empty room is still there at 4m59s and gone after 5 min", "an occupied room isn't closed…"); `security.test.ts` ("room lifetimes")                                                                                                                                                                                                                                                  |
| P18     | `Turnstile.test.tsx` ("if Cloudflare's script is blocked…", "if the check itself errors…"); e2e `turnstile.spec.ts` (Chrome)                                                                                                                                                                                                                                                                                     |
| P19     | realtime `identity.test.ts` ("networkKey: the local-test switch can't loosen production", 4 tests)                                                                                                                                                                                                                                                                                                               |
| P20     | e2e `video.spec.ts` ("each person glows in their own colour…", @media); e2e `booth-layout.spec.ts` ("P14: … the colours follow the person")                                                                                                                                                                                                                                                                      |
| P21     | e2e `accessibility.spec.ts` (lobby + Rejoin, create pop-up, join pop-up with errors, room page, "No booth here")                                                                                                                                                                                                                                                                                                 |

## Changed since

- **#13:** a new ending, "Too much activity" (over the per-seat message budget; never reconnects automatically).
  The server now says whether a newcomer is a **takeover** (a different person in the seat), which the video call
  uses.
- **#14:** the room became the booth screen: alone, the big code and link with your camera; together, a top row
  (Leave booth, a small code chip) and two columns. The "Sam is here!" / "Waiting for your partner to join…" line
  is now **for screen readers only**; on screen, the partner's name tag says **"Waiting…"** until they join, then
  their name.
- **#15:** **Refresh room is gone**, with its confirm pop-up, the "The host refreshed this booth" and "you've been
  removed" screens, the "This booth was refreshed" answer for old codes (old codes are now only "ended" or "not
  found"), the 5-per-booth refresh limit and its counting toward the daily room limits. The remedy for a leaked
  code is Leave booth, then create a new booth. Your name is now changed on **your own name tag** (the "Your
  partner sees you as… · Edit name" line is gone), and the server also strips invisible characters from names.
- Within #12 itself (before merging): seat keys went from 8 hours to 30 minutes away; empty booths from 10 to 5
  minutes.

## Tested since #16 (these had no test)

Each item below got its test in #16: the test titles start with this spec's number and the promise (e.g. "#12
P5: …"), so `grep -rn "#12 P" apps packages` lists them. None found a bug. The XSS test uses a 24-character name (names are capped at 24),
`<img src=x onerror=_x=1>`. Anything still only checkable by hand is under
"Needs real devices".

Most important first. Each would fail if the promise broke; today nothing does.

1. **P6, room page title has no code** (privacy on shared screens): e2e `rooms.spec.ts`: in a booth,
   `expect(page).toHaveTitle("Photobooth · Magnolia")` and the title doesn't contain the code.
2. **P5, names shown as text, never as HTML** (`SECURITY.md`'s XSS row): `RoomView.test.tsx`: a partner named
   `<img src=x onerror=alert(1)>` shows that literal text on their tag and no `img` appears.
3. **The numbers themselves** (P6 30 min, P8 5 min, P10 the retry schedule, P11 25 s / 2 missed / 15 s, P13 20
   per 10 min, P14 90 s, P4 50 / 200, P17 5 min, the 2-minute pass): the tests read them from `LIMITS` or the
   code's own constants, so a wrong number would still pass. One test pinning every documented value, in
   `packages/shared/src/api.test.ts` ("limits are internally consistent") for `LIMITS`, and in
   `connection.test.ts` for `PING_INTERVAL_MS`, `MISSED_PONGS_LIMIT`, `WELCOME_TIMEOUT_MS`, `RECONNECT_DELAYS_MS`.
4. **P6, expired keys swept when a room or the lobby opens:** the sweep is tested, but not that anything calls
   it. `connection.test.ts`: an expired key for another booth is gone after `connect()`.
5. **P15, the "Lost connection" screen:** the state is tested, the screen isn't. `RoomView.test.tsx`: give up
   after every retry → heading "Lost connection" and Try again reconnects.
6. **P21, the other ending screens' accessibility** ("Open somewhere else", "Your seat was taken", "This booth has
   ended", "Too much activity", "Lost connection"): e2e `accessibility.spec.ts` ("Open somewhere else" is easy to
   reach with a second tab).
7. **P12, "back ~2 s after the internet returns":** the e2e allows 30 s. Tighten `rooms.spec.ts` ("losing the
   internet…") to a few seconds once the suite is reliable (#16).

**Needs real devices** (can't be automated here):

- Switching between Wi-Fi and mobile data on a phone mid-date; a phone locked for over 90 s (timers pause) coming
  back to its seat.
- In-app browsers (Instagram, WhatsApp) with blocked storage: the creator stays host.
- The real Turnstile widget on Safari/iPhone (the real-widget test runs in Chrome only).

## Changes

- 2026-12-05: written after the fact from the PR description, DESIGN.md and the tests.
- 2026-12-05 (#16): every promise listed as untested got a test; see "Tested since #16".
- 2026-12-05 (#16): P11 corrected to what the code does and the new test pins: dropped at ~75 s (the third ping
  time), not ~50 s.
- 2026-12-06 (#17): Leave booth asks "Leave the booth?" first (Leave / Stay), so a stray click can't take you out.
