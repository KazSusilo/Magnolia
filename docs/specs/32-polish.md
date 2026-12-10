# #32: Polish before 1.0: wording, spacing, picking while you differ, a steadier shoot

**Status:** Implemented in #32 (agreed 2026-12-10, after 3 rounds of mockups) · **PR:** #32 · **Tag:** `progress/32-polish`

## Goal

The user tried #30 end to end and listed what still feels off: wording, uneven spacing, things that move, a
choppy countdown, and picking that should stay open while you two disagree. This PR fixes all of it before 1.0
goes live this weekend. Nothing new to build; every change is to a screen that already exists.

## Sketches

Real screenshots of the changes, made on a throwaway branch (`exp/polish-mockups`), laptop 1280 × 800, Noah
(this screen) and Sienna. Not yet built test-first: once agreed, the real branch gets the tests, then the code.

| #     | Screen                                                              | Shows                                                                                  |
| ----- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1     | ![](32-polish/01-home.png)                                          | P1, P2                                                                                 |
| 2     | ![](32-polish/02-photobooth.png)                                    | P3, P4, P5/P6 card lines                                                               |
| 3     | ![](32-polish/03-create.png)                                        | P5 (locally the bot check is a test stand-in that passes at once)                      |
| 4     | ![](32-polish/05-join-wrong-code.png)                               | P6                                                                                     |
| 5     | ![](32-polish/06-lobby.png)                                         | P7 (no local time), P8 (just "Noah"), P9, P10                                          |
| 6     | ![](32-polish/07-lobby-partner-ready.png)                           | P11, "Sienna selected Photobooth"                                                      |
| 7     | ![](32-polish/08a-layout-polaroid.png)                              | P37 (shorter Polaroid band; Grid reads as four in the list)                            |
| 8     | ![](32-polish/08-layout-differ.png)                                 | P12/P16: "Sienna is looking at Classic" (Classic is the shortcut)                      |
| 9     | ![](32-polish/08b-layout-partner-selected-other.png)                | P12: "Sienna selected Classic"; Noah can still Select Grid                             |
| 10    | ![](32-polish/08c-layout-both-selected-different.png)               | P12: both selected different ones → both cleared, "You both need to pick the same one" |
| 11    | ![](32-polish/09-layout-partner-selected.png)                       | P15 ("Sienna selected Grid", left-aligned)                                             |
| 12    | ![](32-polish/10-get-ready.png)                                     | P18 (no Back), P19, P36                                                                |
| 13    | ![](32-polish/11-shoot.png)                                         | P20 ("1/6", Snap), P25, P36                                                            |
| 14    | ![](32-polish/12-shoot-countdown.png)                               | P21 (Swap sides where it was), P22, P23                                                |
| 15    | ![](32-polish/13-shoot-preview.png)                                 | P24                                                                                    |
| 16    | ![](32-polish/14-pick.png)                                          | P26                                                                                    |
| 17    | ![](32-polish/14b-pick-partner-ready.png)                           | P35                                                                                    |
| 18    | ![](32-polish/15-style-differ.png)                                  | P14, P28, P29                                                                          |
| 19    | ![](32-polish/16-style-special-tab.png)                             | P27                                                                                    |
| 20    | ![](32-polish/17-style-partner-selected.png)                        | P29 ("Sienna selected Pink")                                                           |
| 21    | ![](32-polish/18-done-downloaded.png)                               | P30 (nothing to say: the reminder 12 px under the buttons)                             |
| 22    | ![](32-polish/18b-done-waiting.png)                                 | P30 ("Waiting for Sienna")                                                             |
| 23    | ![](32-polish/18c-done-partner-wants-lobby-before-download.png)     | P30 (Sienna's screen before she downloads)                                             |
| 24    | ![](32-polish/19-leave-room.png)                                    | P34                                                                                    |
| 25    | ![](32-polish/download-grid.jpg)                                    | P31 (the downloaded Grid card)                                                         |
| R4.1  | ![](32-polish/r4-01-room-ended.png)                                 | P38                                                                                    |
| R4.2  | ![](32-polish/r4-03-create.png)                                     | P40, P41                                                                               |
| R4.3  | ![](32-polish/r4-04-join-typing-0-and-1.png)                        | P39 (typing 0 and 1: still \"6 characters\")                                           |
| R4.4  | ![](32-polish/r4-05-join-pressed.png)                               | P39 (on Join)                                                                          |
| R4.5  | ![](32-polish/r4-06-lobby-alone.png)                                | P41, the outline fix                                                                   |
| R4.6  | ![](32-polish/r4-08-code-copied.png)                                | P43                                                                                    |
| R4.7  | ![](32-polish/r4-11-done-lobby-vs-again.png)                        | P42                                                                                    |
| R4.8  | ![](32-polish/p-03-code-half-sinks.png)                             | P43, P44 (press down)                                                                  |
| R4.9  | ![](32-polish/p-07-lobby-pill-shrinks.png)                          | P44 (shrink)                                                                           |
| R4.10 | ![](32-polish/p-11-get-ready-1-by-1-gold-ring.png)                  | P44 (gold ring), P45                                                                   |
| R4.11 | ![](32-polish/p-14-pick-bigger-photos.png)                          | P47                                                                                    |
| R4.12 | ![](32-polish/s-1-light-layout-differ-Noah-Grid-Sienna-Classic.png) | P44 (just dots when not shared)                                                        |
| R4.13 | ![](32-polish/s-2-dark-layout-both-classic.png)                     | P44 (the ring when shared)                                                             |
| R4.14 | ![](32-polish/x-02-preview-open-shoot-stopped.png)                  | P46                                                                                    |

## Promises

Wording rule for this PR (W): **no full stop at the end of any line we change**, and no "…" after "Waiting for".

### Home page

- **P1.** Under the Magnolia logo: "Be together, wherever" and then "Pick an activity, share your code, have fun".
  The footer says "made for connection" with the pink heart after it.
- **P2.** The activity cards:
  | Card | Name                               | Line                                       |
  | ---- | ---------------------------------- | ------------------------------------------ |
  | 1    | Photobooth                         | Create memories with a digital photo strip |
  | 2    | Doodle (was Draw Together)         | Draw on the same page at the same time     |
  | 3    | Word Chain (replaces Questions)    | Coming soon                                |
  | 4    | Colour Match (replaces Mini-games) | Coming soon                                |
  - Doodle, Word Chain and Colour Match are greyed "Coming soon" and can't be opened or picked
    (on the home page and in the lobby, and the room refuses them as today).
  - Negative: "Questions", "Mini-games" and "Draw Together" appear nowhere.

### Photobooth page

- **P3.** The description under "Photobooth": "Photo strip, photo card, never let this moment slip, never be
  apart".
- **P4.** The card behind the strip is a **2 cut** (two photos, one above the other), each photo split down the
  middle with the dotted line like every real photo; the two people in it have **different faces and poses**
  from the ones on the strip.
- **P5.** Create: the card says "Get a code to send to your partner"; the window's description loses its full
  stop; the button says **Create** ("Creating…" while busy); no help line under the name; "Checking you're a
  person…" sits where that help line was (under the name, above the button), never under the button. The empty
  name box shows the example **"e.g. Noah"**.
- **P6.** Join: the card says "Enter your code and be with your person"; the window's description loses its full
  stop; the code box's hint is just **"6 characters"**; it never lists the characters codes leave out; a wrong
  code says **"No room with that code, check with your partner"** (plus the tries left, as today); no help line
  under the name; the button says **Join** ("Checking…" while busy). The empty name box shows **"e.g. Sienna"**.
  - Attack: the hint and errors say nothing about which characters are used (the 5-tries limit is unchanged).

### Lobby

- **P7.** Local time is **off** until you turn it on (your choice is still remembered on this device); no help line
  under the switch.
- **P8.** Your tag shows **just your name** ("Noah"), or "You" until you give one. Screen readers hear "Noah (you),
  edit your name and colour (Pink)": it starts with what it shows (#15 P5) and still says it's yours.
- **P9.** Photobooth's lobby description: "Take photos together, pick your favourites, create memories to keep".
- **P10.** The list's spacing is **even in every state**: the visible gap between any two neighbouring activities
  is the same (within 1 px) whether one is picked by you, by both, by nobody, or Random is rolling.
- **P11.** Under the Ready button, the gap to "Waiting for Sienna" looks the same as the gaps above it (the button's
  raised edge no longer eats into it). The list and the panel stay **the same height**.
- **P12.** Picking while you differ (the lobby, Layout and Style alike). (In the lobby only one activity can be
  picked today, so it shows on Layout and Style first.)
  - You can **Select your own pick even while you differ**. Under the button your partner's pick shows as
    "**Sienna is looking at Classic**", or "**Sienna selected Classic**" once they've selected it. Its name is a shortcut:
    click "Classic" to switch to it (no separate "Go to" button).
  - Changing your pick clears **your** Select only (your partner's stays, for their own pick).
  - If you've **both selected different ones**, both Selects clear and both see "**You both need to pick the same
    one**" (with "Sienna is looking at Classic" under it), until either of you picks or selects again.
  - The room does this (not the browser): a Select names your own pick and only counts for it; you move on only
    when you both selected the same one.

### Layout

- **P13.** The layout lines: Classic "Four photos in a tall strip, the tried and true"; Grid "Four photos in a
  2x2 card, room for every pose"; 2 cut "Your two favourites, one above the other"; Polaroid "Instant photo,
  instant memories". The numbers read "**6 taken**" and "**4 kept**".
- **P14.** The big preview always shows **your own pick**, never your partner's.
- **P15.** Select / Deselect and the line under it are **left-aligned** with the heading and options (phones:
  full width, as today). When your partner has selected, it says "**Sienna selected Grid**" (not "is ready").
- **P16.** Layout follows P12.
- **P17.** The gap under Select matches the others (as P11).

### Shoot

- **P18.** No going back to Layout from the shoot: no Back button, no back link in the steps bar, and the room
  refuses a "step back" from the shoot too.
- **P19.** In 1 by 1, the line reads "**4 photos, taken when you're ready, 3s countdown**" (the photo count and the
  timer's seconds). The timer mode line is unchanged apart from W.
- **P20.** "Photo 1 of 4" becomes "**1/4**". The button **Take photo** becomes **Snap**. Waiting reads "Waiting
  for Sienna" (or "Waiting for your partner" without a name).
- **P21.** Nothing moves: Swap sides, the cameras, the photo slots and the heading stay put (within 1 px) when you
  press Snap, during the countdown and after it. The status line and the countdown bar always keep their space.
- **P22.** The countdown bar drains **smoothly**, in one sweep from full to empty over the whole countdown (not a
  jump every second). With reduced motion it's a still bar, as today.
- **P23.** The countdown bar sits in the empty line under "1/4" (16 px under it instead of ~37 px), so the gap is
  about half. That line no longer says "Next photo in 5": the bar and the 3-2-1 show it (screen readers still
  hear "Photo 2 of 6 in 3").
- **P24.** The photo previews are **bigger**: the slots 9 → 12 rem wide (2 columns: 13 → 17 rem), the clicked photo
  18 → 24 rem. The cameras shrink a little to make room (at 1280 px wide: 704 → 608 px), the same on Get ready and
  the shoot.
- **P25.** On small cameras (Shoot, Pick, Style, Done) the name tag and the mic/camera buttons are slightly
  **smaller** (laptops: tag and buttons 36 → 30 px; phones are already small). The lobby and Layout keep the big
  ones.

### Pick

- **P26.** Each photo in the list says **which slot it's in** ("1/4", "3/4") instead of "On the card", and shows
  the dot of whoever placed it, top left (the card's slots keep their dots too).

### Style

- **P27.** The tabs are **Classic** and **Special**.
- **P28.** Each style shows its colour as a **rounded square** (not a circle, so it isn't mistaken for the people's
  dots); your pick has a yellow outline. (Card thumbnails were tried in the mockups: too small to tell apart.)
- **P29.** Style's button is **Select** / **Deselect** (was Done / Not done) and follows P12 ("Sienna selected
  Pink"); left-aligned as P15.

### Done

- **P30.** Done: **every gap under a button is the same** (12 px past its edge: Download → Lobby / Again, Download →
  "Sienna wants to go back to the lobby", Lobby / Again → "Waiting for Sienna", any button → the reminder), and
  lines of text sit close together (4 px), left-aligned. The reminder reads "_Don't forget to download your card_" (or
  "strip" for Classic), in italics. The empty status line under Download takes no room unless it has something to
  say (e.g. "Making your card…").
- **P34.** Leave room asks "**Leave room**": "Are you sure you want to leave this room? You can come back with the
  code while the room is open." (Stay / Leave, as today.)

- **P35.** Pick: the photos → Next, and Next → its line ("Sienna is ready"), are the same gap (11 px).
- **P36.** Shoot / Get ready: the buttons sit a little further under the cameras (20 px instead of 12 px).

### The card

- **P37.** Polaroid's band under the photo is shorter (10% of the card's width instead of 13%). Small layout
  drawings (the Layout list) give each photo a thin white edge, so Grid reads as four photos (its real gaps are
  under a pixel at that size).

- **P31.** Grid's downloaded card: the **gaps between its four photos are half** the outside edge (51 px; the edge
  stays ~102 px), and every photo is still exactly 1920 × 1080 (#27 P4).

### Round 4 (after the user tried the PR)

- **P38.** "This room has ended" shows only that title and a yellow **Back** to the home page: no arrow, no other
  buttons, no text. (The other end screens keep theirs.)
- **P39.** The Join code box always says "**6 characters**" while you type, whatever you type (0, O, 1, I…). Pressing
  Join with something that can't be a code says "**No room with that code, check with your partner**", the same as
  the room's answer for a wrong code, without asking the room.
  - Attack: nothing on screen tells a guesser which characters codes use, or that a code is too short.
- **P40.** Your name's help line is "**Optional**" (no "(optional)" beside the label), in Create and Join; the bot
  check line follows it.
- **P41.** Words: Create's window "Get a code to send to your partner"; the Photobooth page's Create card "Get a code
  and share with your partner"; alone in the lobby "Send your partner the room code to start"; Photobooth's lobby
  line "Take photos together, pick your favourites, and create memories to keep"; the top bar's **Leave** (screen
  readers still hear "Leave room").
- **P42.** Done: if one of you chose Lobby and the other presses Again (or the other way round), both are cleared and
  both see "**You both need to pick the same one**" (the same red line as Layout and Style); the room does this.
- **P43.** The room chip is two buttons: the code copies just the code ("✓ Code copied"), the link icon the whole link
  ("✓ Link copied"); each sinks on its own when pressed; the copied pill is yellow with the same 4 px edge.
- **P44.** How things react, everywhere:
  - **Press down** (sinks by its edge): buttons that do something (Create, Join, Ready, Select, Snap, Continue, Stop,
    Next, Download, Lobby, Again, Swap sides, Back, the chip's halves, ☾).
  - **Shrink** (a little smaller, keeping its edge): things you choose from or open (the home and Photobooth cards,
    the lobby's, Layout's and Style's pills, Style's tabs, Get ready's timer and 1 by 1, Pick's photos and slots).
  - **Gold ring** for "selected": a pick you both share (lobby, Layout, Style); 1 by 1 when on; the shoot's photo
    shown big. No yellow fill for these, and a pick that's only one of yours shows just the dots.
  - **Quiet links** (darker on hover, nothing else): All activities, Leave, the underlined shortcut in "Sienna is
    looking at Classic" (normal weight).
  - **Hover tint** on everything pressable (not disabled or Coming soon), only with a mouse: a little darker; in
    dark mode a little lighter, but yellow gets a deeper yellow. The mic and camera buttons on your video lift
    like your tag.
  - **Every edge is 4 px**, so nothing grows when it turns yellow (Ready → Not ready, the copied chip).
- **P45.** 1 by 1's icon is a hand pointing up with one finger.
- **P46.** The shoot: tapping a photo shows it big with a gold ring; during a Timed run it also stops the shoot, like
  Stop. **Stop and tapping a photo both keep the newest photo:** if it's less than 1 s old, the stop goes to the room
  once it's 1 s old (the room only keeps photos that old, so both of you have it, #17 P21); your countdown freezes
  at once. Pressing Snap, Continue or Ready, or the shoot carrying on, closes the big photo. After the last photo
  you go straight to Pick, as before. (Both screens freezing at once is #33.)
- **P47.** Pick's photo list is two to a row (bigger photos, about 160 px wide at 1280 px).

### Housekeeping

- **P32.** The dark-mode script writes its storage key as plain text (fixes code-scanning alert #8); dark mode
  behaves as before (reads only "light" / "dark").
- **P33.** DEVLOG gets #30's merge date (2026-12-10).

## Not in scope

The landing page (after 1.0), the relay, deploying, a watermark on the card, real Doodle / Word Chain / Card
Streak / Colour Match.

## Decisions

| Question                               | Answer (and who decided)                                                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Show mockups before building?          | Yes: real screenshots from a throwaway branch, then tests first on the real branch (the user, 2026-12-09)                                |
| Grid border                            | Slim the gaps between photos, keep the outside edge (the user)                                                                           |
| Noah / Sienna: typed in or an example? | Grey example in the empty box (my guess; say if you want them typed in)                                                                  |
| "Partner selected x" wording           | Their name and pick: "Sienna selected Grid" (my guess)                                                                                   |
| Local time default                     | Off (the user; reverses #30's "on")                                                                                                      |
| Back from the shoot                    | Never, even before the first photo; the room refuses it too (the user)                                                                   |
| Code hint                              | "6 characters" only; don't list the left-out characters (the user: it tells attackers too much)                                          |
| New activities                         | Word Chain and Colour Match, "Coming soon": four in all (the user; Card Streak dropped after the mockups)                                |
| Different picks                        | Select still works; both selecting different ones clears both and says so; the pick's name is the shortcut (the user, after the mockups) |
| Style's colours                        | Rounded squares, not card thumbnails (the user: thumbnails were hard to tell apart)                                                      |

## Cost and abuse (the 5 questions)

- **Cost:** no new messages; "Select while you differ" reuses the existing ready message under its 250 ms gap.
  Nothing new to store. Free.
- **Finding things:** the join hint gives away less than before. Codes and the 5-tries limit are unchanged.
- **Bothering the partner:** pressing Select on a different pick resets both to not ready. Select has no gap of
  its own (two Selects at the same instant must both count), so a modified browser could re-select every 50 ms
  and keep clearing its partner's Select and flickering the clash line, within the room's message budget (20 a
  second, 1,000 an hour per seat). It can't move anyone on, cost anything or reach anyone else; the honest app
  sends one per click. Accepted for 1.0 (the partner can leave); if it's ever abused, a 250 ms per-seat Select gap
  on the lobby, Layout and Style (the independent review's suggestion).
- **Growth:** nothing new on the server.
- **Many at once:** both press Select on different picks at the same instant → the room handles them one at a
  time; the second sees the first's different pick and clears both, with the clash (tested). A Select names the
  pick it was for, so a late one for an old pick doesn't count.

## Test plan

| Promise                                       | Tests                                                                |
| --------------------------------------------- | -------------------------------------------------------------------- |
| P1–P3, P5, P6, P9, P13, P19, P20, P26, P27, W | web unit tests (the exact text)                                      |
| P2 coming soon not pickable                   | web unit + realtime (refused)                                        |
| P4                                            | web unit (2 cut, split line, different faces) + look screenshot      |
| P7, P8                                        | web unit (default off; tag text; screen-reader name)                 |
| P10, P11, P15, P17, P21, P23–P25, P30         | e2e measurements (gaps, alignment, nothing moves) + look screenshots |
| P12, P16, P29                                 | realtime (both select different → reset) + e2e (two people)          |
| P14, P28                                      | web unit                                                             |
| P18                                           | realtime (step-back refused on Get ready) + web unit (no Back)       |
| P22                                           | web unit (one animation across the whole countdown)                  |
| P31                                           | shared (gap 51, edge 102, photos 1920 × 1080)                        |
| P32                                           | web unit (script contains the key literally, still only light/dark)  |

## Changes

- 2026-12-09: drafted from the user's list after trying #30.
- 2026-12-09: screenshots from the mockup branch; while checking them: the lobby's five activities pushed the panel
  off an 800 px screen (cameras 1 rem shorter), the style thumbnails' "your pick" ring was invisible (now an
  outline), and the small tags were showing on Layout too (now Shoot onwards only).
- 2026-12-10: the user's corrections after trying the mockups: four activities (Card Streak dropped); "e.g." names;
  Select works while you differ, both selecting different ones clears both with "You both need to pick the same
  one"; the pick's name is the shortcut; Style back to colour squares, its button Select; Done spacing and "Don't
  forget to download your card"; Leave room's new text (P34).
- 2026-12-10: round 3: "is looking at" (not "picked": too close to "selected"); Polaroid's band shorter; the Grid
  drawing reads as four; the shoot's buttons further from the cameras; Pick's and Done's gaps even (P35–P37).
- 2026-12-10: the independent review: your pick's outline in the lobby never drew (Tailwind's `outline-none`
  cancelled it; fixed, with a test); Random and a partner leaving now clear the clash; the shoot's controls wrap on
  a phone instead of scrolling sideways (a 390 px test); "1/6" is read as "Photo 1 of 6"; the cost section's claim
  that a gap stops Select spam was wrong (corrected).
- 2026-12-10: round 4, after trying the PR, with its own mockups (`exp/polish-round4`): P38–P47 (the ended page;
  codes say nothing while you type; "Optional"; wording; Lobby vs Again is a clash; the chip copies the code or the
  link; one rule for how things react: press down, shrink, gold ring, quiet links, a hover tint, 4 px edges;
  the pointing hand; the shoot's big photo stops a Timed run and keeps the newest photo; bigger Pick photos).
  Freezing both screens at once on a stop became #33 (the user wants it in 1.0).
