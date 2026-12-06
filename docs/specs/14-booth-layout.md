# #14: The booth screen and the Layout step

**Status:** Implemented in #14 (merged 2026-12-05) · **PR:** #14 · **Tag:** `progress/14-booth-layout`

## Goal

The photobooth's first step, and the screen it lives on: once both of you are in, choose your layout together,
swap sides like in a real booth, and move on together when you're both ready. (Written after the PR was built,
from what we agreed in conversation; specs come first from the next PR on.)

## Promises

**The screen**

- **P1. Alone:** your camera in the middle, with the big code and link to invite your partner. No steps panel,
  no Swap sides (nobody to swap with). Your partner's empty tile has the name tag **"Waiting…"**; when they join,
  the tag becomes their name ("Partner" if they gave none). No "Sam is here!" / "Waiting for your partner to
  join…" line on screen: it's told to screen readers only (the tag shows it).
- **P2. Both here:** a top row across both columns: **Leave booth** on the left, a small code chip on the right
  ("Booth ABC-DEF · Copy code · Copy link"). Under it, the **steps bar** (Layout → Shoot → Pick → Frame → Done,
  the current step marked), centred above both columns. Then two columns: the videos (with Mute and Camera) on
  the left, the **steps panel** with the current step's choices on the right. One page, no reloads.
  - **Laptop/PC (windows 1280px wide or more):** side by side, and the panel **lines up with the videos**: same top, same bottom (the videos
    plus their Mute/Camera buttons). The layouts are a slim list (small sketch, name, "4 photos · Strip") so they
    fit that height.
  - **Phone, tablet or a narrower window:** stacked, the videos first and the panel under them.
- **P3.** Both screens show the people in the **same order** (the room's, not "me first"): host on the left to
  start, everyone mirrored (from #13).

**Layouts**

- **P4.** Five layouts, in this order, each photo being both of you side by side:

  | Layout   | Photos | Print size                                                     |
  | -------- | ------ | -------------------------------------------------------------- |
  | 4-cut    | 4      | Strip: 2×6 in (printed as two identical strips on a 4×6 sheet) |
  | 3-cut    | 3      | Strip (same size, bigger photos)                               |
  | 2-cut    | 2      | Card: a full 4×6 in (bigger photos)                            |
  | Grid     | 4      | Card (2×2)                                                     |
  | Polaroid | 1      | Card (one large photo, thick bottom border)                    |

  A new booth starts on the **4-cut**. Each option shows its name, photo count and size ("4 photos · Strip").

- **P5. Group decision:** either person can choose a layout; the click asks the room and the room's answer is
  what both screens show (nothing shown ahead of it). Who changed what ("Sam chose the Grid", "You chose the
  2-cut") is **announced to screen readers only**: the change is obvious on screen, so it isn't written there.
  Choosing what's already chosen changes nothing.
- **P6. Keyboard:** the layouts work like a standard radio group (one Tab stop; arrows move between them, and
  wrap; Enter or Space chooses).
- **P7.** The layout can only change on the Layout step.

**Swap sides**

- **P8.** **Swap sides** appears on the **Shoot** step, under the cameras (moved there from the panel in #17),
  not before. Either person presses it: who's on the left flips on **both** screens; again flips it back
  (announced to screen readers: "Sam swapped sides"). Locked mid-countdown (with the Shoot PR). (The room itself
  accepts a swap at any step, which is harmless: only where the button shows changes.)

**Ready**

- **P9.** You each press **Ready**; when **both** of you have, you both move to the next step together, and Ready
  clears. Pressing again ("Not ready") takes it back. Text: "Waiting for Sam…" (you're ready, they aren't),
  "Sam is ready" (the other way round), on its own line **under** the button; both announced to screen readers.
  The button **doesn't move or change size** when pressed (the line's space is always kept).
- **P10.** A new layout clears both Readys (you agree on the final choice); swapping sides doesn't. Someone
  leaving clears both. Alone, or with a partner whose connection has gone silent (90 s), Ready can't move on.
- **P11.** A Ready names the layout you saw; if your partner switched it a split-second earlier, your Ready
  doesn't count.
- **P12.** Either person can go **Back** (Shoot → Layout), which clears Ready. Back does nothing on Layout. On
  Shoot (a placeholder until its PR): "The shoot is coming next", with Back. Ready does nothing on Shoot yet.
- **P13. Accessibility:** a new step moves keyboard focus to its heading; the page always has a main heading;
  "Sam went back" is announced.

**Kept and costs**

- **P14.** The layout, sides, step and Ready are kept: across a reload, the room being unloaded from memory, your
  own connection being replaced (a new tab, a network change: the newest copy wins), and both of you stepping
  out for a minute (before the empty booth closes after 5 minutes). **Your partner leaving and coming back** keeps the step and
  the sides too (a dropout mid-shoot shouldn't lose your photos; Back is one click away), and only their Ready
  is cleared. While they're away, their empty "Waiting…" tile stays on their side. Colours follow the person,
  not the side.
- **P15. No storage write per change:** the state is kept with each connection, and saved inside the existing
  "booth is empty" write when the last person leaves.
- **P16. No fighting, no flickering:** a layout, sides or step change closer than **500 ms** to the last change
  **of the same kind** (room-wide) is ignored, so a partner can't flicker your screen and two clicks at the same
  instant can't fight (the first wins). Changes of different kinds don't wait for each other (choosing a layout
  right after going back counts; changed in #17). **Ready has no gap**: two Readys at the same instant both count. Every message counts against the usual
  per-person budgets (bursts of 50, 20 a second; 1,000 messages and 120 wake-ups an hour).
- **P17.** Only seated people can change the booth; only the five known layouts are accepted; anything before
  hello closes the connection.

**Found while testing (a #13 bug)**

- **P18.** An honest browser never trips the room's flood limit: the website paces its own messages to 80% of it
  (bursts of 40, then 16 a second), in order; sound and video share one network path ("max-bundle"), halving the
  video setup messages.

## Not in scope

- Removing **Refresh room** (decided: not needed, since leaving and creating a new booth does the same job; a
  late, low-priority PR). Until then it keeps the layout and sides, and starts on Layout with nobody ready.
- The Shoot step itself (the countdown, the photos), Pick, Frame, Done.
- Seeing your partner's cursor (its own PR, after Shoot).
- Editing your name by clicking your own name tag (a later polish PR; today it's the "Edit name" link below).

## Decisions

| Question                                  | Answer (and who decided)                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Which layouts?                            | 4-cut, 3-cut, 2-cut, Grid, Polaroid (the user; the 2-cut added by the user)                             |
| What sizes?                               | Strips (4-cut, 3-cut) 2×6 in, printed as a pair; cards (2-cut, Grid, Polaroid) a full 4×6 in (the user) |
| Who can change the layout?                | Either person, a group decision (the user)                                                              |
| When can you Swap sides?                  | Any time except mid-countdown (the user)                                                                |
| A steps bar from now?                     | Yes (the user)                                                                                          |
| How do you move on?                       | Both press Ready (the user; over "either presses Next" and "host only")                                 |
| The screen?                               | Alone: camera + big code; together: videos left, steps right, a small code chip (the user)              |
| Show the choice before the room confirms? | No: the room's answer is what shows, so screens can't disagree (engineering)                            |
| Refresh room?                             | Remove it later (the user)                                                                              |

## Cost and abuse (the 5 questions)

- **Cost:** each change is one incoming message (1/20 of a request), no storage writes, at most one wake-up; a
  date adds about half a request. No new money risk.
- **Finding things:** nothing new to find; only seated people can change the booth.
- **Bothering the partner:** flickering is stopped by the 500 ms gap; forcing you on is impossible (both must be
  Ready, and a Ready names its layout). A partner can still make the Ready text flicker within the message
  budgets (accepted).
- **Growth:** per-booth state only; nothing shared between booths.
- **Many at once:** the room handles one message at a time; simultaneous layout clicks: the first wins;
  simultaneous Readys: both count; a reload or replaced connection: the newest copy wins.

## Test plan

| Promise | Tests                                                                                                                                                                                                     |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1, P2  | `RoomView.test.tsx` ("alone…", "once you're both here…", "Waiting…" tag); `CallTiles.test.tsx`; e2e `rooms.spec.ts`, `video.spec.ts`, `booth-layout` (lines up); e2e `accessibility`                      |
| P3      | `RoomView.test.tsx` (order, guest sees the same order); e2e `booth-layout.spec.ts`, `video.spec.ts` (same picture)                                                                                        |
| P4      | shared `booth.test.ts` (literal list); `RoomView.test.tsx` (five options, sizes); e2e (default 4-cut)                                                                                                     |
| P5      | realtime `booth.test.ts` (either chooses; no-op); `RoomView.test.tsx`; `connection.test.ts`; e2e                                                                                                          |
| P6      | `RoomView.test.tsx` (keyboard)                                                                                                                                                                            |
| P7      | realtime `booth.test.ts` (layout only on Layout)                                                                                                                                                          |
| P8      | realtime `booth.test.ts` (swap and back); `RoomView.test.tsx`; e2e (both screens, reload)                                                                                                                 |
| P9–P12  | realtime `booth.test.ts` ("Ready: you both move on together", "review fixes for Ready"); `RoomView.test.tsx`; `connection.test.ts`; e2e ("Ready: moving on together", "P9: the Ready button stays still") |
| P13     | `RoomView.test.tsx` (focus, main heading, "went back")                                                                                                                                                    |
| P14     | realtime `booth.test.ts` (reload, unloaded, replaced connection, both leave and return, newest copy wins)                                                                                                 |
| P15     | realtime `booth.test.ts` (spies on every storage write)                                                                                                                                                   |
| P16     | realtime `booth.test.ts` (500 ms gap, simultaneous clicks, simultaneous Readys, 1,001st change closes)                                                                                                    |
| P17     | shared `booth.test.ts` (made-up layouts); realtime `booth.test.ts` (before hello)                                                                                                                         |
| P18     | `connection.test.ts` (pacing: the room's limit replayed); `peer.test.ts` (one network path); e2e `video.spec.ts` (partner leaves and comes back)                                                          |

## Changes

- 2026-12-04: first version agreed in conversation (layouts Classic strip, Grid, Short strip, 2-cut, Single;
  either person chooses; Swap sides; steps bar).
- 2026-12-04: after the independent review: the layout survives your own connection being replaced; a no-op
  choice changes nothing; the layouts became a proper keyboard radio group; Refresh keeps the layout.
- 2026-12-04: after trying it: layouts renamed and sized (4-cut, 3-cut strips; 2-cut, Grid, Polaroid cards); the
  screen redesigned (alone vs together, videos left, steps right, a small code chip); **both press Ready** to move
  on, with Back.
- 2026-12-04: after the second review: a Ready names its layout; Refresh starts fresh on Layout with nobody
  ready; a silent partner doesn't count as here; screen-reader announcements and focus; the saved state keeps its
  version. Refresh room to be removed later.
- 2026-12-04: after trying it again: no visible "who changed what" lines (screen readers only); **Swap sides
  only on the Shoot step**, in the right panel; Leave booth and the code chip in one top row; the steps bar
  centred above both columns. Editing your name from your name tag goes in a later polish PR.
- 2026-12-04: written down as this spec, before merging.
- 2026-12-04: after trying it a third time: the layout panel was taller than the videos and looked misaligned.
  On a laptop/PC it now lines up with the videos top and bottom (the layouts as a slim list); on a phone it stacks
  under them.
- 2026-12-05: after trying it a fourth time: the partner's name tag says "Waiting…" until they join, then their
  name (the "Sam is here!" line goes to screen readers only); the Ready button stays still, with its message on a
  line under it.
- 2026-12-05: written down after trying it: a partner who leaves and comes back returns to the same step and
  sides (decided with the user: a dropout mid-shoot shouldn't restart the booth). For the Shoot PR: a dropout
  mid-countdown should stop the countdown.
- 2026-12-05 (#17): the 500 ms gap is per kind (layout, sides, step): a layout chosen right after Back was being
  ignored.
- 2026-12-05 (#17): six layouts: Grid vertical added (upright, 2×2 square photos); the Polaroid became a real
  Polaroid shape (one square photo).
- 2026-12-05 (#17): the grids are named Grid W (wide, sideways) and Grid L (long, upright), and each option says
  just its photo count ("4 photos", no "Strip"/"Card"), so the list is short.
- 2026-12-05 (#17): Swap sides is under the cameras on the Shoot step (it was in the panel on the right).
- 2026-12-05 (#17, after trying it): four layouts: 4-cut, 2-cut, Grid (sideways), Polaroid (the 3-cut and the
  upright grid dropped, to keep things simple).
- 2026-12-05 (#17, after trying it): on Layout, the button is **Select** (pressed: **Selected**; press again to
  unselect), instead of Ready / Not ready.
- 2026-12-06 (#17): the Layout panel's title is "Choose layout" (it was "Choose your layout"). Back from Layout
  (to the waiting room) comes with the waiting room's PR (#18).
- 2026-12-06 (#17): the button is Select / **Deselect** (it was Select / Selected). The cards are shaped to the
  16:9 photos: 4-cut strip 2×5 in, 2-cut 4×5 in, Grid 6×4 in, Polaroid 4×3 in.
- 2026-12-06 (#17): the layouts are tiles like the user's reference: a traditional drawing, a bold name, a line under
  it: 4 cut "Classic", Grid "2×2", 2 cut "Two shots", Polaroid "Instant photo", in that order. ("4-cut" and
  "2-cut" are written "4 cut" and "2 cut".)
