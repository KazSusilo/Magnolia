# #20: The waiting room: one top bar, bigger cameras, your own colour, your partner's cursor

**Status:** Draft · **PR:** #20 · **Version:** 0.2.1 · **Tag:** `progress/20-waiting-room`

## Goal

The room page gets one top bar on every screen (Leave room on the left, the room code on the right), so the
screen you wait on alone has room for bigger cameras. You each choose your own colour (it colours your tag,
your camera's outline, the Gradient style and your cursor), and you see your partner's cursor moving on your
screen, so you can point at things. It's the first step towards the room being the hub for a whole date (#21).

## Sketches

**1. Waiting alone (before your partner joins).** Today the big code sits in the middle and pushes the cameras
down, with the mic and camera buttons under them. After: the code is in the top bar (as once you're both in),
your mic, camera and colour buttons are on your own video (as on every booth step), and the cameras take the
freed-up space.

```
TODAY                                          AFTER
 ← Leave booth                                  ← Leave room            Room HEP-EQS  ⧉ Copy code  ⧉ Copy link
            Your booth code                     ┌──────────────────────────┐ ┌┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┐
          ┌───────────────┐                     │                          │ ┊                          ┊
          │   HEP-EQS     │                     │                          │ ┊                          ┊
          └───────────────┘                     │                          │ ┊    Waiting for your      ┊
        [⧉ Copy code] [⧉ Copy link]             │                          │ ┊    partner…              ┊
     http://…/photobooth/HEPEQS                 │                          │ ┊                          ┊
   ┌─────────────┐ ┊┈┈┈┈┈┈┈┈┈┈┈┈┈┊              │ [You (Alex) ✏]   🎙 📷 🖌 │ ┊ [Waiting…]               ┊
   │ [You (Alex)]│ ┊ [Waiting…]  ┊              └──────────────────────────┘ └┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┘
   └─────────────┘ ┊┈┈┈┈┈┈┈┈┈┈┈┈┈┊                 Send your partner the code or the link (top right) to start.
     [🎙 Unmute] [📷 Camera off]
```

**2. Together (every step: Layout, Shoot, Pick, Style, Done).** The same top bar as today, with "Room" and
"Leave room" in place of "Booth" and "Leave booth". On the Layout step your video also has the 🖌; from the
shoot on, the ✏ and 🖌 are gone (your name and colour are set for the round).

```
 ← Leave room        (1 Layout)(2 Shoot)(3 Pick)(4 Style)(5 Done)        Room HEP-EQS  ⧉ Copy code  ⧉ Copy link
```

**3. Your colour.** The 🖌 is a button next to your mic and camera, on your own video only (always shown, as
they are). It opens a small panel just above it, over the bottom-right corner of your own video (about
180 × 90 px; never over your partner's), so you see your outline change as you try them.

```
 ┌──────────────────────────────────────────┐
 │                                          │
 │                  ┌─────────────────────┐ │   Your colour                    ✕
 │                  │ ● ● ● ●             │ │   ● Blue    ● Red    ● Green  ● Yellow
 │                  │ ● ● ● ●             │ │   ● Orange  ● Pink   ● Violet ● Teal
 │                  └─────────────────────┘ │   (yours ticked; your partner's crossed out, "Sam's colour";
 │ [You (Alex) ✏]               🎙  📷  🖌  │    it stays open while you try them; Esc, ✕ or a click
 └──────────────────────────────────────────┘    outside closes it)
```

**4. The cursors.** On a computer, over the room page, your own pointer is an arrow in your colour; your
partner's moves on your screen as an arrow in theirs (no name). Theirs fades out 3 s after they stop moving or
when their pointer leaves the page.

```
     ┌───────────────┐
     │  4-cut        │       ➤  (Sam's, in Sam's colour)
     │  4 photos     │                         ➤  (yours, in your colour)
     └───────────────┘
```

## Promises

**The top bar and the alone screen**

- **P1. One top bar on every room screen:** "← Leave room" on the left; on the right "Room" with the code and
  Copy code, Copy link (as the booth has had since #14); the steps bar in the middle once you're both in (as
  today). The alone screen loses its big code block, its separate buttons and the printed link.
  - Under the cameras, alone: "Send your partner the code or the link (top right) to start."
  - Phones: the top bar wraps as it does today (the steps on their own line).
- **P2. Your controls on your video, everywhere:** on the alone screen too, your mic and camera buttons are icons
  in the bottom right of your own video (as on every booth step since #13), with the 🖌 next to them (P5).
- **P3. Bigger cameras while you wait:** the alone screen's cameras take the space the code block and the buttons
  used: as big as fits under the top bar with the line under them, and no more than the page is wide. At
  1280 × 800 that's about 520 × 390 each instead of today's 375 × 280 (about 1.4×; an estimate, measured when
  it's built). The same size every time you're alone.
- **P4. "Leave room":** the button, its question ("Leave the room?") and its line ("You can come back with the
  code while the room is open; your photos stay in this browser.") say room, not booth. (The lobby's Create
  and Join still say booth until #21 makes the room the hub.)

**Your colour**

- **P5. The brush:** a button ("Change your colour") next to your mic and camera, on your own video only, always
  shown (as they are), reachable with Tab.
- **P6. The panel:** just above the brush, over the bottom-right corner of your own video (never your
  partner's): "Your colour", the 8 colours as circles in 2 rows of 4, each with its name for screen readers;
  yours ticked; your partner's crossed out and not clickable ("Sam's colour"). Choosing one changes it at once
  (on your screen as you click; your partner's as soon as the room passes it on). It stays open while you try
  them; Esc, ✕ or a click outside closes it, and focus goes back to the brush.
- **P7. The 8 colours,** in this order (the user's), each with a darker "ink" for text and a pale "tint" for
  the tag:

  | Colour | Colour    | Ink       | Tint      |
  | ------ | --------- | --------- | --------- |
  | Blue   | `#4a86e8` | `#2a5fc0` | `#e3edfc` |
  | Red    | `#ef4444` | `#b91c1c` | `#fee2e2` |
  | Green  | `#22c55e` | `#15803d` | `#dcfce7` |
  | Yellow | `#facc15` | `#a16207` | `#fef9c3` |
  | Orange | `#f97316` | `#c2410c` | `#ffedd5` |
  | Pink   | `#e8579c` | `#b3264f` | `#ffe3ee` |
  | Violet | `#a78bfa` | `#6d28d9` | `#ede9fe` |
  | Teal   | `#14b8a6` | `#0f766e` | `#ccfbf1` |

  To start: the host Pink and the guest Blue (as today).

- **P8. Never the same colour:** you can't pick your partner's colour. If the colour you'd have (your remembered
  one, or your starting one) is your partner's when you arrive, you get the first free colour in the list
  instead, starting from your starting colour. Both clicking the same free colour at the same instant: the room
  keeps the first; the other's click is refused and their panel shows it as taken.
- **P9. Where your colour shows:** your tag (tint, with the ink for its text), your camera's outline and its
  speaking glow, the Gradient style (the host's at the top, the guest's at the bottom, on screen and in the
  download), and your cursor (P13). Every screen, for both of you.
- **P10. Kept:** the room keeps each person's colour (a reload, a new device with your seat, your partner
  joining later: all see it), and this browser remembers your last colour for the next room you're in (like
  your name).
- **P11. Gradient's text stays readable:** its text is white or ink, whichever reads better against both of its
  colours (for pink and blue that's ink, a change from today's white).

**When you can change your name and colour**

- **P12. Until the shoot starts:** your name (✏) and colour (🖌) can be changed while you're alone and on the
  Layout step; from the shoot on (Shoot, Pick, Style, Done) the ✏ and 🖌 are gone, and the room refuses a change
  (so a modified browser can't either). Go again (back to Layout) opens them again. (From #21, when there's a
  waiting room for you both, it becomes: only in the waiting room.)
  - A reconnect mid-shoot keeps the name and colour the room already has for your seat (a different name in
    the reconnecting browser doesn't change it).

**The cursors**

- **P13. Your own cursor, in your colour:** on a computer, over the room page, your pointer is an arrow in your
  colour (a hand in your colour over buttons; the normal text cursor in text boxes). Outside the page, your
  usual cursor. (It's the page's own cursor, nothing on your computer changes.)
- **P14. Your partner's cursor:** while you're both here, on a computer (mouse or trackpad), your pointer's
  position is sent straight to your partner over the direct connection the photos use (nothing through our
  server, free). They see an arrow in your colour (no name), moving smoothly; it fades out 3 s after you stop
  moving or when your pointer leaves the page, and comes back when you move.
  - Positions are shares of the room page's width and height (0 to 1), so different window sizes land in about
    the same place. (Different layouts, like a phone's, won't line up exactly: it's a pointer, not a mirror.)
  - Touch screens send nothing (a finger isn't a pointer); your partner's still shows on yours.
- **P15. Light and safe:** at most 30 positions a second, only while you move. A browser shows a position only if
  it's two numbers from 0 to 1; more than 60 a second are dropped (not shown, no error). The arrow's colour is
  the one the room has for your partner, never something in the message.

**Cost**

- **P16. Cheap:** a colour change is one small message (1/20 of a request), at most one per 250 ms (the panel
  sends the last one you clicked), against the usual budgets; no storage writes, no timers. The room accepts a
  colour only from the list, only for your own seat, never your partner's, and only until the shoot starts.

## Not in scope

- The waiting room for you both with the activity picker, "Back to room", `/room/CODE` links, and renaming the
  lobby's booth wording (#21).
- The polish pass (#22), screenshot tests (#23), the relay (#24), deploy (#25).
- Cursors on phones (taps), drawing or pointing tools, a switch to hide your cursor (not now, the user).

## Decisions

| Question                                 | Answer (and who decided)                                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| The top bar                              | The booth's, on every screen (the user)                                                                                 |
| Mic and camera alone                     | On your video, as on the booth steps (the user)                                                                         |
| The 8 colours and their order            | Blue, Red, Green, Yellow, Orange, Pink, Violet (a lighter purple), Teal (the user)                                      |
| Can you both pick the same colour?       | No (the user): your partner's is crossed out; a clash on arriving gives you the next free one                           |
| Gradient's text                          | Whichever of white or ink reads better against both colours (the user)                                                  |
| "Leave booth"                            | "Leave room" (the user)                                                                                                 |
| Name and colour outside the waiting room | Locked (the user); in #20 open until the shoot starts, since the Layout step is where you both first meet (recommended) |
| The brush                                | _Recommended: a button next to mic and camera, always shown (not only on hover: phones have no hover); to confirm_      |
| The panel                                | _Recommended: small, over the corner of your own video (alternative: below the video, pushing things down); to confirm_ |
| The cursors                              | Your partner's: an arrow in their colour, no name; yours: an arrow in your colour on the page (the user)                |

## Cost and abuse (the 5 questions)

- **Cost:** a colour change is one small message, capped at 4 a second, against the usual budgets; no storage
  writes, no timers. The cursor never touches the server. Nothing can bill.
- **Finding things:** nothing new to find; the colour list is fixed.
- **Bothering the partner:** a partner can flick through colours (4 a second at most, only until the shoot) or
  wave their cursor around (at most 60 a second shown); they can't take your colour, change yours, or send
  anything but two numbers through the cursor.
- **Growth:** nothing grows on the server; a cursor is ~30 tiny messages a second between two browsers.
- **Many at once:** both choosing the same free colour at the same instant: the room keeps the first (P8). Two
  tabs: the same seat, the latest wins (as names do).

## Test plan

| Promise     | Tests                                                                                                                                                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1–P4       | `RoomView.test.tsx` (the top bar alone and together, the controls on your video, the alone line, the wording, the dialog); e2e (the cameras' size alone at 1280 × 800: bigger than today's, the page not scrolling)                                                  |
| P5–P6       | `RoomView.colour.test.tsx` (the brush only on your video, the panel, choosing, Esc/✕/outside, focus back, keyboard)                                                                                                                                                  |
| P7, P9, P11 | shared `colours.test.ts` (the 8 written out, the more readable Gradient text for every pair); `RoomView.colour.test.tsx` (tag, outline, glow); `cardImage.test.ts` (Gradient from the chosen colours)                                                                |
| P8          | realtime `colour.test.ts` (your partner's refused, a clash on arriving, the same-instant race); `RoomView.colour.test.tsx` (crossed out, not clickable)                                                                                                              |
| P10         | realtime `colour.test.ts` (kept on reload, a new device, a late partner); `RoomView.colour.test.tsx` (remembered in this browser)                                                                                                                                    |
| P12         | realtime `colour.test.ts` (a name or colour change refused from the shoot on, allowed again after Go again, a reconnect keeps them); `RoomView.colour.test.tsx` (✏ and 🖌 gone from the shoot on)                                                                     |
| P13–P15     | `cursor.test.ts` (your own arrow's colour, sending at most 30/s, only on a mouse, positions 0–1, dropping bad or flooding messages, the fade); `RoomView.cursor.test.tsx` (the arrow in your partner's colour); e2e (two browsers: a move on one shows on the other) |
| P16         | realtime `colour.test.ts` (a made-up colour, the 250 ms gap, no storage writes)                                                                                                                                                                                      |

## Changes

- 2026-12-07: drafted from the user's notes, with sketches (the first spec to have them).
- 2026-12-07: the user's answers: never the same colour; Gradient's text white or ink, whichever reads better;
  no cursor switch for now.
- 2026-12-07: the user's notes on the draft: mic and camera on your video on the alone screen too; the user's 8
  colours in their order (Violet a lighter purple, Yellow); name and colour locked outside the waiting room
  (until the shoot starts, in this PR); the partner's cursor in their colour without a name, and your own in
  yours.
