# #30: The new look (Fusion): every screen restyled, with dark mode

**Status:** Implemented in #30 (rounds 1–3) · **PR:** #30 · **Tag:** `progress/30-ui-revamp`

## Goal

Magnolia goes live this weekend (1.0). Today it looks like a prototype: hard black outlines, Inter, one style per
screen. This PR gives every screen the look the user chose over 9 rounds of mockups ("Fusion", on the throwaway
branch `exp/ui-directions`, round 9): soft lilac surfaces on the graph paper, yellow pressable buttons, rounded
pills, a frosted top bar, a halo that pulses when someone talks, plus **dark mode**. Behaviour stays the same
except where a promise below says otherwise.

## Words

- **Tag:** the pill on a video with the person's colour dot and name.
- **Halo:** the coloured ring around each video, in that person's colour.
- **Tag menu:** the small panel your own tag opens (name, colour, local time; on phones also mic and camera).
- **Token:** a named colour (e.g. `--primary`) that components use instead of a raw colour, so dark mode is just a
  second set of values.

## Sketches

Screenshots of the agreed mockups (round 9, `exp/ui-directions`), so the promises can be read against the real
picture. The mockups have 9 pretend activities so the group tabs and Random show; in 1.0 the list is the real 4,
and the tabs and Random stay hidden (P16, P17). Screens the mockups didn't cover keep a drawing.

**1. The lobby, together** (laptop, light and dark). Frosted top bar; halos (Sam is talking: full colour,
pulsing); local times; the list in the lilac well, the panel the same height; no visible heading.

![The lobby, together](30-ui-revamp/lobby-together.png)
![The lobby, together, dark](30-ui-revamp/lobby-together-dark.png)

**2. You don't agree:** your dot on yours, Sam's dot on theirs; the panel still describes yours, with "Go to
Sam's pick".

![Different picks](30-ui-revamp/lobby-disagree.png)

**3. Alone:** a dashed "Waiting for your partner…" box; no Ready, "Send your partner the link (top right) to
start".

![The lobby, alone](30-ui-revamp/lobby-alone.png)

**4. Camera off:** the same simple person, as a soft outline in their colour, with a "Camera off" badge.

![Camera off](30-ui-revamp/camera-off.png)

**5. Your tag:** on hover it lifts and the ✎ slides out; it opens the tag menu (name, colour, local time).

![Your tag on hover](30-ui-revamp/tag-hover.png)
![The tag menu](30-ui-revamp/tag-menu.png)

**6. The room code is the copy button:** pressed, it turns yellow, "✓ Link copied".

![Link copied](30-ui-revamp/link-copied.png)

**7. Random, mid-roll** (shown once 2+ activities are available): the highlight runs through the list, slowing
down.

![Random rolling](30-ui-revamp/random-rolling.png)

**8. Phone (390 px):** no time and no buttons on the videos; the tag menu also has Mic and Camera.

<img src="30-ui-revamp/lobby-phone.png" width="300" alt="The lobby on a phone"> <img src="30-ui-revamp/tag-menu-phone.png" width="300" alt="The tag menu on a phone">

**9. Done:** "Your card is ready" or "Your strip is ready", Download, then Lobby and Again; "Download before you
leave".

![Done, a card](30-ui-revamp/done-card.png)
![Done, a strip](30-ui-revamp/done-strip.png)
![Done, dark](30-ui-revamp/done-dark.png)

<img src="30-ui-revamp/done-phone.png" width="300" alt="Done on a phone">

**10. In an activity** (not mocked): the steps sit in the middle of the same top bar.

```
 │  Magnolia     (1 Layout)(2 Shoot)(3 Pick)(4 Style)(5 Done)    ⇥ Leave room  [ XAP-62S 🔗 ] (☾) │
```

**11. Layout, Shoot, Pick, Style** (not mocked): same layouts as today, restyled: panels are white rounded cards
with a lilac edge, choices are pills/tiles with the yellow "selected" look, main buttons the yellow pressable
button, secondary ones lilac. Screenshots of each, light and dark, at both widths, go to you while building.

**12. Home and the Photobooth page** (not mocked): same content and layout as today (the new landing page comes
after 1.0), restyled: Caveat logo, Nunito text, activity cards as Fusion cards, the Create and Join dialogs as
shadcn dialogs.

## Promises

**The look**

- **P1. Tokens, light and dark.** Every colour in the app comes from named tokens, shadcn's names plus four of our
  own, with these values (from the mockups):

  | Token                                  | Light           | Dark          | Used for                           |
  | -------------------------------------- | --------------- | ------------- | ---------------------------------- |
  | `--background`                         | `#ffffff`       | `#1c1830`     | the paper                          |
  | `--foreground`                         | `#2a2340`       | `#f4f1ff`     | text                               |
  | `--muted-foreground`                   | `#6e6788`       | `#b3abd1`     | quiet text                         |
  | `--card` / `--popover`                 | `#ffffff`       | `#231e3a`     | panels, menus                      |
  | `--secondary` / `--accent`             | `#f1edff`       | `#2a2445`     | lilac buttons, chips               |
  | `--muted` (the well)                   | `#f6f3ff`       | `#18142b`     | the activity list's well           |
  | `--border` / `--input`                 | `#e4ddff`       | `#3d3561`     | outlines                           |
  | `--edge` (ours)                        | `#d6ccff`       | `#120f22`     | the pressable "lip" under buttons  |
  | `--primary`                            | `#ffd43b`       | `#ffd43b`     | the yellow main button, "selected" |
  | `--primary-foreground`                 | `#2a2340`       | `#2a2340`     | text on yellow                     |
  | `--primary-edge` (ours)                | `#e0ad00`       | `#e0ad00`     | the yellow button's lip            |
  | `--ring`                               | `#7c5cff`       | `#b9a6ff`     | keyboard focus                     |
  | `--grid-minor` / `--grid-major` (ours) | violet 6% / 11% | white 4% / 8% | the graph paper (24 px / 120 px)   |

  The 8 person colours are unchanged. Text and controls pass WCAG AA contrast in both themes (the axe check).
  - Negative: no raw hex colours in components (a lint-style unit test scans `apps/web/src`; the person colours
    and the card's own drawing code are the only allowed exceptions).

- **P2. Type.** Nunito for everything; Caveat only for the "Magnolia" logo (and the card's logo, unchanged); the
  room code in Atkinson Hyperlegible (so 0/O and 1/I/l can't be confused).
- **P3. Press.** Buttons have a lip under them (3–5 px) and sink by it when pressed; with reduced motion they
  still change, without moving.
- **P4. shadcn components.** shadcn/ui (Radix underneath) is set up in `apps/web` (`components.json`, preset
  nova, our tokens), added with the shadcn CLI, not hand-written. Used where it adds something we didn't have:
  the **Popover** (the tag menu: focus moves in, Esc and clicking outside close it, focus returns to your tag).
  Our own buttons, inputs and the `<dialog>`-based Dialog stay (restyled with the tokens): they already meet the
  accessibility rules and have their tests; see Changes.

**Dark mode**

- **P5. Follows your device, and a switch.** The first visit follows the device's setting; the ☾/☀ button in the
  top bar (and on the home and Photobooth pages) switches it and is remembered on this browser
  (`magnolia:theme`). No flash of the wrong theme on load (the theme is set before the page paints).
  - Boundary: a remembered choice wins over the device; clearing it follows the device again.
  - Every screen in this spec, in both themes, passes the axe check.

**The top bar**

- **P6. One frosted bar** (sketch 1) on every room screen: about 64 px tall, the logo with room to breathe, sticky
  at the top, blurred see-through background. Leave room keeps its question ("Leave the room?", Stay / Leave).
- **P7. The room code is the copy button.** One button showing "Room XAP-62S" and a link icon; pressing it copies
  the **room link** (which has the code in it), and the whole button turns yellow with "✓ Link copied" for 1.6 s
  (announced to screen readers: "Invite link copied"). Its name for screen readers: "Room XAP-62S: copy the invite
  link". Replaces today's two buttons (Copy code, Copy link), in the lobby and in activities.
  - Negative: if copying is refused by the browser, it says "Couldn't copy" and shows the link to copy by hand
    (checked against today's behaviour when building; kept if it exists, added if not).

**Videos**

- **P8. The halo.** Each video has a 5 px ring in that person's colour (pale when quiet); while they talk it turns
  full colour and gently pulses (about once a second) with a soft glow. With reduced motion: a steady, stronger
  ring, no pulse. Speaking is detected exactly as today.
- **P8b. Camera off** (sketch 4): instead of the text on a dark box, the same simple person outline as the
  mockups, in a soft tint of that person's colour, with a small "Camera off" badge (named "Your camera is
  off" / "Sam's camera is off" for screen readers, as today).
- **P9. Your tag shows it can be edited.** In the lobby, your own tag is a button: on hover it lifts 1 px and a
  ✎ slides out; on touch screens the ✎ always shows; keyboard focus shows it too. It opens the tag menu (sketch
  4). Outside the lobby your tag is not editable (as today).
- **P10. The tag menu holds your name and colour.** Name (max 24 characters, cleaned as today) and the 8 colours
  (your partner's crossed out, as today) move from the tag's inline edit and the brush button into this one menu.
  The brush button goes. Changes apply as you type/tap (rate limit unchanged: one colour message per 250 ms). Esc or
  a click outside closes it and focus returns to your tag.
- **P11. Your local time.** Each video shows that person's local time ("☾ 21:40" in the evening, "☀ 08:40" in the
  morning) in its top-right corner on laptops (not on phones). **On by default**; "Show my local time" in your tag
  menu turns yours off on both screens. What's shared is only your **UTC offset in minutes** (e.g. +540), never a
  city or time-zone name; your partner's browser works out the time. The setting is remembered on this browser.
  - Attack: an offset outside −720…+840 or not a whole number of minutes is refused by the room (the message is
    ignored and the time isn't shown).
  - Cost: one small message when you join and when you change it (no ticking messages: each browser runs its own
    clock).
- **P12. Phones (under 640 px).** No time and no mic/camera buttons on the videos; a small mic-off badge on a
  video whose mic is off; press and hold your own video (500 ms) or tap your tag for the tag menu, which then also
  has Mic and Camera buttons.

**The lobby**

- **P13. No visible heading.** "What shall we do?" stays as the page's heading for screen readers only (and labels
  the activity list).
- **P14. The list and the panel.** The activities as pills, two per row, in the lilac well, left; on the right the
  panel: "You picked" / "You both picked", the activity's icon and name, a two-line description, "The two of you"
  and how long, then the action and its status line. The well and the panel are the same height on a laptop; at
  1280 × 800 the whole lobby fits without scrolling (as today).
- **P15. Each of you picks (your dot, Sam's dot).** Replaces today's one shared choice.
  - Each person has their own pick, shown as their colour dot on that pill (both dots, and the pill turns yellow,
    when you agree). Anyone can pick any activity on the list, including "Coming soon" ones (to read about them).
  - **Joining starts on the host's pick:** when your partner arrives, their pick starts as yours (the host's).
  - **You agree** (same pick): the panel says "You both picked" and shows **Ready** ("Coming soon", disabled, for
    one that isn't available). Both Ready, on the same available activity, starts it (as today).
  - **You don't agree:** the panel still describes _your_ pick, and instead of Ready shows **"Go to Sam's pick:
    Questions →"** (it changes your pick to theirs), with "Pick the same activity to start" under it.
  - Changing your pick clears your own Ready and your partner's (as a new choice does today).
  - Attack: a pick that isn't on the list is refused by the room; a Ready for an activity that isn't available, or
    when the two picks differ, is refused; a Ready for a pick you've since changed doesn't count.
  - Many at once: both change picks at the same instant: the room applies them in order (the half-second gap, as
    today); the activity only starts if, after the second Ready, both picks are the same.
- **P16. Group tabs, shown once there are 7 or more activities.** All (first, open by default), Make (Photobooth,
  Draw Together), Play (Mini-games), Spend time (Questions); each tab shows the dots of whoever's pick is in it.
  Hidden while there are fewer than 7 (today 4): the list is just All. The rule is one number in the activity list
  file, so adding activities turns the tabs on without new code.
  - Boundary: 6 activities → no tabs; 7 → tabs.
- **P17. Random, shown once 2 or more activities are available.** A "Random" button on the tabs' row. Pressing it:
  the **room** picks one of the available activities (not the one you're both on, when there's another), sets
  **both** picks to it and clears both Readys; both screens jump to All and play the same roll: a highlight runs
  through the activities, slowing down over about 2.5 s, and lands on it ("Random picked Draw Together for you
  both", announced). You both still press Ready. With reduced motion it lands at once. Hidden while fewer than 2
  are available (today 1).
  - Attack / abuse: the room chooses (a hacked client can't pick the result); one roll per room every 3 s (extra
    presses are ignored); picks and Ready are paused for both while a roll plays.
  - Boundary: exactly 2 available → shown, and it always lands on the other one; 1 → hidden, and the room refuses
    a roll.

**Done**

- **P18. "Your card is ready" or "Your strip is ready"**, from the layout chosen (4-cut is a strip; Grid,
  Polaroid and the others are cards). "Style your card" / "Style your strip" likewise on the Style step.
- **P19. Lobby and Again.** The buttons are "Lobby" and "Again" (today "Back to lobby" and "Go again"); they behave
  exactly as today, including "Not yet" and your partner's lines. The hint under them is "Download before you
  leave".

**Everything else**

- **P20. Same behaviour.** Every flow works as before this PR: create, join, Turnstile, rejoin, layout, shoot,
  pick, style, download, back to the lobby, leave, every ended state. The existing tests keep passing, changed
  only where a promise above changes the words (listed in the test plan).
- **P21. Phones and laptops.** Every screen is checked at 390 × 844 and 1280 × 800, light and dark: nothing
  overlaps or is cut off, and no sideways scrolling.

**Round 2 (after trying it, 2026-12-09)**

- **P22. Coming soon is shown, not clickable** (changes P15). "Coming soon" activities stay in the list, greyed
  with "Soon", but can't be picked (no dot, not described, not focusable as a choice); the room refuses picking
  one again (as in #20).
- **P23. More room to read.** In the lobby the list is narrow (about 18rem) and the panel takes the rest; still
  the same height, and the lobby still fits 1280 × 800 without scrolling.
- **P24. Layout works like the lobby.** The layouts in a list on the left (each with a small drawing, all the
  same size, its name and its line: "Classic", "2×2"…); on the right a panel with a big preview of that card or
  strip, its name, and Select / Deselect with its status. The drawings are neutral: an ink outline, light grey
  slots (the yellow "selected" look when chosen); no pink-to-blue.
- **P25. The Shoot step's layout.** The cameras centred on the page; the photo slots in a column on their right;
  one centred row of controls under the cameras (timer, 1 by 1, Ready / Take photo / Stop, Swap sides). The two
  halves may touch but never overlap (their halos side by side), and the row is centred under the cameras (left
  and right edges within 2 px of symmetric).
- **P26. The countdown doesn't hide you.** A medium, see-through number (an outline, about a third of the
  photo's height) in the middle of the photo, and a yellow bar along the photo's top edge that drains each second.
  The flash stays. With reduced motion the bar doesn't animate (it steps).
- **P27. Flat buttons on the video.** The mic and camera buttons on your video have no lip (like your tag); they
  darken when pressed.
- **P28. Pick: full halos, clear slots.** Nothing cuts off the cameras' halos on Pick. The card stays white paper
  in both themes; its empty slots are light grey dashed boxes, so the frame and the slots are clearly apart.
- **P29. The date in Gaegu.** The card's and strip's date (on screen and in the downloaded file) is in Gaegu, a
  playful handwriting different from the logo (Caveat stays for "Magnolia").
- **P30. Local time only in the lobby** (changes P11). Outside the lobby the videos show no time (it distracts
  while you pose); back in the lobby it shows again.
- **P31. Done like the mockup.** Your videos stacked on the left, the card or strip in the middle (in a lilac
  panel), and on the right "Your strip is ready", Download, then Lobby and Again, and "Download before you leave".
  Phones: the card first, then the actions, then the videos.
- **P32. Back to the lobby keeps your times** (bug). Going back to the lobby after an activity keeps each
  person's local time setting (it was reset, so it vanished until you switched it off and on).

**Round 3 (after trying it again, 2026-12-09)**

- **P33. Layout, picked like the lobby.** Each of you picks a layout (your dot and your partner's on the list;
  the pill is yellow with both dots when you agree); someone arriving starts on their partner's pick. The list
  shows just the names (**Classic** for the 4 cut, **Grid**, **2 cut**, **Polaroid**); the panel describes yours
  in a line or two and its numbers: how many photos are taken and how many you keep (e.g. "6 taken · you keep
  4"). When you agree: Select; when you don't: "Go to Sam's choice: Grid →" and "Choose the same layout to
  start". A Select only counts for your own pick when both are the same. At most one change per 250 ms each.
- **P34. Previews at the card's real proportions.** The layout preview (and the small drawings) are drawn from the
  card's own measurements (the same as the download), so Grid's borders are as thin as the others'; no
  "Magnolia" or date in the preview.
- **P35. Pick shows who placed each photo.** Each photo on the card has the dot of whoever put it there (moved
  photos keep their placer; a photo taken off clears it). The room keeps who placed what.
- **P36. Pick in dark mode** shows the card as the black frame (dark slots, light dashed empty ones), not a white
  rectangle; light mode stays white.
- **P37. Nothing clips the selected photo's glow** on Pick (the yellow ring when you select a photo to swap).
- **P38. Style, picked like the lobby.** Each of you picks a style (your dots, "Go to Sam's choice", Done only
  when you agree, at most one change per 250 ms each). The styles are grouped in tabs: **Classic** (the plain
  colours) and **Your colours** (the gradient made from your two colours); the tabs show each of your dots. The
  style previews are small enough that no corner is cut off (every layout).
- **P39. Pick, Style and Done keep the cameras in one place:** your two cameras stacked on the left, the card in
  the middle, and on the right the heading, what to do and the buttons (Pick's photos, Style's styles there
  too). Lobby and Again on one line.
- **P40. The card can't be saved from the page.** On Pick, Style and Done the card's picture can't be dragged out
  or saved with a right-click / long-press; the way to get it is Download. (A screenshot can't be stopped by any
  website; a watermark until you download is for the pricing PR.)
- **P41. Shoot: photos on the left, the chosen one on the right.** On Get ready and the shoot the photo slots are
  in a column on the cameras' left; a photo you click shows on the cameras' right, smaller than the cameras but
  big enough to see; the cameras are the same size on Get ready and during the shoot (nothing jumps when you both
  press Ready), centred, and everything fits 1280 × 800 without scrolling.
- **P42. Small tiles keep the buttons** (changes P27's tag): on a small video (Pick, Style, Done) your mic and
  camera buttons stay; your tag shortens ("You"), never only a dot.

## Not in scope

- The new landing page (after 1.0), languages, a creator program.
- The relay (next PR), the deploy (the one after).
- Any change to the card images themselves (sizes, frames, styles).

## Decisions

1. **Halo or underline?** Halo (user, round 9).
2. **Glass or plain top bar?** Glass, roomier (user, round 9).
3. **"What shall we do?" visible?** Hidden; kept for screen readers (user).
4. **Local time on or off by default?** On (user). Shared as an offset only (privacy: no city).
5. **Tabs and Random: build now, hidden until useful** (user: "we already designed it; make it here and hide it
   rather than possibly forget"). Tabs at 7+ activities, Random at 2+ available. Picking separately (P15) comes
   with them, since the dots and Random need each person's own pick.
6. **The copy button copies the link, not the code.** The link has the code in it and opens straight into the
   room; one button instead of two (user, round 9).
7. **Strip or card** in the wording comes from the layout's format (`format: "strip" | "card"` in
   `packages/shared/src/booth.ts`).
8. **Dark mode in this PR** (user: fold dark mode and screenshot tests into the revamp).

## Cost and abuse (the 5 questions)

- **Cost:** three new messages: your time offset (on join and when changed, at most one per 250 ms), your pick
  (replaces today's shared choice; same rate), and Random (at most one per room every 3 s). Each is 1/20 of a
  request, like every message. Typical session: about 10 more messages, i.e. half a request. No effect on the free
  allowances.
- **Finding things:** nothing new to find; the copy button copies the same link as today.
- **Bothering the partner:** a hacked client could send a fake offset: the room only accepts −720…+840 whole
  minutes, so at worst your partner sees a wrong time on your video. Random changes your partner's pick: limited
  to once every 3 s per room, and it never starts anything (both must still press Ready).
- **Growth:** no change (no new storage beyond one small number per seat).
- **Many at once:** two tabs changing the time setting: last one wins (as with colour). Picks and Random: the
  room orders everything; a roll in progress pauses picks and Ready; a start needs both picks equal after the
  second Ready.

### New risks this PR adds, and what stops each

| Risk                                                                                 | What stops it                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Your rough location** (your time offset tells your partner your part of the world) | It's your partner, in a private room for two; only the offset is sent (not a city or time-zone name); a switch turns it off; disclosed in SECURITY.md and the privacy notice. Strangers can't see it (they can't get into a full room). |
| **Fake or huge values** for the offset, the pick or Random                           | The room checks every message against a strict shape (zod): offset a whole number in −720…+840; pick one of the listed ids; anything else refused, as with every message today (16 KB cap, burst limit).                                |
| **Spam** (picks, Random, time changes)                                               | Per-message limits (250 ms; Random once per 3 s per room) on top of today's 50-message burst at 20/s.                                                                                                                                   |
| **Third-party code** (shadcn's components and Radix, new npm packages)               | Well-known, open source, MIT; versions pinned in the lockfile; Dependabot and CodeQL already watch them; shadcn copies its component code into our repo (we can read it).                                                               |
| **The theme script** (a tiny inline script picks dark/light before the page paints)  | It only reads `magnolia:theme` and accepts exactly "light" or "dark" (anything else is ignored). We have no Content-Security-Policy yet; when we add one (deploy hardening), this script needs its hash allowed.                        |
| **Fonts** (Nunito, Atkinson)                                                         | Bundled at build time by Next (`next/font`): no requests to Google from people's browsers.                                                                                                                                              |

**How the time offset is found:** the browser already knows it: `new Date().getTimezoneOffset()`. No permission
prompt, no location, no network request, nothing from us. Each browser then shows the partner's time with its own
clock (no ticking messages).

## Test plan

| Promise                   | Where                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1 tokens, no raw colours | unit: scan `src/` for hex/rgb in class strings; e2e: axe in light and dark on every screen                                                                                                                                                                                                                                                       |
| P2 type                   | e2e: computed font of body (Nunito), logo (Caveat), room code (Atkinson)                                                                                                                                                                                                                                                                         |
| P3 press                  | unit: buttons have the press class; reduced motion: e2e with `reducedMotion: "reduce"`                                                                                                                                                                                                                                                           |
| P4 shadcn                 | unit: Dialog/Popover behaviour (focus moves in, Esc closes, focus returns)                                                                                                                                                                                                                                                                       |
| P5 dark mode              | e2e: device dark → dark; switch → remembered after reload; no flash (theme class present in the first HTML)                                                                                                                                                                                                                                      |
| P6, P7 top bar, copy      | e2e: copy writes the link to the clipboard, the button says "Link copied", reverts after 1.6 s; refused copy shows the link                                                                                                                                                                                                                      |
| P8 halo                   | unit: speaking adds the pulse; reduced motion: no animation, stronger ring                                                                                                                                                                                                                                                                       |
| P8b camera off            | unit: camera off shows the outline and the badge, named "Sam's camera is off"; no dark box                                                                                                                                                                                                                                                       |
| P9, P10 tag menu          | unit + e2e: tag button in lobby only; name and colour change and reach the partner; partner's colour refused; Esc returns focus                                                                                                                                                                                                                  |
| P11 local time            | shared: offset validation (−720, +840 pass; −721, +841, 30.5, "x" refused); realtime: stored per seat, sent to partner, refused values ignored; e2e: two browsers with different time zones see each other's time; switching off hides it on both                                                                                                |
| P12 phones                | e2e (iphone project): no time, no controls on videos; hold opens the menu with Mic/Camera                                                                                                                                                                                                                                                        |
| P15 picks                 | shared: pick message schema; realtime: own pick per seat, joiner starts on host's pick, Ready refused when picks differ or unavailable, a pick change clears both Readys, ordered races; e2e: two browsers, dots, Go to Sam's pick, start only when agreed                                                                                       |
| P16 tabs                  | unit: 6 activities → no tabs, 7 → tabs, All first and open, dots on the right tab (a test list of 9)                                                                                                                                                                                                                                             |
| P17 Random                | realtime: roll picks only available, not the current one when another exists, sets both picks, clears Readys, 3 s cooldown, refused with 1 available, picks paused during a roll (test activity lists via a pure `roll()` function); unit: button hidden at 1 available, shown at 2; the highlight slows and lands; reduced motion lands at once |
| P13 heading               | unit: heading exists, visually hidden, labels the list                                                                                                                                                                                                                                                                                           |
| P14 list and panel        | e2e: well and panel equal height (±2 px), lobby fits at 1280 × 800                                                                                                                                                                                                                                                                               |
| P18, P19 Done wording     | unit: 4-cut → "strip", Grid → "card"; "Lobby" / "Again" behave as before                                                                                                                                                                                                                                                                         |
| P20 same behaviour        | the existing suites, all passing                                                                                                                                                                                                                                                                                                                 |
| P21 widths                | screenshot comparison tests (light + dark × 390 + 1280) for every screen                                                                                                                                                                                                                                                                         |

**Existing tests whose words change** (changed because the spec changes them, not to fit the code): "Copy code X" /
"Copy link" → "Room X: copy the invite link"; "Change your colour" and "{name}, edit your name" → the tag menu;
"Back to lobby" / "Go again" → "Lobby" / "Again"; "Send your partner the code or the link (top right) to start." →
"Send your partner the link (top right) to start"; class assertions on old styles (`border-ink`, `bg-paper`,
`h-11`, `border-[var(--person-color)]`) → the new tokens/sizes.

**Screenshot tests:** baselines must be made on Linux (CI's machine), never on the Mac (fonts render
differently). A manual CI workflow ("Update screenshots") makes them and uploads them as an artifact; I commit
them to the PR branch.

## Changes

- 2026-12-08: drafted.
- 2026-12-08: sketches are now screenshots of the mockups (user); camera off shows the person outline (P8b, user).
- 2026-12-08: tabs and Random built now, hidden until useful (user); picking separately (P15) added for them.
- 2026-12-09 (building): P4: only the Popover comes from shadcn; our own buttons, inputs and `<dialog>` Dialog are
  kept and restyled (they already pass the accessibility checks and have their tests; swapping them added risk
  for nothing the user would see). The unused components the mockups pulled in were removed.
- 2026-12-09 (building): P15: "joining starts on the host's pick" is, more exactly, _on the pick of whoever is
  already there_ (the host, unless the host is the one arriving).
- 2026-12-09 (building): P14: with 4 or fewer activities the list is one column (so the well isn't half empty
  next to the panel); two columns from 5.
- 2026-12-09 (round 3, user tried it again): P33-P42. Layout and Style picked like the lobby (each of you, dots,
  Go to the other's choice); Layout names and numbers; previews at the card's real proportions; who placed each
  photo on Pick; Pick's card black in dark mode; the selection glow uncut; Style tabs (Classic, Your colours: the
  user: "there's already two groups"); Pick, Style and Done with the cameras stacked on the left (user chose);
  the card not savable from the page; Shoot photos on the left and the chosen one on the right, cameras one size;
  small tiles keep the buttons and shorten your name (user chose).
- 2026-12-09 (round 2, user tried it): P22–P32 added. Coming soon not clickable (user chose; changes P15); the
  panel wider; Layout like the lobby with a card preview; neutral layout drawings; the Shoot layout; the countdown
  a medium see-through number plus a draining yellow bar (user chose, from a side-by-side preview); flat video
  buttons; Pick halos and slots; the date in Gaegu (user chose from six); local time only in the lobby (changes
  P11); Done as in the mockup; a bug: Back to lobby reset everyone's local time.
- 2026-12-09 (review): the Random roll is keyed on its start and plays on the room's clock; quick changes of your
  pick or time wait their turn (with a 100 ms margin) instead of being dropped; the activity list and the colours
  are one Tab stop each with arrow keys; Coming soon pills at full contrast; local times are never saved.
- 2026-12-09 (building): P10: your name saves as you type; Esc closes the menu (it no longer cancels: #15's
  Enter-to-save / Esc-to-cancel inline box is gone with the inline box).
