# #11: Realtime rooms with layered abuse limits and a bot check

**Status:** Implemented in #11 (written after the fact, 2026-12-05) · **PR:** #11 · **Tag:**
`progress/11-realtime-rooms`

## Goal

Real rooms on the realtime server, so two people can actually meet: create a booth, check a code, join it live,
and get back into your own seat after a Wi-Fi blip. Server only: nothing visible changed (the website connected to
it in #12). Every room is protected in layers, cheapest first, so strangers can't guess their way in and scripts
can't burn the free allowances.

The promises below describe **today's behaviour**. Where a later PR changed what #11 did, the promise says so and
"Changed since" has the detail.

## Promises

**Creating rooms and the bot check**

- **P1. Create a booth:** `POST /rooms` answers `201 { code, seatKey }`. The code is 6 characters from a
  32-character alphabet (no 0/O/1/I; about 1 billion codes), different for every room, even 20 made at the same
  instant. If a new code is already taken, another is drawn (up to 5 tries; then `503 try-again`, and nothing is
  counted against anyone).
- **P2. Every create needs a passing Turnstile check** (Cloudflare's "are you a person" check), and it **fails
  closed**: a missing, empty or failed token is refused (`403 bot-check-failed`); Turnstile being down, slow (over
  5 seconds), answering an error or anything but `success: true` counts as failed. Tokens over 4,096 characters
  are refused. The bot check runs **before** any room counter, so a failed check uses up nobody's rooms.
- **P3. Failed bot checks cost us, so they're capped:** after **20 failed checks from one network in 10
  minutes**, that network is refused (`429`, retry after 600 seconds) without Turnstile even being called. Passing
  checks never count. (The same cap covers the code-check challenge in P9.)
- **P4. 30 booths per device per 24 hours.** The 30th is fine; the 31st is refused (`429 too-many-rooms`, with
  `Retry-After`); another device on the same network is unaffected; a day later it's allowed again.
- **P5. 2,000 booths per network per 24 hours** (a backstop against CAPTCHA-solving farms; high so campuses never
  notice). The 2,000th is fine, the 2,001st refused. A refusal here gives the device its count back (it didn't get
  a room). 150 creates at the same instant from one network all succeed.
- **P6. Junk is refused (`400`)** before anything is counted: no body, not JSON, a body over 8 KB, a missing or
  malformed device ID (16–64 characters of `A–Z a–z 0–9 _ -`).

**Joining and wrong codes**

- **P7. "Can I join?"** `POST /rooms/:code/check` answers `200 { status: "open" }` for a real booth, typed with a
  dash or in lowercase too. A badly formatted code is refused (`400`) and doesn't count as a guess.
- **P8. Wrong codes, per device:** **5**, counted over 15 minutes from the first. Wrong codes 1–4 answer
  `404 room-not-found` with 4, 3, 2, 1 attempts left; the 5th blocks the device for **15 minutes** (`429`, retry
  after 900 seconds). While blocked, even a correct code is refused, by check or by link. Still blocked at 14
  minutes, free after 15, with a fresh 5. Wrong codes while blocked don't extend it. One person's mistakes don't
  block others on their network. Joining an unknown code over the WebSocket counts as a wrong code too.
- **P9. Per network: allow → challenge → block,** per 10 minutes, counting **every** check (right, wrong or an
  old code; since #12): checks 1–50 need nothing; 51–200 each need a valid Turnstile token (without one:
  `403 challenge-required`; a failed one doesn't use up the allowance); from the 201st, refused (`429`) even with a
  token. Counted before the room is looked up, in one step, so 120 guesses at the same instant get exactly 50
  answers. IPv6 is counted per /64 (one home), so rotating addresses doesn't help.
- **P10. Join passes:** a successful check (and creating a booth) gives that device a one-time pass to open that
  booth's WebSocket within **2 minutes**, so the join isn't counted or challenged twice. A pass works once, only
  for that device and booth. Without a pass, a WebSocket join is treated as a check (so it can't be used to guess
  around the challenge). A pass for a booth that has since closed doesn't create it.

**Seats and keys**

- **P11. Seat keys:** every seat has one secret key (32 random bytes, 43 characters). The creator gets the host's
  from `POST /rooms`; a guest gets theirs on first join; someone coming back with their key isn't sent a new one.
  Keys travel only inside the `hello` message, never in a URL; the room stores only their SHA-256 hashes.
- **P12. Hello first:** a connection gets a seat only after `hello` (name, optional key). Anything else first
  (another message, junk, an oversized message) closes it (`4400`). A second hello gets "Already joined." Strangers
  spamming before hello can't stop real people joining.
- **P13. Names:** optional, cleaned by the server (spaces trimmed and collapsed, control and invisible characters
  removed (since #15), at most **24** characters, emoji kept whole); a name over 200 characters makes the message
  invalid. Both people learn each other's names on joining, and a rename reaches the partner, at most **one a
  second** per person (sooner: a `rate-limited` error, the partner sees nothing). Renaming right after joining is
  fine (since #12).
- **P14. Back on the same device:** your key returns you to your own seat, even while your old connection still
  looks alive; the old one is closed (`4010`) and your partner isn't told you left. A second tab replaces the
  first. If both of you drop, you both get your own seats back, in any order: roles never swap. The host dropping
  doesn't promote the guest.
- **P15. Back on a new device** (no key): you take the empty seat and get a new key; that seat's old key stops
  working, so the dead laptop coming back later is turned away (`4003`) and doesn't kick the phone. Your partner is
  told it's a takeover (not the first person in a seat, not someone back with their key).
- **P16. The host seat is the creator's:** until the creator first arrives, only their key opens it (an early
  newcomer gets the guest seat; a second newcomer is turned away). After that, a keyless newcomer gets the guest
  seat first and the host seat only if the guest seat is taken and the host has been and gone.
- **P17. A leaked code (accepted risk):** anyone with the code can take an empty seat, including the host's while
  the host is away; nobody can take a seat someone is in; a wrong key, or another booth's key, counts as no key.
- **P18. At the same instant:** two newcomers for one seat → exactly one gets it; two newcomers for two empty
  seats → both keys keep working; the creator and partner together → the creator is host.
- **P19. Leaving:** Leave, closing the tab or losing signal tells the partner (`peer-left`) and frees the seat.
  Keep-alive `ping` is answered `pong` (without waking the room).

**Capacity**

- **P20. 2 people per booth** (the server never allows more than 4, whatever it's asked). A third person: the
  check says `409 room-full`; a direct join is let in only long enough to say hello, then closed (`4003`). The room
  itself refuses a connection beyond its seats plus one waiting newcomer (`409`). Only server-created booths can be
  joined (`404`, even reaching the room directly), and an existing booth can't be created again.

**Connections and message limits**

- **P21. 30 WebSocket connection attempts per network per minute;** the 31st is refused
  (`429 too-many-connections`); a minute later it's allowed again.
- **P22. Per connection: 20 messages a second, bursts of 50.** Over that, only the flooder is disconnected
  (`4029`); the partner stays and is told they left.
- **P23. 16 KB per message** (bytes, not characters). Over it: "Message too large."; malformed:
  "Unrecognized message."; the connection and room keep working.
- **P24. Per seat, per hour (since #13): 1,000 messages and 120 wake-ups** (a wake-up is a message more than 10
  seconds after that seat's previous one: what keeps a room awake and costs server time). Message 1,000 and
  wake-up 120 are fine; the next closes that seat (`4029`), never the partner's. Every message counts, even
  malformed ones. The budget belongs to the seat: it survives the room being unloaded from memory and reconnecting
  to the seat, and starts fresh after an hour.

**Lifetimes**

- **P25. An empty booth closes after 5 minutes** (#11: 10; changed in #12): still there at 4:59, ended after 5:00;
  a booth with people in it is never closed for being empty; it closes 5 minutes after both leave.
- **P26. 8 hours, then it ends:** still open at 7:59; at 8 hours everyone is disconnected (`4008`) and the code
  answers `410 room-ended`.
- **P27. Say hello within 10 seconds:** a connection that doesn't is closed (`4015`) at 10 s, not at 9, and never
  holds a seat meanwhile. (Since #12: a seated connection silent for 90 s no longer makes the booth full and is
  freed when someone joins, but not at 89 s.)

**Origins, CORS and failing closed**

- **P28. Only our website may call it:** an exact-match origin allow-list on create, check and join; a missing
  origin or a lookalike (`http://127.0.0.1:3000.evil.example`) is refused (`403 forbidden-origin`). The browser's
  pre-flight is answered (`204`, CORS headers) only for allowed origins. Responses are `no-store` and `nosniff`.
  `/health` needs no origin; unknown paths are `404`.
- **P29. Fails closed without its settings:** a missing hash salt or Turnstile secret → **every** endpoint
  refuses (`503 not-configured`); no allowed origins → every origin refused.

**Privacy**

- **P30. Nothing raw is stored:** IPs and device IDs are only used as salted SHA-256 hashes (with a kind prefix,
  so an IP and a device ID never share a hash); counters delete themselves once expired; booths store only seat
  key hashes; display names are held only in the live connection, never written to storage. Error messages are
  fixed text.

**Old codes**

- **P31. An ended booth's code (since #12)** answers `410 room-ended` for 24 hours (by check or WebSocket): not
  counted as a wrong code, but counted toward the network's checks (P9); not handed to a new booth meanwhile; the
  note keeps nothing else. After 24 hours it's deleted and the code is unknown again. Old codes only mean "ended"
  or "not found" (since #15).

## Not in scope

- The website joining rooms (#12), the video call (#13), the booth's steps (#14).
- Refresh room: built in #11, removed in #15 (see "Changed since").
- A knock / "let them in" step for new devices (built during #11, then cut: decision 25).
- Things only the real Cloudflare setup can do (DESIGN §9 deploy checklist): an edge rate-limit rule, Turnstile
  hostname checks, log privacy and moving the device ID out of the WebSocket URL, a trusted client IP.
- The TURN relay and its monthly cutoff.

## Decisions

| Question                                  | Answer (and who decided)                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Count limits per IP or per device?        | Both: per device for what people see, a generous per-IP backstop (IPv6 by /64) (decision 15)                                                   |
| How many wrong codes?                     | 5, with a countdown, then a 15-minute block (decision 16)                                                                                      |
| Count guesses before or after the lookup? | Before, in one step (the security review: 120/120 bursts answered) (decision 17)                                                               |
| How long can a session last?              | 8 hours, not 24 (the owner, for now; easy to raise) (decision 18)                                                                              |
| A setting is missing in production?       | Refuse everything, never fall back to permissive defaults (decision 19)                                                                        |
| A busy network: block or challenge?       | Allow 50, challenge to 200, then block (decision 20: no fixed number fits one home and a campus)                                               |
| Per-network create limit?                 | 2,000 a day, not 100 (every create already needs Turnstile) (decision 21)                                                                      |
| Pay $5/month now?                         | No: stay free (failing, never billing); decide before launch (decision 22)                                                                     |
| Who is host?                              | The creator, proven by a secret key per seat; not "first to connect" (decision 23)                                                             |
| A new device: knock or just join?         | Just join an empty seat; the old key stops working (decision 25; the knock was built, then cut)                                                |
| Host drops: promote the guest?            | No (decision 26)                                                                                                                               |
| Count every bot check, or only failures?  | Only failures, after they fail (counting every check throttled real people; found by a test) (decision 27)                                     |
| Refresh room?                             | Built in #11, host only (the owner, decision 29); removed in #15 (the user: "leaving and creating a new booth does the same job", decision 68) |

## Cost and abuse (the 5 questions)

- **Cost:** the free plan's ceiling is 100,000 requests a day (it fails, never bills). A create is one Turnstile
  call plus a few internal requests; a code check is about 4–6 (device counter, network counter, room), so roughly
  20,000 checks a day fit. Failed bot checks are capped at 20 per network per 10 minutes. Incoming WebSocket
  messages count 1/20 of a request; the per-seat budgets (since #13) cap a booth at about 100 requests an hour and
  stop a slow drip keeping it awake. Keep-alives are answered free. No storage write per message.
- **Finding things:** ~1 billion codes; 5 wrong codes per device then a block a correct code can't skip; 50 free
  checks per network, then a human check, then a block at 200; WebSocket joins count as checks; 30 connections a
  minute per network. Only server-created booths exist.
- **Bothering the partner:** one rename a second; a flood disconnects only the flooder; names are cleaned and
  shown as text. With a leaked code, a stranger can take an empty seat or join and leave to spam "joined/left"
  (capped by 30 connections a minute): accepted, the couple makes a new booth.
- **Growth:** per-device and per-network limits don't grow with traffic; total capacity does (the free-vs-paid
  decision before launch). Each booth and each hashed identity is its own object, so nothing is shared.
- **Many at once:** each room and counter handles one request at a time: simultaneous creates get different codes,
  simultaneous guesses are counted exactly, simultaneous joins can't double-book a seat or overwrite a key.

## Test plan

Files are in `apps/realtime/test/` unless named otherwise; `spec.test.ts` holds black-box tests written from the
docs alone (in #13).

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | `rooms.test.ts` ("returns a valid 6-character code", "gives every room a different code, even when created at the same moment", "if two rooms draw the same code, the second gets a different one"); shared `roomCode.test.ts`                                                                                                                                                                                                                                                                                                          |
| P2      | `rooms.test.ts` ("refuses when the bot check fails…", "refuses an empty bot-check token"); `spec.test.ts` ("requires a passing human check: missing, empty, and failed tokens are refused"); `security.test.ts` ("Turnstile verification treats network errors and odd replies as failures"); shared `api.test.ts` ("rejects absurdly long bot-check tokens")                                                                                                                                                                           |
| P3      | `seats.test.ts` ("after 20 failed bot checks a network is refused without even calling Turnstile", "successful bot checks never count toward that cap"); `spec.test.ts` ("after 20 failed bot checks per network, Turnstile isn't even called"); `rooms.test.ts` ("failed human checks count toward the network's failed-check cap")                                                                                                                                                                                                    |
| P4      | `spec.test.ts` ("device limit: the 30th room is allowed, the 31st refused; … resets after 24h"); `rooms.test.ts` ("allows 30 rooms per device per day…")                                                                                                                                                                                                                                                                                                                                                                                |
| P5      | `spec.test.ts` ("network backstop: room 2,000 allowed, 2,001 refused…"); `rooms.test.ts` ("IP backstop…", "a big shared network can create many rooms…"); `seats.test.ts` ("a device's room count isn't used up when the network limit refuses the room"); `windows.test.ts` ("consume…")                                                                                                                                                                                                                                               |
| P6      | `rooms.test.ts` ("rejects a bad request: …"); shared `device.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| P7      | `rooms.test.ts` ("says a created room is open", "accepts the code typed with a dash or in lowercase", "rejects a badly formatted code without counting it as a guess"); `spec.test.ts` ("badly formatted codes are refused without counting…")                                                                                                                                                                                                                                                                                          |
| P8      | `spec.test.ts` ("4, 3, 2, 1 attempts left, the 5th blocks for 15 min…", "wrong codes are counted over a 15-minute window…"); `rooms.test.ts` ("5 wrong codes…", "a correct code is still refused while blocked", "one person's wrong guesses don't block someone else…"); `windows.test.ts` ("recordWrongCode…"); `join.test.ts` ("joining an unknown code counts as a wrong guess too", "a device blocked for wrong codes can't join through a room link either"); `security.test.ts` ("the 15-minute wrong-code block really lifts…") |
| P9      | `spec.test.ts` ("the 50th check is free, the 51st needs a human check, and the window resets after 10 min", "checks 51–200 pass with a valid token…; 201+ blocked even with a token"); `rooms.test.ts` ("busy networks: allow → challenge → block", incl. "a burst of 120 simultaneous guesses gets exactly 50 answers…", "IPv6: rotating addresses…"); `identity.test.ts` ("ipBucket…")                                                                                                                                                |
| P10     | `spec.test.ts` ("a successful check gives a 2-minute join pass, then it expires", "a WebSocket join without a pass is counted like a check…"); `join.test.ts` ("join passes on busy networks": "after a successful check, the join itself isn't counted or challenged", "the creator gets a pass too…", "a pass works once, only for that device and that room", "a pass for a room that expired since the check doesn't create the room")                                                                                              |
| P11     | `seats.test.ts` ("seat keys": "creating a room returns the host's secret seat key", "the guest gets their own seat key…", "someone coming back with their key isn't sent a new one", "the room never stores the keys themselves, only their hashes"); `spec.test.ts` ("creator's key → host, no new key sent; guest gets a 43-char key…"); web `connection.test.ts` ("the seat key never goes in the URL")                                                                                                                              |
| P12     | `join.test.ts` ("must say hello before anything else…", "junk before hello closes the connection too…", "strangers spamming before hello can't stop real people joining"); `spec.test.ts` ("before hello, junk or any other message closes with 4400", "hello only works once")                                                                                                                                                                                                                                                         |
| P13     | `join.test.ts` ("shares names, cleaned and length-capped", "name changes reach the partner…, at most one per second"); `spec.test.ts` ("names are cleaned and capped at 24", "renaming right after joining works; a second rename within 1 s is refused; after 1 s allowed"); `seats.test.ts` ("#15 P2: the server cleans names too…"); shared `names.test.ts`, `messages.test.ts` ("absurdly long name")                                                                                                                               |
| P14     | `join.test.ts` ("a host whose old connection still looks alive… can still get back in", "if the host drops and comes back with their key…"); `seats.test.ts` ("joining from a second tab…", "the same works for the guest…", "if both drop and the guest comes back first…", "while the host is away… the guest stays the guest", "when a newer connection replaces your old one, your partner isn't told you left"); `spec.test.ts` (seats)                                                                                            |
| P15     | `seats.test.ts` ("the host switching to a new device…", "the dead laptop coming back later doesn't kick the phone…", "the guest switching to a new device…", "telling the partner whether it's a new person"); `spec.test.ts` ("host on a new device takes the empty host seat…")                                                                                                                                                                                                                                                       |
| P16     | `seats.test.ts` ("someone with a leaked code who connects before the creator gets the guest seat…", "until the creator first arrives, the host seat is only for their key…", "with nobody in the room, a newcomer without a key takes the guest seat first"); `spec.test.ts` ("before the creator arrives…")                                                                                                                                                                                                                            |
| P17     | `seats.test.ts` ("a leaked code…": both tests; "a wrong key, or another room's key, counts as no key"); `spec.test.ts` ("a wrong or other room's key counts as no key…")                                                                                                                                                                                                                                                                                                                                                                |
| P18     | `seats.test.ts` ("two newcomers racing for one free seat: exactly one gets it", "two newcomers taking two empty seats at once both keep working keys"); `join.test.ts` ("three extra people joining at the same moment…", "the creator and their partner joining at the same instant…"); `spec.test.ts` ("max 2 under a race…")                                                                                                                                                                                                         |
| P19     | `join.test.ts` ("tells the remaining person when their partner leaves…", "closing the tab or losing signal…", "answers keep-alive pings…")                                                                                                                                                                                                                                                                                                                                                                                              |
| P20     | `join.test.ts` ("turns away a third person once both seats are taken", "only rooms that were created can be joined…"); `spec.test.ts` ("max 2: a third person is turned away…"); `security.test.ts` ("defense in depth: the room checks for itself": all four); shared `api.test.ts` ("rooms default to 2 people and can never exceed 4")                                                                                                                                                                                               |
| P21     | `spec.test.ts` ("31 connections per network per minute: the 31st is refused; allowed again after a minute"); `join.test.ts` ("refuses the 31st connection attempt from one IP within a minute")                                                                                                                                                                                                                                                                                                                                         |
| P22     | `join.test.ts` ("disconnects a connection that sends a burst of more than 50 messages; the partner stays connected"); `spec.test.ts` ("per-connection flood…"); `windows.test.ts` ("takeToken…")                                                                                                                                                                                                                                                                                                                                        |
| P23     | `join.test.ts` ("rejects a message over 16 KB without crashing the room"); `spec.test.ts` ("a message over 16 KB is refused without breaking the room")                                                                                                                                                                                                                                                                                                                                                                                 |
| P24     | `signal.test.ts` ("the per-seat budgets…": all nine); `spec.test.ts` ("1,000 messages per seat per hour…", "120 wake-ups per seat per hour…"); `booth.test.ts` ("booth changes count towards the person's hourly budget…")                                                                                                                                                                                                                                                                                                              |
| P25     | `spec.test.ts` ("an empty room is still there at 4m59s and gone after 5 min", "an occupied room isn't closed after 5 min; it closes 5 min after both leave"); `security.test.ts` ("room lifetimes")                                                                                                                                                                                                                                                                                                                                     |
| P26     | `spec.test.ts` ("8-hour session: still open at 7h59m, everyone closed (4008) at 8h…"); `security.test.ts` ("closes everyone's connection after 8 hours…")                                                                                                                                                                                                                                                                                                                                                                               |
| P27     | `spec.test.ts` ("a connection that never says hello is closed (4015) after 10 s, not at 9 s", "a seat silent for 90 s is freed when someone else joins (not at 89 s)"); `seats.test.ts` ("connections that never say hello…", "reconnecting doesn't confuse your partner")                                                                                                                                                                                                                                                              |
| P28     | `security.test.ts` ("who can call the API (origin check)": all four); `spec.test.ts` ("refuses other origins and missing origins on every endpoint"); `rooms.test.ts` ("health…")                                                                                                                                                                                                                                                                                                                                                       |
| P29     | `security.test.ts` ("refuses everything if the hash salt or Turnstile secret is missing", "refuses every origin if no origins are configured")                                                                                                                                                                                                                                                                                                                                                                                          |
| P30     | `security.test.ts` ("rate-limit storage never contains a raw IP address or device ID", "hashes are salted…", "limiter counters clean themselves up after they expire"); `seats.test.ts` ("the room never stores the keys themselves…")                                                                                                                                                                                                                                                                                                  |
| P31     | `retired.test.ts` (all); `spec.test.ts` ("8-hour session: … then 410 room-ended; note gone after 24h"); shared `messages.test.ts` ("an old code is only 'ended' or 'not found'…")                                                                                                                                                                                                                                                                                                                                                       |

## Changed since

Today's behaviour (above) is the truth; this is what moved after #11.

- **#12 (the website joins):** an empty booth now closes after **5 minutes**, not 10 ("if both left on purpose
  they'd make a new one"). **Every** code check counts toward the network's 50/200 (#11 counted only wrong codes:
  "correct codes never count"), so one known code can't be hammered for free. Anyone who's had a seat gets a
  **rejoin pass** for that booth until its 8 hours are up, capped at 20 reconnects per 10 minutes per device per
  booth, so Wi-Fi blips skip the check. Seats silent for 90 s stop counting and are freed. Ended (and then
  refreshed) booths leave a 24-hour note, so old links aren't wrong guesses. Joining no longer counts as a name
  change (renaming straight after joining was silently refused). A localhost-only switch
  (`LOCAL_DEV_IP_LIMITS_PER_DEVICE`) lets test browsers count as separate networks. Refresh room started counting
  toward the daily room limit.
- **#13 (the video call):** per-seat hourly budgets, **1,000 messages and 120 wake-ups**, kept with the
  connection so they survive the room being unloaded (the first version lived in memory and didn't work against a
  slow drip). The room relays video setup messages (its own spec).
- **#14 (the booth screen):** booth messages count against the same budgets; the booth's state is saved only in
  the existing "booth is empty" write.
- **#15 (booth polish):** **Refresh room is gone** from the protocol and server: a `refresh-room` message is
  answered "Unrecognized message." and changes nothing; the refresh limit (5 per booth) and the "refreshed" state
  for old codes are gone, so old codes only mean "ended" or "not found". Name cleaning now also removes
  **invisible characters** (zero-width spaces, text-direction controls, soft hyphens, blank filler letters), and a
  name of only those is empty.

## Tested since #16 (these had no test)

Each item below got its test in #16: the test titles start with this spec's number and the promise (e.g. "#11
P5: …"), so `grep -rn "#11 P" apps packages` lists them. None found a bug; a new test also pins every limit to its documented number
(`packages/shared/src/limits.test.ts`). Anything still only checkable by hand is under
"Needs real devices".

Most important first. A promise counts as tested only if a test would fail if it broke.

- **P2 (bot check before counters): untested.** "refuses when the bot check fails, without counting against the
  device" only checks the `403`; nothing checks the counters, so moving the check after them (letting a script
  with fake tokens use up a campus's 2,000 creates) would pass. Test: 5 failed creates from one device and
  network, then read both `rooms` counters: still 0 (`rooms.test.ts`).
- **P24 (budget belongs to the seat, not the key): partly.** Only reconnects _with the key_ are tested. Test: use
  1,000 messages, drop, take the empty seat from a new device (no key, new device ID): the next message closes it
  (`signal.test.ts`). Without it, someone with a leaked code could reset the budget by rejoining as "new".
- **P29 (fails closed on every endpoint): partly.** Only `POST /rooms` is tried. Test: with the salt or the
  Turnstile secret empty, `/rooms/:code/check` and `/rooms/:code/ws` answer `503` too (`security.test.ts`).
- **P22 (burst of 50): only the "over" side.** The tests send 51 after hello (52 in all); a smaller burst would
  still pass, and `windows.test.ts` passes its own numbers, not the room's. Test: hello plus 49 messages at one
  instant: still connected; one more: `4029` (`join.test.ts`).
- **P24 (what's a wake-up): only the "over 10 s" side.** Gaps of 11 s count and 0.2 s don't; a smaller wake gap
  would still pass. Test: 121 messages 9 s apart stay connected; 10.5 s apart, the 121st closes
  (`signal.test.ts`).
- **P30 (names and raw IDs never in a booth's storage): untested.** Only keys are checked in booth storage. Test:
  join with a distinctive name, leave so the booth saves, then booth storage contains neither the name, the
  device ID nor the IP (`security.test.ts`).
- **P3 (the failed-check cap lifts after 10 minutes): untested.** Test: 20 failed creates, fake clock forward
  10 minutes, then Turnstile is called again (`spec.test.ts`).
- **P6 (8 KB body cap): untested.** The "huge body" case is refused by the 4,096-character token rule instead.
  Test: a valid create padded with 9 KB of extra fields: `400` (`rooms.test.ts`).
- **P1 (all 5 codes taken): untested.** Test: force 5 collisions: `503 try-again`, and the device's and network's
  `rooms` counts are unchanged (`rooms.test.ts`).
- **P23 (16 KB boundary, counted in bytes): only "over".** Test: a valid message of exactly 16,384 bytes is
  relayed; one of fewer than 16,384 characters but more bytes (emoji) is refused (`spec.test.ts`).
- **P2 (5-second Turnstile timeout, 4,096-character token): partly.** Test: a Turnstile reply that never comes
  counts as failed (`security.test.ts`); a 4,096-character token is accepted and 4,097 refused (shared
  `api.test.ts`).
- **P6, P13 (exact input sizes): one side only.** Test: device IDs of 16 and 64 characters accepted, 15 refused
  (shared `device.test.ts`); a 200-character name accepted (shared `messages.test.ts`).

## Changes

- 2026-12-05: written after the fact from the PR description, DESIGN.md and the tests.
- 2026-12-05 (#16): every promise listed as untested got a test; see "Tested since #16".
