# 36: Polish round 5: halo, countdown, colours, signal bars

**Status:** Implemented in #36 · **PR:** #36 · **Tag:** `progress/36-polish-r5`

## Goal

The last look-and-feel pass before 1.0, from the user trying #32 and #34: colours that look true in dark mode, a
countdown without lines inside the numbers, the colours the user wants, clearer "you can edit this", less clutter
on your own video, and a hint when your partner's picture is weak (so nobody worries about their photos).

## Sketches

Real-code mockups (throwaway branch `exp/polish-round5`), the options the user chose marked:

- The halo in dark mode, **B chosen** (the same pastel ring as light): ![](36-polish-r5/halo.png)
- The countdown, **R1 chosen** (Nunito, a clean outline): ![](36-polish-r5/countdown.png)
- Signal bars on your partner's tag: ![](36-polish-r5/signal-bars.png)
- Your tag in the lobby, **L1 chosen** (the pencil always shows): ![](36-polish-r5/pencil.png)
- The colours, today vs new: ![](36-polish-r5/colours.png)
- "Camera off" and the muted mic (**removed on your own video only**): ![](36-polish-r5/camera-off.png)

## Promises

- **P1. The halo looks true in dark mode.** In dark mode a person's resting halo is the same pastel ring as in
  light mode (their colour 32% mixed with white), so green stays green and lime stays lime (today's dark mix
  pulls them towards the page's purple). The talking halo (full colour, pulsing) is unchanged.
- **P2. The countdown has no lines inside its numbers.** Still Nunito, still a see-through white outline (3 px),
  but the outline traces only each number's outer shape (no overlapping strokes inside, e.g. the "1").
- **P3. The colours are, in this order:** Blue `#2f62d6`, Pink `#e8579c`, Red `#ef4444`, Green `#16a34a`, Violet
  `#a78bfa`, Baby Blue `#7cc4f5`, Lime `#a3e635`, Orange `#f97316` (Yellow and Teal go; Blue and Green are a little
  deeper so they don't blur into Baby Blue and Lime). Host still starts Pink, guest Blue; "the first free colour"
  follows this order.
  - Boundary: someone whose remembered colour (this device) is Yellow or Teal gets their seat's starting colour
    (or the next free one); the room refuses an unknown colour as today.
  - Each colour has a readable text shade and a soft tint (for names and the lobby), checked for contrast.
- **P4. Picking a colour, and the camera and mic buttons, react like everything else (#32's rules).** A colour
  circle shrinks while pressed and tints on hover (mouse only); one your partner has stays greyed and doesn't
  react. The camera and mic buttons lift on hover and push back down while pressed. The "Show my local time"
  switch's track tints on hover and shrinks a little while pressed (added after trying it: it had nothing).
- **P5. A slightly bigger lift.** Your name tag and the camera and mic buttons lift 2 px on hover (was 1 px), with
  a matching shadow.
- **P6. The pencil always shows on your tag** where you can edit it (the lobby), not only on hover; the lift on
  hover and while the menu is open stay.
- **P7. Your own video is less cluttered:** no "Camera off" pill and no muted-mic icon in your tag (your buttons in
  the corner already show both). Your partner's video keeps both (they have no buttons on it). Screen readers
  still hear "Your camera is off" and your mic button's state.
- **P8. Layout's previews stay white in dark mode** (changed after trying it: the user found black ones looked
  odd there); Pick's preview stays dark in dark mode, as today.
- **P9. "Magnolia" and the date appear only on Done.** Style's preview band is empty (like Pick's), so Done's
  preview is the finished card. The download is unchanged (always with both).
- **P10. Signal bars when a picture is weak.** Your browser checks your partner's
  incoming video once a second (all in your browser: nothing sent anywhere, no cost).
  - **Red, 1 bar:** under 360p, or under 12 frames a second, or no new frame for 1 s.
  - **Yellow, 2 bars:** 360p up to just under full, or 12–19 frames a second.
  - **Green, 3 bars:** full (720p, or the most their camera gives if less, see Decisions) at 20+ frames a second.
  - Hidden while it's good. A drop must last **2 s** before the bars show (no flicker); at the start of a call they
    show straight away. Once good again: green for **2 s**, then gone. Worse of size and smoothness wins.
  - Not shown when your partner's camera is off (no picture to judge).
  - A reading that comes back empty (the browser's statistics skip a beat) changes nothing: what's shown stays,
    and green still lasts its full 2 s (after trying it: the bars seemed to vanish too soon).
  - Size is the picture's short side (a phone held upright counts the same as a laptop).
  - The number of bars says it too (not just the colour), and screen readers hear "Sienna's connection: weak /
    okay / good".
  - **On the tile of whoever's connection is the problem** (changed after trying it: it always blamed the partner).
    Each browser also knows whether it's holding back its _own_ picture because its upload is slow (the browser's
    statistics say "limited by bandwidth"), and tells the other over the direct `info` channel (free, never the
    room). Then:
    - Your upload is held back: bars on **your** tile ("Your connection"), graded from what you're sending; on
      Sienna's screen, bars on your tile there ("Noah's connection").
    - What you receive is poor and Sienna says she's held back: bars on **her** tile ("Sienna's connection").
    - What you receive is poor and Sienna says she's sending fine: your download: bars on **your** tile ("Your
      connection"); nothing on her screen.
    - Not known yet (her browser hasn't said, e.g. the first moments): bars on **both** tiles ("The connection").
    - Both held back: each on its own tile.
- **P11. The bars explain themselves.** The note is drawn above the tag, never cut off by it, and says what the
  bars say (changed after trying it: it said "weak" even when green) and whose connection it is: **"Your
  connection…"**, **"Sienna's connection…"**, or **"The connection…"** when not known yet. In the photobooth: red
  "… is weak, photos aren't affected", yellow "… is okay, photos aren't affected", green "… is good"; in the lobby
  without the photos part. On the Shoot step the note opens by itself the first time the bars show red or yellow
  (for 4 s), at the top of the tile (so it doesn't cover the countdown).

## Not in scope

- Changing the call's quality (720p ↔ 1080p): the relay PR (it reuses P10's measuring).
- Any wording beyond P11.

## Decisions

1. **Halo:** B, the light-mode pastel (the user).
2. **Countdown:** R1, Nunito with a clean outline (the user).
3. **Signal bars:** red/yellow/green as above, everywhere, "let's try it and see" (the user); built here, not in
   the relay PR (the user: no reason to wait).
4. **"Full" for a partner whose camera can't do 720p** (an old webcam): _recommendation:_ their browser tells yours
   its camera's size once, over your direct connection (free, nothing through our server), and green means "the
   most their camera gives". Otherwise such a partner would show yellow forever.
5. **Colour ids:** Baby Blue's id is `baby-blue` (ids are lowercase, a hyphen for the space).

## Cost and abuse

- **Cost:** none. The bars read the browser's own call statistics; the camera size (Decision 4) and the "held
  back" flag go over the direct connection between your browsers. No new room message, storage or server time.
- **Finding things:** nothing new reachable.
- **Bothering the partner:** a modified browser could claim a smaller camera, so its weak picture shows green on
  your side: it only hides its own bars. It could also always say "sending fine", so a weak picture is blamed on
  your download: annoying, but only a wrong word on a hint (nothing else changes); only `true`/`false` is
  accepted. A flood of these messages costs a parse each and no re-render (read once a second). It can't show bars on anyone else's tag or change what's sent. The camera
  size is a small number, checked (a whole number, 1–4320), anything else ignored.
- **Growth:** no change (per-browser only).
- **Many at once:** the room already refuses two people holding one colour at once; the new list doesn't change that.

## Test plan

| Promise  | Where                                                                                                                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1       | e2e: the halo's computed colour in dark mode equals light mode's for each colour                                                                                                                         |
| P2       | web unit: the countdown uses the clean-outline filter (no text stroke); look screenshot                                                                                                                  |
| P3       | shared `colours.test.ts` (the list, order, hexes, contrast); web (remembered Yellow/Teal falls back); realtime (unknown colour refused)                                                                  |
| P4, P5   | e2e (computed transform/filter on hover and press, mouse only)                                                                                                                                           |
| P6       | web unit + e2e (pencil visible without hover in the lobby)                                                                                                                                               |
| P7       | web unit (own tile: no pill, no muted icon; partner's: both; screen-reader labels)                                                                                                                       |
| P8       | e2e (Layout sketch white in dark mode)                                                                                                                                                                   |
| P9       | web unit (Style band empty; Done band has both); download test unchanged                                                                                                                                 |
| P10, P11 | web unit with faked call statistics (each threshold and its boundary, the 2 s delay, green then gone, camera off, short side, the note's wording in and outside the photobooth, auto-open once on Shoot) |

## Changes

- **While building:** red is "under 360p, or under their camera's most if that's smaller" (a 240p camera isn't
  red forever).
- **After trying it (the user):** the note was cut off by the tag (the tag hides what doesn't fit, for long
  names): it's drawn above the tag now (P11). Layout's previews back to white in dark mode (P8). A P12 (Style
  starts on Black in dark mode) was added, then dropped by the user ("it can always start White"). The note says
  weak / okay / good. Empty readings no longer clear the bars; the 2 s of green is tested to the half second. The
  local time switch got its hover and press. The bars go on the tile of whoever's connection is the problem
  (both tiles when not known yet); the notes say only whose (the user: "drop 'sees you less clearly'").
- **The bars' colours are tokens** (`--signal-weak`, `--signal-fair`, `--signal-good` in `globals.css`), per #30's
  "colours only as tokens" rule (a test caught them written as codes).
- **Independent review:** a flood of camera-size or "held back" messages from a modified partner browser
  re-rendered the whole room once per message (enough to freeze a tab): those values are now kept off the screen's
  state and read once a second (a test sends 10,000: nothing re-renders). Also fixed: a note that opened by itself
  on Shoot could stay open if the picture recovered within 4 s; bars that vanished under the mouse left the note
  to pop up next time; your own bars could freeze after the call dropped; turning your camera off and on restarted
  your partner's bars. **Gap:** whether Chrome's "limited by bandwidth" also fires when our own 1.5 Mbit/s cap is
  what limits a call: checked on real devices with the deploy.

