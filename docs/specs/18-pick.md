# #18: Pick (your full photos sent to your partner, then choosing the ones for the card)

**Status:** Implemented in #18 · **PR:** #18 · **Tag:** `progress/18-pick`

## Goal

After the shoot you each have only your own half at full quality; your partner's half is a blurry preview from
their video. This PR sends each photo straight to your partner as it's taken, so you both end up with the
same full-quality photos, and then lets you choose together which photos go on the card, by dragging them
into its slots.

## Promises

**Sending the photos** (a direct "data channel" between your two browsers, the same direct connection as the
video: nothing goes through our server)

- **P1. Sent as it's taken:** the moment you take a photo, your half is sent to your partner in the background,
  at full quality (the JPEG you saved, up to 960×1080 for a half). On their screen, the real photo replaces the
  preview from your video as soon as it arrives. Nothing on screen waits for it.
  - Boundary: a photo the room didn't count (a stop under 1 s after it, #17 P21) is never sent.
- **P2. It always gets there:** a photo that couldn't be sent (the video connection dropped, your partner
  reloaded or was away) is sent when you're connected again. Each of you saves what you receive, like your own
  photos (#17 P23: this browser only, cleared when you start over or after 8 h), so a reload doesn't need them
  again.
- **P3. Sent back to you:** if you come back on another device or a cleared browser, missing your own halves,
  your partner's browser sends you the copies it received. (If neither browser has a half any more, the slot
  shows "This photo was lost" and can't be picked.)
- **P4. Only real photos, only from your partner:** a browser accepts a photo only:
  - from the partner connection it set up (the same check as the video);
  - for a photo the room counted, and only your partner's half of it (or your own half, sent back, P3);
  - at most **2 MB** each, and at most **2 copies of each photo** in all (a resend after a dropout);
  - if it opens as a JPEG no bigger than **1920×1080**.

  The size is read from the JPEG's own header before it's opened (and checked again once it opens), and photos
  are opened one at a time. Anything else is dropped, never shown. A partner who sends something too big, more
  bytes than they said, a photo number no shoot has, a third copy or a flood of messages gets the channel closed
  (photos already received are kept). A malicious partner can't flood your browser or show you anything except
  a picture in a photo slot.

**Pick**

- **P5. The Pick screen:** the title "Pick your photos" (close under the steps bar; no hint line, the empty slots
  say what to do). **The card is the main thing**, on the right: drawn
  like a real one at its real proportions (the reference is for sizing only; the look comes with Style): plain
  white with a black outline, a **thin border** and thin gaps between the photos, and a short band at the bottom
  with **"Magnolia" bottom left and the date bottom right**. Its photos are bigger than the shots to choose from.
  On the left, **your cameras** (in the photo's shape, as on the shoot screen, a little smaller; on the 4 cut and
  the Grid, three quarters of the column's width, so the shots under them can be bigger) and under them
  **all the shots**: 4 cut and Grid 2 rows of 3, 2 cut 2 rows of 2, Polaroid one row of 3. **Next** is under the shots, in the left
  column. **Both columns are the same height.** Sizes, roughly: the 4 cut strip as tall as the screen allows
  (its band a little taller, so Magnolia and the date are readable); the Grid card a little over half the width;
  the 2 cut card and the Polaroid bigger than the cameras. Everything fits the screen without scrolling. On a phone, stacked, the card first. A photo still arriving shows its preview with a small "Sending…"
  mark.
- **P6. Drag a photo into a slot,** or **click (or tap) it: it goes in the earliest empty slot.** When the card
  is full, clicking a photo selects it, then clicking a slot puts it there (replacing what was there); with only
  one slot (the Polaroid), clicking a photo simply replaces what's there. Empty slots say "Click or drag a photo
  here". Clicking a
  photo that's already on the card, or a filled slot, selects it, then a slot moves it there (swapping). The
  keyboard works the same (Tab, Enter). Dropping on a filled slot swaps the two; dragging a photo off the card (or
  its ×) empties its slot. **Each photo can go in only one slot.**
- **P7. Together:** there's one card. Either of you can move photos; the room decides, and both screens show
  the same card (like the layout). Every move counts (no half-second gap) and counts against the message
  budgets.
  - Boundary: you both drop a photo in the same slot at the same instant: the room takes the first, and both
    screens show it.
- **P8. Next:** when every slot is filled, both press **Next** ("Waiting for Sam…" / "Sam is ready", as on
  Layout and Get ready) to go to Style (a placeholder until its PR: "Styling your card is coming next"). Moving a
  photo clears both Nexts.
  - Negative: Next is greyed out until every slot is filled and every photo on the card has arrived at full
    quality ("Waiting for Sam's photo 3…").
- **P9. No going back:** there's no Back on Pick (you can't change the layout or reshoot; starting over will live
  on the Done screen). Swap sides isn't here: each photo keeps its sides from the shoot.
- **P10. Kept:** the card survives a reload, the room being unloaded and your connection being replaced, like
  the rest of the booth.
- **P11. Cheap:** each move or Next is one message (1/20 of a request); photos never touch the server; no
  timers, no extra storage writes beyond the booth's usual one.

## Not in scope (the order after this)

1. **#19 Style and Download.**
2. Then: the waiting room (both press Start before an activity), the waiting-screen redesign, your partner's
   cursor.
3. Then: the relay for strict networks (C2), deploy.
4. Later: backgrounds, face filters, the pose guide, Flash and Song, the Done screen's "go again", more layouts.

## Decisions

| Question                                 | Answer (and who decided)                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| Sending and Pick: one PR or two?         | One (the user: sending only matters once you can pick); split back-to-back if it grows    |
| Send at Pick, or as each photo is taken? | As each is taken, in the background, so Pick has no wait (recommended; the user agreed)   |
| Pick together or each your own card?     | One shared card (the user)                                                                |
| The card starts empty or filled?         | Empty: choosing is the point (the user)                                                   |
| The same photo in two slots?             | No, once each (the user)                                                                  |
| How do you leave Pick?                   | Both press Next (the user)                                                                |
| New order                                | Pick, then Style + Download; waiting room, redesign and cursor towards the end (the user) |

## Cost and abuse (the 5 questions)

- **Cost:** photos go directly between the two browsers: free, and nothing on our server. A whole shoot is
  about 6 photos × ~0.3 MB each way (estimate). Each Pick move is 1/20 of a request. No new money risk now.
  **Later, with the relay (C2):** relayed photos would count against its free 1,000 GB a month (a few MB per
  booth); the relay's per-booth cap will have to cover them.
- **Finding things:** the channel only exists between the two seated people who both turned their camera on,
  and only accepts the partner session it was set up for.
- **Bothering the partner:** P4's checks (counted photos only, 2 MB, 2 copies each, real JPEGs only, the
  channel closed on abuse). Moves on the card count against the message budgets; a partner can rearrange the
  card, but Next needs you too.
- **Growth:** nothing shared between booths; nothing stored on the server.
- **Many at once:** the room handles one move at a time (P7); two tabs: the newest connection wins, and photos
  are re-sent to it (P2); a photo arriving twice is saved once.

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | web `photoExchange.test.ts` (sent once it counts, never before; once each, even mid-opening; big photos wait for the channel; a photo dropped by a Stop and taken again is sent again); `RoomView.pick.test.tsx` (sent 1 s after the photo; the real half replaces the preview); `call.test.ts`, `peer.test.ts` (the pre-agreed channel, from the current connection only); e2e `pick.spec.ts` (two real Chrome browsers)                                      |
| P2      | `photoExchange.test.ts` (sent when the channel is back; a dropout mid-photo; not sent again to a partner who has it; a photo that didn't open there is sent once more); `RoomView.pick.test.tsx` (saved; still here after a reload)                                                                                                                                                                                                                            |
| P3      | `photoExchange.test.ts` (sent back; not if you have it); `RoomView.pick.test.tsx` (back on a cleared browser; "This photo was lost")                                                                                                                                                                                                                                                                                                                           |
| P4      | `photoExchange.test.ts`: uncounted, a number no shoot has, your own half while you have it or while it's being taken, 2 MB and one byte over, more bytes than said, bytes with no header, a third copy (also on a new channel), not a JPEG, 1921 wide / 1081 tall (as it says and as it opens), a huge size refused before opening, one at a time, a flood of "have" messages, kept after a cut-off; `call.test.ts` (an older connection's channel is ignored) |
| P5–P9   | shared `pick.test.ts` (empty card per layout, moves, swaps, one slot per photo, bounds, a move clears Next, Next needs every slot); realtime `pick.test.ts` (both see it, every move counts, the same-instant race, malformed moves, Next together, a Next for an older card, no Back); `RoomView.pick.test.tsx` (the screen, drag, click-click, keyboard, ×, "Sending…", Next waits for the photos, Style); e2e (drag onto the card, both Next)               |
| P10     | realtime `pick.test.ts` (a reload; both leaving; a booth saved before Pick existed)                                                                                                                                                                                                                                                                                                                                                                            |
| P11     | realtime `pick.test.ts` (spies on storage writes and alarms); `RoomView.pick.test.tsx` (only small messages go to the room)                                                                                                                                                                                                                                                                                                                                    |

## Changes

- 2026-12-06: drafted for the user's review. Sending photos and Pick are one PR (they were #19 and #21); the
  waiting room, the redesign and the cursor move towards the end (the user).
- 2026-12-06: the user's answers: one shared card, starts empty, each photo once, both press Next.
- 2026-12-06: while writing the code: the cameras stay on Pick, small, above the photos (without them you'd lose
  your partner's video and sound while choosing). #17's placeholder ("Picking your photos is coming next", with
  Back) is replaced by Pick, so its tests now look for "Pick your photos".
- 2026-12-06: after the independent review (6 findings, all fixed with a test first): a received photo's size is
  read from its own header before it's opened (a small file claiming a huge picture could have frozen the tab);
  a third copy, a photo number no shoot has, or a flood of "have" messages now closes the channel, and photos are
  opened one at a time; your own half sent back is only accepted once the room counts that photo for good and is
  never applied over yours; a photo the room dropped (a Stop right after it) and took again is sent again; a booth
  saved before Pick existed gets an empty card; replaced images are released from memory. Each browser now also
  says how many photos it has finished with, so one that's still being opened isn't sent twice.
- 2026-12-06: after trying it (the user): clicking a photo puts it in the earliest empty slot (on a full card:
  select it, then the slot to replace); the card is the main thing, on the right, as tall as the left column
  (the cameras, then the photos two per row).
- 2026-12-06: after trying it (the user): the card drawn like their reference strip (thin border, a short
  Magnolia + date band, not the print shape with its empty space); the cameras large on the left as on Layout,
  the photos under them (4 cut: 2 rows of 3; Grid: one row of 6, so its card is smaller and the cameras bigger),
  and the columns sized so both end level. (The exact print sizes are settled with Style and Download.)
- 2026-12-06: after trying it again (the user): the reference was for the border's size only, so the card is plain
  white with a black outline again, Magnolia bottom left and the date bottom right; the card is the main thing
  (the 4 cut strip bigger than the shots, the Grid card in between, the 2 cut card and the Polaroid bigger than
  the cameras); the cameras in the photo's shape as on the shoot screen; the shots in 2 rows (Polaroid: one row
  of 3); the Polaroid's border thinner. Ending exactly level is dropped: it can't hold with a tall strip as the
  main thing.
- 2026-12-06: after trying it again (the user): both columns the same height in every layout (the Polaroid card a
  little smaller, the 2 cut's cameras and shots bigger); the 4 cut strip taller (Next moved under the shots to
  make room) with a slightly taller band and bigger Magnolia and date; the Grid card a little bigger.
- 2026-12-06: after trying it again (the user): no hint line and tighter gaps at the top, so the cards (the 4 cut
  strip most) are taller; the Polaroid's one slot is replaced by a click; the 2 cut's band a little taller, with
  bigger Magnolia and date.
- 2026-12-06: after trying it again (the user): on the 4 cut and the Grid the cameras are three quarters of the
  column's width, so the shots are about 18% bigger (the cards unchanged); and the steps bar moved up into the top
  bar, between Leave booth and the booth code (on every step), so everything below gains its height.
