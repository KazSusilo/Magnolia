# #17: The Shoot step (Get ready, and taking the photos)

**Status:** Draft · **PR:** #17 · **Tag:** `progress/17-shoot`

## Goal

The heart of the photobooth: once you're both ready, the same countdown runs on both screens and each of you
takes your own photo at the same moment, like a real booth. This PR is the **Get ready** screen (1 by 1 on or
off, halves or full) and **the shoot itself** (centred cameras, the countdown, the photos filling up). The review
with retakes, sending photos to your partner, Pick, Style and Download come next, in that order (see "Not in
scope").

## Promises

**The steps**

- **P1. The steps bar** becomes **Layout → Shoot → Pick → Style → Done** ("Frame" renamed "Style": it's the look
  of the card, and "frame" was easy to confuse with the layout). Shoot has screens inside it: **Get ready**, then
  **the shoot**, then (in #19) the review.

**Layouts: sideways cards, halves or full**

- **P2. Six layouts** (named **Grid W** for the wide, sideways grid and **Grid L** for the long, upright one; each
  option says just its name and photo count, "4 photos", so the list is short and never scrolls). Most photos are one camera's shape, **16:9** (4 of them fit a 2-inch strip); Grid L
  and Polaroid have **square** photos. The Layout step's sketches are drawn to scale, and each option's text fits
  inside its card.

  | Layout   | Print size                                        | Photo  | Halves or Full  |
  | -------- | ------------------------------------------------- | ------ | --------------- |
  | 4-cut    | Strip 2×6 in                                      | 16:9   | Halves (always) |
  | 3-cut    | Strip 2×6 in                                      | 16:9   | Halves (always) |
  | 2-cut    | Card 4×6 in, upright                              | 16:9   | Your choice     |
  | Grid W   | Card 6×4 in, sideways (2×2)                       | 16:9   | Your choice     |
  | Grid L   | Card 4×6 in, upright (2×2, room for the date)     | Square | Halves (always) |
  | Polaroid | A Polaroid: one square photo, thick bottom border | Square | Halves (always) |

- **P3. Halves or full.** Strips, Grid L and the Polaroid are always Halves (Full would make you tiny); on
  the 2-cut and Grid W you choose on Get ready (starts on **Halves**):
  - **Halves:** each photo is split down the middle, so you look like one picture together (half a heart each
    meets in the middle). Each of you is the middle of your camera, cropped to half the photo (8:9, almost square).
  - **Full:** each photo is your two whole cameras next to each other (nothing cropped, smaller faces), centred in
    the photo with the card's colour around them. On screen, **each camera's border fits its own picture** (usually
    wide), not the halves' shape.
- **P4. What you see is what you get:** on Get ready and during the shoot, the videos are shown in exactly the
  photo's shape and crop (Halves joined in the middle; Full side by side), live, so the photo is what you saw.

**Get ready** (as in the user's reference: videos left, settings and the big button right, the photos area under
the videos)

- **P5. The title "Get ready"**; **Back** at the top left of the cameras (under Leave booth); **Swap sides**
  under the cameras (where it is during the shoot); the videos on the
  left (in the photo's shape, P4); on the right, the settings **in one row**, a big **true-to-scale preview of your strip or card**
  (its photo slots where they'll print, filling with your photos as you shoot) and a big **I'm ready** button. The
  right-hand panel ends level with the cameras (it doesn't stretch down). Under the cameras, in the cameras'
  column (the panel never pushes them down; they wrap onto two rows if needed): the **photos area**, one dashed,
  numbered empty slot per photo (6 for a 4-cut). On a phone or narrow
  window, stacked: videos, the panel, the photos area.
- **P6. The settings** (either of you can change them; the room's answer shows on both screens, like the layout;
  every click counts, with no half-second gap: settings are a small button, and each click still counts against
  the message budgets):
  - **1 by 1**, on or off (**starts on**). **On: manual**, each photo waits until you both press **Take photo**
    (P12). **Off: automatic**, the photos are taken one after another (P11).
  - **The timer: 3, 5 or 10 s** (starts on **3 s**); clicking it cycles **3 → 5 → 10 → 3**, in either mode. With
    1 by 1 it's the time from both pressing Take photo to the photo; automatic, the time between photos.
  - **Halves / Full** (P3), on cards only, as two buttons of the **same size**, each with a small drawing (Halves:
    one frame split down the middle; Full: two whole frames side by side), so neither looks bigger. Choosing a
    strip on Layout sets Halves.
  - Changing a setting clears both "I'm ready"s (you agree on the final choice); they can't change once the shoot
    has started.
- **P7. How many photos:** your layout's photos **plus 2 extras**, so the Pick step has a choice: 4-cut 6, 3-cut 5,
  2-cut 4, Grid W 6, Grid L 6, Polaroid 3. The photo slots are **centred** (never a gap on one side); during
  the shoot they're bigger.
- **P8. I'm ready:** when you've **both** pressed it, you go to the shoot together ("Waiting for Sam…" / "Sam is
  ready" under it, as on Layout). It needs your camera on ("Turn on your camera to take photos").
  - Negative: alone, or with a partner whose connection has gone silent (90 s), you can't go on. A Ready that
    named different settings or a different layout from the room's doesn't count.
  - Boundary: two Readys at the same instant start it once.
- **P9. Back** (to Layout) is on Get ready **only before any photo is taken**: the Back button, or clicking
  **Layout** in the steps bar (earlier steps are clickable; later ones never are). After the first photo there's
  no going back (starting over will live on the Done screen, later).

**The shoot**

- **P10. The cameras, centred and big** (in the photo's shape), the countdown over them, with a **big strip/card
  preview to their right, level with them** (the cameras are a little smaller to make room); under them, **Swap sides** and **Stop** (Timed) or **Take photo** (1
  by 1), then the photos area (the numbered slots) filling up. No side panel.
- **P11. Automatic (1 by 1 off):** each photo is taken one timer after the last (the first one timer after you
  both pressed I'm ready): with 10 s, photo _n_ is at **n × 10 s** (a 6-photo shoot takes 60 s); with 3 s, **n × 3
  s**. "3, 2, 1" shows over the cameras for the **last 3 s** of each wait; before that, "Next photo in 7".
- **P12. 1 by 1:** when you've both pressed **Take photo** ("Waiting for Sam…"), one timer runs (3 s to start:
  "3, 2, 1") and the photo is taken; then it waits for you both again.
- **P13. The same on both screens:** the room sends one "start" message to both of you; each browser runs the
  timer from when it arrived, so the screens are within the network delay of each other (usually well under a
  quarter of a second). Time is kept by the clock, not by ticks, so a slow or busy tab doesn't drift.
- **P14. The moment:** a white **flash** over the cameras when the photo is taken (a brief border instead if
  you've asked your device for reduced motion); "Photo 2 of 6". Screen readers hear "Photo 2 of 6 in 3" and
  "Photo taken".
- **P15. Each of you takes your own photo**, from your own camera at its full resolution (up to 1920×1080), not
  from the partner's video (it would be blurry). Mirrored, exactly as you see yourself; cropped as P3. Saved as a
  JPEG in the tab's memory only: **never uploaded**, never sent anywhere in this PR.
- **P16. The photos area fills up:** each slot shows the photo pair as it was taken (your half on your side, at
  that moment's sides). Your partner's half is, for now, **a preview from what you saw of them** (their video on
  your screen, at the same moment, cropped the same way): it stays in your tab, like yours. #18 replaces it with
  their full-resolution photo. The strip/card preview shows Halves or Full as it'll be (one frame split; or two
  whole frames side by side).
- **P17. After the last photo:** "All 6 photos taken", with the photos area; "Reviewing and retaking them is
  coming next" (#19).

**Swap sides, Stop, dropouts**

- **P18. Swap sides works throughout**, on Get ready and during the shoot, even during a countdown, **except in
  the last 1 s before a photo** (the room refuses it then, so nobody is caught mid-move and both screens agree on
  the sides). Each photo keeps the sides the room had at its moment. (In 1 by 1, between photos, you can always
  swap.)
- **P19. Stop** (Timed): either of you presses it; the countdown stops on both screens, the photos already taken
  are kept, and you're both back to "not ready". **Continue** (both) carries on from the next photo, with a full
  timer.
- **P20. A dropout stops it:** if either of you leaves, your connection to the room closes, your partner's
  browser sees the **video connection to you fail**, or you turn your camera off, the shoot stops the same way
  (photos kept). "Sam left, so the shoot stopped" / "Sam's camera is off, so the shoot stopped" / "Lost the
  video connection, so the shoot stopped" is shown and announced. In 1 by 1, a dropout cancels a running timer.
  (The room's own "silent for 90 s" rule is too slow for a 60 s shoot, so mid-shoot the browsers report it.)
- **P21. Both end up with the same photos:** the room decides which photos count. A photo counts only if the
  stop came **at least 1 s after** its moment; both browsers drop any later one. So a stop right at the click
  can't leave you with 3 photos and your partner with 4.
- **P22. Locked during the shoot:** the settings, the layout and Back. Names can still change.

**Kept and costs**

- **P23. Kept like the rest of the booth (#14 P14):** the settings, which photos count (and each one's sides) and
  where you are survive a reload, the room being unloaded from memory, and your connection being replaced. A
  reload during the shoot stops it (your old tab's camera is gone). The **photos themselves** live in your tab:
  a network blip keeps them; a reload or a new tab loses your copy (the sending PR has your partner's tab send
  them back).
- **P24. Cheap:** each press (a setting, I'm ready, Take photo, Swap, Stop) is one message (1/20 of a request); no
  timers in the room, no extra storage writes; the room is never kept awake by a countdown (it works out what's
  been taken from the start time when asked). Everything counts against the usual budgets.

## Not in scope (the order after this)

1. **#18 A direct channel, and sending photos:** a WebRTC "data channel" straight between your browsers (free,
   nothing through our server); each photo is sent to your partner as soon as it's taken, at full resolution, so
   you both see (and later download) both halves; size and count caps, only real images accepted; sent back
   after a reload. (Before the review: you can't agree to retake a photo you haven't both seen.)
2. **#19 Review and retakes:** after the last photo, all of them bigger, each with Retake; a retake happens when
   **you both** tap Retake on the same photo ("Sam wants to retake #3"); tapping another photo changes your
   choice; Ready (both) moves on to Pick.
3. **#20 Your partner's cursor**, over the same direct channel, from the moment you're both in the booth.
4. **#21 Pick:** drag photos into the layout's slots, in the order you want.
5. **#22 Style and Download.**
6. Later: backgrounds, face filters, the pose guide, Flash and Song toggles, what comes after Done (go again, a
   new activity; continuous rooms or one per activity, undecided), the waiting-screen redesign, the relay for
   strict networks (C2).

## Decisions

| Question                                      | Answer (and who decided)                                                                                                            |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Split the work into several PRs?              | Yes, in the order above (the user left the split to engineering; sending is separate for its security review)                       |
| The steps bar                                 | Layout → Shoot → Pick → Style → Done; Shoot has Get ready, the shoot, the review (recommended; not objected to)                     |
| How do you start?                             | Both press I'm ready on Get ready (the user)                                                                                        |
| Timer                                         | No choice: automatic is a photo every 10 s, "3, 2, 1" in the last 3; 1 by 1 is manual (the user, after trying it)                   |
| 1 by 1                                        | Both press Take photo for each (the user)                                                                                           |
| Extra photos for Pick?                        | Layout + 2 (the user)                                                                                                               |
| Halves or full?                               | Both, a choice on Get ready, starting on Halves; Grid (and Polaroid) sideways (the user)                                            |
| Who changes the settings?                     | Either, the room referees (recommended; not objected to)                                                                            |
| Screen layout                                 | The user's reference: Get ready with videos left and settings right; the shoot centred; the photos area under the videos (the user) |
| Swap sides                                    | Any time, even during a countdown, except the last 1 s before a photo (the user)                                                    |
| Camera off mid-shoot                          | Stops the shoot like Stop; photos kept (the user)                                                                                   |
| Retakes                                       | Both pick the same photo; in #19, after sending (#18), so you've both seen it (the user)                                            |
| Back to Layout                                | Only before any photo is taken; starting over goes on Done later (the user)                                                         |
| Flash, Guide, Song, backgrounds, face filters | Not now (the user)                                                                                                                  |
| Partner's cursor                              | Yes, from the moment you're both in the booth; its own PR, #20 (the user)                                                           |

## Cost and abuse (the 5 questions)

- **Cost:** a shoot is a handful of presses (settings, two I'm readys, Take photos, swaps, a Stop), 1/20 of a
  request each, no storage writes, no timers keeping the room awake. Photos never touch the server. No new money
  risk; nothing can bill.
- **Finding things:** nothing new to find; only seated people can change anything.
- **Bothering the partner:** a partner can't start a shoot or take a photo without your I'm ready / Take photo
  (nobody photographs you by surprise: you always see the countdown). They can stop or swap repeatedly, but each
  restart needs you, swaps keep the 500 ms gap, everything counts against the message budgets, and swaps are refused in the
  last second. Your photos stay in your tab.
- **Growth:** per-booth state only (settings, a start time, the photos' sides); nothing shared between booths.
- **Many at once:** the room handles one message at a time: two Readys at the instant start once; Stop and a
  dropout together stop once; a stop or swap at the moment of a photo is settled by the 1 s rules (P18, P21); two
  tabs: the newest connection wins, and the shoot stops.

## Test plan

| Promise    | Tests (planned)                                                                                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1         | `RoomView.test.tsx` (the steps bar names); e2e                                                                                                                                         |
| P2, P3, P7 | shared `booth.test.ts` (shapes, sideways, counts 6, 5, 4, 6, 3); web `crop.test.ts` (halves and full rectangles for each shape, 16:9 and 4:3 cameras)                                  |
| P4, P10    | `RoomView.test.tsx` (the videos in the photo's shape); e2e `@media` (screenshots of each screen)                                                                                       |
| P5, P6     | `RoomView.test.tsx` (Get ready, the settings); realtime `shoot.test.ts` (either changes, 500 ms gap, clears Readys, locked in the shoot)                                               |
| P8, P9     | realtime `shoot.test.ts` (both Ready; alone, silent, stale settings, simultaneous; Back only before photos); `RoomView.test.tsx` (camera off)                                          |
| P11–P13    | web `schedule.test.ts` (fake clock: n × 10 s, n × 3 s, "3, 2, 1" in the last 3, a frozen tab catches up); realtime (1 by 1 needs both); e2e both screens count together                |
| P14–P16    | `RoomView.test.tsx` (flash, reduced motion, announcements, slots fill with sides); web `capture.test.ts` (own camera, up to 1920×1080, mirrored, crop, JPEG, no network); e2e `@media` |
| P17        | `RoomView.test.tsx`; e2e (a Polaroid shoot end to end: 3 photos)                                                                                                                       |
| P18        | realtime `shoot.test.ts` (swap at 1.1 s and 0.9 s before a photo; each photo's sides)                                                                                                  |
| P19–P21    | realtime `shoot.test.ts` (Stop, Continue, leave, drop, silent, camera off; stop 0.9 s and 1.0 s after a photo); e2e (partner closes the tab mid-countdown)                             |
| P22        | realtime `shoot.test.ts` (settings, layout, Back refused during the shoot; name allowed)                                                                                               |
| P23        | realtime `shoot.test.ts` (reload, unloaded, replaced connection)                                                                                                                       |
| P24        | realtime `shoot.test.ts` (spies on storage writes and alarms; budgets)                                                                                                                 |

## Changes

- 2026-12-05: drafted for the user's review.
- 2026-12-05: the user's first answers: Ready again on Shoot, individual retakes from a review, a photos area,
  swap during the shoot.
- 2026-12-05: the user's reference screen and second answers: a Get ready screen (timer 3/5/10, 1 by 1, halves or
  full), centred cameras for the shoot, Grid and Polaroid sideways, swap except the last 1 s, camera off stops,
  retakes both-agree (moved to #18), Back only before photos, the cursor as its own PR; the work split into
  #17–#22.
- 2026-12-05: sending photos moved before the review (#18), so you've both seen a photo before agreeing to
  retake it (the user's catch); the cursor is #20.
- 2026-12-05: while writing the tests: P20's "silent for 90 s" can't catch a dropout in a 60 s shoot, so the
  browser that stays reports a failed video connection instead (the room still stops on a closed connection).
- 2026-12-05: after trying it: no half-second gap on the settings (a second click was ignored); the Timer and 1
  by 1 are two choices (click the Timer to select it, again to cycle); 1 by 1 counts "3, 2, 1"; in Full, each
  camera's border fits its picture.
- 2026-12-05: after trying it: strip photos (4-cut, 3-cut) are 3:2, so each half is 3:4 instead of a tall 2:3
  (the user picked this over showing whole cameras with the slice marked).
- 2026-12-05: after trying it: no timer to choose. 1 by 1 off is automatic (a photo every 10 s); on is manual
  (Take photo, then "3, 2, 1").
- 2026-12-05: after trying it: every photo is one camera's shape (16:9); strips are always Halves, cards choose
  Halves or Full; a true-to-scale preview of the strip or card on Get ready; Back at the top left of the cameras
  and Layout clickable in the steps bar; the right-hand panel ends level with the cameras.
- 2026-12-05: found while taking the screenshots: a layout chosen within half a second of Back was ignored (the
  500 ms gap was across all booth changes). The gap is now per kind (#14 P16 updated).
- 2026-12-05: after trying it: the timer is shown (10s, or 3s with 1 by 1); the photo slots sit under the
  cameras only; during the shoot the strip/card preview is to the right of the centred cameras; the camera button
  is an icon on your tile, next to your name tag (#13 P1 updated).
- 2026-12-05: after trying it: 1 by 1 is the default, with a 3 s timer; the timer is a choice again (3 → 5 → 10)
  in both modes; Halves and Full are same-size buttons with drawings; the photo slots are part of the cameras'
  column; a bigger preview during the shoot; the camera and mic buttons are icons at the bottom right of your
  tile, the same height as your name tag (#13 updated).
- 2026-12-05: after trying it: Polaroid is Halves only (a square photo, drawn as a real Polaroid); a new Grid
  vertical layout (upright, 2×2 square photos, Halves only); the photo slots are centred and bigger during the
  shoot; the strip/card preview shows Halves or Full; your partner's half is a preview from their video until
  #18; your camera icon shows off when your camera is off; the camera and mic buttons take your colour.
- 2026-12-05: after trying it: the grids are named Grid W (wide) and Grid L (long); the options say just "4
  photos"; the sketches and the strip/card preview spread the photos down the whole card; the preview on Get ready
  is the big one and the photo slots are bigger; the settings (timer, 1 by 1, Halves, Full) fit one row; Swap
  sides is under the cameras on Get ready too.
