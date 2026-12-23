# 82: Doodle, the pixel tools and pictures (part 2 of 3)

**Status:** Built, in review (the owner approved P15–P20 in [#80's spec](80-doodle.md), 2026-12-22) · **PR:** #82 ·
**Title:** `feat: Doodle: the pixel tools and pictures` · **Version:** 1.5.0 when part 3 ships · **Tag:**
`progress/82-doodle-pixels`

## Goal

Part 2 of Doodle: everything that sends pixels. The paint bucket, the colour picker, the magic wand, select with
its handles, and your own pictures in by button, paste and drop, with the checks that keep a stranger's file and a
partner's flood harmless. Still behind the preview switch (`PREVIEW_ACTIVITIES=draw`); part 3 makes Doodle live.

The promises are **P15–P20 of [80-doodle.md](80-doodle.md)**, agreed by the owner with the rest of Doodle; they
aren't repeated here. This file adds what building them needs: how the pixels travel, the exact limits, the cost
of pictures over a relay, and the test plan in detail. Anything visible is the mockup's (`exp/doodle-mockups`,
`0beead6`; "Matching the mockup" in 80-doodle.md).

## Sketches

The same screen as part 1; these buttons switch on: Select, Paint bucket, Colour picker, Magic wand and Add
picture. Paper, Clear and Finish stay greyed until part 3.

```
 ┌────────────┐  ┌──────────────────────────────────────────┐
 │    You     │  │          ┌ ─ ─ ⟳ ─ ─ ┐  ← the turn handle  │
 ├────────────┤  │          ▢  picture  ▢  ← corners resize   │
 │  Partner   │  │          └ ─ ─ ─ ─ ─ ┘      (9°) chip      │
 ├────────────┤  │                                            │
 │ B E S ↶ ↷  │  │     [ ✓ ] [ 🗑 ] [ ✕ ]  ← touch screens only │
 │ G I W P Z  │  │          [Nothing to fill there]  ← toasts │
 │ C A V [Fin]│  └──────────────────────────────────────────┘
 └────────────┘   S G I W and A now work; P C Finish still greyed
```

## Promises

P15–P20 as written in [80-doodle.md](80-doodle.md#the-pixel-tools-and-pictures-p15p20-part-2), plus P12's heavy
allowance (4 MB at once, then 1 MB a minute, per person). What follows makes each one exact.

### How the pixels travel (P15, P17, P18, P19)

- **Four new kinds in the numbered list**, each one action and one undo (P8):
  - `fill`: the bucket. Its colour, whether it goes under (P15), and its **area** (the filled pixels).
  - `cut`: Delete or Backspace on a selection. A box (whole page pixels), or a wand selection's area.
  - `pic`: a picture placed (P19). The picture (a JPEG or PNG) and where it goes: its middle, width and height
    (page units, rounded to 1/32 of a page pixel) and its turn (radians, rounded to a millionth).
  - `move`: a selection lifted and placed (P18: "a cut and a picture: one undo"). The box (and a wand's area), the
    lifted pixels as a PNG, and where they go. Over 2 MB, no PNG: each screen lifts the same box or area from its
    own page at that point in the order (D10).
- **The heavy part travels as bytes, straight after its action's message**, in the same 16 KiB pieces as a
  whole-page catch-up: the message says how many bytes follow (`area`, `img`), and exactly that many must come
  next, before anything else. Anything else in between, or more bytes than it said, and that action is dropped and
  counted toward the cut-off (P12).
- **An area** is the 1600 × 1200 grid's pixels, in the smallest of: alternating off/on counts (each a variable-length
  number, the first count may be 0, no other), or a 1-bit mask (240,000 bytes); either one may be squeezed
  (deflate). **At most 240 KiB** on the wire. Read back, the counts must add up to exactly 1,920,000 pixels, and a
  squeezed one is read only up to what a real area can be (1,920,001 bytes of counts, 240,000 of mask): anything
  bigger is a bomb and is dropped as soon as it's seen (P12's cut-off counts it).
- **A picture** on the wire: at most **2 MiB**, a real PNG or JPEG by its first bytes, its header's size at most
  1600 × 1200 (read before it's opened), opened one at a time (P19).
- **The heavy allowance** (P12): the bytes of areas and pictures you make, at most **4 MiB at once, then 1 MiB a
  minute**, counted when you make the action (filling, deleting, placing), on or off line. Over it: the action
  doesn't happen and the toast "One moment, your last pictures are still on their way" (D11's line). Your
  partner's browser counts what arrives; over twice it (8 MiB at once, 2 MiB a minute) cuts the drawing off (P12).
- **The catch-up's burst** (P12) carries its pixels free too, up to what an honest catch-up can hold: the kept tail
  (16 MiB) and your waiting actions' pixels (at most **8 MiB** waiting; past that the pixel tools and pictures wait,
  "Waiting for your partner to come back", as at 300 waiting actions).
- **A stroke clipped to a wand selection** (below, "Your selection") is a pixel action too: its `area` follows it as
  bytes, in the heavy allowance and the 5 a second. A box clip isn't (a few bytes in the message).
- **A partner's fills, cuts and moves go on your page at most 5 a second** (the owner, 2026-12-23): each one reads
  an area on your screen, which a crafted one can make slow (a page-sized checkerboard, about 4 KB on the wire, takes
  about 36 ms to read here). A token bucket: a burst of 5 at once, then 5 a second (`doodlePartnerAreasPerSecond`,
  `doodlePartnerAreaBurst`). More wait **in order**, with everything after them (lines, numbers, a whole page), and go
  on as the budget allows: nothing is dropped, cut off or put out of order in the numbered list. Pictures and lines
  aren't counted (a picture opens off the page's own work, and the heavy allowance already holds pictures to two at
  once); your own actions never wait. What waits is held to the offline limits, **at most 300 things and 8 MiB**;
  past either, the oldest goes on at once, so it can't grow (only a modified browser gets there: it then falls back
  to the 20 actions a second of #80, cut off past 40). A dropped connection forgets what was waiting: the catch-up
  sends it all again. A burst of 5 is a quick run of clicks (a person rarely fills more than 2 or 3 a second), and
  keeps a crafted burst's first second to 10 reads. **Honest use never waits**: fills at 4 a second land as they
  come; a catch-up with many of your partner's fills shows the first 5 at once and the rest at 5 a second.
- **Your own screen draws from the same bytes your partner gets** (the re-saved picture, the encoded area), so
  both are identical (P19, P7).

### The tools (as the mockup)

- **P15 bucket (G):** worked out on your screen from the page as you see it (everyone's numbered lines and your
  waiting ones; not a line still being drawn), tolerance 48, the 3 rings of soft edge (the mockup's `growEdge`,
  carried over), under on an empty pixel, over on a drawn one; inside a selection that hasn't been lifted, only inside
  its box or the wand's area. "Nothing to fill there" when nothing would change.
- **P16 colour picker (I):** the colour you see at the pixel, paper included; the brush takes it and Recent gets it
  (as any colour you use: a preset's colour never goes in Recent, P4; the mockup's picker skipped that check);
  "Picked #RRGGBB" (capitals); back to the brush. Picking the tool shows the toast "Click the page to take a colour"
  (the mockup's).
- **P17 wand (W):** the bucket's flood and soft edge at the pixel; exactly those pixels selected, shown tinted until
  lifted. An empty pixel with nothing drawn around it: "Nothing to select there".
- **P18 select (S):** drag a box at least 0.01 of the page each way; a box with nothing drawn in it is a selection
  too, to paint inside (the owner, 2026-12-23). **A drag that starts inside your selection moves it** (lifts it: body, corner or turn handle); **a
  drag that starts outside makes a new one**; a click outside clears it. Move; a corner resizes round its middle,
  shape kept, at least 0.03 wide; the turn handle turns it, the chip shows the angle in whole degrees, and within
  0.07 rad of 0°, 90°, 180° or 270° it snaps there. Delete or Backspace: a `cut` (lifted or not: what was in the box
  goes; the selection stays where the cut was). Enter or picking another tool: placed (a `move`), still selected.
  **A click off the page** (the grey round it, or anywhere but the bar and pop-overs) **with Select or the wand
  clears the selection**, placing what's lifted first (the owner, 2026-12-23); with another tool it places what's
  lifted and the selection stays. **With something lifted (moved), a click with the bucket, the wand or the picker only places it**: nothing
  is filled, selected or picked by that click (the mockup's "anything lifted is placed", its line 726; the owner,
  2026-12-23). There is **no Move tool**: Select does both (see "Your selection" below).
- **P19 pictures:** Add picture (a file chooser, `image/png, image/jpeg, image/gif, image/webp`), Ctrl/Cmd+V of an
  image, or dropped on the page ("Drop to add the picture" while a file is dragged over). Checked and re-saved
  before anything shows (below); then placed like a lifted selection, in the middle, 44 % of the page wide, at most
  66 % tall, shape kept. Delete, Backspace or "Take the picture away": gone, nothing sent. Placed: a `pic`.
- **The touch bar** (touch screens only): "Place it", "Delete what's selected" (a picture: "Take the picture away"),
  and for a selection "Leave it where it was"; icons only, as the mockup.

### Your selection (the owner, 2026-12-23, after trying part 2: "like any other editing software")

A **selection** is a Select box or a magic-wand selection (a box, or a box and a mask of its pixels). It's yours only:
your partner never sees it and it never limits their tools.

- **It stays until you clear it**: a click outside it with Select (a drag outside makes a new one instead), **a
  click or tap off the page with Select or the wand** (the grey round the page, or anywhere but the tool bar and its
  pop-overs; the owner, 2026-12-23), Esc, or **Ctrl/Cmd+D** (new: deselect). Off the page with Select or the wand,
  something lifted is placed first, then cleared: one action (the place is the Undo step; clearing adds none), and
  over the heavy allowance it stays lifted (D11's toast, nothing lost). With the brush, eraser, bucket or picker, a
  click off the page keeps the selection (something lifted, such as a picture, is placed, as before). On a touch screen, "Leave it where it was" (as Esc) and "Place it" on a selection
  that hasn't moved. Picking another tool (brush, eraser, bucket, wand, picker), a colour or a size, opening a
  pop-over, zooming and panning never clear it. Adding a picture does: the picture is placed in its place.
- **While you have one, your tools work only inside it:**
  - the brush and the eraser: each stroke is **clipped** to the box, or to the wand's pixels (what you draw outside
    doesn't show, on either screen);
  - the bucket fills only inside it (a click outside: "Nothing to fill there"), and the selection stays;
  - the wand picks only pixels inside it (the flood, then only its part inside), and that becomes the selection (a
    click outside: "Nothing to select there", and the selection stays);
  - the colour picker works anywhere, as always.
  - **An empty box** (nothing drawn in it) is a selection like any other (the owner, 2026-12-23): the brush, eraser,
    bucket and wand work only inside it. A drag inside it moves the box itself and lifts nothing (nothing is sent, no
    Undo step: it's only your selection); a corner resizes it the same way; the turn does nothing (it stays upright);
    it's kept whole on the page. "Nothing to select there" is now only the wand's (on the empty paper, or outside your
    selection).
  - Only Select shows its handles; with any other tool the selection shows as its outline (and a wand's tint) and
    clicks go through to the page.
- **Moving it**: with Select, a drag inside lifts it (P18); a press that hasn't moved 3 px yet lifts nothing (a click
  alone sends nothing and adds no Undo step). A turn or a corner lifts it the same way. With something lifted, a bucket, wand or picker click only
  places it; picking another tool or Enter places it too (and a click off the page: with Select or the wand it's
  then cleared). **Once placed, the selection
  stays around the placed pixels**: the box where it went (or the moved wand pixels; a turned box: the pixels it
  covers, shown as a wand selection is: its pixels tinted, in an upright dashed box round them), so your tools keep
  working inside it. Ctrl/Cmd+D places it and clears it. Esc (or "Leave it where it
  was") puts it back where it was, nothing sent, and clears it.
- **Undo and redo** work as before, with one rule for the selection: **Undo changes your selection only when the
  undone thing is what made it.**
  - Something lifted and not yet placed: Undo puts it back where it was (nothing sent) and **the selection stays
    there**, as it was before the drag.
  - The action Undo takes back is the very move that placed this selection: Undo takes the move back on both screens
    and **the selection goes back to where it was before the move** (so two moves and two Undos go back twice). The
    screen asks the sync which of your actions Undo will take (by its id), so a pinch, a dropped line or a long line
    carried on in two parts never confuses it.
  - Anything else (a stroke, a fill or a Delete inside it, your partner's actions): Undo undoes it and the selection
    stays exactly as it is. Redo never changes the selection (a redone move puts the pixels back; the selection
    stays where Undo left it: for the owner to see).
- **Edges:** with something lifted, a click on the page with Select places it and keeps the selection round it (rule
  6), rather than clearing it. Just after a wand selection is made or placed, its area takes a moment to be worked out
  (milliseconds): a line started in that moment doesn't start (an area always fits: a page's 1-bit mask is 240,000
  bytes, under the 240 KiB cap). A wand-clipped line takes its bytes from the heavy allowance when it starts, so one
  dropped by a pinch has still used them (it comes back with time, as always).

**How a clipped stroke travels** (the owner: "both screens must show identical pixels"): the clip goes with the stroke,
as part of its action.

- A **box** selection: the stroke action carries `clip`, the box in whole page pixels (as a `cut`'s box: x, y, w, h,
  inside the page). About 40 bytes of text, nothing else. It isn't a pixel action: no bytes follow, it isn't in the
  heavy allowance, and it isn't in the 5 a second (a box clip costs your partner's screen nothing: the line is drawn
  inside a rectangle).
- A **wand** selection: the stroke action carries `area`, its pixels as an area (the same format, checks and 240 KiB
  cap as a fill's), sent as bytes straight after the message. Not a reference to an earlier one: the wand's selection
  was never sent (only its `cut` or `move` is), and a reference could point to something one screen no longer keeps.
  Typically 0.3–3 KB; at most 240 KiB. **It is a pixel action**: counted in the heavy allowance (over it: D11's toast,
  "busy", and the stroke doesn't start), in the 8 MiB that may wait, and, arriving, it's one of the 5 a second (it reads
  an area on your partner's screen).
- A stroke has at most one of `clip` and `area`. Your partner's browser checks either like any input: the box inside
  the page and at least 1 × 1; the area like a fill's (it must read back as exactly the page, and the bytes must be
  exactly as many as it says). A stroke whose area doesn't check out is handled exactly as a fill's would be (the same
  checks, in the same place).
- **While you draw**, your own line shows clipped exactly. Your partner's live view of it is clipped to its box (a
  wand's: the box round its pixels; `clip` on the live message), and exact once you let go, when the action
  arrives.
- A stroke over 5,000 points carries on as a new one with the same clip.

### Pictures in: the checks, in order (P19, P20)

1. The file's first bytes say PNG, JPEG, GIF or WebP (never SVG, whatever its name or type says).
2. At most **20 MB** (20 × 1024 × 1024 bytes).
3. Its header's width × height at most **40 megapixels** (40,000,000), read from the bytes before it's opened
   (PNG IHDR, JPEG's frame header, GIF's screen and first frame, WebP's VP8/VP8L/VP8X). No size found: refused.
4. Opened (the first frame of a GIF), turned upright by its own orientation, redrawn into a new picture fitted
   inside 1600 × 1200 (never enlarged).
5. Saved again: JPEG at 0.9 when nothing is see-through (then 0.8, 0.7, 0.6, 0.5, then 80 % smaller each time,
   until it's at most **2 MiB**), PNG when something is (80 % smaller each time until it fits). Only pixels survive.
6. Anything failing a step: "That picture can't be added", nothing sent.

Your partner's browser checks it again on arrival (the wire rules above). A pasted picture goes only over the
direct channel and into each device's own copy (P20).

## Not in scope

As 80-doodle.md. Also: undoing a fill your partner drew under (D7); pictures from links or text (only image files
and pasted images); animated GIFs (first frame only).

## Decisions

All the product decisions are #80's (D7, D8, D9, D10, D11). Made while writing this, closest to the mockup and the
spec (each also in Changes):

| Question                                  | Answer                                                                                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lift and place: two actions, or one?      | One `move` action: one number, one undo, both screens apply it at once (P8's "as one").                                                                    |
| When is the heavy allowance counted?      | When you make the action, so it holds off line too; the toast is D11's "One moment, your last pictures are still on their way".                            |
| How many pixels may wait off line?        | 8 MiB (the device copy's size), so a reconnect's free burst stays bounded.                                                                                 |
| The picker and a preset colour            | P4 wins: a preset never goes in Recent (the mockup's picker added it).                                                                                     |
| A placed picture that's resized or turned | Each screen draws it from the same bytes and numbers: the same in the same browser; between browsers, within about a pixel on its edges (as D8's strokes). |

## Cost and abuse (the 5 questions)

- **Cost, the room:** nothing new. Pixels never touch the room (a drawing message to it is refused as today).
- **Cost, the relay (TURN), the only thing that can bill.** There is still no relay (#38, not built): **nothing in
  part 2 can bill today**. For when it's built, pictures and pixels per person:

  | What                                | Size                                      | Limit                                    | Worst an hour |
  | ----------------------------------- | ----------------------------------------- | ---------------------------------------- | ------------- |
  | Fills and wand cuts                 | ~0.3 KB typical, 240 KiB at most          | the heavy allowance                      | in the 64 MB  |
  | Pictures and lifts                  | ≤ 2 MiB each (a re-saved photo ~0.3–1 MB) | the heavy allowance                      | in the 64 MB  |
  | All heavy, at the allowance nonstop | 4 MiB, then 1 MiB a minute                | over 2× cut off                          | 64 MB         |
  | A reconnect's free burst            | tail ≤ 16 MiB + waiting ≤ 8 MiB           | per connection (only when one is behind) | ~24 MB each   |

  #80's totals already counted the 64 MB an hour; the free burst is new: an honest reconnect sends only what was
  missed (typically under 1 MB). A modified browser can lie in its hello for a 24 MiB burst per new connection; a new
  connection costs room setup messages (rate-limited by the room) and only the relay's own server-side rules (#38:
  R5's 60 MB a minute, R6, R8) guarantee no bill. **Typical:** 3 photos (~0.5 MB each), 10 fills, 5 moves: about
  2 MB each, an hour.

- **Finding things:** pictures go only to your partner's browser over the encrypted direct channel, and into each
  device's own copy (P20). Never the server, never the stats (only part 3's counts).
- **Bothering the partner:** a partner can paste anything (accepted, #80); a modified one can send malformed or
  huge pixels: everything is checked by size before it's read, a squeezed area is read only up to its real size,
  a picture's header before it's opened, pictures opened one at a time, and past twice the allowance the drawing is
  cut off. Fills are never worked out on arrival (only painted from the bytes), and a partner's fills, cuts and moves
  go on at most 5 a second after a burst of 5 (the owner, 2026-12-23): with the slowest area we could craft, that's at
  most about 0.2 s of reading in each second after the first (10 reads in the first), whatever they send.
- **Clipped strokes** (the owner, after trying part 2): a box clip adds about 40 bytes to a stroke's message; a wand
  clip adds its area (typically 0.3–3 KB, at most 240 KiB) in the heavy allowance, and arriving it's one of the 5 area
  actions a second. A crafted clip is checked like any area or box; nothing new grows. A known cost, accepted (the
  threat review): an undo redraws the page from its base, and each area-clipped line on it is clipped again (as each
  fill is painted again), so many large area lines then many undos can make a slow phone stutter; the 20 actions a
  second and the 5 areas a second bound how fast they can be added. No money, no lasting harm.
- **Growth:** nothing on our server grows.
- **Many at once:** both filling at once (numbered; the later on top, the same on both); a fill or a lift while your
  partner draws in the box (worked out on your screen; their newer line is under or cut by it in the order, the same
  on both); you lift, your partner draws where it was, then you place: the move cuts the box at its point in the
  order (their line inside the box goes with it, on both); undo of a move puts both the cut and the picture back.

**Attack table** (part 2's rows, each tested before the code):

| Risk                                                          | What stops it                                                                               | Tested by                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------- |
| A squeezed area that expands to gigabytes (a bomb)            | Read only up to 1,920,001 / 240,000 bytes, then dropped                                     | shared unit                                  |
| Counts that don't add up, zero runs, too many                 | The area must be exactly 1,920,000 pixels, no zero run but the first                        | shared unit, fuzzed                          |
| An area or picture bigger than its limit                      | Sizes checked from the message before a byte is read: 240 KiB, 2 MiB                        | shared + web unit                            |
| Bytes that don't match the message (fewer, more, interleaved) | Dropped and counted                                                                         | web unit (sync)                              |
| A fake picture (SVG, HTML, a renamed file)                    | First bytes; never SVG                                                                      | web unit                                     |
| A 30,000 × 30,000 "bomb" picture                              | 40 MP (pasted) / 1600 × 1200 (arriving) by its header, before opening                       | web unit                                     |
| Where a photo was taken (hidden data)                         | Redrawn and re-saved: only pixels                                                           | web unit (a JPEG with EXIF GPS in, none out) |
| A partner flooding pictures                                   | Heavy allowance counted on arrival; 2× cuts off                                             | shared + web unit                            |
| Heavy bytes in a fake catch-up                                | The free burst is only 16 + 8 MiB                                                           | web unit (sync)                              |
| A partner's fill freezing your screen                         | Fills are painted, never worked out, on arrival                                             | web unit (engine)                            |
| A crafted clip on a stroke (a box off the page, a bomb area)  | The box must be inside the page; the area is checked as a fill's, heavy-counted, 5 a second | shared + web unit (`clip82`)                 |
| A partner flooding crafted fills (slow to read)               | At most 5 a second after a burst of 5; more wait in order (≤ 300, ≤ 8 MiB)                  | web unit (`sync82rate`)                      |
| Out of memory from pictures                                   | 2 MiB each, at most 1600 × 1200, decoded one at a time, decoded pictures not kept           | web unit                                     |

## Test plan

| Promise           | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P15               | web unit `pixels82` (the flood at tolerance 48 and 49; the soft edge's rings and thresholds; no halo and the soft edge kept, measured on drawn lines; under on empty, over on drawn; inside a box and a mask; "nothing to fill"); shared `doodleArea82` (counts and mask both ways, the smallest chosen, 240 KiB, bombs, malformed); e2e `@game` (a fill is identical on both screens; no halo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| P16               | web unit (Doodle: picks the pixel's colour with the paper, Recent, "Picked #RRGGBB", back to the brush) ; e2e `@game` (pick from a line)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| P17               | web unit (the wand's area; Delete leaves no ring on White, Night and where lines cross)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| P18               | web unit (box minimum 0.01, an empty box a selection, lift and place as one undo on both, resize 0.03 minimum, snap within 0.07 rad, Delete, Esc, Enter, click outside, the touch bar's labels, the 2 MiB fallback); shared (the new kinds' schema, undo of a move); e2e `@game` (select, move, place: identical on both)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| P19               | web unit `picture82` (first bytes, SVG refused, 20 MB, 40 MP before opening, upright, fitted, never enlarged, JPEG/PNG and 2 MiB, no hidden data out, the arrival checks); e2e `@game` (button, paste and drop; the picture arrives on the other screen)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| P20               | web unit (a picture goes only into the channel and the device copy: no fetch, no stats); e2e (no network request carries it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| P15–P18 rate      | web unit `sync82rate` (a crafted burst of 50: 5 at once then 5 a second, evenly, at most 5 reads in any second after the first, in order, the last lands; fills at 4 a second never wait; your own never wait; cuts and moves count, pictures and lines don't; the guest keeps the host's order, my numbers wait behind held fills; a page waits its turn; 300 and 8 MiB waiting at most; a reconnect loses nothing)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Selection (owner) | web unit `Doodle82sel` (stays through tools, colours, sizes, pop-overs and zoom; Esc, Ctrl/Cmd+D, a click outside with Select, a click or tap off the page with Select or the wand (lifted: placed, then cleared), kept with the other tools; a drag inside moves, outside makes a new one; strokes clipped; bucket inside only and the selection stays; the wand intersects; the picker anywhere; placed then still around it; undo's three cases); shared and web unit `clip82` (the clip's schema and checks, the engine draws it clipped, the sync sends a box clip as text and an area clip as bytes, counted); e2e `@game` (a clipped stroke the same on both, the bucket then still selected, the wand inside a box, switching tools keeps it, Esc and Ctrl+D clear it, a drag inside moves, outside makes a new one, a click off the page with the wand clears it and changes nothing on the other screen) |
| P12 heavy         | shared `doodleMeter82` (4 MiB at once, 1 MiB a minute, at, one over, after; 2× cuts); web unit (sync: the toast's state, counted on arrival, the free burst's 24 MiB)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

Mutation testing: one planted bug per promise and per wire rule (scripted).

## Changes

- 2026-12-23, the owner, after trying part 2 ("like any other editing software"):
  - **A selection stays** until a click outside it with Select, a new one, Esc or the new **Ctrl/Cmd+D**; tools,
    colours, sizes, pop-overs, zoom and pan never clear it (before: picking the brush, eraser or picker, a click
    outside, Enter, or Delete cleared it).
  - **Your tools work only inside it**: strokes are clipped (a box clip in the stroke's message; a wand clip as an
    area after it, a pixel action), the bucket and the wand only inside; the picker anywhere.
  - **No Move tool**: with Select, a drag inside moves and a drag outside makes a new selection.
  - **Placed, the selection stays round the placed pixels.** Undo changes the selection only when it undoes what made
    it (a lift not yet placed, or the move that placed it).
  - Decided while specifying (the closest to the request, for the owner to see): Enter places what's lifted but
    keeps the selection (a click off the page did too, until the owner's correction below); Delete keeps the selection where the cut was; adding a picture
    replaces the selection; on a touch screen "Place it" on a selection that hasn't moved clears it (no keyboard for
    Ctrl/Cmd+D); your partner's live view of a wand-clipped line is clipped to its box until you let go.
  - The owner, 2026-12-23, after trying part 2: **a click off the page with Select or the wand clears the
    selection** (placing what's lifted first, as one action); with the other tools an off-page click is as before
    (what's lifted is placed, the selection stays). A tap off the page on a touch screen is the same.
  - The owner's answer, 2026-12-23: **an empty box is a selection** you can paint inside ("Nothing to select there"
    is now only the wand's). Decided for it: a drag inside moves the empty box and lifts nothing, a corner resizes
    it, the turn does nothing, and it stays whole on the page.
  - After the reviews: Undo follows the move by its id (two moves then two Undos, or a pinch between, used to leave the
    selection behind); a click with no drag no longer lifts (it used to send a `move` that went nowhere); a placed
    turned box shows as a wand selection does (its pixels tinted, in an upright box), with no new look.

- 2026-12-23, the owner (the two questions from the review):
  - **A partner's fills, cuts and moves go on at most 5 a second**, after a burst of 5 (a token bucket): more wait in
    order and go on as the budget allows, never dropped, cut off or reordered; what waits is at most 300 things and
    8 MiB, and past that the oldest goes on at once. Gentler than the cap I'd suggested (5 a second, cut off past
    10). Pictures and lines aren't counted; undo and redo aren't either (they draw from areas already read, kept up
    to 16 MiB). New in `LIMITS`: `doodlePartnerAreasPerSecond` 5 and `doodlePartnerAreaBurst` 5.
  - **A click with the bucket, the wand or the picker on something lifted only places it** (kept as built; the
    mockup's "anything lifted is placed"), now stated plainly in P18 above.

- 2026-12-23: written for part 2; P15–P20 were already agreed in #80's spec.
- 2026-12-23, while building (no product decisions; each the closest to the mockup and the spec, for the owner to
  see):
  - **The area's first byte** says its form: `0x01` counts, `0x02` the 1-bit mask (first pixel in the top bit),
    `0x11` and `0x12` the same squeezed (raw deflate). Counts are LEB128 numbers of at most 3 bytes, never padded.
    An empty area isn't sent (nothing to fill or cut).
  - **The squeezed area is read by our own small inflate** (in `packages/shared`, no library), which stops the
    moment it would pass the real size: a bomb costs at most 1.9 MB of work. The browser's own one can't be stopped
    part-way like that.
  - **Where a picture goes on the wire:** whole numbers, its middle and its size in 1/32 page px (as the strokes'
    points), its turn in millionths of a radian (0 to a whole turn). A box is whole page pixels.
  - **A partner's pixel action that doesn't read** (its bytes broken off, or not what it said) keeps its number but
    does nothing, on both screens, and counts toward the cut-off: the order never gets a hole.
  - **The catch-up's free burst** is 16 MiB (only when your partner is behind) + 8 MiB of waiting pixels, as the
    Promises say; it ends at your partner's first live message, as #80's free messages do.
  - **The early queue** (what arrives before the page is ready) holds about 3,390 messages now (the pixels' pieces
    too), still 32 MiB at most; #80's test of its size changed from 1,350 to this.
  - **8 MiB of your pixels waiting:** the tools wait with #80's "Waiting for your partner to come back" (one notice
    for both limits). Over the heavy allowance, what you were placing stays where it is (nothing's lost) with D11's
    toast.
  - **The heavy allowance is checked before the action is made**, so a refused one leaves nothing behind.
  - **The wand's "Nothing to select there"** shows when what it would pick holds no drawn pixel (the empty paper);
    (Select's, when its box held none, until the owner's answer of 2026-12-23: an empty box is now a selection.)
  - **The picker's toast** shows when the tool is picked, by its button or by I.
  - **`]` at the biggest preset stays there** (the fold-ins, "after the review of the late changes" in #80's
    Changes).
  - **A new picture while one is being placed:** a lifted one is placed first, then the new one comes in (the
    mockup dropped the first).
  - **#80's tests of part 1's switched-off tools** now say what's true with part 2: G, S, I and W pick their tools,
    and only Paper, Clear and Finish wait for part 3.
  - **The wand's tint and a selection box's faint wash are in your room colour**, as its outline and handles are
    (the fidelity check: the mockup hard-coded its own blue for all of them, so they matched there; carried over as
    they were, a pink outline held a blue tint).
- 2026-12-23, after the review and the threat review (the screen):
  - **Something lifted, then a click with the bucket, the wand or the picker:** the click only places it (the mockup
    then also filled or picked, but from the page as it was before the move, which you no longer see). An unlifted
    box still lets the click through (nothing has moved).
  - **Undo while something is being placed** puts it back as it was (as Esc), instead of undoing an earlier action
    that the lifted pixels still hold.
  - **A picture or selection pulled far off** stays within what the wire takes: at most 4 pages wide or tall (its
    shape kept), its middle within a page of the page. Before, your partner refused it and cut you off.
  - **A new picture while the last can't be placed yet** (over the allowance): the last one stays, the new one isn't
    added (nothing's lost). A lift that fails puts the selection back as it was.
- 2026-12-23, after the review and the threat review (the engine):
  - **An area is read once, with its box** (`decodeAreaBox` works the box out from the counts or the mask's bytes
    as it reads them: no second scan of the page), and **kept as only its box's pixels**, up to 16 MiB in all
    (was: 8 whole-page masks). An undo on a page of 150 small fills reads none of them again: 1,667 ms to under
    1 ms in jsdom. The sync's own check of the bytes still reads each area once on arrival.
  - **A move without a picture uses one lift canvas** (the box's size each time), not a new one each time it's
    painted.
  - **An update that throws** (a canvas that couldn't be made) no longer stops the ones after it: the next one draws
    the page again from the base.
- 2026-12-23, after the review and the threat review (the sync and the checks; no product decisions, each the
  closest to the spec):
  - **Bytes come in whole 16 KiB pieces** (an action's and a whole page's): each piece is exactly 16 KiB, or what's
    left if less, as they're sent. An empty or short piece breaks that action (it keeps its number, does nothing) or
    that page, and is counted toward the cut-off, so a stream of tiny pieces is cut off instead of piling up. Tests
    that sent a whole picture as one piece now send the real 16 KiB pieces.
  - **Redo of a pixel action is checked as a new one**: 300 or 8 MiB waiting gives "full", over the heavy allowance
    "busy" (D11's toast, from the Redo button and Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y); either way nothing happens and it
    stays on Redo. Before, undo and redo of a 2 MiB picture could reach a partner's 8 MiB cut-off, and redo off line
    could pass the 8 MiB waiting. Redo with nothing to redo also says "full" (nothing happened).
  - **A bug guard on your own pixel actions**: one the wire wouldn't take (by the schema, or bytes not as many as it
    says) is refused before anything happens ("full": nothing sent, nothing taken from the allowance).
  - **The device copy over 8 MB keeps what fits** instead of dropping every waiting action: the page first, then the
    host's numbered ids, then the waiting actions oldest first. Once a pixel action doesn't fit, it and every newer
    one are left out; strokes and undos are kept while they fit, but not an undo of something left out.
  - **A GIF's size** is its screen's or its first frame's (its place and size), whichever is bigger, for the 40 MP
    check: a 1 × 1 screen can't hide a 30,000 × 30,000 frame. The frame's descriptor is found past the colour table
    and extensions; none in the bytes read is refused. As for a JPEG, up to 1 MiB is read to find it.
  - **The catch-up's 24 MiB free burst** (a hello saying you're behind) has its own test.
