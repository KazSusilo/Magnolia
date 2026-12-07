# #19: Style and Download (choose the frame together, then each download the card)

**Status:** Implemented in #19 · **PR:** #19 · **Tag:** `progress/19-style`

## Goal

After Pick you have the card's photos but nothing to keep. This PR lets you choose the card's frame together
(White, Black, or Ours: a blend of your two colours), both press Done, and then each download the finished card
as an image, made in your own browser at full quality. It finishes the photobooth from start to end.

## Promises

**Style** (the step after Pick)

- **P1. The screen:** "Style your card". Laid out like Pick: the card is the main thing on the right, at the
  same size; on the left, your cameras and, in place of the shots, the **3 frames** to choose from (each a small
  swatch with its name), then **Done**. The card shows the photos you picked, in their slots, in the chosen
  frame, with "Magnolia" bottom left and the date bottom right, exactly as it will download.
- **P2. The 3 frames:**
  - **White:** a white frame, dark ink text (`#1f1b24`). The default.
  - **Black:** a black frame (`#000000`), white text.
  - **Ours:** the frame filled with a blend of your two colours, the host's at the top fading to the guest's at
    the bottom (today the site's pink `#e8579c` and blue `#4a86e8`), white text. The colours come from one
    place, so when you can choose your own colours later, Ours uses them.
  - The frame's border, gaps and band are the same sizes as on Pick (only the colours change).
- **P3. One shared choice:** either of you clicks a frame; both see it straight away and the room keeps the
  order (as with Layout). The chosen frame is highlighted for both, and screen readers hear who chose it, as on
  Layout ("Alex chose Black", "You chose Ours"). Changing it clears both Dones (you agree on the final card). Changes keep the same half-second gap
  as Layout's (a burst of clicks counts the first, then one every 0.5 s).
  - Attack: a frame name that isn't one of the 3, or a frame change outside Style, is ignored by the room.
- **P4. Done, together:** Done needs both of you pressing it for the frame you saw (a Done for a frame your
  partner just switched away from doesn't count, as with Layout's Ready). It shows "Waiting for Alex…" until
  your partner presses it, and you can take it back. When both have, you both go to the Done screen. No Back
  from Style or Done (as from Pick).
  - Boundary: Done from someone whose connection has gone silent doesn't count (as on every step).

**The Done screen**

- **P5. The screen:** "Your card is ready". The same arrangement as Style, so nothing jumps: the finished card
  on the right in the frame you chose; on the left your cameras and, in place of the frames, **Download**. The
  steps bar shows Done.
- **P6. Download:** each of you downloads your own copy whenever you like; your partner doesn't need to do
  anything and isn't told. It's made in your browser from the full-quality photos (never sent anywhere, never
  uploaded), and saved as a JPEG named `magnolia-<layout>-<the card's date>.jpg` (e.g. `magnolia-4-cut-2026-12-06.jpg`).
  You can download it as many times as you like. If the card can't be drawn, it says "Couldn't make your card.
  Try again." and saves nothing. The photos opened to draw it are released straight after (phones have little
  memory for pictures).
- **P7. The sizes:** exactly the card you see on screen (the same border, gaps and band, so its shape is the
  card's own, not a print's), wide enough that the photos keep almost all their detail:

  | Layout   | Image (pixels) | Each photo (pixels) |
  | -------- | -------------- | ------------------- |
  | 4 cut    | 1200 × 2836    | 1116 × 628          |
  | Grid     | 3000 × 1890    | 1387.5 × 780        |
  | 2 cut    | 2000 × 2432    | 1860 × 1046         |
  | Polaroid | 2400 × 1650    | 2208 × 1242         |

  (The border and gaps are the card's width × 0.035 on the 4 cut and 2 cut, 0.025 on the Grid, 0.04 on the
  Polaroid; the band is × 0.13, 0.06, 0.1 and 0.13; each photo 16:9, rounded to whole pixels.)

  JPEG quality 0.92 (about 1–3 MB; 3–5 megapixels, under the 16.7 an iPhone allows). Each photo is drawn as it is on screen: both halves, each person mirrored,
  the sides as they were when the photo was taken.

- **P8. Only when the photos are all here:** Download needs every photo on the card here at full quality. While
  your partner's half of a photo is still arriving it says "Getting your photos…" (and Download waits); if a
  photo was lost (neither browser has it, #18 P3) it says "A photo was lost, so this card can't be downloaded".
- **P9. The date on the card is the host's:** the day of the shoot in the host's time zone, so both copies say
  the same thing even if you're in different time zones (and the file name uses the same date). The host's
  browser tells the room its date with each Ready before Style (as `2026-12-06`); the room keeps the
  latest until the shoot starts (Layout and Get ready), so it's the day of the shoot (a shoot at 23:58 and a Next
  at 00:03 keep the first day); after that only a booth with no date yet takes one, and from Style on it never
  changes. Written as on Pick, e.g. "Dec 6, 2026".
  - Attack: a date from the guest, or one that isn't today somewhere on Earth (more than a day from the room's
    own UTC date), or isn't a real date, is ignored. (So a host can't put an arbitrary date on the card.)
  - Boundary: until the room has the host's date (an older booth), each screen shows its own date.

## Not in scope

- More frames, stickers, frame art, your own colours (Ours uses pink and blue until colours can be chosen).
- "Go again" or a new activity from the Done screen (later; Leave booth still works).
- A print sheet (two strips side by side on 4×6), sharing to apps, saving to a gallery.
- The waiting room, the redesign, your partner's cursor, the relay (TURN), deploy.

## Decisions

| Question                       | Answer (and who decided)                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| Which frames                   | White, Black, Ours: the frame filled pink to blue, white text (the user)                    |
| Who chooses                    | One shared choice, like Layout and Pick (the user)                                          |
| Download, and what comes after | Both press Done to lock the frame; the Done screen has Download for each of you (the user)  |
| Ours's colours                 | The host's colour at the top, the guest's at the bottom; later, the colours you each choose |
| Sizes and format               | P7's sizes, JPEG 0.92 (recommended: exactly the card on screen, near full photo detail)     |
| The date                       | The host's date, the day of the shoot, on both copies and in the file name (the user)       |

## Cost and abuse (the 5 questions)

- **Cost:** choosing a frame is one small message (the same as choosing a layout, with the same half-second gap
  and message budgets); Done is one message each. No storage writes, no timers. The card is drawn and saved in
  your browser: no server time, no bandwidth, nothing uploaded. Nothing can bill.
- **Finding things:** nothing new to find; the card never leaves your browser, so there's nothing to leak.
- **Bothering the partner:** a partner can flip the frame (half-second gap, message budgets) or take back Done;
  the same as Layout. They can't see or stop your download. Frame names are a fixed list (a made-up one is
  ignored), so a partner can't put text or colours of their own on your card.
- **Growth:** nothing on the server grows; drawing a 5-megapixel image takes well under a second on a phone (estimate).
  Every size is well under the 16.7 megapixels iPhones allow a drawing canvas.
- **Many at once:** two frames clicked at the same instant: the room keeps one, both see it, both Dones clear.
  Done pressed by both at the same instant: both count (no gap). A frame change racing a Done: the Done is for
  the old frame, so it doesn't count. Two tabs: the same as every step.

## Test plan

| Promise | Tests                                                                                                                                                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | `RoomView.style.test.tsx` (the screen, the picked photos in their slots, the 3 frames, Done)                                                                                                                           |
| P2      | shared `style.test.ts` (the 3 frames and their colours); `cardImage.test.ts` (the frame drawn in each style)                                                                                                           |
| P3      | realtime `style.test.ts` (both see it, the order, the gap, it clears Done, made-up frames and frames outside Style ignored); `RoomView.style.test.tsx`                                                                 |
| P4      | realtime `style.test.ts` (both Done, Done for an old frame, a silent partner, no Back); `RoomView.style.test.tsx`                                                                                                      |
| P5–P6   | `RoomView.style.test.tsx` (the screen, Download, the file name); e2e `style.spec.ts` (choose together, both Done, the downloaded file opens as a JPEG at the right size)                                               |
| P7      | `cardImage.test.ts` (each layout's size, each photo's slot, the halves and their sides)                                                                                                                                |
| P8      | `RoomView.style.test.tsx` (still arriving, lost)                                                                                                                                                                       |
| P9      | shared `style.test.ts` (a plausible date); realtime `style.test.ts` (the host's date kept, the guest's and made-up ones ignored, frozen from Style); `RoomView.style.test.tsx` (the card's date, the file name's date) |

## Changes

- 2026-12-06: drafted, with the user's answers on the frames, who chooses and Done.
- 2026-12-06: agreed ("let's see how you lay it out"). The card's date is the host's, so both copies match (the
  user); the Done screen keeps Style's arrangement with Download in place of the frames.
- 2026-12-06: while writing the tests: the cards on Pick are drawn at their own proportions (thin border, the
  photos, a short band), not the print shapes first written in P7 (2:5, 3:2, 4:5, 4:3). The download is now
  exactly the card on screen, so P7's heights follow from it (1200 × 2836, 3000 × 1890, 2000 × 2432,
  2400 × 1650).
- 2026-12-06: after the independent review: the date stops following the host's clock once the shoot starts (so
  it's the shoot's day, not Pick's); the photos opened for the download are released after drawing; Done at the
  same instant and a silent partner's Done got their own tests; a real-date test that the window check can't hide.
