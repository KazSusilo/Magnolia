# #27: Sharper photos: a 1080p camera for the photos, the call unchanged

**Status:** Draft · **PR:** #27 · **Version:** 0.2.3 · **Tag:** `progress/27-sharper-photos`

## Goal

Your photos are taken from your own camera's picture, which today we ask for at 720p, so each half of a photo
is 640 × 720 and the downloaded cards stretch it (the Polaroid 1.73×, the 2 cut 1.45×): they look soft. This PR
asks the camera for 1080p, so each half is 960 × 1080, and sizes every card so each half lands on it dot for
dot. The video call stays exactly as today (720p, 1.5 Mbit/s): only the photos get sharper.

## Sketches

Nothing on screen changes. What changes is the size of the picture at each stage:

```
TODAY                                          AFTER
 camera: 1280 × 720                             camera: 1920 × 1080 (if it can)
   ├─ call to your partner: 1280 × 720            ├─ call: shrunk to 1280 × 720 (as today)
   └─ your half of a photo: 640 × 720             └─ your half of a photo: 960 × 1080
 the card stretches each half:                  the card places each half dot for dot:
   Polaroid 2400 × 1650 (1.73×)                   Polaroid 2086 × 1434 (1×)
   2 cut    2000 × 2432 (1.45×)                   2 cut    2064 × 2510 (1×)
   Grid     3000 × 1890 (1.08×)                   Grid     4152 × 2617 (1×)
   4 cut    1200 × 2836 (0.87×: shrunk)           4 cut    2064 × 4876 (1×)
```

(The Polaroid and the 2 cut get a little smaller but much sharper; the Grid and the 4 cut get bigger, since
today they throw detail away.)

## Promises

**The camera**

- **P1. The camera is asked for 1080p** (1920 × 1080, front camera, as an "ideal": the browser gives the closest
  it can). A camera that can only do 720p (many laptop webcams) works exactly as today.

**The call stays the same**

- **P2. The call sends at most 1280 × 720,** shrunk from the camera's picture (1080p is sent at 2/3 size), with
  the same 1.5 Mbit/s cap. Boundary: a 720p camera is sent as is (never made bigger); a camera giving 1080p is
  shrunk to 720p; if the camera's size changes mid-call (a phone turned), the call is shrunk again to fit.

**The photos**

- **P3. Each half is 960 × 1080** when your camera gives 1080p: the middle of your picture, cut to the half's
  shape (as today). Boundary: a camera giving more (e.g. 4K) is scaled down to 1080 tall; a camera giving less
  keeps its own size (never scaled up: 720p gives 640 × 720, as today).
- **P4. Every card places each half dot for dot** (when the halves are 960 × 1080): the downloads are 4 cut
  2064 × 4876, Grid 4152 × 2617, 2 cut 2064 × 2510, Polaroid 2086 × 1434. The border, band and text keep their
  proportions (as since #19); the card on screen and the download still match. With 640 × 720 halves the card is
  the same size, the halves stretched to fit (as today).
- **P5. Sending them to your partner works as today:** the same checks (at most 2 MB and 1920 × 1080 each); a
  960 × 1080 half is about 0.2–0.4 MB (estimate), well under the cap.
- **P6. Phones can draw them:** the biggest card (Grid, 10.9 megapixels) is under the iPhone's canvas limit
  (16.7 megapixels), and the memory is released after each download (as today).

**Cost**

- **P7. No server cost:** photos still go straight between your browsers. About 1 MB more per round (estimate),
  device to device; once the relay exists, it counts within its caps.

## Not in scope

- A sharper call (the user A/B tested call settings and saw no difference on their screen; decided 2026-12-07).
- Choosing a camera, or a back camera on phones.
- Checking battery and heat on real phones: the deploy PR (hand-testing).

## Decisions

| Question                                        | Answer (and who decided)                                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Sharper call too?                               | No: the call stays 720p @ 1.5 Mbit/s (the user, after the A/B test)                                                           |
| Which cards change size                         | _Recommended: all four, each half exactly 960 × 1080 (your last direction: "each half 1080p", exact, heights not rounded)_    |
| A camera that only gives 720p                   | _Recommended: the same card sizes, the halves stretched as today (one size per layout; simpler, and the card looks the same)_ |
| Card sizes not round numbers (e.g. 2086 × 1434) | _Recommended: fine: exact is what makes it dot for dot_                                                                       |

## Cost and abuse (the 5 questions)

- **Cost:** nothing on the server: the camera, the photos and the cards are all in your browsers. About 1 MB more
  per round between your two devices (estimate).
- **Finding things:** nothing new reachable.
- **Bothering the partner:** a bigger photo from a modified browser is still capped at 2 MB and 1920 × 1080 by
  the receiving browser (#18 P4, unchanged).
- **Growth:** no shared resource grows.
- **Many at once:** nothing new; the camera's size can change mid-call (P2 covers it).

## Test plan

| Promise | Tests                                                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| P1      | `media.test.ts` (what's asked of the camera)                                                                                  |
| P2      | `peer.test.ts` (shrunk to 720p from 1080p, as is from 720p, again when the size changes; the 1.5 Mbit/s cap); e2e (sent size) |
| P3      | `photo.test.ts` (1080p, 4K, 720p)                                                                                             |
| P4      | `style.test.ts` (the four sizes, each slot exactly 1920 × 1080); `cardImage.test.ts`; e2e (the downloaded sizes)              |
| P5      | `photoExchange.test.ts` (a 960 × 1080 half accepted; the caps unchanged)                                                      |
| P6      | `style.test.ts` (every card under 16.7 megapixels)                                                                            |
| P7      | (nothing on the server: the realtime tests stay as they are)                                                                  |

## Changes

- 2026-12-07: drafted.
