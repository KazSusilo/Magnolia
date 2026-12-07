# #20: The waiting room: one top bar, bigger cameras, your own colour, your partner's cursor

**Status:** Draft · **PR:** #20 · **Version:** 0.2.1 · **Tag:** `progress/20-waiting-room`

## Goal

The room page gets one top bar on every screen (Leave room on the left, the room code on the right), so the
screen you wait on alone has room for bigger cameras. You each choose your own colour from your name tag (it
colours your tag, your camera's outline, the Gradient style and your cursor), and you see your partner's
cursor moving on your screen, so you can point at things. It's the first step towards the room being the hub
for a whole date (#21).

## Sketches

**1. Waiting alone (before your partner joins).** Today the big code sits in the middle and pushes the cameras
down; after, the code is in the top bar, as it is once you're both in, and the cameras take the freed-up
space: as big as the screen allows.

```
TODAY                                              AFTER
 ← Leave booth                                      ← Leave room          Room HEP-EQS  ⧉ Copy code  ⧉ Copy link
            Your booth code                         ┌──────────────────────────┐ ┌──────────────────────────┐
          ┌───────────────┐                         │                          │ ┊                          ┊
          │   HEP-EQS     │                         │                          │ ┊                          ┊
          └───────────────┘                         │                          │ ┊    Waiting for your      ┊
        [⧉ Copy code] [⧉ Copy link]                 │                          │ ┊    partner…              ┊
     http://…/photobooth/HEPEQS                     │                          │ ┊                          ┊
   ┌─────────────┐ ┊┈┈┈┈┈┈┈┈┈┈┈┈┈┊                  │ [You (Alex) ✏ 🖌]         │ ┊ [Waiting…]               ┊
   │             │ ┊             ┊                  └──────────────────────────┘ └┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┘
   │ [You (Alex)]│ ┊ [Waiting…]  ┊                            [🎙 Unmute]  [📷 Turn camera off]
   └─────────────┘ ┊┈┈┈┈┈┈┈┈┈┈┈┈┈┊                  Send your partner the code or the link (top right) to start.
        [🎙 Unmute] [📷 Camera off]
```

**2. Together (every step: Layout, Shoot, Pick, Style, Done).** The same top bar as today, with "Room" and
"Leave room" in place of "Booth" and "Leave booth".

```
 ← Leave room        (1 Layout)(2 Shoot)(3 Pick)(4 Style)(5 Done)        Room HEP-EQS  ⧉ Copy code  ⧉ Copy link
```

**3. Your colour.** Your own tag shows a pencil (your name, as today) and a brush (your colour): faint until
you hover or focus it on a computer, always there on a phone. The brush opens a small panel just under your
tag, over the camera (not a full pop-up: you see your outline change as you pick). Your partner's tag has
neither.

```
 ┌──────────────────────────────┐
 │                              │
 │   ┌──────────────────────┐   │      Your colour            ✕
 │   │  ●  ●  ●  ●          │   │      ● Pink   ● Blue   ● Purple  ● Teal
 │   │  ●  ●  ●  ●          │   │      ● Green  ● Orange ● Red     ● Gold
 │   └──────────────────────┘   │      (yours has a tick; your partner's is crossed out: "Sam's colour";
 │       the panel stays open while you try them;
 │ [You (Alex) ✏ 🖌]             │       Esc, ✕ or a click outside closes it)
 └──────────────────────────────┘
```

**4. Your partner's cursor.** On a computer, while you're both here, you see their pointer: a small arrow in
their colour with their name, moving smoothly. It fades out when they stop moving for 3 s or their pointer
leaves the page.

```
     ┌───────────────┐
     │  4-cut        │       ➤ Sam
     │  4 photos     │
     └───────────────┘
```

## Promises

**The top bar**

- **P1. One top bar on every room screen:** "← Leave room" on the left; on the right "Room" with the code and
  Copy code, Copy link (as the booth has had since #14); the steps bar in the middle once you're both in (as
  today). The alone screen loses its big code block, its separate buttons and the printed link.
  - Under the cameras, alone: "Send your partner the code or the link (top right) to start."
  - Phones: the top bar wraps as it does today (the steps on their own line).
- **P2. Bigger cameras while you wait:** the alone screen's cameras take the space the code block used: as big as
  fits under the top bar with the buttons and the line under them, and no more than the page is wide. At
  1280 × 800 that's about 520 × 390 each instead of today's 375 × 280 (about 1.4×; an estimate, measured when
  it's built). The same size every time you're alone (it doesn't depend on the layout).
- **P3. "Leave room":** the button, its question ("Leave the room?") and its line ("You can come back with the
  code while the room is open; your photos stay in this browser.") say room, not booth. (The lobby's Create
  and Join still say booth until #21 makes the room the hub.)

**Your colour**

- **P4. The brush:** on your own tag only, next to the pencil. On a computer it's faint until you hover or focus
  the tag; on a touch screen it's always shown. It's a real button ("Change your colour"), reachable with Tab.
- **P5. The panel:** under your tag, over your camera: "Your colour", the 8 colours as circles in 2 rows of 4,
  each with its name for screen readers, yours ticked, and your partner's crossed out and not clickable (its name says \"Sam's colour\"). Choosing one changes it at once (on your screen as soon
  as you click; your partner's as soon as the room passes it on). It stays open while you try them; Esc, ✕ or a
  click outside closes it, and focus goes back to the brush.
- **P6. The 8 colours** (each with a darker "ink" for text and a pale "tint" for the tag):

  | Colour | Colour    | Ink       | Tint      |
  | ------ | --------- | --------- | --------- |
  | Pink   | `#e8579c` | `#b3264f` | `#ffe3ee` |
  | Blue   | `#4a86e8` | `#2a5fc0` | `#e3edfc` |
  | Purple | `#8b5cf6` | `#6d28d9` | `#ede9fe` |
  | Teal   | `#14b8a6` | `#0f766e` | `#ccfbf1` |
  | Green  | `#22c55e` | `#15803d` | `#dcfce7` |
  | Orange | `#f97316` | `#c2410c` | `#ffedd5` |
  | Red    | `#ef4444` | `#b91c1c` | `#fee2e2` |
  | Gold   | `#eab308` | `#a16207` | `#fef9c3` |

  To start: the host Pink and the guest Blue (as today).

- **P6b. Never the same colour:** you can't pick your partner's colour. If the colour you'd have (your
  remembered one, or your starting one) is your partner's when you arrive, you get the first free colour in
  the list instead, starting from your starting colour. Both clicking the same free colour at the same
  instant: the room keeps the first; the other's click is refused and their panel shows it as taken.

- **P7. Where your colour shows:** your tag (tint, with the ink for its text), your camera's outline and its
  speaking glow, the Gradient style (the host's at the top, the guest's at the bottom, on screen and in the
  download), and your cursor. Every screen, for both of you.
- **P8. Kept:** the room keeps each person's colour (a reload, a new device with your seat, your partner joining
  later: all see it), and this browser remembers your last colour for the next room you're in (like your
  name).
- **P9. Gradient's text stays readable:** its text is white or ink, whichever reads better against both of its
  colours (for pink and blue that's ink, a change from today's white).
- **P10. Only real colours, only your own:** the room accepts a colour only from the list, only for your own
  seat, never your partner's (P6b), and at most one change per 250 ms (the panel sends the last one you clicked). Anything else is refused.
  - Cost: one small message per change, against the usual budgets; no storage writes.

**Your partner's cursor**

- **P11. You see it:** while you're both here, on a computer (mouse or trackpad), your pointer's position is
  sent straight to your partner over the direct connection the photos use (nothing through our server, free).
  They see an arrow in your colour with your name, moving smoothly; it fades out 3 s after you stop moving or
  when your pointer leaves the page, and comes back when you move.
  - Positions are shares of the room page's width and height (0 to 1), so different window sizes land in about
    the same place. (Different layouts, like a phone's, won't line up exactly: it's a pointer, not a mirror.)
  - Touch screens send nothing (a finger isn't a pointer); your partner's still shows on yours.
- **P12. Light and safe:** at most 30 positions a second, only while you move. A browser shows a position only if
  it's two numbers from 0 to 1; more than 60 a second are dropped (not shown, no error). The name on the arrow
  is the one the room has for your partner, never something in the message.

## Not in scope

- The activity picker in the waiting room, "Back to room", `/room/CODE` links, and renaming the lobby's
  booth wording (#21).
- The polish pass (#22), screenshot tests (#23), the relay (#24), deploy (#25).
- Cursors on phones (taps), drawing or pointing tools, a switch to hide your cursor (not now, the user).

## Decisions

| Question                           | Answer (and who decided)                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The top bar                        | The booth's, on every screen (the user)                                                                       |
| How you change your colour         | A brush on your own name tag opening a small panel under it (the user's idea; recommended over a full pop-up) |
| The 8 colours                      | P6 (proposed; the user asked for a proposal)                                                                  |
| "Leave booth"                      | "Leave room" (the user)                                                                                       |
| The cursor in this PR              | Yes, grouped with the waiting room (the user)                                                                 |
| Can you both pick the same colour? | No (the user): your partner's is crossed out, and a clash on arriving gives you the next free one             |
| Gradient's text                    | Whichever of white or ink reads better against both colours (the user)                                        |

## Cost and abuse (the 5 questions)

- **Cost:** a colour change is one small message (1/20 of a request), capped at 4 a second, against the usual
  budgets; no storage writes, no timers. The cursor never touches the server. Nothing can bill.
- **Finding things:** nothing new to find; the colour list is fixed.
- **Bothering the partner:** a partner can flick through colours (4 a second at most) or wave their cursor around
  (at most 60 a second shown); they can't change your colour, put text on your screen (the arrow's name is the
  room's), or send anything but two numbers through the cursor.
- **Growth:** nothing grows on the server; a cursor is ~30 tiny messages a second between two browsers.
- **Many at once:** both choosing the same free colour at the same instant: the room keeps the first (P6b). Two tabs: the
  same seat, the latest wins (as names do).

## Test plan

| Promise | Tests                                                                                                                                                                                                                                              |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1–P3   | `RoomView.test.tsx` (the top bar alone and together, the alone line, the wording, the dialog); e2e (the cameras' size alone, measured at 1280 × 800: bigger than today's, the page not scrolling)                                                  |
| P4–P5   | `RoomView.colour.test.tsx` (the brush only on your tag, the panel, choosing, Esc/✕/outside, focus back, keyboard)                                                                                                                                  |
| P6–P7   | shared `colours.test.ts` (the 8, written out); `RoomView.colour.test.tsx` (tag, outline, glow); `cardImage.test.ts` (Gradient from the chosen colours)                                                                                             |
| P8      | realtime `colour.test.ts` (kept on reload, a new device, a late partner); `RoomView.colour.test.tsx` (remembered in this browser)                                                                                                                  |
| P9      | shared `colours.test.ts` (the more readable text for every pair)                                                                                                                                                                                   |
| P6b     | realtime `colour.test.ts` (your partner's refused, a clash on arriving, the same-instant race); `RoomView.colour.test.tsx` (crossed out, not clickable)                                                                                            |
| P10     | realtime `colour.test.ts` (a made-up colour, the 250 ms gap, only your seat, no storage writes)                                                                                                                                                    |
| P11–P12 | `cursor.test.ts` (sending at most 30/s, only on a mouse, positions 0–1, dropping bad or flooding messages, the fade); `RoomView.cursor.test.tsx` (the arrow, its colour and the room's name); e2e (two browsers: a move on one shows on the other) |

## Changes

- 2026-12-07: drafted from the user's notes, with sketches (the first spec to have them).
- 2026-12-07: the user's answers: never the same colour (P6b); Gradient's text white or ink, whichever reads
  better; no cursor switch for now.
