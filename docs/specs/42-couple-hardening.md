# 42: What couples could hit (hardening, part 2 of 3)

**Status:** Approved (2026-12-12), in progress · **PR:** #42 · **Tag:** `progress/42-couple-hardening`

## Goal

Two audits (2026-12-11) found ways a date can get stuck or spoiled in the website: a shoot that runs without your
camera, phones with no mic or camera controls past the lobby, a camera that dies unnoticed, and a few ways a
modified partner browser can wear down yours. This PR fixes them, plus the smaller items and the test gaps the
second review listed. Part 1 (#40) was the server; part 3 (#43) is the deploy.

## Sketches

Real-code mockups on `exp/couple-hardening-mockups`; the options are in `docs/specs/42-couple-hardening/`.

- **Phones, past the lobby (P3):** A, your mic and camera buttons on your tile (top right on phones, bottom right
  on computers, as now); or B, your name tag opens a small menu with Mic and Camera (as in the lobby). **Picked: A** (the user, 2026-12-12: one tap, always visible, the same buttons as on a computer; B hid them behind your name and its menu covered Ready).
- **During the shoot (P2):** your camera button is gone; your mic button stays.

## Promises

**The shoot**

- **P1. A shoot never runs without your camera.** Turning your camera off clears your Ready (on Get ready, and
  between photos in 1 by 1). While your camera is off, Ready on Get ready can't be pressed, and says why ("Turn
  on your camera to take photos"). So a shoot only starts with both cameras on.
  - The bug it fixes: Ready, then camera off: the countdown took every photo without you and Pick couldn't be
    finished.
- **P2. Your camera stays on during the shoot.** From the moment a countdown starts until the shoot stops (Stop,
  all photos taken, or a dropout), your camera button is hidden, on your tile and in any menu. Your mic button
  stays. (Decided by the user: "they can't turn it off mid shoot, unless they press stop".)
- **P3. Phones have mic and camera controls everywhere.** Past the lobby, a phone shows your mic and camera
  controls (A: buttons at your tile's top right), on every step. Camera off on a phone in the lobby isn't a dead end: Get
  ready's note says to turn it on, and the control is there.
- **P4. A camera that dies is noticed.** If your camera stops by itself (a phone call, an unplugged webcam,
  permission taken away), it's treated as camera off: your partner is told, a shoot in progress stops (as turning
  it off does), the call stays (so photos still go over it), and your camera button opens it again.
  - Lost photos stay lost (decided by the user: the extra photos are the retakes; no "shoot again" on Pick).
- **P5. Moving a photo already on the card works** in Chrome, Firefox and Safari (a real-browser test; the user's
  try in Chrome worked, so this is a check, fixed only if a browser fails it).
- **P6. Stop is sent once per shoot**, not again on every screen update after it ends.
- **P7. Pick says what each photo is**, for screen readers: "Photo 3, lost", "Photo 3, still arriving", "Photo 3,
  in slot 2".

**Smaller**

- **P13. Back to lobby on Done waits for a partner whose Wi-Fi blipped.** Alone on Done, Back to lobby (which
  starts a new round and clears this one's photos) works on your own only once your partner has been gone 30 s,
  so a blip doesn't wipe their photos before they download. (The user: yes.)
- **P14. The brake's screen doesn't offer something that won't work.** "Magnolia is very busy today" shows "Enter
  a code" (to join a partner who's waiting) but not "Create a new room". (The user: yes.)
- **P15. Housekeeping:** the photo channel no longer replaces the video code's close handler; no `<div>` inside a
  `<button>` on Pick.

**Tests the second review asked for** (no behaviour change; the call and quality ones go with P8–P12): the Shoot
note still open at 3.5 s and closed at 4 s; the countdown's look; every colour's halo (and the talking halo); Pick's
preview in dark mode; the "bars settle" browser test checks they appeared first; small look checks (a greyed
colour has no hover tint, the mic button's lift); FILMING's headings and no personal details.

## Not in scope

**Split off into the next PR (2026-12-12, it grew too big for one):** P8–P12, your partner can't wear down your
browser (the message budget and re-offers, photo resends across reconnects, keeping the first copy of their
half, huge or slow photos, the camera size flip-flop), and the review's tests for the call and quality code. The
numbers stay as written there, so the next spec can keep them:

- **P8. Your messages are kept for what matters.** A partner's browser asking yours to rebuild the call over and
  over is answered at most 4 times per call (the first, plus 3 reconnects), then "Try again". Your browser keeps
  the last 100 of your seat's 1,000 messages an hour for booth actions (Ready, Stop, picks), and sends booth
  actions before queued video setup, so your Ready and Stop never wait behind it.
- **P9. Photos are sent at most twice per round, even across reconnects** (a reconnect used to reset the count, so
  one photo could be sent again and again).
- **P10. Your partner's half on your card can't be swapped.** Once your browser has their half of a photo, it keeps
  that first copy; another copy is accepted only for a photo that never arrived.
- **P11. Huge or slow photos are refused.** Your browser tells your partner's it accepts messages up to 256 KB
  (Firefox otherwise allows ~1 GB); a piece bigger than 16 KB ends that photo. Only baseline JPEGs are accepted
  (a "progressive" one with hundreds of passes takes seconds to decode).
- **P12. Your camera size doesn't flip-flop.** A partner rebuilding the call every few seconds can't make your
  camera switch between 720p and 1080p each time: the 10 s wait after a step down carries over to the new call.

The deploy (#43): `workers.dev` off, static room pages, a staging server, security headers, the edge rate limit,
Workers Logs, the brake's key, GitHub settings. PostHog after the deploy.

## Decisions

| Question                | Answer (and who decided)                                                                |
| ----------------------- | --------------------------------------------------------------------------------------- |
| Ready, then camera off  | Clears your Ready; Ready can't be pressed with the camera off (the user, 2026-12-12)    |
| Camera during the shoot | Hidden from the countdown until the shoot stops (the user)                              |
| Pick with lost photos   | No way out: lost is lost, the extras are the retakes (the user)                         |
| Phone controls          | A: your mic and camera buttons on your tile, top right on phones (the user, 2026-12-12) |
| Back to lobby alone     | Waits until your partner has been gone 30 s (the user)                                  |
| The brake's screen      | No "Create a new room" (the user)                                                       |

## Cost and abuse (the 5 questions)

- **Cost:** nothing new reaches the server; P8 lowers what a modified partner can make your browser send (and so
  your seat's message use); P9 caps photo resends, which would cost money through a future relay.
- **Finding things:** nothing new.
- **Bothering the partner:** P8–P12 are all about a modified partner browser; P13 stops one person's Back wiping
  the other's photos during a blip.
- **Growth:** browser-side only; nothing changes at 10× or 100×.
- **Many at once:** both pressing Ready as one turns a camera off (P1: the Ready that arrives after the camera-off
  is cleared); a camera dying at the moment of a photo (P4: the photo is lost, the shoot stops, as a dropout).

## Test plan

| Promise          | Tests                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| P1, P2, P4, P6   | web unit (RoomView, ShootStep, call); e2e: Ready then camera off; the camera button gone during a countdown; a camera stopped by the browser |
| P3               | web unit (CallTiles at phone width); e2e on a phone screen: mute and camera off on Layout, Shoot, Pick                                       |
| P5               | e2e in Chrome, Firefox, Safari: drag a card photo to another slot                                                                            |
| P7               | web unit (labels)                                                                                                                            |
| P8–P12           | web unit (peer, photoExchange, quality); realtime where the room is involved                                                                 |
| P13              | realtime (Done alone: 29 s / 30 s); web unit                                                                                                 |
| P14              | web unit                                                                                                                                     |
| P15, review gaps | web unit and e2e as listed                                                                                                                   |

## Changes

- 2026-12-12, after the independent review (each with a failing test first): a shoot that starts anyway with your
  camera off (your partner's Ready landed just before yours was taken back) stops, and the camera button is hidden
  only while the camera is on; a camera that dies keeps the call (and the photos going over it) and your camera
  button opens it again; Back to lobby's 30 s alarm is set only while it's to come (it looped when nobody pressed
  it) and is set when you press it; a reload or second tab in your seat still waits the 30 s. P4's message is the
  camera-off one ("…turned their camera off, so the shoot stopped"). Still possible, accepted: if both of you
  drop on Done, whoever's back first doesn't wait.

- 2026-12-12, while writing the tests: split; P8–P12 (partner protections) go to the next PR, so this one stays
  one thing (the shoot and the camera, plus three small fixes).
