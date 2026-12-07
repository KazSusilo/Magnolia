# #20: The lobby: meet, set your name and colour, choose an activity and ready up together; your partner's cursor

**Status:** Draft · **PR:** #20 · **Version:** 0.2.1 · **Tag:** `progress/20-lobby`

## Goal

Today, the moment your partner joins you're both thrown into the photobooth. This PR adds the **lobby**: the
room's own space where you meet first (alone or together), each set your name and your own colour, choose what
to do together, and both press Ready to start it. Every room screen gets the same top bar (Leave room on the
left, the room code on the right), the lobby gets bigger cameras, you see your partner's cursor so you can point
at things, and if your partner drops out mid-activity you stay where you are. It's the first step towards the
room being the hub for a whole date (#21 adds coming back to the lobby after an activity).

(Words: the **lobby** is this in-room space. The `/photobooth` page with the Create and Join pop-ups, called the
"photobooth lobby" in earlier docs, is now the **Photobooth page**.)

## Sketches

**1. The lobby, alone (before your partner joins).** Today the big code sits in the middle and pushes the cameras
down, with the mic and camera buttons under them. After: the lobby is laid out like the Layout step (cameras on
the left, a panel on the right), the code is in the top bar (click it to copy it), and your colour, mic and
camera buttons are on your own video (as on every booth step).

```
TODAY
 ← Leave booth
            Your booth code
          ┌───────────────┐
          │   HEP-EQS     │
          └───────────────┘
        [⧉ Copy code] [⧉ Copy link]
     http://…/photobooth/HEPEQS
   ┌─────────────┐ ┊┈┈┈┈┈┈┈┈┈┈┈┈┈┊
   │ [You (Alex)]│ ┊ [Waiting…]  ┊
   └─────────────┘ ┊┈┈┈┈┈┈┈┈┈┈┈┈┈┊
     [🎙 Unmute] [📷 Camera off]

AFTER
 ← Leave room                                                     Room [HEP-EQS ⧉]  [⧉ Copy link]
 ┌───────────────────────┐ ┌┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┐   ┌──────────────────────────┐
 │                       │ ┊                       ┊   │    What shall we do?     │
 │                       │ ┊   Waiting for your    ┊   │ ┌──────────────────────┐ │
 │                       │ ┊   partner…            ┊   │ │ 📸 Photobooth      ✓ │ │
 │                       │ ┊                       ┊   │ └──────────────────────┘ │
 │ [You (Alex) ✏] 🖌 🎙 📷│ ┊ [Waiting…]            ┊   │ ┌──────────────────────┐ │
 └───────────────────────┘ └┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┘   │ │ ✏ Draw · Coming soon │ │  ↕ scrolls up
                                                       │ └──────────────────────┘ │    and down
                                                       │ ┌──────────────────────┐ │
                                                       │ │ 💬 Questions · soon  │ │
                                                       │ └──────────────────────┘ │
                                                       │  Send your partner the   │
                                                       │  code or the link (top   │
                                                       │  right) to start.        │
                                                       └──────────────────────────┘
```

**2. The lobby, together (new: today you'd already be on Layout).** The same, with both of you, and Ready at the
bottom of the panel (where Layout's Ready is).

```
 ← Leave room                                                     Room [HEP-EQS ⧉]  [⧉ Copy link]
 ┌───────────────────────┐ ┌───────────────────────┐   ┌──────────────────────────┐
 │                       │ │                       │   │    What shall we do?     │
 │                       │ │                       │   │ ┌──────────────────────┐ │
 │                       │ │                       │   │ │ 📸 Photobooth      ✓ │ │
 │                       │ │                       │   │ └──────────────────────┘ │
 │ [You (Alex) ✏] 🖌 🎙 📷│ │ [Sam]                 │   │ ┌──────────────────────┐ │
 └───────────────────────┘ └───────────────────────┘   │ │ ✏ Draw · Coming soon │ │
                                                       │ └──────────────────────┘ │
                                                       │         [ Ready ]        │
                                                       │  "Waiting for Sam…"      │
                                                       └──────────────────────────┘
```

**3. In the activity (Layout, Shoot, Pick, Style, Done).** The same top bar, with "Room" and "Leave room" in place
of "Booth" and "Leave booth", the steps in the middle, and just the code on the right (no Copy link: you're both
here). Your video has just 🎙 📷 (no 🖌), and your tag has no ✏.

```
 ← Leave room        (1 Layout)(2 Shoot)(3 Pick)(4 Style)(5 Done)                         Room [HEP-EQS ⧉]
```

**4. Your partner drops out mid-activity.** You stay on the same screen; their camera says so.

```
 ┌──────────────────────────┐ ┌┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┐
 │                          │ ┊    Sam left. They can    ┊
 │ [You (Alex)]       🎙 📷  │ ┊    rejoin with the code. ┊
 └──────────────────────────┘ └┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┘
```

**5. Your colour.** The 🖌 is the first button in the cluster on your own video (🖌 🎙 📷), only in the lobby. It
opens a small panel just above it, over the bottom-right corner of your own video (about 180 × 90 px; never over
your partner's), so you see your outline change as you try them.

```
 ┌──────────────────────────────────────────┐
 │                  ┌─────────────────────┐ │   Your colour                    ✕
 │                  │ ● ● ● ●             │ │   ● Blue    ● Red    ● Green  ● Yellow
 │                  │ ● ● ● ●             │ │   ● Orange  ● Pink   ● Violet ● Teal
 │                  └─────────────────────┘ │   (yours ticked; your partner's crossed out, "Sam's colour";
 │ [You (Alex) ✏]               🖌  🎙  📷  │    it stays open while you try them; Esc, ✕ or a click
 └──────────────────────────────────────────┘    outside closes it)
```

**6. The cursors.** On a computer, over the room page, your own pointer is an arrow in your colour; your
partner's moves on your screen as an arrow in theirs (no name).

```
     ┌───────────────┐
     │  4-cut        │       ➤  (Sam's, in Sam's colour)
     │  4 photos     │                         ➤  (yours, in your colour)
     └───────────────┘
```

## Promises

**The lobby**

- **P1. You start in the lobby:** a new room, and anyone joining it, starts in the lobby, not on Layout. Alone
  it's sketch 1; together, sketch 2. It's laid out like the Layout step: the cameras on the left, a panel on the
  right (on a phone, the panel under the cameras, as Layout's is).
- **P2. Choose what to do:** "What shall we do?" and the activities as cards, the same list as the home page:
  **Photobooth** (chosen to start), and Draw Together, Questions and Mini-games marked "Coming soon" (shown, not
  clickable), in a list in the panel (one card per line) that scrolls up and down inside the panel when there
  are more than fit (the cameras are never covered), with a soft fade at its bottom edge to show there's more. One shared choice: either of you clicks a
  card, both see it (the room keeps the order, with the half-second gap, as with Layout), and a new choice clears
  both Readys.
  - Attack: an activity that isn't on the list, or isn't available yet, is refused by the room.
- **P3. Ready up together:** at the bottom of the panel (where Layout's is), **Ready**. You both press it, for the activity you saw (a Ready for
  one your partner just switched away from doesn't count), to start it together (for the Photobooth: its Layout
  step). It shows "Waiting for Sam…" until your partner does, and you can take it back ("Not ready"). Alone
  there's no Ready, just "Send your partner the code or the link (top right) to start."
  - Boundary: a partner who has left or gone silent doesn't count (as on every step); a partner leaving clears
    both Readys.
- **P4. The cameras in the lobby:** the same size as on the Layout step, alone and together, so nothing jumps
  when your partner joins or when you start the Photobooth. (At 1280 × 800 that's about today's size, since the
  panel takes the width; on wider screens they're bigger, as on Layout. The space the code block used goes to
  the panel.)

**The top bar**

- **P5. One top bar on every room screen:** "← Leave room" on the left; on the right "Room" and the code. In the
  lobby also **Copy link** (that's where you invite your partner); in an activity just the code (you're both
  here; it's the room's ID, for your partner to rejoin with). In the activity the steps bar is in the middle, as
  today. Phones: the top bar wraps as it does today.
- **P6. Click the code to copy it:** the code is a button ("Copy code HEP-EQS" for screen readers) with a small
  copy icon; clicking it copies the code and it says "Copied!" for 2 s. There's no separate Copy code button any
  more, anywhere.
- **P7. Your controls on your video, everywhere:** your mic and camera are icons in the bottom right of your own
  video in the lobby too (as on every booth step since #13); in the lobby the 🖌 comes first: 🖌 🎙 📷.
- **P8. "Leave room":** the button, its question ("Leave the room?") and its line ("You can come back with the
  code while the room is open; your photos stay in this browser.") say room, not booth. (The Photobooth page's
  Create and Join still say booth until #21.)

**When your partner drops out**

- **P9. You stay where you are:** if your partner leaves or their connection drops in an activity, you stay on
  the same screen (today you're sent to the "invite your partner" screen); their camera says "Sam left. They can
  rejoin with the code." Anything that needs both of you waits until they're back (as Ready already does); a
  shoot in progress still stops (#17: a photo needs both of you). When they come back they're put on the same
  step you're on (the room keeps it), not in the lobby. (On the Done screen this has been so since #19.)

**Your name and colour: set in the lobby**

- **P10. Only in the lobby:** your name (the ✏ on your tag) and your colour (the 🖌) can be changed only in the
  lobby. In an activity the ✏ and 🖌 aren't there, and the room refuses a name or colour change (so a modified
  browser can't either). A reconnect in an activity keeps the name and colour the room already has for your
  seat (a different name in the reconnecting browser doesn't change it).
- **P11. The brush:** a button ("Change your colour"), first in the cluster on your own video only, in the lobby;
  reachable with Tab.
- **P12. The panel:** just above the brush, over the bottom-right corner of your own video (never your
  partner's): "Your colour", the 8 colours as circles in 2 rows of 4, each with its name for screen readers;
  yours ticked; your partner's crossed out and not clickable ("Sam's colour"). Choosing one changes it at once
  (on your screen as you click; your partner's as soon as the room passes it on). It stays open while you try
  them; Esc, ✕ or a click outside closes it, and focus goes back to the brush. Pressing Ready closes it.
- **P13. The 8 colours,** in this order (the user's), each with a darker "ink" for text and a pale "tint" for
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

- **P14. Never the same colour:** you can't pick your partner's colour. If the colour you'd have (your remembered
  one, or your starting one) is your partner's when you arrive, you get the first free colour in the list
  instead, starting from your starting colour. Both clicking the same free colour at the same instant: the room
  keeps the first; the other's click is refused and their panel shows it as taken.
- **P15. Where your colour shows:** your tag (tint, with the ink for its text), your camera's outline and its
  speaking glow, the Gradient style (the host's at the top, the guest's at the bottom, on screen and in the
  download), and your cursor (P18). Every screen, for both of you.
- **P16. Kept:** the room keeps each person's colour (a reload, a new device with your seat, your partner
  joining later: all see it), and this browser remembers your last colour for the next room you're in (like
  your name).
- **P17. Gradient's text stays readable:** its text is white or ink, whichever reads better against both of its
  colours (for pink and blue that's ink, a change from today's white).

**The cursors**

- **P18. Your own cursor, in your colour:** on a computer, over the room page, your pointer is an arrow in your
  colour (a hand in your colour over buttons; the normal text cursor in text boxes). Outside the page, your
  usual cursor. (It's the page's own cursor, nothing on your computer changes.)
- **P19. Your partner's cursor:** while you're both here, on a computer (mouse or trackpad), your pointer's
  position is sent straight to your partner over the direct connection the photos use (nothing through our
  server, free). They see an arrow in your colour (no name), moving smoothly; it fades out 3 s after you stop
  moving or when your pointer leaves the page, and comes back when you move. In the lobby and the activity
  alike.
  - Positions are shares of the room page's width and height (0 to 1), so different window sizes land in about
    the same place. (Different layouts, like a phone's, won't line up exactly: it's a pointer, not a mirror.)
  - Touch screens send nothing (a finger isn't a pointer); your partner's still shows on yours.
- **P20. Light and safe:** at most 30 positions a second, only while you move. A browser shows a position only if
  it's two numbers from 0 to 1; more than 60 a second are dropped (not shown, no error). The arrow's colour is
  the one the room has for your partner, never something in the message.

**Cost, and Go again**

- **P21. Cheap:** a colour change is one small message (1/20 of a request), at most one per 250 ms (the panel
  sends the last one you clicked); choosing an activity and Ready are one message each; against the usual
  budgets; no storage writes, no timers. The room accepts a colour only from the list, only for your own seat,
  never your partner's, and only in the lobby.
- **P22. Go again stays in the photobooth:** Go again (the Done screen) goes back to Layout, as today, not to the
  lobby (coming back to the lobby is #21's "Back to room").

## Not in scope

- "Back to room" from the Done screen, `/room/CODE` links, and renaming the Photobooth page's booth wording
  (#21).
- A second real activity (they're "Coming soon" cards for now).
- The polish pass (#22), screenshot tests (#23), the relay (#24), deploy (#25).
- Cursors on phones (taps), drawing or pointing tools, a switch to hide your cursor (not now, the user).

## Decisions

| Question                            | Answer (and who decided)                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Joining                             | Into the lobby, where you choose an activity and both ready up (the user)                                         |
| The activity cards                  | In this PR; in a panel on the right (like Layout's), scrolling up and down, never covering the cameras (the user) |
| The top bar                         | The booth's, on every screen; the code itself copies; Copy link only in the lobby (the user)                      |
| Your partner drops out mid-activity | You stay on the same screen; they come back to the same step (the user)                                           |
| The cluster on your video           | 🖌 🎙 📷, in that order; the 🖌 only in the lobby (the user)                                                         |
| The 8 colours and their order       | Blue, Red, Green, Yellow, Orange, Pink, Violet (a lighter purple), Teal (the user)                                |
| Can you both pick the same colour?  | No (the user): your partner's is crossed out; a clash on arriving gives you the next free one                     |
| Gradient's text                     | Whichever of white or ink reads better against both colours (the user)                                            |
| "Leave booth"                       | "Leave room" (the user)                                                                                           |
| Name and colour                     | Only in the lobby; in an activity no ✏ or 🖌, and the room refuses changes (the user)                              |
| The colour panel                    | Small, over the corner of your own video (the user, on the recommendation)                                        |
| The cursors                         | Your partner's: an arrow in their colour, no name; yours: an arrow in your colour on the page (the user)          |
| Go again                            | Stays in the photobooth (back to Layout); coming back to the lobby is #21 (recommended)                           |
| Words                               | "The lobby" is the in-room space; the `/photobooth` page is "the Photobooth page" (the user)                      |

## Cost and abuse (the 5 questions)

- **Cost:** a colour change is one small message, capped at 4 a second; choosing an activity and Ready one each;
  against the usual budgets; no storage writes, no timers. The cursor never touches the server. Staying on an
  activity screen after your partner drops is the same open connection as waiting alone in the lobby. Nothing
  can bill.
- **Finding things:** nothing new to find; the colour and activity lists are fixed.
- **Bothering the partner:** a partner can flick through colours (4 a second at most, only in the lobby) or
  activities (the half-second gap), take back Ready, or wave their cursor around (at most 60 a second shown);
  they can't take your colour, change yours, start an activity without you, pick one that isn't available, or
  send anything but two numbers through the cursor.
- **Growth:** nothing grows on the server; a cursor is ~30 tiny messages a second between two browsers.
- **Many at once:** both choosing the same free colour at the same instant: the room keeps the first (P14). Both
  choosing different activities at once: the room keeps one, both see it, Readys cleared. Both pressing Ready at
  the same instant: both count. Two tabs: the same seat, the latest wins (as names do).

## Test plan

| Promise       | Tests                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1–P3         | realtime `lobby.test.ts` (a new room and a join start in the lobby; choosing an activity, the gap, a coming-soon or made-up one refused; both Ready → Layout; a Ready for the old choice; a silent or leaving partner; take it back; older booths); `RoomView.lobby.test.tsx` (the cards in the panel, Coming soon not clickable, the list scrolling up and down, Ready, the lines) |
| P4            | e2e (the cameras' size in the lobby equals the Layout step's, alone and together; the page not scrolling at 1280 × 800)                                                                                                                                                                                                                                                             |
| P5–P8         | `RoomView.lobby.test.tsx` (the top bar in the lobby and an activity, Copy link only in the lobby, the code copies and says Copied!, the cluster, the alone line, the wording, the dialog)                                                                                                                                                                                           |
| P9            | `RoomView.lobby.test.tsx` (your partner leaves on Pick and Style: you stay, "Sam left…"); realtime (they rejoin onto the same step)                                                                                                                                                                                                                                                 |
| P10           | realtime `colour.test.ts` (name and colour refused in an activity, a reconnect keeps them); `RoomView.colour.test.tsx` (no ✏ or 🖌 in an activity)                                                                                                                                                                                                                                   |
| P11–P12       | `RoomView.colour.test.tsx` (the brush only on your video and first, the panel, choosing, Esc/✕/outside, focus back, keyboard, Ready closes it)                                                                                                                                                                                                                                      |
| P13, P15, P17 | shared `colours.test.ts` (the 8 written out, the more readable Gradient text for every pair); `RoomView.colour.test.tsx` (tag, outline, glow); `cardImage.test.ts` (Gradient from the chosen colours)                                                                                                                                                                               |
| P14           | realtime `colour.test.ts` (your partner's refused, a clash on arriving, the same-instant race); `RoomView.colour.test.tsx` (crossed out, not clickable)                                                                                                                                                                                                                             |
| P16           | realtime `colour.test.ts` (kept on reload, a new device, a late partner); `RoomView.colour.test.tsx` (remembered in this browser)                                                                                                                                                                                                                                                   |
| P18–P20       | `cursor.test.ts` (your own arrow's colour, sending at most 30/s, only on a mouse, positions 0–1, dropping bad or flooding messages, the fade); `RoomView.cursor.test.tsx` (the arrow in your partner's colour); e2e (two browsers: a move on one shows on the other)                                                                                                                |
| P21           | realtime `colour.test.ts` (a made-up colour, the 250 ms gap, no storage writes)                                                                                                                                                                                                                                                                                                     |
| P22           | realtime `style.test.ts` (Go again still goes to Layout)                                                                                                                                                                                                                                                                                                                            |

## Changes

- 2026-12-07: drafted from the user's notes, with sketches (the first spec to have them).
- 2026-12-07: the user's answers: never the same colour; Gradient's text white or ink, whichever reads better;
  no cursor switch for now.
- 2026-12-07: the user's notes on the draft: mic and camera on your video on the alone screen too; the user's 8
  colours in their order (Violet a lighter purple, Yellow); the partner's cursor in their colour without a
  name, and your own in yours.
- 2026-12-07: the user's notes again: joining goes to a waiting room where you both ready up for the activity
  (brought into this PR from #21); your name and colour only there (no ✏ or 🖌 in an activity); the cluster
  🖌 🎙 📷.
- 2026-12-07: and again: it's called the lobby; the activity cards come into this PR too (one row, scrolling
  sideways once there are more); the code itself copies, everywhere, and Copy link is only in the lobby; your
  partner dropping out mid-activity leaves you where you are.
- 2026-12-07: the activities in a panel on the right that scrolls up and down (the user didn't like sideways),
  laid out like the Layout step; so the cameras are Layout's size (at 1280 × 800 about today's), not bigger; the
  colour panel as recommended; the cursor stays in this PR (the user).
