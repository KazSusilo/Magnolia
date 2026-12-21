# 67: The lobby: Versus and Co-op, Random in the open tab, cards as wide as the cameras

**Status:** Implemented in #67 · **PR:** #67 (the first of four, then Stacked's three parts) · **Version:** 1.3.1, released on its
own before Stacked (1.4.0)

## Goal

Make room in the lobby for more games: tabs that say what kind of thing each one is (**Versus**: you against each
other; **Co-op**: you make something together), a Random that picks within the tab you're in, and the cards under
the cameras as wide as the cameras on big screens. Mockups: `exp/cube-count-mockups`, rounds 9–11 (2026-12-20),
`/mockup/cubes/lobby`. **It must look exactly like that mockup**; anything different is a bug unless it's written
down here.

## Sketches

Before (#30, #58): no tabs (they only appear from 7 activities), Random in the panel's corner.

```
 [  your camera  ] [ partner's camera ]
 ┌ list ─────────┐ ┌ panel ─────────────────── [Random] ┐
 │ Photobooth    │ │ You both picked                     │
 │ Colour Match  │ │ Dialed In  ...                      │
```

After: the tabs on their own row with Random at its right end; the cameras a little shorter to make room.

```
 [  your camera  ] [ partner's camera ]
 (All) (Versus ●●) (Co-op)                      [⤮ Random]
 ┌ list ─────────┐ ┌ panel ──────────────────────────────┐
 │ Colour Match  │ │ You both picked                     │
 │ ...           │ │ Dialed In  ...      [   Ready   ]   │
```

On a big screen (from 1,536 px wide) the cards line up with the cameras' edges and the list has two columns.

## Matching the mockup

The mockup is the spec for anything visible: branch `exp/cube-count-mockups`, page `/mockup/cubes/lobby` (rounds
9–11), with the choices locked in round 11: the tabs in a row of their own (`tabsAt` "row"), Random at its end
(`randomBeside`), Random staying in the open tab (`rollInTab`) and the cards as wide as the cameras (`wide`, the
panel's "Lobby cards' width" = match). The lobby's picker (`ActivityPicker.tsx`) carries that branch's classes over;
the room's lobby (`RoomLobby.tsx` there) gives the cameras' and the cards' widths. Only the pretend data (the pretend
partner, Stacked) is swapped for the real room.

## Promises

- **P1. The tabs, always shown.** All · Versus · Co-op, in that order, All open when you arrive. The rule "only from
  7 activities" (#30 P16) goes: the owner wants the kinds shown now.
  - **Versus:** Colour Match, Suit Yourself, Dialed In (Stacked joins in its part 3). **Co-op:** Photobooth, Doodle
    (Coming soon).
  - "Make" becomes "Co-op" and "Play" becomes "Versus" (the activity list's groups `make` / `play`, unchanged in the
    code). "Spend time" (`time`) has nothing in it yet, so it's hidden: **a tab with nothing in it is never shown**.
  - Each tab keeps its dots: your colour's on the tab holding your pick, your partner's on theirs.
  - Boundary: a group with one activity (even only Coming soon ones) shows its tab; a group with none doesn't.
- **P2. The tabs' row, Random at its end.** The tabs on the left of their own row above the list and the panel,
  Random on the right end of the same row (as #30 first had it); Random is no longer in the panel's corner.
  - The cameras are the row's height shorter, so **the whole lobby still fits 1280 × 800 with no scrolling**
    (measured: the page is no taller than the window), with the cameras as big as the rest allows (about 405 × 304
    each at 1280 × 800).
  - Random still only shows once 2 or more activities are available overall (#30 P17); when it's hidden the tabs
    still show.
- **P3. The cards as wide as the cameras.** The list and the panel together are as wide as the two cameras, and
  never narrower than today's 1,024 px (or the page, on a smaller screen). So 1280 × 800 looks as today; on a
  taller screen (the cameras wider than 1,024 px: about 875 px tall or more, 1440 × 900 included, as the mockup's
  screenshot shows) the cards line up with the cameras' edges.
  - From **1,536 px wide**, when the cards are wider than the 1,024 px minimum (68 rem, 1,088 px, or more), the list
    takes 2 parts of the width to the panel's 3, and its pills go into **two columns** when there are 5 or more in
    the tab (otherwise as today: two columns only from 7). Names are never cut short at 1280, 1440 or 1920 wide, nor
    on a wide but short laptop (1536 × 864).
- **P4. Random picks from the open tab and stays in it.** Pressing Random in a tab: the room picks from the
  **available** activities **in that tab** (All: from all of them, as today), sets both picks to it, clears both
  Readys, and **both screens go to that tab** (not All) and play the roll through that tab's list. You stay in the
  tab once it lands.
  - **Not the one you're both on**, when the tab has another available. **Only one available in the tab** (Co-op
    today: Photobooth): Random lands on it (the roll plays, and it's picked for you both); the owner, "until Doodle
    comes out, perhaps it only lands on Photobooth".
  - **None available in the tab** (none today; e.g. a tab of only Coming soon ones): Random is shown but can't be
    pressed there, and the room refuses it ("Nothing to pick here yet.").
  - Your partner on a different tab when you press it: their screen goes to your tab for the roll.
  - Attack: the room chooses, never the browser; a tab that isn't one of the groups, or a roll outside the lobby, is
    refused; still one roll per room every 3 s (#30 P17).
- **P5. The two lists agree.** The room's list of activities gains each one's group; one test checks the website's
  and the room's lists are the same games, in the same order, **in the same groups** (so Random can never pick from
  a different tab than you see).

## Not in scope

- Stacked itself (its own spec, three PRs); more tabs or new names for "Spend time".
- Changing the cameras or the cards anywhere but the lobby.
- Phones: the lobby's phone layout stays as today (the tabs' row scrolls sideways if it must, as #30).

## Decisions

| Question                     | Answer (and who decided)                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| The tabs' names              | Versus and Co-op (the owner, round 10; Head to head, Team up and the others shown in round 9)              |
| When the tabs show           | Always, not from 7 activities (proposed: the owner asked for them now)                                     |
| Where the tabs and Random go | Their own row, Random at its end (the owner, round 11; in the list's box and the row without Random shown) |
| Random                       | Picks only from the open tab, stays there (the owner, round 10)                                            |
| A tab with one available     | Random lands on it (the owner, round 10)                                                                   |
| The cards' width             | As wide as the cameras, never narrower than today (the owner, round 11)                                    |
| Cameras                      | Shorter by the tabs' row so it all still fits 1280 × 800 (round 11)                                        |

## Cost and abuse (the 5 questions)

- **Cost:** nothing new: the `roll` message gains one short field (the tab's name); the same one roll per room
  every 3 s, the same wake-ups.
- **Finding things:** nothing new: inside a room you already got into.
- **Bothering the partner:** Random already changes both picks (#30 P17); now it also moves their screen to your tab
  for the roll. Spam is capped as today (3 s a roll).
- **Growth:** nothing grows with users.
- **Many at once:** both press Random at once in different tabs: one roll wins (the 3 s gap), the other is ignored,
  both screens show the winner's tab; a pick while a roll plays waits for it (as today).

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                                       |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | web (the tabs with 6 activities, their names and order, an empty group hidden, a group of only Coming soon shown, the dots)                                                                                                                                                                                 |
| P2      | web (Random on the tabs' row, not in the panel; hidden with fewer than 2 available, the tabs still there); e2e (fits 1280 × 800)                                                                                                                                                                            |
| P3      | e2e (widths at 1280 × 800, 1440 × 900, 1920 × 1080: the cards' edges, never under 1,024 px, two columns from 1,536 px, no name cut)                                                                                                                                                                         |
| P4      | shared (a roll within a group; not the current; one in the group; none → null); realtime (the tab sent and kept, a bad tab refused, outside the lobby refused, the 3 s gap); web (stays in the tab, the partner moved to it, can't press it with none available); e2e (Random in Co-op lands on Photobooth) |
| P5      | shared + web (the two lists agree, groups included)                                                                                                                                                                                                                                                         |

## Changes

- 2026-12-20: drafted from mockup rounds 9–11.
- 2026-12-20 (building it; the owner asked for anything unclear to follow the mockup and be written down here):
  - **1440 × 900:** P3 said it "looks as today", but there the cameras are about 1,093 px wide (900 px is over the
    875 px it names), and the mockup's screenshot at 1440 × 900 has the cards lined up with them. Followed the
    mockup; P3's sentence corrected.
  - **The cameras, `calc(100dvh - 31rem)`, as the mockup:** measured in the real lobby at 1280 × 800 (Chrome,
    Firefox, Safari; alone and together; every pick, and while you differ) the page fits with 8 px to spare, the
    cameras 405 × 304 each. The mockup's page was 12 px too tall only because its list has a sixth pill (Stacked):
    six fill the list's 19 rem cap, 20 px taller than five. So when Stacked joins the lobby the cameras will need
    `31.75rem` (about 389 × 292), or the list a lower cap; the fit test here will say so.
  - **The page's frame:** the lobby now has its mockup's page width and padding (up to 90 rem, the top bar 12 px from
    the top), as Suit Yourself and Dialed In already do; before, it had the older, narrower frame (the cameras
    capped at 1,320 px on a big screen instead of the mockup's 1,376, and everything 8 px lower). Found by the side-
    by-side comparison.
  - **Mid-roll, the tabs' dots** stay on the picks from before until the roll lands, as the mockup's do (the room
    has already set both picks, so they had jumped to the landing's tab: found by the side-by-side comparison).
  - **A tab with none available:** Random there is dimmed (45%) as well as unpressable; the mockup has no such tab
    to show it.
  - **While a roll plays** the list stays on its tab (clicking another tab takes effect once it lands); the mockup
    let the list change under the roll.
  - **An older page** (still open during a deploy) sends a roll with no tab: the room takes it as All. A saved
    roll from before #67 is All's too.
  - **Refusals:** with fewer than 2 available overall, or outside the lobby, the room still says "Nothing to choose
    between yet." (#30); "Nothing to pick here yet." is for a tab with none available.
  - **Spend time** stays in the code's list of tabs (hidden while it's empty), and Layout keeps its old camera
    height (no tabs' row there; out of scope).
  - **A wide, short laptop (1536 × 864, a 1920 screen at 125%):** there the cameras are under 1,024 px wide, so the
    cards stay at 1,024; the mockup's 2 : 3 split from 1,536 px wide then gave each pill column about 183 px, and on
    CI's Linux fonts three names were cut short (found by the independent review, proven by CI). So the split and
    the two columns from 5 also need the cards to be at least 68 rem (1,088 px) wide; everywhere the mockup was shown
    (1280, 1440, 1920) it looks the same.
  - **The look's reference pictures** of the lobby (#30 P21) are remade for the new lobby.
