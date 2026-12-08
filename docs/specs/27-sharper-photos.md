# #27: Sharper photos: a 1080p camera for the photos, the call unchanged

**Status:** Implemented in #27 · **PR:** #27 · **Version:** 0.2.3 · **Tag:** `progress/27-sharper-photos`

## Goal

Your photos are taken from your own camera's picture, which today we ask for at 720p, so each half of a photo
is 640 × 720 and the downloaded cards stretch it (the Polaroid 1.73×, the 2 cut 1.45×): they look soft. This PR
asks the camera for 1080p during the Shoot step only, so each half is 960 × 1080, and sizes every card so each half lands on it dot for
dot. The video call stays exactly as today (720p, 1.5 Mbit/s): only the photos get sharper.

## Sketches

Nothing on screen changes. What changes is the size of the picture at each stage:

```
TODAY                                          AFTER
 camera: 1280 × 720                             camera: 1920 × 1080 on the Shoot step (if it can),
                                                         1280 × 720 everywhere else
   ├─ call to your partner: 1280 × 720            ├─ call: shrunk to 1280 × 720 (as today)
   └─ your half of a photo: 640 × 720             └─ your half of a photo: 960 × 1080
 the card stretches each half:                  the card places each half dot for dot:
   Polaroid 2400 × 1650 (1.73×)                   Polaroid 2086 × 1434 (1×)
   2 cut    2000 × 2432 (1.45×)                   2 cut    2064 × 2510 (1×)
   Grid     3000 × 1890 (1.08×)                   Grid     4149 × 2614 (1×)
   4 cut    1200 × 2836 (0.87×: shrunk)           4 cut    2064 × 4876 (1×)
```

(The Polaroid and the 2 cut get a little smaller but much sharper; the Grid and the 4 cut get bigger, since
today they throw detail away.)

## Promises

**The camera**

- **P1. 1080p only on the Shoot step:** when you both leave Layout for the Shoot step (Get ready: 1 by 1, the
  timer, Ready), the camera is asked for 1080p (1920 × 1080, as an "ideal": the browser gives the closest it can);
  when you leave the Shoot step (on to Pick, or Back to Layout), it's asked for 720p again. Everywhere else (the
  lobby, Layout, Pick, Style, Done) it's 720p, as today, so the camera works harder only for the shoot's minute or
  so. A camera that can only do 720p works exactly as today.
  - Boundary: Stop mid-shoot keeps 1080p (you're still on the Shoot step); turning your camera on (or coming back)
    on the Shoot step starts at 1080p; turning it on anywhere else starts at 720p.
  - The switch: the same camera, the call carries on (no reconnect, no "Turn on camera" again). It can freeze or
    flicker for a moment while the camera readjusts (about 0.1–0.5 s, estimate; up to about 1 s on an old webcam);
    it happens on arriving at Get ready, before any countdown, so no photo catches it. It's on your device only:
    your internet doesn't change how long it takes.
  - (To try: if the switch feels clunky, the fallback is 1080p for the whole room, as first drafted.)
  - Found while building it: one camera shared by two pages of the same browser (two windows on one laptop) can't
    change size for one of them, so there both stay at 720p (the photos as today; nothing breaks). Real couples
    each have their own camera.

**The call stays the same**

- **P2. The call sends at most 1280 × 720,** shrunk from the camera's picture (1080p is sent at 2/3 size), with
  the same 1.5 Mbit/s cap. Boundary: a 720p camera is sent as is (never made bigger); a camera giving 1080p is
  shrunk to 720p; if the camera's size changes mid-call (a phone turned), the call is shrunk again to fit.
  - (Review) after each switch the call is fitted again, and once more 1 s later (some browsers report the
    camera's new size a moment late); a switch that never finishes (a backgrounded phone) is given up after 3 s,
    so the next one still happens.
  - What the extra step costs (honestly): the shrink is done by the browser's video encoder, frame by frame, as
    part of the work it already does to send the video; it adds no noticeable delay (well under a millisecond a
    frame, estimate), and a picture shrunk from 1080p looks the same or slightly sharper than one taken at 720p.
    The real cost is the camera itself working at 1080p: a little more battery and heat on phones, and some
    cheap laptop webcams can only give 1080p at a lower frame rate (choppier video).
- **P2b. Smooth video first:** on the Shoot step the camera is also asked for 30 frames a second (as an
  "ideal"). If it gives 1080p at fewer than 24 frames a second, we ask it for 720p instead (photos as today, the call smooth). Boundary:
  exactly 24: kept at 1080p; 23: back to 720p.

**The photos**

- **P3. Each half is 960 × 1080** when your camera gives 1080p: the middle of your picture, cut to the half's
  shape (as today). Boundary: a camera giving more (e.g. 4K) is scaled down to 1080 tall; a camera giving less
  keeps its own size (never scaled up: 720p gives 640 × 720, as today).
  - (Review) a phone held upright at 1080p (1080 × 1920): its cut-out is 1080 × 1215, shrunk to 960 × 1080, so
    every half fits what your partner's browser accepts (at most 1080 tall).
- **P4. Every card places each half dot for dot** (when the halves are 960 × 1080): the downloads are 4 cut
  2064 × 4876, Grid 4149 × 2614, 2 cut 2064 × 2510, Polaroid 2086 × 1434 (the math is below). Each photo's
  space on the card is exactly 1920 × 1080 (two halves of 960 × 1080); nothing about a photo is rounded. Only the
  frame's thickness and the band are rounded, always **down** (to a whole dot). The border, band and text keep their
  proportions (as since #19); the card on screen and the download still match. With 640 × 720 halves the card is
  the same size, the halves stretched to fit (as today).
- **P5. Sending them to your partner works as today:** the same checks (at most 2 MB and 1920 × 1080 each); a
  960 × 1080 half is about 0.2–0.4 MB (estimate), well under the cap. On a slow connection they take longer to
  arrive (estimates: a 4 cut's 6 photos about 1 s longer on 10 Mbit/s upload, about 10 s on 1 Mbit/s, about 20 s
  on 0.5 Mbit/s); most of it is hidden behind the countdowns, the rest is the "Sending…" / "Getting your
  photos…" you already see.
- **P6. Phones can draw them:** the biggest card (Grid, 10.9 megapixels) is under the iPhone's canvas limit
  (16.7 megapixels), and the memory is released after each download (as today).

**The math** (every number from the card's own proportions, the same rule the card on screen uses since #19:
the border is a share of the card's width, the photo space is what's left, its height is 9/16 of its width, the
band is a share of the width):

| Card     | Width | Border (rounded down)   | Photo space: width              | Photo space: height | Each half  | Band (rounded down)    | Height                                    |
| -------- | ----- | ----------------------- | ------------------------------- | ------------------- | ---------- | ---------------------- | ----------------------------------------- |
| 4 cut    | 2064  | 3.5% = 72.24 → **72**   | 2064 − 2 × 72 = **1920**        | 1920 × 9/16 = 1080  | 960 × 1080 | 13% = 268.32 → **268** | 72 + 4 × 1080 + 3 × 72 + 268 = **4876**   |
| Grid     | 4149  | 2.5% = 103.73 → **103** | (4149 − 3 × 103) ÷ 2 = **1920** | 1080                | 960 × 1080 | 6% = 248.94 → **248**  | 103 + 2 × 1080 + 1 × 103 + 248 = **2614** |
| 2 cut    | 2064  | 3.5% = 72.24 → **72**   | 2064 − 2 × 72 = **1920**        | 1080                | 960 × 1080 | 10% = 206.4 → **206**  | 72 + 2 × 1080 + 1 × 72 + 206 = **2510**   |
| Polaroid | 2086  | 4% = 83.44 → **83**     | 2086 − 2 × 83 = **1920**        | 1080                | 960 × 1080 | 13% = 271.18 → **271** | 83 + 1080 + 271 = **1434**                |

For comparison, today: 4 cut halves 558 × 628 (shrunk from 640 × 720), Grid 693.75 × 780 (stretched 1.08×, and
not even a whole number of dots wide), 2 cut 930 × 1046 (1.45×), Polaroid 1104 × 1242 (1.73×).

Each width is the smallest one where the photo space comes out at exactly 1920: with any other width nearby,
the rounding of the border would make the photo space 1919 or 1921, and the halves would be squeezed or stretched
by a fraction of a dot.

**Measured, not assumed**

- **P8. The cards are measurably sharper:** with a camera showing a test pattern (stripes exactly 1 dot wide,
  1080p), the downloaded card keeps the stripes: the photo's detail (the average difference between neighbouring
  dots, 0–255) is **at least 200** (nearly every stripe intact: dot for dot) and **at least 4×** what the same
  card gets from a 720p camera of the same scene (the old quality:
  the stripes shrunk to 1280 × 720, as a 720p camera sees them), measured in the same test. Each person has a
  camera of their own (a video file Chrome plays as its camera).

**Cost**

- **P7. No server cost:** photos still go straight between your browsers. About 1 MB more per round (estimate),
  device to device; once the relay exists, it counts within its caps.

## Not in scope

- A sharper call (the user A/B tested call settings and saw no difference on their screen; decided 2026-12-07).
- Choosing a camera, or a back camera on phones.
- Checking battery and heat on real phones: the deploy PR (hand-testing).

## Decisions

| Question                                           | Answer (and who decided)                                                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Sharper call too?                                  | No: the call stays 720p @ 1.5 Mbit/s (the user, after the A/B test)                                                                         |
| Which cards change size                            | all four, each half exactly 960 × 1080 (your last direction: "each half 1080p", exact, heights not rounded) (the user: "let's try that")    |
| A camera that only gives 720p                      | the same card sizes, the halves stretched as today (one size per layout; simpler, and the card looks the same) (the user: "let's try that") |
| Card sizes not round numbers (e.g. 2086 × 1434)    | fine: exact is what makes it dot for dot (the user: "let's try that")                                                                       |
| Rounding the frame and band                        | Down, never up (the user)                                                                                                                   |
| A webcam that gives 1080p only at a low frame rate | under 24 frames a second, back to 720p (smooth video matters more than sharper photos) (the user: "let's try that")                         |

## Cost and abuse (the 5 questions)

- **Cost:** nothing on the server: the camera, the photos and the cards are all in your browsers. About 1 MB more
  per round between your two devices (estimate).
- **Finding things:** nothing new reachable.
- **Bothering the partner:** a bigger photo from a modified browser is still capped at 2 MB and 1920 × 1080 by
  the receiving browser (#18 P4, unchanged).
- **Growth:** no shared resource grows.
- **Many at once:** nothing new; the camera's size can change mid-call (P2 covers it).

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1      | `media.test.ts` (what's asked of the camera); `RoomView.shoot.test.tsx` (720p in the lobby, on Style and Done; 1080p on entering the Shoot step, 720p on leaving it, kept on Stop, the right size when the camera is turned on on each step); e2e (the camera's size on Layout, Get ready, Pick) |
| P8      | e2e `style.spec.ts` "#27 P8" (a 1080p test-pattern camera; the same Polaroid at 720p and at 1080p; the detail measured in the downloads)                                                                                                                                                         |
| P2b     | `media.test.ts` (30 frames asked; at 24 kept, at 23 back to 720p)                                                                                                                                                                                                                                |
| P2      | `call.test.ts` "#27" (fitted after a switch, again 1 s later, a hung switch given up after 3 s); `peer.test.ts` (shrunk to 720p from 1080p, as is from 720p, again when the size changes; the 1.5 Mbit/s cap); e2e (sent size)                                                                   |
| P3      | `photo.test.ts` (1080p, 4K, 720p, an upright phone; every half at most 960 × 1080)                                                                                                                                                                                                               |
| P4      | `style.test.ts` (the four sizes, each slot exactly 1920 × 1080); `cardImage.test.ts`; e2e (the downloaded sizes)                                                                                                                                                                                 |
| P5      | `photoExchange.test.ts` (a 960 × 1080 half accepted; the caps unchanged)                                                                                                                                                                                                                         |
| P6      | `style.test.ts` (every card under 16.7 megapixels)                                                                                                                                                                                                                                               |
| P7      | (nothing on the server: the realtime tests stay as they are)                                                                                                                                                                                                                                     |

## Changes

- 2026-12-07: drafted.
- 2026-12-07 (the user's questions): the math table; the frame and band rounded down (the Grid becomes
  4149 × 2614); what shrinking the call costs, and P2b (smooth video first).
- 2026-12-07 (the user): 1080p only on the Shoot step (from leaving Layout until Pick or Back), to try whether
  the switch is clunky; 720p everywhere else. The photos stay exact (the band's rounding is under 1 dot); compare
  today's and the new downloads side by side in the dev.
- 2026-12-07 (while building): the switch follows the step on your screen (after the last photo your screen shows
  Pick before the room's next message says so; the e2e found the camera staying at 1080p on Pick); a shared camera
  (two windows of one browser) stays at 720p; the e2e's test camera runs at 30 frames a second (Chrome's default
  20 was, rightly, too choppy for P2b).
- 2026-12-07 (independent review): an upright phone's half shrunk to 960 × 1080 (it would have been 1080 × 1215,
  refused by your partner's browser); the call fitted again 1 s after a switch; a hung switch given up after 3 s.
- 2026-12-08 (the user): P8, a real sharpness test (a test-pattern camera; the detail in the downloaded card
  measured at 720p and at 1080p); and the camera's size checked in the lobby and on Style and Done too.
- 2026-12-08 (P8, measured): the detail kept in Alex's half of a Polaroid: **32.1 at 720p, 253.7 at 1080p** (of
  255; about 8×). (Two windows sharing one camera couldn't be the "before": a video-file camera always plays at
  its own size, so the 720p camera is its own file.)
- 2026-12-08 (mutation testing P8): "at least twice" was too loose: a card drawing its photos just 1% smaller
  (resampled) still passed (124 vs 31). Now at least 200 of 255 and at least 4× the 720p camera; that planted bug
  fails it.
