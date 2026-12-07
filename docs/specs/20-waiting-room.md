# #20: The waiting room: meet, set your name and colour, ready up together; your partner's cursor

**Status:** Draft · **PR:** #20 · **Version:** 0.2.1 · **Tag:** `progress/20-waiting-room`

## Goal

Today, the moment your partner joins you're both thrown into the photobooth. This PR adds a **waiting room**:
where you meet first (alone or together), each set your name and your own colour, and both press Ready to start
the activity. It gets one top bar on every screen (Leave room on the left, the room code on the right), bigger
cameras while you wait, and you see your partner's cursor so you can point at things. It's the first step
towards the room being the hub for a whole date (#21 adds more activities and coming back to the room).

## Sketches

**1. In the waiting room, alone (before your partner joins).** Today the big code sits in the middle and pushes
the cameras down, with the mic and camera buttons under them. After: the code is in the top bar, your colour,
mic and camera buttons are on your own video (as on every booth step), and the cameras take the freed-up
space.

```
TODAY                                          AFTER
 ← Leave booth                                  ← Leave room            Room HEP-EQS  ⧉ Copy code  ⧉ Copy link
            Your booth code                     ┌──────────────────────────┐ ┌┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┐
          ┌───────────────┐                     │                          │ ┊                          ┊
          │   HEP-EQS     │                     │                          │ ┊                          ┊
          └───────────────┘                     │                          │ ┊    Waiting for your      ┊
        [⧉ Copy code] [⧉ Copy link]             │                          │ ┊    partner…              ┊
     http://…/photobooth/HEPEQS                 │                          │ ┊                          ┊
   ┌─────────────┐ ┊┈┈┈┈┈┈┈┈┈┈┈┈┈┊              │ [You (Alex) ✏]   🖌 🎙 📷 │ ┊ [Waiting…]               ┊
   │ [You (Alex)]│ ┊ [Waiting…]  ┊              └──────────────────────────┘ └┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┘
   └─────────────┘ ┊┈┈┈┈┈┈┈┈┈┈┈┈┈┊                 Send your partner the code or the link (top right) to start.
     [🎙 Unmute] [📷 Camera off]
```

**2. In the waiting room, together (new: today you'd already be on Layout).** The same cameras, both of you;
under them, what you're about to do and Ready.

```
 ← Leave room                                                         Room HEP-EQS  ⧉ Copy code  ⧉ Copy link
 ┌──────────────────────────┐ ┌──────────────────────────┐
 │                          │ │                          │
 │                          │ │                          │
 │                          │ │                          │
 │ [You (Alex) ✏]   🖌 🎙 📷 │ │ [Sam]                    │
 └──────────────────────────┘ └──────────────────────────┘
                 Up next:  [ 📸 Photobooth ]
                        [ Ready ]
                 "Waiting for Sam…" / "Sam is ready"
```

**3. In the activity (Layout, Shoot, Pick, Style, Done).** The same top bar as today, with "Room" and "Leave room"
in place of "Booth" and "Leave booth", and the steps in the middle. Your video has just 🎙 📷: no 🖌, and your tag
has no ✏ (your name and colour are set in the waiting room).

```
 ← Leave room        (1 Layout)(2 Shoot)(3 Pick)(4 Style)(5 Done)        Room HEP-EQS  ⧉ Copy code  ⧉ Copy link
```

**4. Your colour.** The 🖌 is the first button in the cluster on your own video (🖌 🎙 📷), only in the waiting
room. It opens a small panel just above it, over the bottom-right corner of your own video (about 180 × 90 px;
never over your partner's), so you see your outline change as you try them.

```
 ┌──────────────────────────────────────────┐
 │                                          │
 │                  ┌─────────────────────┐ │   Your colour                    ✕
 │                  │ ● ● ● ●             │ │   ● Blue    ● Red    ● Green  ● Yellow
 │                  │ ● ● ● ●             │ │   ● Orange  ● Pink   ● Violet ● Teal
 │                  └─────────────────────┘ │   (yours ticked; your partner's crossed out, "Sam's colour";
 │ [You (Alex) ✏]               🖌  🎙  📷  │    it stays open while you try them; Esc, ✕ or a click
 └──────────────────────────────────────────┘    outside closes it)
```

**5. The cursors.** On a computer, over the room page, your own pointer is an arrow in your colour; your
partner's moves on your screen as an arrow in theirs (no name). Theirs fades out 3 s after they stop moving or
when their pointer leaves the page.

```
     ┌───────────────┐
     │  4-cut        │       ➤  (Sam's, in Sam's colour)
     │  4 photos     │                         ➤  (yours, in your colour)
     └───────────────┘
```

## Promises

**The waiting room**

- **P1. You start in the waiting room:** a new room, and anyone joining it, starts in the waiting room, not on
  Layout. Alone it's sketch 1; together, sketch 2.
- **P2. Ready up together:** under the cameras, "Up next: Photobooth" (the only activity for now; #21 adds a
  choice) and **Ready**. You both press it to go to the photobooth's Layout step together; it shows "Waiting for
  Sam…" until your partner does, and you can take it back ("Not ready"). Alone, there's no Ready, just "Send
  your partner the code or the link (top right) to start."
  - Boundary: a partner who has left or gone silent doesn't count (as on every step); a partner leaving clears
    both Readys.
- **P3. One top bar on every room screen:** "← Leave room" on the left; on the right "Room" with the code and
  Copy code, Copy link (as the booth has had since #14); in the activity, the steps bar in the middle (as today;
  not in the waiting room). The alone screen loses its big code block, its separate buttons and the printed
  link. Phones: the top bar wraps as it does today.
- **P4. Your controls on your video, everywhere:** your mic and camera are icons in the bottom right of your own
  video in the waiting room too (as on every booth step since #13); in the waiting room the 🖌 comes first: 🖌 🎙
  📷.
- **P5. Bigger cameras in the waiting room:** the cameras take the space the code block and the buttons used: as
  big as fits under the top bar with what's under them, and no more than the page is wide. At 1280 × 800 that's
  about 520 × 390 each instead of today's 375 × 280 (about 1.4×; an estimate, measured when it's built). The
  same size alone and together (nothing jumps when your partner joins).
- **P6. "Leave room":** the button, its question ("Leave the room?") and its line ("You can come back with the
  code while the room is open; your photos stay in this browser.") say room, not booth. (The lobby's Create
  and Join still say booth until #21.)

**Your name and colour: set in the waiting room**

- **P7. Only in the waiting room:** your name (the ✏ on your tag) and your colour (the 🖌) can be changed only in
  the waiting room. In the activity the ✏ and 🖌 aren't there, and the room refuses a name or colour change (so
  a modified browser can't either). A reconnect in the activity keeps the name and colour the room already has
  for your seat (a different name in the reconnecting browser doesn't change it).
- **P8. The brush:** a button ("Change your colour"), first in the cluster on your own video only, in the waiting
  room; reachable with Tab.
- **P9. The panel:** just above the brush, over the bottom-right corner of your own video (never your
  partner's): "Your colour", the 8 colours as circles in 2 rows of 4, each with its name for screen readers;
  yours ticked; your partner's crossed out and not clickable ("Sam's colour"). Choosing one changes it at once
  (on your screen as you click; your partner's as soon as the room passes it on). It stays open while you try
  them; Esc, ✕ or a click outside closes it, and focus goes back to the brush. Pressing Ready closes it.
- **P10. The 8 colours,** in this order (the user's), each with a darker "ink" for text and a pale "tint" for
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

- **P11. Never the same colour:** you can't pick your partner's colour. If the colour you'd have (your remembered
  one, or your starting one) is your partner's when you arrive, you get the first free colour in the list
  instead, starting from your starting colour. Both clicking the same free colour at the same instant: the room
  keeps the first; the other's click is refused and their panel shows it as taken.
- **P12. Where your colour shows:** your tag (tint, with the ink for its text), your camera's outline and its
  speaking glow, the Gradient style (the host's at the top, the guest's at the bottom, on screen and in the
  download), and your cursor (P15). Every screen, for both of you.
- **P13. Kept:** the room keeps each person's colour (a reload, a new device with your seat, your partner
  joining later: all see it), and this browser remembers your last colour for the next room you're in (like
  your name).
- **P14. Gradient's text stays readable:** its text is white or ink, whichever reads better against both of its
  colours (for pink and blue that's ink, a change from today's white).

**The cursors**

- **P15. Your own cursor, in your colour:** on a computer, over the room page, your pointer is an arrow in your
  colour (a hand in your colour over buttons; the normal text cursor in text boxes). Outside the page, your
  usual cursor. (It's the page's own cursor, nothing on your computer changes.)
- **P16. Your partner's cursor:** while you're both here, on a computer (mouse or trackpad), your pointer's
  position is sent straight to your partner over the direct connection the photos use (nothing through our
  server, free). They see an arrow in your colour (no name), moving smoothly; it fades out 3 s after you stop
  moving or when your pointer leaves the page, and comes back when you move. In the waiting room and the
  activity alike.
  - Positions are shares of the room page's width and height (0 to 1), so different window sizes land in about
    the same place. (Different layouts, like a phone's, won't line up exactly: it's a pointer, not a mirror.)
  - Touch screens send nothing (a finger isn't a pointer); your partner's still shows on yours.
- **P17. Light and safe:** at most 30 positions a second, only while you move. A browser shows a position only if
  it's two numbers from 0 to 1; more than 60 a second are dropped (not shown, no error). The arrow's colour is
  the one the room has for your partner, never something in the message.

**Cost**

- **P18. Cheap:** a colour change is one small message (1/20 of a request), at most one per 250 ms (the panel
  sends the last one you clicked), against the usual budgets; Ready is one message each; no storage writes, no
  timers. The room accepts a colour only from the list, only for your own seat, never your partner's, and only
  in the waiting room.

**Go again**

- **P19. Go again stays in the photobooth:** Go again (the Done screen) goes back to Layout, as today, not to the
  waiting room (coming back to the room is #21's "Back to room").

## Not in scope

- Choosing between activities (more cards, "coming soon"), "Back to room" from the Done screen, `/room/CODE`
  links, and renaming the lobby's booth wording (#21).
- The polish pass (#22), screenshot tests (#23), the relay (#24), deploy (#25).
- Cursors on phones (taps), drawing or pointing tools, a switch to hide your cursor (not now, the user).

## Decisions

| Question                           | Answer (and who decided)                                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Joining                            | Into the waiting room, where you both ready up for the activity (the user)                                              |
| The top bar                        | The booth's, on every screen (the user)                                                                                 |
| The cluster on your video          | 🖌 🎙 📷, in that order; the 🖌 only in the waiting room (the user)                                                        |
| The 8 colours and their order      | Blue, Red, Green, Yellow, Orange, Pink, Violet (a lighter purple), Teal (the user)                                      |
| Can you both pick the same colour? | No (the user): your partner's is crossed out; a clash on arriving gives you the next free one                           |
| Gradient's text                    | Whichever of white or ink reads better against both colours (the user)                                                  |
| "Leave booth"                      | "Leave room" (the user)                                                                                                 |
| Name and colour                    | Only in the waiting room; in the activity no ✏ or 🖌, and the room refuses changes (the user)                            |
| The panel                          | _Recommended: small, over the corner of your own video (alternative: below the video, pushing things down); to confirm_ |
| The cursors                        | Your partner's: an arrow in their colour, no name; yours: an arrow in your colour on the page (the user)                |
| Go again                           | Stays in the photobooth (back to Layout); coming back to the room is #21 (recommended)                                  |

## Cost and abuse (the 5 questions)

- **Cost:** a colour change is one small message, capped at 4 a second; Ready one each; against the usual
  budgets; no storage writes, no timers. The cursor never touches the server. Nothing can bill.
- **Finding things:** nothing new to find; the colour list is fixed.
- **Bothering the partner:** a partner can flick through colours (4 a second at most, only in the waiting room),
  take back Ready, or wave their cursor around (at most 60 a second shown); they can't take your colour, change
  yours, start the activity without you, or send anything but two numbers through the cursor.
- **Growth:** nothing grows on the server; a cursor is ~30 tiny messages a second between two browsers.
- **Many at once:** both choosing the same free colour at the same instant: the room keeps the first (P11). Both
  pressing Ready at the same instant: both count (no gap, as on every step). Two tabs: the same seat, the
  latest wins (as names do).

## Test plan

| Promise       | Tests                                                                                                                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1–P2         | realtime `waiting.test.ts` (a new room and a join start in the waiting room; both Ready → Layout; a silent or leaving partner; take it back; older booths); `RoomView.waiting.test.tsx` (Up next, Ready, the lines)                                                       |
| P3–P6         | `RoomView.waiting.test.tsx` (the top bar in the waiting room and the activity, the cluster, the alone line, the wording, the dialog); e2e (the cameras' size in the waiting room at 1280 × 800: bigger than today's, the same alone and together, the page not scrolling) |
| P7            | realtime `colour.test.ts` (name and colour refused in the activity, a reconnect keeps them); `RoomView.colour.test.tsx` (no ✏ or 🖌 in the activity)                                                                                                                       |
| P8–P9         | `RoomView.colour.test.tsx` (the brush only on your video and first, the panel, choosing, Esc/✕/outside, focus back, keyboard, Ready closes it)                                                                                                                            |
| P10, P12, P14 | shared `colours.test.ts` (the 8 written out, the more readable Gradient text for every pair); `RoomView.colour.test.tsx` (tag, outline, glow); `cardImage.test.ts` (Gradient from the chosen colours)                                                                     |
| P11           | realtime `colour.test.ts` (your partner's refused, a clash on arriving, the same-instant race); `RoomView.colour.test.tsx` (crossed out, not clickable)                                                                                                                   |
| P13           | realtime `colour.test.ts` (kept on reload, a new device, a late partner); `RoomView.colour.test.tsx` (remembered in this browser)                                                                                                                                         |
| P15–P17       | `cursor.test.ts` (your own arrow's colour, sending at most 30/s, only on a mouse, positions 0–1, dropping bad or flooding messages, the fade); `RoomView.cursor.test.tsx` (the arrow in your partner's colour); e2e (two browsers: a move on one shows on the other)      |
| P18           | realtime `colour.test.ts` (a made-up colour, the 250 ms gap, no storage writes)                                                                                                                                                                                           |
| P19           | realtime `style.test.ts` (Go again still goes to Layout)                                                                                                                                                                                                                  |

## Changes

- 2026-12-07: drafted from the user's notes, with sketches (the first spec to have them).
- 2026-12-07: the user's answers: never the same colour; Gradient's text white or ink, whichever reads better;
  no cursor switch for now.
- 2026-12-07: the user's notes on the draft: mic and camera on your video on the alone screen too; the user's 8
  colours in their order (Violet a lighter purple, Yellow); the partner's cursor in their colour without a
  name, and your own in yours.
- 2026-12-07: the user's notes again: joining goes to a waiting room where you both ready up for the activity
  (brought into this PR from #21); your name and colour only there (no ✏ or 🖌 in the activity); the cluster
  🖌 🎙 📷.
