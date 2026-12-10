# #32: Polish before 1.0: wording, spacing, picking while you differ, a steadier shoot

**Status:** Draft · **PR:** #32 · **Tag:** `progress/32-polish`

## Goal

The user tried #30 end to end and listed what still feels off: wording, uneven spacing, things that move, a
choppy countdown, and picking that should stay open while you two disagree. This PR fixes all of it before 1.0
goes live this weekend. Nothing new to build; every change is to a screen that already exists.

## Sketches

Screenshots of the changes made on a throwaway branch (`exp/polish-mockups`), before and after, in
`32-polish/`. Each one is listed under the promise it shows.

## Promises

Wording rule for this PR (W): **no full stop at the end of any line we change**, and no "…" after "Waiting for".

### Home page

- **P1.** Under the Magnolia logo: "Be together, wherever" and then "Pick an activity, share your code, have fun".
  The footer says "made for connection" with the pink heart after it.
- **P2.** The activity cards:
  | Card | Name | Line |
  | --- | --- | --- |
  | 1 | Photobooth | Create memories with a digital photo strip |
  | 2 | Doodle (was Draw Together) | Draw on the same page at the same time |
  | 3 | Word Chain (replaces Questions) | Coming soon |
  | 4 | Card Streak (replaces Mini-games) | Coming soon |
  | 5 | Colour Match (new) | Coming soon |
  - Doodle, Word Chain, Card Streak and Colour Match are greyed "Coming soon" and can't be opened or picked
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
  name box shows the example **Noah**.
- **P6.** Join: the card says "Enter your code and be with your person"; the window's description loses its full
  stop; the code box's hint is just **"6 characters"**; it never lists the characters codes leave out; a wrong
  code says **"No room with that code, check with your partner"** (plus the tries left, as today); no help line
  under the name; the button says **Join** ("Checking…" while busy). The empty name box shows **Sienna**.
  - Attack: the hint and errors say nothing about which characters are used (the 5-tries limit is unchanged).

### Lobby

- **P7.** Local time is **off** until you turn it on (your choice is still remembered on this device); no help line
  under the switch.
- **P8.** Your tag shows **just your name** ("Noah"), or "You" until you give one. (What screen readers hear still
  starts with "You", so it's clear it's yours.)
- **P9.** Photobooth's lobby description: "Take photos together, pick your favourites, create memories to keep".
- **P10.** The list's spacing is **even in every state**: the visible gap between any two neighbouring activities
  is the same (within 1 px) whether one is picked by you, by both, by nobody, or Random is rolling.
- **P11.** Under the Ready button, the gap to "Waiting for Sienna" looks the same as the gaps above it (the button's
  raised edge no longer eats into it). The list and the panel stay **the same height**.
- **P12.** While you two disagree, **Ready stays clickable** (it's the "Select" of the lobby): your partner's pick
  shows as "Sienna wants Doodle". If you both press it on different picks, both go back to not ready and see
  "Choose the same one to start". (Agreeing then pressing works as today.)

### Layout

- **P13.** The layout lines: Classic "Four photos in a tall strip, the tried and true"; Grid "Four photos in a
  2x2 card, room for every pose"; 2 cut "Your two favourites, one above the other"; Polaroid "Instant photo,
  instant memories". The numbers read "**6 taken**" and "**4 kept**".
- **P14.** The big preview always shows **your own pick**, never your partner's.
- **P15.** Select / Deselect and the line under it are **left-aligned** with the heading and options (phones:
  full width, as today). When your partner has selected, it says "**Sienna selected Grid**" (not "is ready").
- **P16.** Select stays clickable while you differ, as P12: "Sienna wants Grid"; both selecting different ones →
  both back to not selected, "Choose the same layout to start".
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
- **P23.** The gap between the bar and "1/4" is about **half** what it is now (from ~28 px to ~12 px).
- **P24.** The photo previews are **bigger** (the cameras shrink a little if needed to fit, but stay one size on
  Get ready and the shoot).
- **P25.** On small cameras (Shoot, Pick, Style, Done) the name tag and the mic/camera buttons are slightly
  **smaller** (tag 28 → 24 px tall, buttons 36 → 30 px).

### Pick

- **P26.** Each photo in the list says **which slot it's in** ("1/4", "3/4") instead of "On the card", and shows
  the dot of whoever placed it, top left (the card's slots keep their dots too).

### Style

- **P27.** The tabs are **Classic** and **Special**.
- **P28.** Each style choice is a **small picture of your card** in that style (your layout, your photos), not a
  colour circle.
- **P29.** Select/Done stays clickable while you differ, as P16 ("Sienna wants Pink"); the line under it reads
  "Sienna selected Pink"; left-aligned as P15.

### Done

- **P30.** Lobby / Again sit **closer** to Download (16 px instead of ~40 px), and "Download before you leave" sits
  closer to them; "Waiting for Sienna" is **left-aligned**.

### The card

- **P31.** Grid's downloaded card: the **gaps between its four photos are half** the outside edge (51 px; the edge
  stays ~102 px), and every photo is still exactly 1920 × 1080 (#27 P4).

### Housekeeping

- **P32.** The dark-mode script writes its storage key as plain text (fixes code-scanning alert #8); dark mode
  behaves as before (reads only "light" / "dark").
- **P33.** DEVLOG gets #30's merge date (2026-12-10).

## Not in scope

The landing page (after 1.0), the relay, deploying, a watermark on the card, real Doodle / Word Chain / Card
Streak / Colour Match.

## Decisions

| Question | Answer (and who decided) |
| --- | --- |
| Show mockups before building? | Yes: real screenshots from a throwaway branch, then tests first on the real branch (the user, 2026-12-09) |
| Grid border | Slim the gaps between photos, keep the outside edge (the user) |
| Noah / Sienna: typed in or an example? | Grey example in the empty box (my guess; say if you want them typed in) |
| "Partner selected x" wording | Their name and pick: "Sienna selected Grid" (my guess) |
| Local time default | Off (the user; reverses #30's "on") |
| Back from the shoot | Never, even before the first photo; the room refuses it too (the user) |
| Code hint | "6 characters" only; don't list the left-out characters (the user: it tells attackers too much) |
| New activities | Word Chain, Card Streak, Colour Match, all "Coming soon" (the user) |

## Cost and abuse (the 5 questions)

- **Cost:** no new messages; "Select while you differ" reuses the existing ready message under its 250 ms gap.
  Nothing new to store. Free.
- **Finding things:** the join hint gives away less than before. Codes and the 5-tries limit are unchanged.
- **Bothering the partner:** pressing Select on a different pick resets both to not ready; it's the same message
  as Ready, so the existing per-seat gap stops spamming.
- **Growth:** nothing new on the server.
- **Many at once:** both press Select on different picks at the same instant → the room handles them one at a
  time; the second sees the first's different pick and resets both (tested).

## Test plan

| Promise | Tests |
| --- | --- |
| P1–P3, P5, P6, P9, P13, P19, P20, P26, P27, W | web unit tests (the exact text) |
| P2 coming soon not pickable | web unit + realtime (refused) |
| P4 | web unit (2 cut, split line, different faces) + look screenshot |
| P7, P8 | web unit (default off; tag text; screen-reader name) |
| P10, P11, P15, P17, P21, P23–P25, P30 | e2e measurements (gaps, alignment, nothing moves) + look screenshots |
| P12, P16, P29 | realtime (both select different → reset) + e2e (two people) |
| P14, P28 | web unit |
| P18 | realtime (step-back refused on Get ready) + web unit (no Back) |
| P22 | web unit (one animation across the whole countdown) |
| P31 | shared (gap 51, edge 102, photos 1920 × 1080) |
| P32 | web unit (script contains the key literally, still only light/dark) |

## Changes

- 2026-12-09: drafted from the user's list after trying #30.
