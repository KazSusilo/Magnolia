# 80: Doodle (draw together)

**Status:** Agreed (the owner, 2026-12-22); part 1 built in #80 and part 2 in #82 (both merged 2026-12-23), part 3
built in #83 · **PRs:** part 1 (#80: the shared page), part 2 (#82: the pixel tools and pictures), part 3 (#83:
agreeing, the end, live; [its spec](83-doodle-live.md)) ·
**Version:** 1.5.0 when part 3 ships (the owner; each part's title starts `feat:`)

## Goal

The sixth thing to do together, and the first Co-op one after the Photobooth: one shared page that both of you draw
on at the same time, with a brush, a paint bucket, a selection you can move and turn, and your own pictures pasted
in. When you're done, you both see it big and can save it. What you draw goes straight between your two browsers, so
it's private and costs us nothing.

Mockups: `exp/doodle-mockups` (8 rounds, 2026-12-21/22, final commit `38525f7`): the room against a pretend partner
at `/mockups/doodle`, and Doodle everywhere else from its panel (`?at=home`, `?at=page`, `?at=lobby`). **Parts 1–3
must look and move exactly like that mockup**; anything different is a bug unless it's written down here. The code
keeps the activity's id `draw` (the room and the lobby already use it).

## Sketches

Computer (1280 × 800 and 1200 × 800): the glass bar with a "Doodle" pill; a left column (240–420 px) with your camera
on top, your partner's under it and the toolbar under them; the page on the right, as big as it fits.

```
 [Magnolia]            (Doodle)                       Leave  Room ABC-DEF  ☾
 ┌────────────┐  ┌─────────────────────────────────────────────┐
 │    You     │  │     [Your partner wants to clear the page]  │ ← requests at the top
 │            │  │     [ Not now ] [ Agree ]                   │
 ├────────────┤  │                                             │
 │  Partner   │  │        the page (4:3, 1600 × 1200 of its    │
 │            │  │        own pixels, shown scaled)    ● Partner│ ← their pointer
 ├────────────┤  │                                             │
 │ B E S ↶ ↷  │  │                                             │
 │ G I W P Z  │  │                [Picked #2F62D6]             │ ← toasts at the bottom
 │ C A V [Fin]│  └─────────────────────────────────────────────┘   (C Clear, A Add picture, V Save)
 └────────────┘
```

Phone (390 × 844): the two cameras side by side, the toolbar in two rows, then the page, full width.

The last look: the picture big on the left; a 224 px column with "Your Doodle", Save, Keep drawing (yellow), Lobby
(lilac), a status line and "How was your date?" (on a phone: the picture, Save, then Keep drawing and Lobby side by
side).

The owner's picks from round 8 (more rounds, every size and both modes are in the private archive):

| Moment                                         | Picture                                   |
| ---------------------------------------------- | ----------------------------------------- |
| Straight in from the lobby: a blank White page | ![](80-doodle/start-desk-light.png)       |
| Drawing together                               | ![](80-doodle/draw-desk-light.png)        |
| On a phone                                     | ![](80-doodle/draw-phone-light.png)       |
| Your partner's request (pink partner)          | ![](80-doodle/ask-paper-desk-light.png)   |
| The same in dark mode, a blue partner          | ![](80-doodle/ask-blue-desk-dark.png)     |
| You pressed Finish ("Not yet", waiting)        | ![](80-doodle/finish-desk-light.png)      |
| A selection being turned (the angle chip)      | ![](80-doodle/select-turn-desk-light.png) |
| The last look                                  | ![](80-doodle/done-desk-light.png)        |
| The last look on a phone                       | ![](80-doodle/done-phone-light.png)       |
| The home page (Doodle sixth, live)             | ![](80-doodle/home-desk-light.png)        |
| Doodle's own page (the loop)                   | ![](80-doodle/page-desk-light.png)        |
| The lobby, Co-op tab                           | ![](80-doodle/lobby-desk-light.png)       |

(The mockup's tiles show each person's local time; the real tiles show it in the lobby only, #30 P30.)

## How the drawing gets between you (the design, in plain words)

- **The page lives in your two browsers, nowhere else.** Everything drawn (strokes, fills, pictures, selections,
  Clear, the paper) travels over a **direct connection** between your two browsers, made for Doodle (data only, no camera or mic),
  opened when you're both in Doodle: a WebRTC data channel, encrypted like the video. Our server (the "room") only
  passes on the setup messages, as for the call, and never sees a line of the drawing. Each browser also keeps its
  own copy of the page on the device (P10), never on our servers.
- **Why not through the room:** a stroke streams about 20 small messages a second while you draw; the room allows
  1,000 messages per person an hour (#40), so a minute of drawing would use it up, and every message would keep the
  room awake (server time is the tightest free allowance). Over the direct channel it's free and private.
- **One order for both screens.** The page is a numbered list of actions. The **host's browser** (whoever made the
  room) gives each finished action its number, its own and yours, and both screens apply them in number order. Your
  own new action shows at once, on top, and takes its place in the list when the host's number comes back (a tenth
  of a second or so; nothing visibly moves). The channel delivers in order and never drops anything, so this is all it
  takes.
- **The same pixels on both.** A fill, a magic-wand cut and a lifted selection travel as their pixels, worked out
  once by the person who did it, so both screens paint exactly the same pixels. Strokes travel as points (small) and
  are drawn on each screen: in the same browser they come out identical; between two different browsers (say Chrome
  and Safari) a line's soft edge can differ by about 1 pixel. Accepted (Decisions).
- **What the room still does:** picking Doodle and pressing Ready (as every activity), Finish, and the last look's
  Keep drawing and Lobby (they change the room's screen, so a reload lands on the right one). It holds only Doodle's
  page number and which screen you're on.

## Promises

Numbers in this spec are the ones the tests use, literally. "Your partner" below means "{Name}" when they've given a
name ("Your partner" at the start of a sentence, "your partner" inside one; "Partner" on a tag).

**The shared page (P1–P14: part 1)**

- **P1. Straight in.** When you both press Ready on Doodle in the lobby, you both go straight to a blank White page
  (no start card). Each time you come in from the lobby it's a new page (the room gives it a new page number;
  anything arriving for another page number is ignored). Part 1 and part 2 are behind the preview switch
  (`PREVIEW_ACTIVITIES=draw`); part 3 makes it live.
  - Attack: picking Doodle while it isn't available is refused (as today).
- **P2. The layout, as the mockup's `geometry`.** On a computer (1,024 px wide and up): the glass bar; the page on the
  right, 4:3, as big as it can be; a left column 240–420 px wide with a 16 px gap; the two cameras stacked (you on
  top), each camera's height = min(column × 4/3, (height − bar − 32) / 2) and at least 80 px; the toolbar under them.
  On a phone: the page full width, the two cameras side by side each at least 110 px tall (if there isn't room, the
  page shrinks), the toolbar in two rows. The real call tiles (time only in the lobby, name tag with a colour dot, mic
  and camera buttons), outlined and glowing in each person's colour. **No scrolling** at 1280 × 800, 1200 × 800 and
  390 × 844. Doodle never asks for the camera or mic itself: the room's camera rules (camera first, mic muted).
- **P3. The page.** Its own pixels are always 1600 × 1200, shown scaled to fit. Stroke points are in page units (0
  to 1 across and down), rounded to 1/32 of a page pixel before they're drawn or sent, and your own stroke is drawn
  from the same rounded points your partner gets. Brush width is in page pixels.
- **P4. Brush and colours.** The brush starts in your room colour (your partner's in theirs), with a small badge in
  the current colour. B picks it; tapped again it opens its pop-over: 8 boxes (Ink #2a2340, White #ffffff, Red
  #ef4444, Orange #f97316, Yellow #ffd43b, Green #16a34a, Blue #2f62d6, Pink #e8579c); a rainbow box that opens the
  colour wheel and brightness bar; a hex field; Recent: **9 slots**, shown from the start, in one row as wide as the 9
  boxes above, each slot a box's size; an empty slot is a faint dashed outline (the text colour at 25 %, so it follows
  light and dark); the colours you've drawn with that aren't presets fill them from the left, newest first, no
  repeats (using one again moves it to the front), and after 9 the oldest drops off; Thin 6, Medium 18 and Thick 48
  page px, and a 1 to 80 slider. [ and ] step through the three sizes of whichever tool is picked (the brush's or the
  eraser's, P5). Colours are only in the brush's pop-over. The brush's label always shows the brush's own size.
  - Boundary: the slider at 1 and at 80; 9 empty slots before any line; the 9th fills the last slot; a 10th recent
    colour pushes out the oldest; a preset never goes in Recent.
  - Negative: a hex code that isn't `#` and 6 hex digits changes nothing.
- **P5. Eraser** (E). Rubs out on the drawing's own layer, so the paper shows through; pasted pictures can be rubbed
  out too. It has **its own size**, apart from the brush's: the first tap picks it; tapped again while it's picked it
  opens a small pop-over with the same 3 sizes (Thin 6, Medium 18, Thick 48) and the 1 to 80 slider, and no colours.
  It starts on the middle one, Medium 18. The brush and the eraser each keep their own size, back when you switch to
  it again. Picking the other tool closes this one's pop-over; a click outside or Esc closes it, as the brush's. A
  small badge on the eraser's icon shows its size (the owner's pick, "Steps"): a white disc the brush's colour badge's
  size, in the same corner with the same thin edge, holding a dark dot (no colour) in 3 clear steps, small 6 px,
  medium 8.5 px and large 11 px (5, 7 and 9 px on a phone); a size of 10 or below is small, 11 to 30 medium, above 30
  large. Its label is "Eraser (size N)", always the eraser's own size (and the brush's label always the brush's).
  - Boundary: the eraser at 1 and at 80 leaves the brush's size as it was, and the other way round; [ and ] with the
    eraser picked change only the eraser's size; the badge at 10 and 11, and at 30 and 31.
- **P6. Drawing together, live.** Your stroke streams while you draw (points in batches, at most 20 a second), so
  your partner sees it grow, not only when you lift the pen; it joins the numbered list when you lift it. A stroke
  that a second finger interrupts (a pinch) is dropped on both screens (the mockup).
  - **Your partner's pointer:** a dot in their brush's colour, ringed in their room colour, with a tag in their
    colour's ink showing a brush icon and "Partner" (or their name, from the room, never from the channel). Only
    while their pointer is over the page; dimmed after **3 s** without moving; hidden when they leave; the same size
    at any zoom.
- **P7. One order, the same page.** Every finished action (stroke, fill, cut, picture, clear, paper) gets one number
  from the host's browser; both screens apply them in that order. Your own action shows at once, on top, until its
  number comes back. Fills, cuts and lifted pictures are pixel-for-pixel the same on both screens; strokes are the
  same in the same browser, within about 1 px on their soft edge between different browsers.
  - Test: the same actions from two screens give two saved pictures that are identical (same browser), and identical
    everywhere except on stroke edges (Chrome and Firefox).
  - Attack: a number sent by the guest's browser is ignored (only the host numbers); a message for another page
    number, an unknown kind, a point outside 0–1, a size outside 1–80, a colour that isn't `#RRGGBB`: ignored and
    counted toward P12's cut-off.
- **P8. Undo and Redo, your own only.** Undo takes back your last action (a stroke, a fill, a cut, a picture, or a
  multi-step one such as a selection's lift and place, as one), on both screens. Your partner's actions are never in
  your list. Redo puts it back **on top** (the mockup). A new action empties Redo. Up to your **last 100 actions**
  (Decisions). Undo is disabled with nothing to undo, Redo with nothing to redo. Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and
  Ctrl/Cmd+Y.
  - Undoing a line your partner filled around leaves their fill as it was (a line-shaped gap where your line was):
    fills are pixels (Decisions).
  - Attack: an undo for an action that isn't the sender's own, or past their last 100: ignored.
  - Boundary: the 100th action back can be undone; the 101st can't.
- **P9. Zoom and pan, your screen only.** Zoom's pop-over: − [%] + Fit; 100 % to 400 %, ×1.25 and ×0.8 around the
  middle; − disabled at 100 %, + at 400 %. While zoomed in, the chip "{N}%, on your screen only" with Fit. Ctrl/Cmd +
  = / + / − zoom, Ctrl/Cmd+0 fits; Space-drag or two fingers pan; pinch zooms. Your partner's page never moves.
- **P10. Reload, reconnect, coming back.**
  - **Who holds the page:** both browsers hold the same numbered list. Coming back (a reload, a dropped connection,
    a new tab), your browser asks your partner's for what it missed: the missing actions if your partner still has
    them (each browser keeps the last 200 actions, at most 16 MB of them, oldest dropped first), otherwise one picture of the whole page (a PNG of the drawing, at most 8
    MB: the page's raw pixels are 7.68 MB, so it always fits) and the paper.
  - After a whole-page catch-up, **both** undo lists start again from that point (Decisions).
  - Your own actions that hadn't been numbered yet are sent again once you've caught up, and numbered then (the
    host ignores a copy it already has: it remembers the last **500** guest actions it numbered, in its device copy
    too, so a reload doesn't number one twice).
  - An action counts as yours only by your browser's own records (never by what the message says): one that claims
    to be yours but isn't is checked like your partner's, so a forged Clear or paper change is refused.
  - **Waiting for a catch-up that never comes:** if nothing of it arrives for **15 seconds**, "Couldn't connect to
    your partner to draw together" with **Try again** (a fresh connection). A browser that can't send a page (its
    4 an hour used up) changes nothing on its own page either.
  - **The host's browser numbers only once it's caught up:** a host that reloads waits to hear from the guest (or
    that the guest has nothing) before it numbers anything, so two different pages can't both be "page 1".
  - **A copy on each device** (the owner, D6): each browser keeps its own copy of the page in the browser's own
    storage (IndexedDB; never on our servers): the drawing as one PNG (pictures included), its number, the paper and
    the page number, your actions still waiting for a number (left out if the copy would go over 8 MB) and, on the
    host, the guest actions it numbered last (above), at most **8 MB** (the catch-up's size), written after each finished action, **at most once a
    second** (after the last change). It's keyed to the room's code and your seat, so another room or the other seat
    never sees it.
    - **Restored** only into the same room, the same seat and the same page number (a reload, or both of you coming
      back while the room is open), as a whole-page catch-up: then the two browsers compare numbers as above, and
      **the higher number wins** (the host is the only one who numbers, so a higher number always has everything a
      lower one has: the host's order wins). Equal numbers: nothing to send. A host that restored a copy still waits
      to hear from the guest before numbering (its last second may not have been saved).
    - **Cleared** (1) when you leave Doodle normally (Lobby on the last look, part 3; or Leave), (2) when the room
      ends (your browser is told), and (3) on any visit to Magnolia: every copy older than **8 hours** (a room's
      longest life) or whose room this browser no longer has a seat key for (it forgets that 30 minutes after you
      were last in the room, #12) is deleted.
    - Both browsers closed and not back while the room is open (or the copy cleared): the page is gone; Save keeps
      a picture.
    - No server cost: nothing new is sent or stored on our side.
  - **Drawing while your partner is away** (or the connection is down): you can keep drawing; it's sent when you're
    connected again, on top of anything they drew meanwhile, up to **300** waiting actions (then the tools wait:
    "Waiting for your partner to come back"). Clear, Paper and Finish need your partner (P21). Decisions.
- **P11. The direct connection for drawing (no camera needed).** When you're both in Doodle (you both pressed Ready
  on it), your two browsers connect directly for the drawing, **with or without cameras**, with no extra warning (the
  owner: "No need to warn it's fine"). It's its own data-only connection (no camera or mic), set up through the room
  like the call (the room passes these setup messages only while its step is Doodle), and closed when you leave
  Doodle.
  - Nothing connects before you're both in Doodle: in the lobby or any other step, no Doodle connection and no
    Doodle setup messages (tested by counting them).
  - **A different person in your partner's seat** (a new device, or a stranger with the code) ends it, as the call
    (#47): the page stays on your screen, the line "Someone new took your partner's seat" with a **Draw with them**
    button shows, and nothing is sent to them until you press it (also when your partner had left and someone else
    then sits down: nothing goes out before the room says it's someone new).
  - Your partner's browser can see your network address (roughly your city), as on a call; the privacy notice says
    so (SECURITY.md).
  - Until it's connected you can draw on your own page (P10's waiting actions); when it connects, the pages join
    (the host's first, the guest's on top). If it can't connect (a network that blocks direct connections; there's no
    relay yet): "Couldn't connect to your partner to draw together" with **Try again**.
- **P12. Limits on the channel, both ways.** Each browser keeps to these when it sends, and counts what arrives:
  - Live (strokes and the pointer): at most 20 messages and 120 points a second; a stroke at most 5,000 points (a
    longer one is finished and a new one carries on from its last point).
  - At most 20 finished actions a second, and **20,000 points in finished strokes every 10 seconds** (a fast honest
    drawer makes about 7,400).
  - **The catch-up's burst is free:** the actions missed (up to 200) plus up to 300 waiting, once, when you join;
    it ends at your partner's first live stroke or pointer. Your live strokes and pointer start only once you've
    caught up.
  - The heavy things (fills, cuts, pictures, lifts, P15–P19): at most **4 MB at once, then 1 MB a minute** per person
    (part 2).
  - A whole-page catch-up: at most 1 each time the channel opens, and 4 an hour, from each person.
  - Requests (P21): at most 1 a second per person.
  - **A partner's browser that sends more than twice any of these** is cut off: your browser stops listening to its
    drawing for the rest of that connection (the call carries on; what's on your page stays), with the toast
    "Drawing paused: too much came from your partner's browser" (Decisions).
  - Nothing drawn is ever sent to the room: the room has no message for it (a drawing message to it is refused as
    unknown, and anything over 16 KB as today).
  - Boundary: exactly at each limit is fine; one over is held back (yours) or counted (theirs); after the window it's
    fine again.
- **P13. Save as picture.** A PNG of the page as you see it, 1600 × 1200, the paper included, named
  `magnolia-doodle-YYYY-MM-DD.png`, saved on your device only; the toast "Saved as a picture (1600×1200)". Both of
  you saving at the same moment get the same picture (P7).
- **P14. Keys, labels and phones.**
  - Keys as the table in "Matching the mockup", all ignored while typing in a box (the hex field) and with Alt.
  - Every toolbar button is an icon with a label and a title naming its key; tools are one tap; Brush (again), Paper
    and Zoom open pop-overs that close on a click outside or Esc (a click on the page keeps them open and draws).
  - The page is labelled "The page you both draw on"; toasts and requests are read out (a polite live region); every
    button is reachable by Tab with a visible focus ring. Drawing itself needs a pointer (Not in scope).
  - Touch: one finger draws, two pinch and pan (the page doesn't scroll or zoom the website); the touch-screen bar for
    a selection (P18).

**The pixel tools and pictures (P15–P20: part 2)**

- **P15. Paint bucket (G).** A flood fill from the pixel you tap, over everyone's lines (the paper doesn't count).
  Tolerance fixed at **48** (the sum of the four channels' differences); no control for it. Then up to **3 rings**
  of the lines' soft edge (the mockup's `growEdge`: in premultiplied colour, a neighbour joins if it lies between the
  area's colour and a neighbour's colour (or empty), t ≥ 0.01 against empty, t ≥ 0.04 against another colour, at most
  20 off the line, t ≤ 1.05). On an empty pixel the fill goes **under** the lines (so they stay crisp); on a drawn one,
  over. Inside a selection it fills only inside its box or mask. A tap on a line's own colour with no area: "Nothing
  to fill there".
  - Sent as the filled pixels: alternating off/on counts over the 1600 × 1200 grid, or a 1-bit mask of the page when
    that's smaller, compressed; **at most 240 KB** (a 1-bit mask of the whole page is 240,000 bytes, so any fill fits).
    The mockup's house was 187 runs, about 0.3 KB, about 10 ms.
  - The mockup's measurements are tests: the bucket leaves no halo (about 1,550 → 0 pixels) and keeps the lines' soft
    edges (about 1,590 soft pixels left).
- **P16. Colour picker (I).** Takes the colour you see at the pixel, the paper included; sets the brush to it and adds
  it to Recent; "Picked #RRGGBB". When it's picked up: "Click the page to take a colour".
- **P17. Magic wand (W).** The bucket's flood and soft edge; selects exactly those pixels: Delete leaves no ring on
  White, on Night, or where a line crosses another (the mockup's 473 → 0 and 889 → 0). Then it's a selection (P18).
- **P18. Select (S).** Drag a box (at least 1 % of the page each way); it takes **everything** inside, your partner's
  lines too. Its first drag lifts it into a picture (a cut and a picture: one undo). Then: move it; resize from a
  corner (round its middle, its shape kept, at least 3 % wide); turn it with the round handle, the angle chip showing
  ("9°") and clicking to square within 0.07 rad (about 4°) of 0°, 90°, 180° and 270°; Delete or Backspace; fill
  inside it with the bucket; Enter or a click outside places it; Esc cancels. (The owner, after trying part 2: a
  selection stays until Esc, Ctrl/Cmd+D, a click outside it with Select, a click off the page with Select or the
  wand, or a new one; while it's there the brush,
  eraser, bucket and wand work only inside it, and a drag inside moves it: no Move tool. Exact in
  [82-doodle-pixels.md](82-doodle-pixels.md), "Your selection".) On a touch screen a small icon-only bar:
  "Place it", "Delete what's selected" (for a picture: "Take the picture away"), "Leave it where it was". An empty
  box is a selection too, to paint inside (the owner, 2026-12-23; was "Nothing to select there").
  - Sent as its pixels (a PNG, at most 2 MB). A bigger one (a box full of photos) is sent as the box or mask instead,
    and each screen cuts it from its own page at that point in the order (identical except P7's stroke edges).
- **P19. Pictures in: Add picture, paste, drop.** Add picture (a file chooser for images), Ctrl/Cmd+V of an image, or a
  file dropped on the page ("Drop to add the picture" while you drag over it). It lands in the middle at 44 % of the
  page's width, its height at most 66 %, its shape kept, then it's placed like a selection (P18).
  - **Before anything is sent:** the file must be an image the browser can open by its first bytes (PNG, JPEG, GIF or
    WebP; never SVG), at most **20 MB**, at most **40 megapixels** by its header (read before it's opened); it's
    turned upright, then **redrawn** into a new picture at most 1600 × 1200 (fitted inside, never enlarged) and saved
    again: JPEG at quality 0.9 (lower, then smaller, until it's at most **2 MB**) when it has no see-through parts,
    PNG otherwise. Redrawing drops everything but the pixels (where and when it was taken, the camera, any hidden
    data). GIFs: the first frame. Anything else: "That picture can't be added" (Decisions).
  - **On arrival:** at most 2 MB, a real PNG or JPEG by its first bytes, its header's size at most 1600 × 1200
    (checked before it's opened), opened one at a time, drawn only on the page (never put in the page as a link or
    HTML).
  - Your own screen shows the same re-saved picture your partner gets (so both are identical).
- **P20. Pictures stay between you.** A pasted picture goes only to your partner's browser, over the encrypted
  channel; never to our server, never to the stats. It's in each device's own copy of the page (P10) until that's cleared
  (Lobby, Leave, the room ending, or 8 hours / no seat key). Save puts it in your own file only.

**Agreeing, the end, and live (P21–P28: part 3)**

- **P21. Agree requests.** Clear, Paper, Finish, and the last look's Keep drawing and Lobby need both of you.
  - **Yours:** the pop-up "Waiting for your partner to agree to {what}" and a Cancel link. A pressed Finish (and Keep
    drawing) turns lilac and reads "Not yet"; pressing it again (or Cancel) takes it back.
  - **Your partner's** (round 8): two lines: "Your partner wants to {what}", then [Not now] [Agree], Agree on the
    right; tinted in the asker's room colour (the card mixed 18 % with their colour, a 2 px ring in their colour, words
    in the page's text colour). AA contrast in every room colour, light and dark (the table under "Matching the
    mockup").
  - {what}: "finish", "clear the page", "change the paper to {paper}" ({paper}: White, "White, grid", "White, lined",
    Night, "Night, grid", "Night, lined"), "keep drawing", "go back to the lobby".
  - **Both ask for the same thing** (both Clear, both Finish, the same paper): it's agreed. Not now drops the request
    on both screens (the asker's "Waiting…" goes; no message).
  - **A newer paper request replaces the waiting one** (yours or theirs): the pop-up just comes again with the new
    words, no note. One paper request at a time. Picking the paper you already have takes your request back.
  - **Where they travel** (Decisions): Clear and Paper over the direct channel, refereed by the host's browser and
    put in the numbered list where they were agreed, so both screens clear or change paper at exactly the same point;
    Finish, Keep drawing and Lobby through the room.
  - **Each browser checks it agreed:** a Clear or paper change counts only if that browser saw the request and an
    Agree (its own, or its partner's to its own request). An Agree for a request that has been replaced or taken back
    counts for nothing.
  - **Your partner leaves or the channel drops** while a request waits: Clear and Paper requests are dropped on both
    screens; Finish stays as the room's (as the other games' Ready).
  - Attack: more than 1 request a second is ignored; a Clear or paper change nobody agreed to is ignored.
- **P22. Clear the page.** Once agreed: the page is empty on both screens, "Cleared for both of you"; what you were
  placing (a selection or a picture) is dropped; both undo lists start again. A stroke you were drawing at that moment
  carries on onto the empty page.
- **P23. Paper.** White (#ffffff) or Night (#211c38), × Blank, Grid or Lined. In the pop-over you pick a draft and
  press "Change the paper"; it then reads "Asked" while it waits. Once agreed: "Changed the paper to {paper} for both
  of you", on both, at the same point in the list. Ink flips to White on Night (and White back to Ink on White). The
  eraser shows the new paper everywhere (nothing drawn is lost).
- **P24. Finish and the last look.** Finish (yellow) asks; when you've both finished, the last look, top-aligned with
  the cameras: on a computer the picture big on the left and a 224 px column with "Your Doodle", Save, Keep drawing
  (yellow), Lobby (lilac), the status line and "How was your date?" (`DateFeedback`); on a phone the picture, Save,
  Keep drawing and Lobby side by side, the status, the feedback, no title.
  - Keep drawing and Lobby need both: pressed, "Not yet" (lilac) and "Waiting for your partner…"; your partner's pick
    shows "Your partner wants to keep drawing" or "Your partner wants to go back to the lobby" with Not now and
    Agree; different picks: "You both need to pick the same one".
  - Keep drawing: back to the same page, the drawing and both undo lists kept. Lobby: the page is gone from both.
  - Alone (your partner left, or dropped at least 30 s ago): Lobby works on your own (as the other games).
  - The picture is the page as it is; anything still arriving when you both finished shows on it, so both last looks
    end the same. Nothing can be drawn on the last look.
- **P25. The home card.** Sixth, blue, the Brush, live: "Doodle", "Draw on the same canvas to your heart's content".
  Six cards, 3 and 3.
- **P26. Doodle's own page** (`/doodle`, Decisions): "Doodle"; "Pick a colour, create the scene, one canvas
  supporting your wildest dream"; Create ("Get a code and share with your partner") and Join ("Enter your code and be
  with your person"); the Rejoin card like the other pages; the mockup's picture on a loop (P27). A room made there
  starts on Doodle.
- **P27. The page's loop** (the mockup's `Picture.tsx`, carried over). An SVG of a 400 × 300 page on a **40 ms** tick,
  silent; **20,960 ms** a loop, the drawing done at **16,287 ms**, then **2.5 s** on the finished piece, then Clear
  page's ripple (two fainter rings, **900 ms**) from your eraser in the middle, the pointer leaves, a short blank, and
  it starts again; the last frame equals the first, pixel for pixel. Hands: minimum-jerk lines with a small wobble and
  lifts; pointer moves eased with about a 4 % overshoot and a slight curve, each min(620, 170 + 1.5 × distance) ms;
  moves, lines and the turn × 1.05 (round 8), pauses unchanged; no CSS transition. The script: you draw the house, fill
  it yellow (not the door or window), then the hills; your partner, at the same time, the sun (circle, quick spiral,
  8 rays), a tilted frame (78 × 58 at 9°), then two flowers; then you paste a made-up landscape, drag it onto the
  frame, turn it to 9° (the chip shows), pull a corner to fit (68 × 48) and place it. Pointers in each person's
  colour; your partner's tag "Partner". It stops off screen or in a hidden tab and carries on where it was; with less
  motion, one still frame of the finished drawing with no pointers.
- **P28. The lobby and stats.**
  - In the All and Co-op tabs: "Doodle", "Draw, colour, and create together on one shared canvas", "The two of you",
    "As long as you like". Random in Co-op or All can land on it. The website's and the room's lists agree (#67 P5).
  - Stats: the activity's started / finished / left events (`activity` `draw`; `step` `draw` or `done`), the page
    `doodle`, `keepsake_saved` with `format` `picture` for Save, and one **`doodle_done`** per last look, from the
    host (Decisions): `minutes` (whole, 0–480), `actions` ("host-guest" counts of finished actions, each 0–9999),
    `pictures` ("host-guest", pasted pictures), `paper` (one of the six), `clears` (0–100). No colours, no points, no
    pictures, no names or codes. Only allow-listed values are sent (#52).

## The three PRs

1. **#80, the shared page** (this PR, once the spec is approved): the room's Doodle step behind the preview switch
   (P1); the layout and the real tiles (P2); the page, the brush and its pop-over, the eraser (P3–P5); the direct
   channel with its message format, the numbered list, streaming strokes and the pointer (P6–P7); undo and redo (P8);
   zoom, pan and pinch (P9); reload, catch-up and the device copy (P10); Doodle's own direct connection, no camera needed (P11); every limit and the cut-off for
   the live traffic (P12); Save (P13); the keys and labels (P14). The list's kinds include `clear` and `paper` from
   the start, so the order rules are tested once, though their buttons come in part 3.
2. **The pixel tools and pictures**: the bucket, the colour picker, the magic wand, select with its handles, pictures
   in by button, paste and drop, the re-saving and checks, and the heavy allowance (P15–P20). One security review over
   everything that sends pixels.
3. **Agreeing, the end, live**: the request pop-up and its rules; Clear and Paper; Finish, the last look and How was
   your date (P21–P24); the home card, Doodle's page and its loop, the lobby, the stats, switching it on (P25–P28);
   then the release.

**Why this cut (one change to the suggested one):** Paper moves from part 2 to part 3, beside Clear: both are
requests and need the shared pop-up, so the request rules are built and reviewed once. Zoom and pinch go in part 1:
on a phone you can't draw small things without them, and they're your screen only. Part 2 is then exactly "everything
that sends pixels" (and the one place a stranger's file can come in), which makes its threat review sharp. As with
Stacked, all three are built at once, each on top of the one before, and reviewed and merged in order.

## Matching the mockup (the owner: "I don't wanna see deviations from it")

Branch `exp/doodle-mockups` (commit `38525f7`; Recent's 9 slots and the eraser's own size from `7a7ea94`), page `/mockups/doodle` and its surfaces (`?at=home`, `?at=page`,
`?at=lobby`), code in `apps/web/src/features/mockup-doodle/`.

- **Carried over, not redrawn:** `paint.ts` (drawing strokes and the paper, the flood fill and `growEdge`, runs and
  patches, boxes, the presets, sizes, tones, patterns and their names, the colour maths); `Toolbar.tsx` (the rows, the
  pop-overs, Finish); `Cards.tsx` (the last look); `parts.tsx` (the wheel, the brightness bar, the request pop-up
  `Chip`); `Surfaces.tsx`'s home card, page and lobby card; `Picture.tsx` (the loop); and from `Doodle.tsx` the
  `geometry`, the pointer and pinch handling, the placing handles, the angle chip and its snap, the keys, the toasts,
  the partner's pen, and their CSS (`dd-*`). Only the pretend partner (`partnerScript`, `seed`, its timers), the
  panel (`Panel.tsx`, `options.ts`), Jump to and the unused "only yours" select are left behind. The numbers become
  named constants with the mockup's values.
- **The toolbar** (a computer's three rows; a phone's two, same order): Brush, Eraser, Select, Undo, Redo / Paint
  bucket, Colour picker, Magic wand, Paper, Zoom / Clear the page, Add picture, Save as picture, Finish (yellow).
  Titles: "Brush (B): tap again for colours and sizes", "Eraser (E): tap again for its size", "Paint bucket (G)", "Colour picker (I)",
  "Magic wand (W)", "Select (S)", "Undo (Ctrl+Z)", "Redo (Ctrl+Shift+Z or Ctrl+Y)", "Paper", "Zoom (Ctrl+wheel or
  pinch)", "Clear the page", "Add picture", "Save as picture"; the brush's label "Brush (#RRGGBB, size N)"; the eraser's "Eraser (size N)"; zoom's
  "Zoom out", "Zoom in", "Fit the page (Ctrl+0)"; sizes "Thin (6)", "Medium (18)", "Thick (48)"; "Brush sizes" and "Brush size" ("Eraser sizes" and "Eraser size" in the eraser's pop-over);
  "Recent", "Recent colours", "Recent colour #…"; "Pick from the wheel below"; the paper's "Paper colour", "Paper pattern", "Change the paper" /
  "Asked".
- **Keys:** B Brush · E Eraser · G Bucket · S Select · I Colour picker · W Magic wand · [ and ] the size presets of the tool that's picked ·
  Ctrl/Cmd+Z Undo · Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y Redo · Ctrl/Cmd + = / + / − zoom (×1.25 / ×0.8, round the middle) ·
  Ctrl/Cmd+0 Fit · Space-drag or pinch to pan · Enter places a selection or picture · Delete or Backspace deletes it ·
  Esc cancels it or closes a pop-over · Ctrl/Cmd+V pastes a picture.
- **Words, exactly:** "Doodle" (the bar's pill); "Partner" on tags; "Nothing to fill there"; "Picked #RRGGBB"; "Click
  the page to take a colour"; "Nothing to select there"; "Drop to add the picture"; "{N}%, on your screen only" and
  "Fit"; "Saved as a picture (1600×1200)"; "Cleared for both of you"; "Changed the paper to {paper} for both of you";
  "Waiting for your partner to agree to {what}" and "Cancel"; "Your partner wants to {what}", "Not now", "Agree";
  "Finish", "Not yet"; "Your Doodle", "Save", "Keep drawing", "Lobby", "Waiting for your partner…", "Your partner
  wants to keep drawing", "Your partner wants to go back to the lobby", "You both need to pick the same one"; the last
  look's picture "What you drew together"; the touch bar's "Place it", "Delete what's selected", "Take the picture
  away", "Leave it where it was"; the turn handle's "Turn the selection" / "Turn the picture"; the copy of P25–P28.
- **Timings and sizes:** toasts 3 s; the partner's pointer dims after 3 s; a new stroke point only after it moves
  0.0012 of the page ÷ zoom; a selection box at least 0.01 each way; the angle snap 0.07 rad; a picture lands at 44 %
  wide, at most 66 % tall; at least 3 % wide when resized; the last look's column 224 px; the loop's numbers (P27).
- **The request pop-up's contrast** (measured on the final mockup; all pass AA, 4.5):

  | Partner colour | Light | Dark  |
  | -------------- | ----- | ----- |
  | Blue           | 11.55 | 12.22 |
  | Pink           | 12.10 | 11.31 |
  | Red            | 11.70 | 11.76 |
  | Green          | 12.11 | 11.37 |
  | Violet         | 12.65 | 10.48 |
  | Baby Blue      | 13.28 | 9.72  |
  | Lime           | 13.77 | 9.35  |
  | Orange         | 12.38 | 11.00 |

- **Where the real system forces a difference** (matched everywhere else): the real call tiles (local time in the
  lobby only, #30 P30; the partner's tile without buttons; the signal bars); real names and colours instead of "Sam",
  blue and pink; the real Leave and room chip; the mockup's "Back to the lobby (in the real one)" toast is the real
  lobby; the lines the mockup never needed (Decisions, "New lines").
- **Checked by independent reviewers** (fresh subagents, not the builder), before each part asks to merge:
  side-by-side screenshots of the mockup and the real thing at the same moments (a blank page; drawing with the
  partner's pointer; the brush pop-over with the wheel; the paper and zoom pop-overs; a fill; a wand selection; a
  selection being turned; a picture being placed; each request, yours and theirs, in two partner colours; Finish
  pressed; the last look, both picks and the clash; the home card, the page and the lobby), light and dark, at
  1280 × 800, 1200 × 800 and 390 × 844, and a line-by-line comparison of the carried-over code; every difference fixed
  or written down here.

## Not in scope

- Three or more people; layers; text, shapes, lines or stickers; stylus pressure; drawing with the keyboard.
- Keeping drawings anywhere but your own Save and each device's short-lived copy (no gallery, no server copy, no
  replay).
- The relay (TURN) itself: still the #38 design, not built. Doodle's numbers for it are below.
- A tolerance control, a "only your own lines" select (both dropped by the owner, rounds 5 and 7).
- The cross-game list (#after-games roadmap).

## Decisions

**Already decided (the owner, mockup rounds 1–8)**

| Question                     | Answer (and who decided)                                                                                                                                          |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The page                     | One shared page, 4:3 locked; its own pixels 1600 × 1200, shown scaled; Save always 1600 × 1200 (rounds 1–3)                                                       |
| Layout                       | Cameras stacked on the left, the toolbar under them, the page on the right; on a phone cameras side by side, two toolbar rows (rounds 2–3)                        |
| Toolbar                      | Icons with titles and pop-overs, the three rows; yellow Finish (rounds 3, 5)                                                                                      |
| Colours                      | Only in the brush's pop-over: 8 boxes (Ink and White in them), the wheel from the rainbow box, hex, Recent; the brush starts in your room colour (rounds 2, 5, 6) |
| Sizes                        | Thin 6, Medium 18, Thick 48, a 1–80 slider (rounds 2–3)                                                                                                           |
| Recent                       | 9 slots from the start, one row the boxes' width, empty ones faint dashed outlines, newest first (not hidden until used, 6) (after trying part 1, 2026-12-22)     |
| The eraser's size            | Its own, apart from the brush's, starting Medium; tap it again for its sizes; a small colourless badge shows it (after trying part 1, 2026-12-22)                 |
| Bucket and wand              | Flood fill with the soft edge taken, no tolerance control; fills sent as the filled pixels (rounds 3–5)                                                           |
| Select                       | Lifts everything in the box, your partner's lines too; move, resize, turn with the angle showing (rounds 3, 7)                                                    |
| Placing                      | No help bar on a computer (Enter, Delete, Esc, a click outside); a small icon-only bar on touch screens (round 4)                                                 |
| Undo                         | Your own actions only; Redo too (rounds 1–2)                                                                                                                      |
| Zoom                         | Your screen only, − % + Fit (rounds 2, 5)                                                                                                                         |
| Paper                        | White or Night × Blank, Grid or Lined; ink flips; one request for both (rounds 3, 5)                                                                              |
| Everything shared needs both | Clear, Paper, Finish, Keep drawing and Lobby (rounds 2, 4)                                                                                                        |
| Requests                     | "Your partner wants to …", Not now then Agree on the right; two lines tinted in the asker's colour; a newer one replaces it with no note (rounds 5, 8)            |
| Pressed buttons              | Finish and Keep drawing turn lilac, "Not yet" (round 7)                                                                                                           |
| No start card                | Straight to a blank White page (round 4)                                                                                                                          |
| The last look                | Top-aligned; picture left; "Your Doodle", Save, Keep drawing, Lobby, How was your date? (rounds 2, 4, 5)                                                          |
| The words                    | Home "Draw on the same canvas to your heart's content"; page tagline; lobby line; no name by default, "Partner" on tags (round 8)                                 |
| The loop                     | Drawn by hand, the ripple ending, hands × 1.05 (rounds 6–8)                                                                                                       |
| Pointer                      | Your partner's while over the page, dimmed after 3 s (round 2)                                                                                                    |

**Asked in this spec, answered by the owner (2026-12-22)**

| #   | Question                                  | Answer (and who decided)                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Where do the requests travel?             | Clear and Paper over the direct channel (ordered with the strokes); Finish, Keep drawing and Lobby through the room (the owner accepted the recommendation). Cost barely decides it (about 1.3 requests and ~12 GB-s a session through the room); order does.                                                                                                                                                                                                                               |
| D2  | With a camera off?                        | **No camera needed** (the owner; changed from the recommendation): being in Doodle together opens its own data-only direct connection, with no extra warning; a new person in the seat still ends it until you press Draw with them (P11).                                                                                                                                                                                                                                                  |
| D3  | Drawing while your partner is away?       | Yes, sent when you're connected again, up to 300 waiting actions; Clear, Paper and Finish wait for them (the owner).                                                                                                                                                                                                                                                                                                                                                                        |
| D4  | How far back can Undo go?                 | **Your last 100 actions** (the owner; the recommendation was 50). Older ones are flattened into the page on both screens. Redo puts it back on top.                                                                                                                                                                                                                                                                                                                                         |
| D5  | After a whole-page catch-up?              | Both undo lists start again from there (accepted).                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D6  | When both of you close the page?          | **A copy on each device** (the owner, changed twice the same day: first "nothing saved anywhere", then a device copy): IndexedDB, nothing on our servers; saved at most once a second, at most 8 MB; keyed to the room and seat; restored only there, then the higher number wins; cleared on leaving Doodle, the room ending, and on any visit for copies over 8 h old or without a seat key (P10). In part 1, with the catch-up it reuses.                                                |
| D7  | Undoing a line your partner filled around | Their fill stays as it was (accepted).                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| D8  | The 1-px stroke edge between browsers     | Accepted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D9  | Pasted pictures                           | As P19 (accepted).                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D10 | A lifted selection over 2 MB              | Sent as the box (accepted).                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D11 | New lines the mockup never needed         | Accepted, with D2's change: "Someone new took your partner's seat" and Draw with them; "Couldn't connect to your partner to draw together" and Try again; "Waiting for your partner to come back"; "One moment, your last pictures are still on their way"; "That picture can't be added"; "Drawing paused: too much came from your partner's browser"; Clear and Paper disabled while your partner isn't connected, titled "Your partner needs to be here". The two camera lines are gone. |
| D12 | The last look's status line               | In your partner's colour's ink, like the request pop-up (accepted).                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D13 | Doodle's page address                     | `/doodle`; the code's id stays `draw` (the owner).                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D14 | `doodle_done`'s values                    | As P28 (accepted).                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D15 | The split                                 | As "The three PRs" (accepted); the device copy goes in part 1.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -   | Version                                   | 1.5.0 when part 3 ships (the owner).                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## Cost and abuse (the 5 questions)

- **Cost: the room (Cloudflare Workers and Durable Objects, free plan).**
  - Setting up Doodle's connection: about 20–60 small setup messages each time you come in (as a call's), 1–3
    requests; then nothing.
  - The device copy costs nothing on our side.
  - Drawing sends **nothing** to the room: an hour of drawing is 0 messages, so the room sleeps (keep-alive pings
    are free auto-replies). A session's room messages: Ready ×2 in, Finish ×2, the last look's picks ×2, with Keep
    drawing a few more: about 6–10 messages, **under 1 request** of the 100,000 a day (20 messages count as 1), and 3–5
    wake-ups of up to 10 s each, about **5 GB-s** of the 13,000 a day. No storage writes and no alarms (the room's
    Doodle state is two numbers in the connection record, under its 2,048-byte limit). Doodle is the cheapest
    activity on our server; the lobby before it costs more.
  - The website's code grows (Doodle's code is loaded only on its step and its page).
- **Cost: the relay (TURN), the only thing that can bill.** **Today there is no relay** (#38: designed, not built,
  Cloudflare needs a card): the channel only works where the browsers reach each other directly, which costs us
  nothing, so **Doodle can't bill at all today**. For when the relay is built, Doodle's traffic at its limits:

  | What (per person)                  | Size                                                            | Limit                            | Worst an hour |
  | ---------------------------------- | --------------------------------------------------------------- | -------------------------------- | ------------- |
  | Strokes and the pointer            | ~4 bytes a point, ~100 bytes a message on the wire              | 20 messages, 120 points a second | 10.8 MB       |
  | Fills, cuts, pictures, lifts       | a fill 0.3 KB typical, 240 KB at most; a picture or lift ≤ 2 MB | 4 MB at once, then 1 MB a minute | 64 MB         |
  | Catching up after a reload or drop | ≤ 8 MB                                                          | 1 per connection, 4 an hour      | 32 MB         |
  - **Worst case, both of you at every limit nonstop:** about **0.21 GB an hour** (2 × 106.8 MB), **1.7 GB** over a
    whole 8-hour room (the longest a room lasts). A relayed video call is 1.44 GB an hour (#38), so even then Doodle
    adds about 15 %.
  - **Typical** (drawing a third of the time, 3 photos, 10 fills, 5 moves, one reload): about **5 MB each, 10 MB an
    hour**, under 1 % of the relayed video.
  - **A month:** the relay's free 1,000 GB is about **4,700 booth-hours of Doodle at its worst**, or about 100,000
    typical; video is what uses it (about 690 relayed call-hours).
  - **What guarantees no bill:** not these limits (a modified browser ignores its own limits, and your browser
    closing the channel doesn't stop a relay forwarding what's sent to it), but the relay's server-side rules in
    #38: passes only for full rooms with cameras on, 5 per seat an hour, the 60 MB-a-minute cut (R5), 12 GB per
    network a day (R6), 50 at once, and the 875 GB monthly stop that deletes the relay key (R8). Doodle's limits keep
    an honest couple well under them: the worst honest minute is the call's 24 MB plus about 13 MB from each of you
    (4 + 1 + 8 MB) = ~50 MB, under R5's 60 MB. **For the relay PR:** a whole 8-hour relayed session with Doodle at
    its worst is ~13.2 GB, over R6's 12 GB, so R6 should become 14 GB then (written into #38's design when it's built).

- **Finding things:** the drawing exists only in the two seated browsers (and each one's device copy) and travels
  only over Doodle's direct connection between the two people who are both in Doodle. A stranger who takes a free
  seat with a leaked code gets nothing: a new person ends it until you press Draw with them (P11). The device copy is
  keyed to the room and seat and cleared as P10 says; on a shared computer, the next person in the same browser could
  read a copy until it's cleared (at most 30 minutes after you were last in the room without a Leave): accepted, in
  the privacy notice. The room knows only Doodle's page number and screen.
- **Bothering the partner:** requests at most 1 a second, a newer paper one replacing the old; nothing on your page
  changes for everyone without your Agree, and your browser checks that itself (a modified host browser can't clear
  your page or change the paper without it); undo only for the sender's own actions; the pointer's tag is the room's
  name. Accepted: your partner can draw or paste anything on the page (it's your partner; you can rub it out or ask to
  clear), and a modified browser can refuse to show your drawing on its own screen.
- **Growth:** at 10× or 100× the couples, nothing on our server grows with drawing (it never touches it); only the
  few room messages above. Later, the relay's numbers above, per relayed couple.
- **Many at once:** both filling at once (both numbered; where they overlap, the later one is on top, on both); a fill
  while a line is still being drawn (the fill is worked out without it; the line lands on top when it's finished);
  both undoing at once (each your own); both asking for a paper at once (the host's order decides; the later
  replaces); Agree and Cancel at the same instant (the host's order decides; an Agree for a taken-back request counts
  for nothing); both pressing Finish (the room, one message at a time); two tabs (the room keeps one connection per
  seat; the new tab catches up from your partner); a reload while your own actions were waiting (sent again; the host
  ignores copies).

**Attack table** (each with its planned test, written before the code):

| Risk                                                                                               | What stops it                                                                                                            | Tested by (part)                                    |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| A partner's browser flooding strokes, the pointer or actions                                       | Each browser's own limits; the receiver counts and cuts the drawing off past 2× (the call carries on)                    | shared: the allowances at, one over, after (1)      |
| Oversized fills, pictures, lifts or catch-ups                                                      | Sizes checked before opening: 240 KB, 2 MB, 8 MB; a picture's header at most 1600 × 1200; a catch-up exactly 1600 × 1200 | web unit (1, 2)                                     |
| Malformed messages (unknown kinds, NaN, points outside 0–1, wrong page number, a guest's "number") | One schema for every message (like the photo channel's), ignored and counted                                             | shared: the format, fuzzed (1)                      |
| A modified host clearing your page or changing the paper without your Agree                        | Each browser checks the request and the Agree it saw                                                                     | shared (3)                                          |
| A partner undoing your actions                                                                     | Undo only for the sender's own actions, within their last 100                                                            | shared (1)                                          |
| Old messages after Lobby / a new page                                                              | The room's page number                                                                                                   | shared, realtime (1)                                |
| A stranger getting the drawing                                                                     | Only over Doodle's connection while both are in Doodle; a new person ends it until Draw with them                        | existing call tests; e2e (1)                        |
| The drawing reaching our server                                                                    | The room has no drawing message; unknown messages are refused, anything over 16 KB too                                   | realtime (1)                                        |
| Where a photo was taken leaking (its hidden data)                                                  | Every pasted picture is redrawn and saved again: only pixels                                                             | web unit: a photo with location in, none out (2)    |
| A malicious file (SVG with code, a fake picture, a 30,000 × 30,000 "bomb")                         | Its first bytes, never SVG, 20 MB, 40 megapixels by its header before opening, drawn only on the page                    | web unit; e2e file chooser (2)                      |
| Request spam and pop-up flicker                                                                    | 1 a second; a newer paper request replaces                                                                               | shared (3)                                          |
| A phone running out of memory                                                                      | Undo window of 100; actions beyond it flattened; at most 200 kept for catch-up; pictures at most 1600 × 1200             | web unit; a real phone on a preview deploy (1)      |
| A huge fill freezing your partner's screen                                                         | The receiver never works fills out, it paints the pixels it's given (240 KB at most)                                     | web unit (2)                                        |
| Keeping the room awake by drawing                                                                  | Drawing never touches the room                                                                                           | realtime / e2e: a drawn minute, 0 room messages (1) |
| A relay bill (later)                                                                               | None today; later #38's server-side rules                                                                                | the relay PR                                        |

## Test plan

Lanes: shared and web unit tests (vitest; pixel maths on plain pixel arrays, so no canvas is needed), realtime
(vitest in the Workers runtime), e2e (Playwright). #75's lanes: Doodle's long tests are `@game` (Chrome only); its
one `@smoke` test runs in all four browsers; no camera is needed (D2), so two-person drawing tests run in the normal
lanes (`@game` in Chrome, the `@smoke` one everywhere), never `@media`. Doodle has no game timers, so
the test-only fast clock isn't needed (the 30 s "Lobby alone" is the existing rule). Browser tests stay silent
(`silentAudio.ts`). Each promise gets a planted bug in mutation testing.

| Promise | Tests (part)                                                                                                                                                                                                                                           |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1      | realtime (Ready to the page, a new page number each time, refused when not available, behind the switch) (1); `@smoke` (lobby to a blank page, every browser) (1)                                                                                      |
| P2      | web (the geometry's numbers at each size); e2e `@game` (no scrolling at 1280 × 800, 1200 × 800, 390 × 844); the fidelity reviews (1)                                                                                                                   |
| P3–P5   | shared (rounding to 1/32 px, the wire points); web (the pop-over, presets, Recent's 9 slots and rules, hex, sizes, [ and ], the eraser's layer, its own size and pop-over); `@game` (Recent's 9 slots and the eraser's own size in a real browser) (1) |
| P6      | shared (batches and points per second); web (the pen: dims at 3 s, hidden on leaving, size at zoom); `@game` (a stroke shows on the other screen while drawn; a pinch drops it on both) (1)                                                            |
| P7      | shared (the numbered list as a pure model: host and guest, pending on top, in-order, a guest's number ignored, malformed messages); `@game` (both saves identical in Chrome; in Firefox, identical but stroke edges) (1)                               |
| P8      | shared (own only, 100 and 101, Redo on top, a new action empties Redo, multi-step as one, an undo for someone else's ignored) (1); `@game` (undo shows on both) (1)                                                                                    |
| P9      | web (zoom steps, 100 % and 400 %, Fit, the chip, keys, pinch); e2e `@game` (pinch on a phone-sized page) (1)                                                                                                                                           |
| P10     | shared (catch-up: the missed actions or the page; a host that reloaded waits; resent copies ignored; 300 waiting); `@game` (a reload mid-drawing, the guest's then the host's, gets the page back) (1)                                                 |
| P11     | web (no connection before both are in Doodle; a new person ends it; Draw with them; Try again); realtime (Doodle setup messages passed only in Doodle); `@smoke` (two people draw, every browser, no camera) (1)                                       |
| P12     | shared (each allowance at, one over, after its window; 2× cuts off; a stroke at 5,000 points carries on); realtime (a drawing message refused) (1)                                                                                                     |
| P13     | web (1600 × 1200, the paper in it, the name, the toast); `@game` (the file is a 1600 × 1200 PNG) (1)                                                                                                                                                   |
| P14     | web (every key, ignored while typing, the labels and titles, pop-overs closing); e2e accessibility check on the page (1)                                                                                                                               |
| P15–P17 | web (the flood, tolerance 48, the soft edge's numbers, under and over, inside a selection, the mockup's measured pixel counts as fixtures, runs and the mask both ways, 240 KB); `@game` (a fill identical on both) (2)                                |
| P18     | web (box minimum, lift and place as one undo, resize 3 %, the snap at 0.07 rad, the touch bar's labels, the 2 MB fallback) (2)                                                                                                                         |
| P19–P20 | web (first bytes, SVG refused, 20 MB, 40 megapixels before opening, upright, fitted, 2 MB, no hidden data out, the arrival checks); e2e `@game` (button, paste and drop); `@game` (a picture arrives) (2)                                              |
| P21–P23 | shared (the request rules: both ask, replace, Not now, Cancel, an Agree for a replaced one, 1 a second, the agree check); web (every pop-up line and its tint); `@game` (Clear and Paper on both) (3)                                                  |
| P24     | realtime (Finish both, Keep drawing, Lobby, the clash, alone after 30 s, a reload onto the last look); web (the last look's layouts and lines); `@smoke` (Finish to Lobby, every browser) (3)                                                          |
| P25–P27 | web (the card, sixth, blue, 3 and 3; the page's words; the loop's every moment, silent, still, off screen and hidden); e2e (card to page to a room on Doodle; a phone) (3)                                                                             |
| P28     | web (in All and Co-op, the lists agree, Random lands on it with its number fixed; the events, `doodle_done` once from the host, the allow-list); realtime (picked and rolled with no switch) (3)                                                       |

## Part 1, as built (#80)

- **Where it lives:** `packages/shared/src/doodle.ts` (the messages and points), `doodleLedger.ts` (the numbered
  list, undo, catch-up), `doodleMeter.ts` (P12's limits); `apps/realtime/src/room.ts` (Ready to the page, the page
  number, the setup messages only in Doodle); `apps/web/src/features/doodle/`: `link.ts` and `doodleConnection.ts`
  (the data-only connection, P11), `sync.ts` (the list over the channel, live strokes, the pointer, the catch-up),
  `copy.ts` (the device copy, P10), `engine.ts` and `view.ts` (drawing the page, zoom and pan), `Doodle.tsx`,
  `Toolbar.tsx`, `EraserBadge.tsx` (the eraser's size badge, one part to swap), `Pen.tsx`, `parts.tsx`, `geometry.ts` (the screen), `DoodleStep.tsx` (joins them up).
- **Behind the preview switch** (`PREVIEW_ACTIVITIES` / `NEXT_PUBLIC_PREVIEW_ACTIVITIES` = `draw`) until part 3. The
  browser tests run on a second copy of the site with only Doodle switched on (as #71 did: ports 3102 and 8791).
- **Part 2 and 3 buttons** (Select, Paint bucket, Colour picker, Magic wand, Paper, Clear, Add picture, Finish) show
  greyed and disabled.

## Changes

- 2026-12-22: drafted from mockup rounds 1–8 and the handoff of locked decisions, for the owner's approval.
- 2026-12-22: **agreed by the owner** with these answers: D2 changed (no camera needed: being in Doodle together
  opens its own data-only connection, no warning; a new person in the seat ends it); D3 yes; D4 undo 100 (was 50);
  D6 first "nothing saved anywhere", then (the same day) a copy on each device in IndexedDB with its save, restore,
  reconcile and clearing rules (P10), in part 1; D13 `/doodle`; version 1.5.0 when part 3 ships; every other
  recommendation accepted. P11, P20, the cost and abuse answers and the test plan changed with them (the drawing
  tests no longer need the fake camera, so they're `@game` and `@smoke`, not `@media`). New lines for D2: "Someone new
  took your partner's seat" / Draw with them, "Couldn't connect to your partner to draw together" / Try again (closest
  to the call's own notice and Try again).
- 2026-12-22 (part 1, the shared rules): one text message on Doodle's channel may be up to **32 KiB** (the longest
  stroke, 5,000 points, is about 26.7 KB of text; 16 KiB would have refused the spec's own longest stroke). Each
  browser's ids for its actions start at a random number, so a reloaded browser's new actions are never mistaken for
  copies of its old ones. A partner's Clear or paper change is never accepted in part 1 (part 3 adds the agreement),
  and part 1's screen sends neither.
- 2026-12-22 (part 1, as built): the choices made while building, closest to the mockup:
  - The hex field takes only `#RRGGBB` ("Use #RRGGBB"); the mockup also took `RRGGBB` and `#RGB`.
  - Every key is ignored with Alt held (P14), not only while typing.
  - "Drawing paused" stays as a line at the top for the rest of the connection, not a 3-second toast (it stays
    true).
  - The saved file's date is your own local date.
  - Save leaves out strokes still being drawn (live), so both saves match (P7).
  - The grid paper draws 30 columns, as the mockup's own loop does.
  - Your partner's pointer isn't sent while you draw (your live line shows where you are), so it never eats the
    20-a-second budget; Undo and Redo are ignored mid-stroke; a partner can have at most 2 live strokes on your
    screen.
  - A room record in Doodle stays under 2,048 bytes for real names and page numbers; the made-up worst case (every
    field at its largest) was already about 2,110 bytes before Doodle and is about 64 bytes more with it (Cloudflare's
    limit is 16,384).
- 2026-12-22 (part 1, the review and the fidelity check): the independent review found 1 high, 2 medium-high or
  medium and 5 lower; all fixed, each with a test seen failing first: the page picture held your waiting strokes
  (now only the numbered ones); a page that couldn't be sent left your partner waiting forever (now the sender
  checks first, and 15 s with nothing shows Try again); a forged "own" action got past the checks (now only your
  own records count); a resent action could be numbered twice after a host reload (the host remembers the last 500);
  finished strokes' points weren't limited (now 20,000 every 10 s, and the free burst only for the catch-up); waiting
  actions were lost on a reload (now in the device copy); some lists grew without limit (now capped); a hello could
  reach a new person in an empty seat (now nothing does). The fidelity check: the top bar sat 12 px low on Doodle's
  screen (fixed); on a phone the camera tiles are the room's own (22 px corners and a 28 px name tag, the mockup's
  16 px and 24 px) and, as everywhere in the room, only your camera's button shows (no mic button: the mic is never
  asked for) and no time (time only in the lobby, P2): kept, for the same tiles on every step.
- 2026-12-22 (after trying part 1, **approved by the owner**): the owner couldn't find Recent while trying part 1 (it
  stayed hidden until a colour that isn't a preset was drawn with), so Recent is now **9 slots shown from the start**
  (the mockup's "slots" option, `exp/doodle-mockups` `7a7ea94`): one row as wide as the 9 boxes, each slot a box's
  size, empty ones faint dashed outlines, filling from the left, newest first, the oldest dropping off after 9
  (was: hidden until used, up to 6). And **the eraser has its own size** (P5): tapped again it opens the 3 sizes and
  the slider (no colours), it starts Medium, the brush and the eraser each keep their own, [ and ] change whichever
  is picked, and a small colourless badge on its icon shows its size; its title "Eraser (E): tap again for its size".
  Each tool's label always shows its own size (the mockup once showed the eraser's size on the brush for a moment;
  fixed there and here). The badge's look is the mockup's for now; the owner is still picking its final look.
- 2026-12-22 (the fidelity check for Recent and the eraser's size): the first badge (a dot growing from 2 px, the
  mockup's `7a7ea94`) was much smaller than the mockup's screenshots, which show its newer default (`0beead6`,
  "steps"): a colourless dot in 3 clear steps, Thin, Medium and Thick, slider sizes going to the nearest (up to 10,
  up to 30, above), with the brush badge's edge. Built as that, closest to the mockup; still in its own
  `EraserBadge.tsx` for the owner's final pick (the mockup also offers the size as a number, and a growing ring).
  Everything else matched.
- 2026-12-22 (**the badge picked by the owner**): of the mockup's three badges (`0beead6`: a dot in 3 steps, the size
  as a number, a growing ring), the owner picked **Steps**: a white disc the brush badge's size, in its corner with its
  edge, holding a dark dot of 6, 8.5 or 11 px (5, 7 or 9 on a phone); 10 or below small, 11 to 30 medium, above 30
  large. Tested with those numbers and the 10/11 and 30/31 boundaries.
- 2026-12-22 (a WebKit failure on CI, **the owner chose the fix**): the two-person smoke test failed 3 of 3 on desktop
  WebKit on one CI machine (the drawer's page drew; the partner's stayed blank) while the same code passed on WebKit
  elsewhere. A test-only log of the connection, run on CI, showed why: without camera access WebKit hides its own
  addresses, so its pages only ever connected through the addresses Cloudflare's STUN reported (srflx to srflx),
  which depends on the machine's network sending traffic back to itself; Chrome and Firefox connected directly. The
  failing machine's own log wasn't captured (it came before the log), so that run is explained, not replayed. The fix,
  for the browser tests only: their preview build points Doodle's STUN at a local stand-in on 127.0.0.1
  (`e2e/fake-stun-server.mjs`, `NEXT_PUBLIC_E2E_STUN_URL`) and carries the connection's state as a test-only signal
  (`data-e2e-link`, `NEXT_PUBLIC_E2E_SIGNALS`), so a failure reads "never connected". A real build refuses both
  settings. Nothing changes for people using Doodle: real connections still use Cloudflare's STUN, and Safari on one
  shared network stays on the real-device check list.
- 2026-12-22 (the local STUN, checked on CI): with the stand-in, desktop WebKit and the iPhone lane connect through
  it (their only STUN-reported address is now 127.0.0.1); Chrome and Firefox skip a STUN server on 127.0.0.1 and
  connect from their own addresses, as before. The first check (the stand-in answered at least 2 requests) was wrong
  for Firefox, so the smoke test now checks each browser from its own log: no address from outside, WebKit through
  the stand-in, Chrome and Firefox from their own address. Applied to the run before the stand-in, it fails on
  Firefox, WebKit and the iPhone lane (each had an address from Cloudflare's STUN).
- 2026-12-23: **the photobooth's P20 test failed on CI twice** (all 3 tries each time, the camera lane): Alex read
  "Sam's camera is off, so the shoot stopped" when Sam had closed their page. The room can only hear "camera off"
  from Sam's own page, and Sam never pressed it, so Sam's camera ended as the page closed, before its connection did.
  A real person closing their tab can hit the same order, so it's the product's to fix: if your own camera off
  stopped the shoot and you're gone within 2 s, the room tells your partner you left (the same photos). The words on
  screen are unchanged.
- 2026-12-23 (after the review of the late changes): 7 small findings, each with a test seen failing first where
  there's code:
  - The room: a camera off then a leave within 2 s now goes on to the leave's other steps too, so a Ready your partner
    pressed since is cleared (before, one Ready from the returning person could start the shoot), and the game pauses
    still happen. The camera-off-then-gone tests now also check the message the partner who stays is sent, not only
    what the room keeps (a mutant that saved it without sending passed the old ones).
  - [ and ] step to the next of Thin 6, Medium 18 and Thick 48 from any slider size, for the brush and the eraser: ]
    to the first one bigger, [ to the last one smaller (from 10, ] skipped Medium; from 60, ] went down to 48). Past the
    last one in that direction (below 6 for [, above 48 for ]), the key leaves the size as it is, so it never goes the
    wrong way (the closest reading of "they step through the three sizes").
  - A real build inlines the two test-only settings (`NEXT_PUBLIC_E2E_SIGNALS`, `NEXT_PUBLIC_E2E_STUN_URL`) as empty,
    so their code is switched off at build time, not by a runtime lookup; a real build with either one set still
    refuses to build.
  - The local STUN stand-in logs a socket error after it started, instead of crashing on the second.
  - The smoke test waits for the pair it used to be logged (it comes after "connected"), not a single read.
  - TESTING.md says plainly that no browser test connects Doodle through Cloudflare's real STUN, and lists two real
    iPhones drawing on a preview deploy in its known gaps.
- 2026-12-23 (#83, part 3): built as [83-doodle-live.md](83-doodle-live.md) says; its Changes list the choices made
  while building (no toast on the last look, a keepsake on any Save, Finish off while the drawing isn't connected as
  P21 says, the request fixes from its review).
