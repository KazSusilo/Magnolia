# #19: Style and Download (choose the frame together, then each download the card)

**Status:** Draft · **PR:** #19 · **Tag:** `progress/19-style`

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
  order (as with Layout). The chosen frame is highlighted for both, and a line says who chose it, as on Layout
  ("Alex chose Black", "You chose Ours"). Changing it clears both Dones (you agree on the final card). Changes keep the same half-second gap
  as Layout's (a burst of clicks counts the first, then one every 0.5 s).
  - Attack: a frame name that isn't one of the 3, or a frame change outside Style, is ignored by the room.
- **P4. Done, together:** Done needs both of you pressing it for the frame you saw (a Done for a frame your
  partner just switched away from doesn't count, as with Layout's Ready). It shows "Waiting for Alex…" until
  your partner presses it, and you can take it back. When both have, you both go to the Done screen. No Back
  from Style or Done (as from Pick).
  - Boundary: Done from someone whose connection has gone silent doesn't count (as on every step).

**The Done screen**

- **P5. The screen:** "Your card is ready". The finished card, large, in the frame you chose, and a
  **Download** button under it. Your cameras stay on, smaller. The steps bar shows Done.
- **P6. Download:** each of you downloads your own copy whenever you like; your partner doesn't need to do
  anything and isn't told. It's made in your browser from the full-quality photos (never sent anywhere, never
  uploaded), and saved as a JPEG named `magnolia-<layout>-<date>.jpg` (e.g. `magnolia-4-cut-2026-12-06.jpg`).
  You can download it as many times as you like.
- **P7. The sizes** (each card's real shape, big enough that the photos keep almost all their detail):

  | Layout   | Image (pixels) | Shape |
  | -------- | -------------- | ----- |
  | 4 cut    | 1200 × 3000    | 2 : 5 |
  | Grid     | 3000 × 2000    | 3 : 2 |
  | 2 cut    | 2000 × 2500    | 4 : 5 |
  | Polaroid | 2400 × 1800    | 4 : 3 |

  JPEG quality 0.92 (about 1–3 MB). Each photo is drawn as it is on screen: both halves, each person mirrored,
  the sides as they were when the photo was taken.
- **P8. Only when the photos are all here:** Download needs every photo on the card here at full quality. While
  your partner's half of a photo is still arriving it says "Getting your photos…" (and Download waits); if a
  photo was lost (neither browser has it, #18 P3) it says "A photo was lost, so this card can't be downloaded".
- **P9. The date:** your own date, in your time zone, the day you download it (you may be in different time
  zones, so your copies can differ by a day). Written as on Pick, e.g. "Dec 6, 2026".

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
| Sizes and format               | P7's sizes, JPEG 0.92 (recommended: the card's shape at near full photo detail, small file) |
| The date                       | Each person's own date on the day they download (recommended)                               |

## Cost and abuse (the 5 questions)

- **Cost:** choosing a frame is one small message (the same as choosing a layout, with the same half-second gap
  and message budgets); Done is one message each. No storage writes, no timers. The card is drawn and saved in
  your browser: no server time, no bandwidth, nothing uploaded. Nothing can bill.
- **Finding things:** nothing new to find; the card never leaves your browser, so there's nothing to leak.
- **Bothering the partner:** a partner can flip the frame (half-second gap, message budgets) or take back Done;
  the same as Layout. They can't see or stop your download. Frame names are a fixed list (a made-up one is
  ignored), so a partner can't put text or colours of their own on your card.
- **Growth:** nothing on the server grows; drawing a 7.2 MP image takes well under a second on a phone (estimate).
  Every size is under the 16.7 MP limit iPhones put on a drawing canvas.
- **Many at once:** two frames clicked at the same instant: the room keeps one, both see it, both Dones clear.
  Done pressed by both at the same instant: both count (no gap). A frame change racing a Done: the Done is for
  the old frame, so it doesn't count. Two tabs: the same as every step.

## Test plan

| Promise | Tests |
| ------- | ----- |
| P1      | `RoomView.style.test.tsx` (the screen, the picked photos in their slots, the 3 frames, Done) |
| P2      | shared `style.test.ts` (the 3 frames and their colours); `cardImage.test.ts` (the frame drawn in each style) |
| P3      | realtime `style.test.ts` (both see it, the order, the gap, it clears Done, made-up frames and frames outside Style ignored); `RoomView.style.test.tsx` |
| P4      | realtime `style.test.ts` (both Done, Done for an old frame, a silent partner, no Back); `RoomView.style.test.tsx` |
| P5–P6   | `RoomView.done.test.tsx` (the screen, Download, the file name); e2e `style.spec.ts` (choose together, both Done, the downloaded file opens as a JPEG at the right size) |
| P7      | `cardImage.test.ts` (each layout's size, each photo's slot, the halves and their sides) |
| P8      | `RoomView.done.test.tsx` (still arriving, lost) |
| P9      | `RoomView.done.test.tsx` (the date, the file name's date) |

## Changes

- 2026-12-06: drafted, with the user's answers on the frames, who chooses and Done.
