# #13: Live video call between the two of you (direct, consent-first)

**Status:** Implemented in #13 (written after the fact, 2026-12-05) · **PR:** #13 · **Tag:** `progress/13-video-call`

## Goal

See each other in the booth: live video straight between the two browsers, started only by your own click, with
both screens showing the very same picture so the photo strip will be exactly what each of you saw. It costs
nothing, because the video never touches our servers. (Written after the PR was merged, from its description,
`DESIGN.md`, `SECURITY.md` and the tests. The promises describe **today's** behaviour; see "Changed since".)

## Promises

**Turning it on: consent first**

- **P1. Nothing happens until you press Turn on camera** (one button, on your tile: a camera icon at its bottom
  right, which then turns your camera off and on; the mic button sits next to it once your camera is on; both the
  same height as your name tag; changed in #17). Before that: no camera, no
  video connection (so none of your network addresses are gathered or shared), no call messages, no sound meter;
  not even when your partner (or a stranger with a leaked code) has turned theirs on. Nothing your partner sends can
  open your camera or unmute your mic, before or after your click.
- **P2. The camera only is asked for.** The mic is never prompted for: if you've **already allowed it for this
  site** in the browser's settings, it's used too, **muted** to start (720p from the front camera, an
  echo-cancelled mic); if the browser can't say, camera only. Camera allowed but mic blocked: you're in with video
  and no sound. Without a mic you get no mic button and no muted icon, on either screen (your announcement says
  you have no mic).
- **P3. You see each other once both cameras are on.** With one on, nobody connects: the one who's on sees "Sam's
  camera is off"; the other sees "Turn on your camera to see Alex". With both on, each sees **and hears** the
  other (sound measured, both ways).

**Like a real photobooth**

- **P4. Host on the left, guest on the right, everyone mirrored, on both screens** (your own preview too), so both
  screens show the same picture. Your own video is silent (no echo). Each tile says whose seat it is.
- **P5. The speaking glow:** a tile glows in **that person's own colour** (host pink `rgb(232, 87, 156)`, guest
  blue `rgb(74, 134, 232)`) while sound is actually coming through: your tile while your unmuted mic picks you up;
  your partner's while their sound arrives, even with their camera off; it stops when they mute. Measured on your
  device (nothing is sent), ten times a second, each check covering all the sound since the last (a 20 ms beep
  isn't missed), held through 400 ms gaps between words. Never before you've joined; an empty seat never glows.
  The sound meter starts with your click and is shut down when you leave, close the page, or a join fails; a
  browser without sound processing still gets the call, just no glow.
- **P6. Controls** (shown once your camera is on): Mute/Unmute and camera on/off, with their pressed state. Your
  partner sees "Alex's camera is off" and a muted icon. Their camera off but mic on: their video keeps playing
  (for the sound) but isn't shown.

**Direct and private**

- **P7. No media through our servers:** video and sound go directly between the two browsers (WebRTC). The room
  only passes the small setup messages between the two seated people. The only address-finding (STUN) server is
  Cloudflare's (`stun:stun.cloudflare.com:3478`); no relay (TURN) yet. Accepted and disclosed: once camera
  permission is granted, browsers also share local network addresses with the partner.
- **P8. A different person in your partner's seat ends your call:** if someone new takes the seat (a takeover:
  a new device, or a stranger with the code), your camera turns off, nothing more is sent, and your tile says
  "Someone new took your partner's seat, so your camera turned off. Turn it on again if it's them." The same
  partner coming back (not a takeover) keeps you in the call.
- **P9. The camera turns off** (the light goes out) when you leave, close the page, or the booth ends (session
  over, opened elsewhere, seat taken), even if that happens while the camera prompt is still open.

**Setup rules**

- **P10. Only the host starts the setup; the guest only answers**, so the two can't collide ("glare"). The host's
  setup always has a sound slot and a video slot ("send and receive"), and the guest answers "send and receive" on
  both, so a camera or mic added later fills its slot with no new setup; a replaced track takes the old one's
  place. The partner's sound and video end up in one stream.
- **P11. Sessions:** each joining of the call gets a random 16-character session id; setup messages from other
  sessions are ignored; the call is rebuilt only when a session changes (joining, reconnecting, Try again), and a
  partner can make your browser rebuild it at most **5 times a minute** (once the minute is up, it connects to
  their latest session). Two browsers answering each other's announcements settle at once. Early network-path
  messages are held, **up to 50**.
- **P12. Video restarts:** a failed video connection is restarted by the host up to **3 times** in total (the guest
  waits), then "Couldn't connect video. Some networks block it." with **Try again**, which starts a fresh
  connection. A browser without video support gets "couldn't connect", not a crash.
- **P13. Video quality is capped at 1.5 Mbit/s** (also caps relay data later).

**The server's side (setup messages)**

- **P14. Relay:** only seated people can send; only to the other seat; the server sets who it's from (you can't
  pretend to be your partner); never echoed back; with nobody else there it goes nowhere and isn't queued; only
  parsed fields are passed on (extras dropped, nested ones too).
- **P15. Strict formats:** offers/answers ≤ **12 KB** (and not empty), candidates ≤ **1 KB**, session ids 8–32
  letters/digits, camera/mic flags true/false; a whole message ≤ 16 KB. Anything else is refused and never reaches
  the partner; the room keeps working.
- **P16. No storage on the relay path:** no writes, no alarms; the stored room is byte-for-byte unchanged.
- **P17. Budgets per seat:** **1,000 messages** and **120 wake-ups** (a message more than 10 s after that seat's
  previous one) an hour; every message counts, even malformed ones. Kept with the connection (so they survive the
  room being unloaded from memory, including the one-message-every-11-s "slow drip"), saved when a seat is left (so
  reconnecting doesn't reset them), fresh after an hour; the partner is unaffected. Over either, that connection
  is closed and the website shows **"Too much activity"** without reconnecting (which would loop). Plus the usual
  flood limit (bursts of 50, 20 a second). Together: about 100 requests and 40 minutes of server time per booth
  per hour at most.
- **P18. Hello first:** before `hello`, anything else (including junk) closes the connection; strangers spamming
  before hello can't use up anything real people need to join.

**When something goes wrong**

- **P19. Camera problems** each get a message on your tile and **Try again** (which works once it's fixed):
  - blocked: "Camera access is blocked. Allow the camera for this site in your browser's address bar, then try
    again." (asked once, never a surprise second prompt);
  - missing: "We couldn't find a camera. Plug one in, or open this booth on your phone.";
  - busy: "Your camera is busy. Close other apps using it (like Zoom or FaceTime), then try again.";
  - not https: refused before asking ("Cameras only work on secure (https) pages."); no camera support: "This
    browser can't use a camera…".
  - No camera (or busy) even with a working mic: you stay out of the call (the booth is about video).
- **P20. "Tap to hear"** if the browser blocks sound until a click; tapping plays it.
- **P21. Recovery:** after a Wi-Fi drop the video comes back on its own; after a reload, or your partner leaving
  and coming back, it comes back once the person who reloaded or returned presses Turn on camera again (consent).
- **P22. Accessibility:** the call's states (Turn on camera, live video, mute and camera controls, "camera is
  off") pass the accessibility checks (axe).

## Not in scope

- The relay (TURN) for strict networks (the next PR); "Hide my location" (later, with guest mode).
- A sound-only option (built, tried, removed: decision 54); choosing your own colour (later).
- Swap sides and the layout (#14).

## Decisions

From `DESIGN.md`'s decision log (47–57) and the PR:

| Question                           | Answer (and who decided)                                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| When does the call start?          | Only after your own click (consent first; the 5-question review found the first version shared your address without it) |
| Who starts the setup?              | Always the host (repeated tests: both at once failed ~1 in 3 in Chrome)                                                 |
| Message budget                     | Per seat, 1,000 an hour, kept with the connection (per room would let an intruder cut off the partner)                  |
| Over budget                        | Closed, no auto-reconnect (reconnecting looped; independent review)                                                     |
| Wake-ups                           | 120 per seat an hour on top (server time is the tightest free limit; independent review)                                |
| A takeover                         | Ends your call until you click again (independent review)                                                               |
| Which STUN?                        | Cloudflare's only (every STUN server sees users' IPs; independent review)                                               |
| One button or a sound-only option? | One button, Turn on camera (the user, after trying sound-only: "it's a photobooth, not a call app")                     |
| No camera                          | Say why and offer Try again; no sound-only fallback (without video there's no photobooth)                               |
| Mirroring                          | Host left, guest right, everyone mirrored on both screens, so the strip is what each saw (the user, over Zoom-style)    |

## Cost and abuse (the 5 questions)

- **Cost:** the video is free (direct). Setup is ~20–60 messages per connection (20 messages = 1 request), never
  touching storage; budgets cap a booth at ~100 requests and ~40 minutes of server time an hour; restarts and
  rebuilds are capped (P11, P12).
- **Finding things:** nothing new; no call traffic, and no addresses, without your click, so a stranger with a
  leaked code learns nothing by turning their camera on.
- **Bothering the partner:** a partner can't open your camera or mic, can't make your browser rebuild the call more
  than 5 times a minute, and can't flood you (per-seat budgets close only the flooder).
- **Growth:** per-booth only; the relay (the only thing that can bill) isn't used yet.
- **Many at once:** both pressing Turn on camera together: the host offers, the guest answers; pressing twice opens
  the camera once; a takeover or the booth ending while the camera prompt is open turns the camera off as it opens.

## Test plan

Real-camera browser tests (tagged `@media`) run in Chrome and Firefox only; Playwright's Safari has no test camera.

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1      | e2e `video.spec.ts` ("privacy: your browser sends nothing about the call… until YOU turn your camera on": counts video connections and messages; "the camera doesn't start until you press the button", every browser); `call.test.ts` ("consent: nothing happens until you press…", "nothing your partner sends can open your camera or unmute your mic…", "nothing measures sound before you join…")                               |
| P2      | `media.test.ts` ("openCamera: the camera only…", "…when the mic is already allowed", "mic blocked but camera allowed…", "no microphone? video alone still works"); e2e `video.spec.ts` ("Turn on camera asks for the camera only…", Chrome; "camera allowed but mic blocked…"); `call.test.ts` ("without a microphone"); `CallTiles.test.tsx` ("without a microphone"); realtime `signal.test.ts`, shared `messages.test.ts` (flags) |
| P3      | e2e `video.spec.ts` ("both turn their cameras on…", "both cameras on: each gets the other's sound as well as video", "only one camera on: nobody connects…"); `call.test.ts` ("you join the call…", "partner in first, you second…"); `CallTiles.test.tsx` ("Turn on your camera to see Sam")                                                                                                                                        |
| P4      | e2e `video.spec.ts` ("like a real photobooth: host on the left, guest on the right, everyone mirrored, on BOTH screens…": real on-screen flips); e2e `booth-layout.spec.ts` (order, every browser); `CallTiles.test.tsx` ("camera on: your own video, silent (no echo) and mirrored", "connected: their video… mirrored like yours", "each tile says whose seat it is")                                                              |
| P5      | e2e `video.spec.ts` ("your own tile glows…", "each person glows in their own colour…", "your partner's tile glows… and stops when they mute"); `speaking.test.ts` (all); `CallTiles.test.tsx` ("the speaking glow"); `call.test.ts` ("the sound meter behind the speaking glow")                                                                                                                                                     |
| P6      | e2e `video.spec.ts` ("the mic starts muted; unmuting and turning the camera off show up for the partner"); `CallTiles.test.tsx` ("controls", "their camera off but mic on…"); `call.test.ts` ("unmute / camera off flip the tracks and tell the partner")                                                                                                                                                                            |
| P7      | `peer.test.ts` ("uses the free address-finding (STUN) servers, and no relay yet", "uses only Cloudflare's address server"); realtime `signal.test.ts` (only setup messages pass); `spec.test.ts` ("signal relay")                                                                                                                                                                                                                    |
| P8      | `call.test.ts` ("a DIFFERENT person taking your partner's seat…", "…turning the camera on again clears the notice", "the same partner coming back…", "a different person takes the seat while the camera prompt is open…"); realtime `seats.test.ts` ("telling the partner whether it's a new person"); `CallTiles.test.tsx` ("after a seat takeover…")                                                                              |
| P9      | e2e `video.spec.ts` ("leaving the booth turns the camera off (the camera light goes out)", every browser); `call.test.ts` ("leaving the page turns the camera off…", "leaving while the camera is still opening…", "the booth ending… turns the camera off", "the booth ends while the camera prompt is open…"); `media.test.ts` ("stopStream…")                                                                                     |
| P10     | `peer.test.ts` ("the host starts the setup right away, with a sound slot and a video slot…", "only the host ever offers…", "…it puts its camera and mic on the slots…", "turning the camera on later…", "a different camera (or mic) track replaces…", "the partner's sound AND video end up in one stream…")                                                                                                                        |
| P11     | `peer.test.ts` ("only accepts setup messages from the partner session…", "candidates that arrive too early…", "…but only a call's worth of them", "session ids are random, 16 letters/digits"); `call.test.ts` ("staying in sync without loops", "a partner can't make us rebuild the call more than 5 times a minute", "after the 5-a-minute cap…")                                                                                 |
| P12     | `peer.test.ts` ("a failed connection retries 3 times in total, then gives up", "the guest waits for the host to retry…"); `call.test.ts` ("Try again after giving up starts a fresh connection", "no video support at all…"); `CallTiles.test.tsx` ("couldn't connect: explains, and Try again restarts the link")                                                                                                                   |
| P13     | `peer.test.ts` ("caps the video quality…"; the later-camera test pins `1_500_000`)                                                                                                                                                                                                                                                                                                                                                   |
| P14     | realtime `signal.test.ts` ("the normal path", "you can't pretend a message came from your partner", "extra fields smuggled into a message are dropped…"); `spec.test.ts` ("relays to the partner only…", "strips extra fields in nested…", "a signal with no partner seated goes nowhere and isn't queued…")                                                                                                                         |
| P15     | realtime `spec.test.ts` ("size caps and format checks: sdp ≤ 12 KB, candidate ≤ 1 KB, session 8–32 alphanumerics", "a message over 16 KB is refused…"); `signal.test.ts` ("video setup messages: abuse"); shared `messages.test.ts`                                                                                                                                                                                                  |
| P16     | realtime `signal.test.ts` ("passing messages on never calls storage at all…", "…the stored room is byte-for-byte the same afterwards")                                                                                                                                                                                                                                                                                               |
| P17     | realtime `signal.test.ts` ("the per-seat budgets…": 1,001st message, 121st wake-up, slow drip, unloaded, reconnecting, after an hour, partner unaffected); `spec.test.ts` ("budgets"); `connection.test.ts` ("over the message budget: ends as 'too busy' and does NOT reconnect…"); `RoomView.test.tsx` ("closed by the server (4029) → Too much activity")                                                                         |
| P18     | realtime `join.test.ts` ("must say hello before anything else…", "junk before hello…", "strangers spamming before hello can't stop real people joining"); `spec.test.ts` ("before hello, junk or any other message closes with 4400"); `signal.test.ts` ("someone who hasn't said hello… can't send any")                                                                                                                            |
| P19     | e2e `video.spec.ts` ("camera problems (every browser)": blocked, missing, busy, then Try again works; "no camera (or it's busy) but a working mic…"); `media.test.ts` ("not on https: refuses before asking", "a browser without camera support", "problemFor…", "camera blocked: says so, after trying the camera alone once"); `call.test.ts` ("blocked camera…")                                                                  |
| P20     | `CallTiles.test.tsx` ("if the browser blocks sound until a click: 'Tap to hear'")                                                                                                                                                                                                                                                                                                                                                    |
| P21     | e2e `video.spec.ts` ("losing the internet: the video comes back with it", "reloading the page: the call starts again", "the partner leaves and comes back: video comes back too"); `call.test.ts` ("a NEW session from the partner…", "we reconnect (a new welcome): a new session is announced too")                                                                                                                                |
| P22     | e2e `accessibility.spec.ts` ("room page in a video call…", @media)                                                                                                                                                                                                                                                                                                                                                                   |

## Changed since

- **#14:** the videos moved into the left column of the booth screen (the steps panel on the right). The people
  are shown in the **room's order**: host on the left **to start**, and **Swap sides** (on the Shoot step) flips
  both screens; colours follow the person, not the side. The empty partner tile's name tag says **"Waiting…"**.
  Found while testing #14 (a #13 bug): Firefox's setup burst got the host closed for "Too much activity", so the
  website now **paces its own messages** to 80% of the flood limit (bursts of 40, then 16 a second), and sound and
  video **share one network path** ("max-bundle"), halving the setup messages.
- **#15:** your own name tag became the button that edits your name ("You (Alex), edit your name"), still saying
  "muted" while your mic is off. Refresh room is gone, so "the host refreshes → the removed partner's camera turns
  off" no longer exists.

## Tested since #16 (these had no test)

Each item below got its test in #16: the test titles start with this spec's number and the promise (e.g. "#13
P5: …"), so `grep -rn "#13 P" apps packages` lists them. None found a bug. Anything still only checkable by hand is under
"Needs real devices".

Most important first. Each would fail if the promise broke; today nothing does.

1. **P5, the glow sends nothing** (privacy: "measured on your device, nothing is sent"): `call.test.ts`: with the
   sound meter reporting speech for several checks, no message is sent (`room.sent` unchanged).
2. **The numbers in P11, P12 and P15–P17** (5 rebuilds a minute, 3 restarts, 12 KB, 1 KB, 1,000 messages, 120
   wake-ups, the 10 s gap, bursts of 50): the tests read them from `LIMITS`, so a wrong number would still pass
   (1.5 Mbit/s, the 50 held candidates and the STUN address are pinned). Pin each documented value once, in
   `packages/shared/src/api.test.ts` ("limits are internally consistent").
3. **P9, the camera off for every ending:** only session over, opened elsewhere and seat taken are tested. Add
   "Too much activity", "Lost connection" and "No booth here" (booth closed) to `call.test.ts` ("the booth
   ending… turns the camera off").

**Needs real devices** (the deploy checklist's item 8: an iPhone with Safari and a laptop, on Wi-Fi and on mobile
data; Playwright's Safari has no test camera, and phones need https, so a preview deploy):

- Seeing and hearing each other (P3), the mirrored same picture (P4) and the glow (P5) on Safari/iPhone.
- The camera-only prompt on Safari (P2): whether Safari can say the mic is already allowed (if not, camera only).
- "Tap to hear" (P20), which mostly happens on iPhone.
- Recovery on Safari (P21), including the phone switching between Wi-Fi and mobile data.
- The camera light really going out on an iPhone (P9; the pretend camera covers WebKit's code path).
- "Couldn't connect video" on a strict network (P12), until the relay arrives.

## Changes

- 2026-12-05: written after the fact from the PR description, DESIGN.md and the tests.
- 2026-12-05 (#16): every promise listed as untested got a test; see "Tested since #16".
- 2026-12-05 (#17): the camera button is an icon on your own tile, next to your name tag (Turn on camera, then
  Turn camera off / on), instead of a button in the middle of the tile and another under the videos.
- 2026-12-05 (#17, after trying it): the camera and mic buttons are icons at the bottom right of your tile, the
  same height as your name tag (Mute / Unmute moved there from under the videos).
- 2026-12-05 (#17, after trying it): on first visit, Turn on camera is back in the middle of your tile (the corner
  icon only shows your camera is off until then, then it is the toggle).
