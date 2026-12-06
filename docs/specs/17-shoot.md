# #17: The Shoot step (Get ready, and taking the photos)

**Status:** Implemented in #17 · **PR:** #17 · **Tag:** `progress/17-shoot`

## Goal

The heart of the photobooth: once you're both ready, the same countdown runs on both screens and each of you
takes your own photo at the same moment, like a real booth. This PR is the **Get ready** screen (the timer, 1 by

1. and **the shoot itself** (centred cameras, the countdown, the photos filling up). The waiting room, sending
   photos to your partner, Pick, Style and Download come next, in that order (see "Not in scope").

## Promises

**The steps**

- **P1. The steps bar** becomes **Layout → Shoot → Pick → Style → Done** ("Frame" renamed "Style": it's the look
  of the card, and "frame" was easy to confuse with the layout). Shoot has two screens: **Get ready**, then **the
  shoot**.

**Layouts and photos**

- **P2. Four layouts**, in this order, as tiles (the user's reference): a drawing of the layout's **traditional
  shape** (a pink-to-blue frame, white photo boxes; the general look to expect, not the exact print), the name in
  bold and a short line under it. The words always fit inside the tile (they wrap, never cut off). The chosen tile
  has a pink border and tint.

  | Name     | Line under it | The drawing                               |
  | -------- | ------------- | ----------------------------------------- |
  | 4 cut    | Classic       | a tall strip of four near-square photos   |
  | Grid     | 2×2           | a wide card, four photos two by two       |
  | 2 cut    | Two shots     | an upright card, two photos               |
  | Polaroid | Instant photo | a square photo over a thick bottom border |

  **Every photo is one camera's shape, 16:9**; the prints are shaped to fit them:

  | Layout   | Print size (sized so the 16:9 photos fill it)                |
  | -------- | ------------------------------------------------------------ |
  | 4-cut    | Strip 2×5 in                                                 |
  | 2-cut    | Card 4×5 in, upright                                         |
  | Grid     | Card 6×4 in, sideways (2×2)                                  |
  | Polaroid | A wide Polaroid, 4×3 in: one 16:9 photo, thick bottom border |

  (Two people side by side make a 16:9 photo; a 2×6 strip or a 4×6 card left a lot of white space around them,
  so the cards are shaped to the photos, with a little room for the date.)

- **P3. Halves, always:** each photo is split down the middle, so you look like one picture together (half a heart
  each meets in the middle). Each of you is the middle of your camera, cropped to half the photo (8:9, almost
  square). There's no other option.
- **P4. What you see is what you get:** on Get ready and during the shoot, the videos are shown in exactly the
  photo's shape, joined in the middle, live, so the photo is what you saw.

**Get ready** (as in the user's reference: videos left, settings and the big button right, the photos under the
videos)

- **P5. The title "Get ready"**, with **Back** at the top left of the panel, on the title's line; the videos on the
  left (in the photo's shape, P4, small enough that the photos under them show without scrolling); **Swap sides**
  under the cameras (where it is during the shoot); then **the photos**: one dashed, numbered empty slot per
  photo, **all in one row**, centred. On the right, a short panel: the settings in one row and a big **Ready**
  button (pressed: **Not ready**; the same height as Swap sides) (no strip/card preview: Get ready is only for choosing 1 by 1 and the timer), so the cameras and
  the photos under them can be bigger; the panel keeps its own height and never pushes the photos down. On a
  phone or narrow window, stacked.
- **P6. The settings** (either of you can change them; the room's answer shows on both screens, like the layout;
  every click counts, with no half-second gap; each click still counts against the message budgets):
  - **1 by 1**, on or off (**starts on**). **On: manual**, each photo waits until you both press **Take photo**
    (P12). **Off: automatic**, the photos are taken one after another (P11).
  - **The timer: 3, 5 or 10 s** (starts on **3 s**); clicking it cycles **3 → 5 → 10 → 3**, in either mode. With
    1 by 1 it's the time from both pressing Take photo to the photo; automatic, the time between photos.
  - Changing a setting clears both "I'm ready"s (you agree on the final choice); they can't change once the shoot
    has started.
- **P7. How many photos:** your layout's photos **plus 2 extras** (they're the retakes: Pick chooses the best),
  so: 4-cut 6, 2-cut 4, Grid 6, Polaroid 3.
- **P8. Ready:** when you've **both** pressed it, you go to the shoot together ("Waiting for Sam…" / "Sam is
  ready" under it, as on Layout). It needs your camera on ("Turn on your camera to take photos").
  - Negative: alone, or with a partner whose connection has gone silent (90 s), you can't go on. A Ready that
    named different settings or a different layout from the room's doesn't count.
  - Boundary: two Readys at the same instant start it once.
- **P9. Back** (to Layout) is on Get ready **only before any photo is taken**: the Back button, or clicking
  **Layout** in the steps bar (earlier steps are clickable; later ones never are). After the first photo there's
  no going back (starting over will live on the Done screen, later).

**The shoot**

- **P10. The cameras, centred** (in the photo's shape, small enough that the photos under them show without
  scrolling), the countdown over them; under them, **Swap sides** and the one shoot button, which **never
  disappears**: **Take photo** (1 by 1) or **Continue** (automatic, after a Stop) while waiting, **Stop** while a
  countdown runs; then the photos, **all in one row**, filling up. No side panel, no strip/card preview (the
  shoot takes more photos than the card holds; Pick shows the card).
- **P11. Automatic (1 by 1 off):** each photo is taken one timer after the last (the first one timer after you
  both pressed Ready): with 10 s, photo _n_ is at **n × 10 s** (a 6-photo shoot takes 60 s); with 3 s, **n × 3
  s**. "3, 2, 1" shows over the cameras for the **last 3 s** of each wait; before that, "Next photo in 7".
- **P12. 1 by 1:** when you've both pressed **Take photo** ("Waiting for Sam…"), one timer runs (3 s to start:
  "3, 2, 1") and the photo is taken; **Take photo is back** for the next one as soon as the photo counts (1 s
  after it; greyed out in that second, never Stop, so it can't drop the photo you just took).
- **P13. The same on both screens:** the room sends one "start" message to both of you; each browser runs the
  timer on the room's clock (learned from the room's messages, keeping the least-delayed one, so one late
  message can't shift your countdown), so the screens are within the network delay of each other (usually well under a
  quarter of a second). Time is kept by the clock, not by ticks, so a slow or busy tab doesn't drift.
- **P14. The moment:** a white **flash** over the cameras when the photo is taken (a brief border instead if
  you've asked your device for reduced motion); "Photo 2 of 6". Screen readers hear "Photo 2 of 6 in 3" and
  "Photo taken".
- **P15. Each of you takes your own photo**, from your own camera at its full resolution (up to 1920×1080), not
  from the partner's video (it would be blurry). Mirrored, exactly as you see yourself; cropped as P3. Saved as a
  JPEG in the tab's memory only: **never uploaded**, never sent anywhere in this PR.
- **P16. The photos fill up:** each slot shows the photo pair as it was taken (your half on your side, at that
  moment's sides). Your partner's half is, for now, **a preview from what you saw of them** (their video on your
  screen, at the same moment, cropped the same way): it stays in your tab, like yours. The sending PR replaces it
  with their full-resolution photo. **Click a photo to see it big** (the cameras' size) under the photos; click
  it again, or another, to change it.
- **P17. After the last photo, straight to Pick** (once the room counts it, 1 s later; a placeholder until its PR:
  "Picking your photos is coming next", with Back). No retakes: the extra photos are the retakes.

**Swap sides, Stop, dropouts**

- **P18. Swap sides works throughout**, on Get ready and during the shoot, even during a countdown, **except in
  the last 1 s before a photo** (the room refuses it then, so nobody is caught mid-move and both screens agree on
  the sides; the button is greyed out from the "1"). Each photo keeps the sides the room had at its moment. Swap
  sides is the same height as the shoot button next to it.
- **P19. Stop:** either of you presses it; the countdown stops on both screens, the photos already taken are kept,
  and you're both back to "not ready". **Continue** / **Take photo** (both) carries on from the next photo, with
  a full timer. A Stop **before any photo** is taken goes back to **Get ready** (so you can change the settings or
  go Back).
- **P20. A dropout stops it:** if either of you leaves, your connection to the room closes, your partner's
  browser sees the **video connection to you fail**, or you turn your camera off, the shoot stops the same way
  (photos kept). "Sam left, so the shoot stopped" / "Sam's camera is off, so the shoot stopped" / "Lost the
  video connection, so the shoot stopped" is shown and announced. (The room's own "silent for 90 s" rule is too
  slow for a 60 s shoot, so mid-shoot the browsers report it.)
- **P21. Both end up with the same photos:** the room decides which photos count. A photo counts only if the
  stop came **at least 1 s after** its moment; both browsers drop any later one. So a stop right at the click
  can't leave you with 3 photos and your partner with 4.
- **P22. Locked during the shoot:** the settings, the layout and Back. Names can still change.

**Leaving**

- **P25. Leave booth asks first:** "Leave the booth?", with **Leave** and **Stay** (Stay is where the keyboard
  starts; Esc or a click outside is Stay). Nothing happens until you press Leave, so a stray click can't take you
  out (your photos are kept either way, P23).

**Kept and costs**

- **P23. Kept like the rest of the booth (#14 P14):** the settings, which photos count (and each one's sides) and
  where you are survive a reload, the room being unloaded from memory, and your connection being replaced. A
  reload during the shoot stops it (your old tab's camera is gone). **Your photos (and the previews of your
  partner's) are saved in this browser** as they're taken (IndexedDB, the browser's own storage; never uploaded),
  so leaving and coming back, a reload, a new tab or a network drop all keep them. They're cleared when you start
  over (back to an empty Get ready, or Layout) and after the booth's 8 hours (checked whenever a booth page
  opens); **never on Pick** or later (Pick needs them). Only the photos the room counts are shown. A Wi-Fi blip
  doesn't stop your browser taking photos (the room decides which count, as for everyone).
  Another device doesn't have them (the sending PR has your partner's browser send them).
- **P24. Cheap:** each press (a setting, Ready, Take photo, Swap, Stop) is one message (1/20 of a request); no
  timers in the room, no extra storage writes; the room is never kept awake by a countdown (it works out what's
  been taken from the start time when asked). Everything counts against the usual budgets.

## Not in scope (the order after this)

1. **#18 The waiting room:** once you're both in, your cameras and a **Start** under them; when you've both
   pressed it, you go into the activity (the photobooth). The same pattern for every future activity.
2. **#19 A direct channel, and sending photos:** a WebRTC "data channel" straight between your browsers (free,
   nothing through our server); each photo is sent to your partner as soon as it's taken, at full resolution,
   replacing the preview of their half; size and count caps, only real images accepted; sent back after a reload.
3. **#20 Your partner's cursor**, over the same direct channel, from the moment you're both in the booth.
4. **#21 Pick:** drag photos into the layout's slots, in the order you want.
5. **#22 Style and Download.**
6. Later: backgrounds, face filters, the pose guide, Flash and Song toggles, what comes after Done (go again, a
   new activity; continuous rooms or one per activity, undecided), the waiting-screen redesign, more layouts, the
   relay for strict networks (C2).

## Decisions

| Question                                      | Answer (and who decided)                                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Split the work into several PRs?              | Yes, in the order above (the user left the split to engineering; the waiting room is #18, its own step)                                    |
| The steps bar                                 | Layout → Shoot → Pick → Style → Done; Shoot has Get ready, then the shoot                                                                  |
| How do you start?                             | Both press Ready on Get ready (the user)                                                                                                   |
| Timer                                         | 3, 5 or 10 s, cycling, in both modes; starts on 3 s (the user)                                                                             |
| 1 by 1                                        | The default; both press Take photo for each (the user)                                                                                     |
| Extra photos for Pick?                        | Layout + 2, which are also the retakes (the user)                                                                                          |
| Retakes                                       | None: the extra photos are the retakes (the user)                                                                                          |
| Halves or full?                               | Halves only: Full looked worse (the user)                                                                                                  |
| Layouts                                       | 4-cut, 2-cut, Grid (sideways), Polaroid; all 16:9 photos (the user; 3-cut and the upright grid dropped)                                    |
| The card preview on Shoot                     | Not shown, on Get ready or during the shoot (Get ready is only for the settings; Pick shows the card) (the user)                           |
| Who changes the settings?                     | Either, the room referees (recommended; not objected to)                                                                                   |
| Screen layout                                 | The user's reference: Get ready with videos left and settings right; the shoot centred; the photos under the videos, in one row (the user) |
| Swap sides                                    | Any time, even during a countdown, except the last 1 s before a photo (the user)                                                           |
| Camera off mid-shoot                          | Stops the shoot like Stop; photos kept (the user)                                                                                          |
| Back to Layout                                | Only before any photo is taken; starting over goes on Done later (the user)                                                                |
| Flash, Guide, Song, backgrounds, face filters | Not now (the user)                                                                                                                         |
| Partner's cursor                              | Yes, from the moment you're both in the booth; its own PR, #20 (the user)                                                                  |

## Cost and abuse (the 5 questions)

- **Cost:** a shoot is a handful of presses (settings, two Readys, Take photos, swaps, a Stop), 1/20 of a
  request each, no storage writes, no timers keeping the room awake. Photos never touch the server. No new money
  risk; nothing can bill.
- **Finding things:** nothing new to find; only seated people can change anything.
- **Bothering the partner:** a partner can't start a shoot or take a photo without your I'm ready / Take photo
  (nobody photographs you by surprise: you always see the countdown). They can stop or swap repeatedly, but each
  restart needs you, swaps keep the 500 ms gap, everything counts against the message budgets, and swaps are
  refused in the last second. Your photos (and the preview of theirs) stay in your tab.
- **Growth:** per-booth state only (settings, a start time, the photos' sides); nothing shared between booths.
- **Many at once:** the room handles one message at a time: two Readys at the instant start once; Stop and a
  dropout together stop once; a stop or swap at the moment of a photo is settled by the 1 s rules (P18, P21); two
  tabs: the newest connection wins, and the shoot stops.

## Test plan

| Promise    | Tests                                                                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1         | `RoomView.shoot.test.tsx` (the steps bar names); `RoomView.test.tsx`                                                                                                                                 |
| P2, P3, P7 | shared `booth.test.ts` (four layouts, 16:9, counts 6, 4, 6, 3); web `photo.test.ts` (the halves crop for 16:9 and 4:3 cameras, up to 1920×1080)                                                      |
| P4, P5     | `RoomView.shoot.test.tsx` (the frame's shape, Back, Swap under the cameras, one row of photos, the panel, the preview)                                                                               |
| P6         | `RoomView.shoot.test.tsx` (1 by 1, the timer cycling); realtime `shoot.test.ts` (either changes, every click counts, clears Readys, locked in the shoot)                                             |
| P8, P9     | realtime `shoot.test.ts` (both Ready; alone, stale settings, simultaneous; Back only before photos); `RoomView.shoot.test.tsx` (camera off, the steps bar)                                           |
| P10–P13    | shared `shoot.test.ts` (photo moments, a frozen tab); realtime (1 by 1 needs both); `RoomView.shoot.test.tsx` (the countdown, the button that never leaves)                                          |
| P14–P16    | `RoomView.shoot.test.tsx` (flash, reduced motion, announcements, slots with sides, your partner's preview); web `photo.test.ts` (mirrored, JPEG, no network)                                         |
| P17        | shared `shoot.test.ts` (done means Pick); realtime `shoot.test.ts` (straight to Pick, no Ready); `RoomView.shoot.test.tsx`; e2e `shoot.spec.ts`                                                      |
| P18        | shared and realtime `shoot.test.ts` (swap at 1.0 s and 0.9 s before a photo; each photo's sides)                                                                                                     |
| P19–P21    | realtime `shoot.test.ts` (Stop, a Stop before any photo, Continue, leave, camera off, connection; stop 0.9 s and 1.0 s after a photo); `RoomView.shoot.test.tsx`; e2e (partner leaves mid-countdown) |
| P22        | realtime `shoot.test.ts` (settings, layout, Back refused during the shoot; name allowed)                                                                                                             |
| P23        | realtime `shoot.test.ts` (reload, a new tab mid-shoot); `RoomView.shoot.test.tsx` (saved, back after leaving, kept on Pick, a Wi-Fi blip); e2e `shoot.spec.ts` (leave and rejoin, real IndexedDB)    |
| P24        | realtime `shoot.test.ts` (spies on storage writes and alarms)                                                                                                                                        |
| P25        | `RoomView.test.tsx` (Leave asks first; Stay keeps you in); e2e (every test that leaves confirms it)                                                                                                  |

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
- 2026-12-05: after trying it: four layouts (3-cut and the upright grid dropped; Grid W is Grid again; the Polaroid
  has a 16:9 photo); Halves only (Full dropped); no retakes (the extras are the retakes; after the last photo,
  Ready goes to Pick); no card preview during the shoot (on recommendation); the photos in one row under smaller
  cameras; the shoot button never disappears (Take photo / Continue, Stop while counting; it had vanished after
  a 1 by 1 photo until the next room message); Turn on camera in the middle of your tile again on first visit;
  the waiting room with Start is the next PR (#18).
- 2026-12-05: after trying it: no strip/card preview on Get ready either (it's only for 1 by 1 and the timer), so
  the panel is short and the cameras and the photos under them are bigger.
- 2026-12-05: after trying it: Back is in the panel, on the title's line; Get ready's button is Ready / Not ready
  (Layout's is Select / Selected, #14); straight to Pick after the last photo; click a photo to see it big; Swap
  sides greys out from the "1" and matches the shoot button's height.
- 2026-12-06: after trying it: your photos are saved in this browser (IndexedDB), so leaving and rejoining (or a
  reload) keeps them; before, only a network drop did. "Choose your layout" is "Choose layout" (#14); Back on Layout
  goes to the waiting room, in its PR (#18).
- 2026-12-06: found by the new e2e test (leave and come back): your half and the preview of your partner's were
  saved at the same moment, and the second save wrote back over the first; now each save reads and writes in one
  step.
- 2026-12-06: after trying it: Leave booth asks "Leave the booth?" first (P25); the cards are shaped to the 16:9
  photos (4-cut 2×5 in, 2-cut 4×5 in, Grid 6×4 in, Polaroid 4×3 in), so the drawings are mostly photo; Layout's
  button is Select / Deselect (#14).
- 2026-12-06: after trying it (the user's reference): the layouts are tiles with a traditional drawing, a bold
  name and a line under it (4 cut "Classic", Grid "2×2", 2 cut "Two shots", Polaroid "Instant photo"), in that
  order; words never cut off (#14).
- 2026-12-06: from the independent review (each with a failing test first): your photos were wiped on Pick (now
  only on starting over); a Wi-Fi blip no longer stops your browser taking photos; Take photo comes back greyed
  for the second after a 1 by 1 photo (never Stop); one late message no longer shifts the countdown; a Stop before
  any photo goes back to Get ready; photo images are released from memory; the tests' bot-check address is only
  honoured with the local-testing switch on.
- 2026-12-06 (independent review): 7 findings, all fixed with a failing test first (see above); mutation testing:
  22 planted, 21 caught (one redundant check removed).
