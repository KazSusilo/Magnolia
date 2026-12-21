# 68: Stacked (the counting game)

**Status:** Agreed (the owner, 2026-12-20); part 1 implemented in #68, part 2 in #71, part 3 in #73 · **PRs:** part 1 (the rules on the server), part 2 (the screens), part 3 (live), on top of #67 (the lobby);
their numbers are set when they open (the 1.3.1 release takes one) · **Version:** 1.4.0 (a new activity: a minor version, released when all of them are in)

## Goal

A fifth thing to do together, a quick-eye game: a pile of cubes shows for a moment, each of you counts it from
memory, cubes hiding underneath included, and the quickest and closest wins over 10 rounds. Original to Magnolia
(the idea of counting a glimpsed pile is old; the look, the rounds, the scoring and the two-person play are its
own).

Mockups: `exp/cube-count-mockups` (11 rounds, 2026-12-19/20): the game against a pretend partner at
`/mockup/cubes/game`, its page at `/cubes`, the home card at `/`, the lobby at `/mockup/cubes/lobby`, the fairness
proof at `/mockup/cubes/proof`. **Parts 2 and 3 must look and move exactly like that mockup**; anything different
is a bug unless it's written down here. The code calls the game `stacked` (its page `/stacked`).

## Sketches

The same three columns as Colour Match and Dialed In (your camera · the game · your partner's), the glass bar on
top with a pill per round.

```
 [Magnolia]  (1)(2)(3)(4)(5)(6)(7)(8)(9)(10)          Leave  Room ABC-DEF  ☾
 ┌────────┐  ┌──────────────────────────────┐  ┌────────┐
 │ camera │  │ Settings / 3-2-1 / the pile  │  │ camera │
 │        │  │ / counting / reveal / won    │  │        │
 └──🔒 Locked in──┘                          └────────┘     ← the chip on the camera's bottom edge
 [your sum]                                    [their sum]   ← at the reveal, under each camera
```

1. **Settings:** "Stacked", the how-it's-played line; Difficulty: Easy · Normal · Hard (each person's dot); the
   level's line under them, or "Partner wants Hard"; How to play: F "Count down", J "Count up", Space "Lock in";
   the hint; Ready.
2. **Get ready:** "Round 3 of 10" on a chip; a big 3, 2, 1; "Get ready to count".
3. **The pile:** in the window, for a moment (in place, or flying across); sometimes balls bouncing on it.
4. **Counting:** "How many cubes?"; − (F), the number, + (J); Lock in (Space); "Partner is counting…" /
   "Partner locked in"; the "🔒 Locked in" chip on the camera of whoever has.
5. **Reveal:** "14 cubes" over the pile, back in the window; under each camera the sum: Perfect / +2 / −1, the time,
   "+ 5 s × 2 = 10 s", the total; the quicker glows; Next (Space) / Not yet.
6. **Who won:** "You win!" / "Partner wins!" / "Draw", the two totals, a tile per round (7/10, the count, the still
   pile, each person's number, time and penalty), Lobby / Again, "How was your date?".

## Promises

**The rules (P1–P9: part 1, the room)**

- **P1. Settings, agreed together.** Each person picks Easy, Normal or Hard (default **Normal**). As Colour Match:
  both dots on each choice, "{Partner} wants {Level}" when you differ (tap it to pick it), Ready can't be pressed
  until you agree ("Pick the same difficulty to start"), "Not ready" once pressed, "Waiting for {partner}" /
  "{Partner} is ready". Changing it takes back both Readys.
  - Attack: any other value is refused; it only starts when both seats are ready on the same level.
- **P2. Ten rounds per level, as the mockup's table.** Each round has its floor size (3, 4 or 5 a side), how it
  shows (**in place** for a time, or **flying** across the window in a time), its balls (0–2) and either a cube
  count range or a pattern (full layers with some missing on top). The table is part 1's shared rules, with the
  mockup's numbers exactly (easy up to 14 cubes, normal up to 18, hard up to 28; the shortest look 0.6 s, hard
  round 9). The words never give numbers like "up to 24" or "5 × 5"; just "10 rounds".
- **P3. The piles are fair: you can always count them.** Every pile ever used passes all five rules (the owner,
  rounds 3–10; the proof page shows each one the owner found):
  1. **Every stack's top shows** (at least 20% of the top cube): a hidden cube is only ever under a cube you see.
  2. **It can't be read as a different pile** (in this view a cube one step back looks like one a level up:
     Easy round 3's "it should be 7, it says 6").
  3. **No false walls** (a gap whose neighbours' sides line up into one taller-looking stack: Easy round 9's
     "floating" cubes).
  4. **Separate clumps never touch in the picture** (so a gap looks like a gap: Normal rounds 3 and 8 "lifted").
  5. **Nowhere a cube could hide unseen:** one more cube on any spot of the floor must change the picture
     (Normal round 5's two-high stack in front of a row that could be 4 or 5). A cube you can prove is there
     (under another cube, or under a ball) is fine.
  - Every pile is on the same dotted floor (5 × 5), and a cube is the same size all game (the level's tallest
    stack sets it).
  - Balls only in the rounds the table says, on the floor or resting on a stack's top, one per spot; they never
    count.
  - **How:** see Decisions, "Where the piles come from" (a fixed set made and checked ahead of time).
    Either way a test checks every pile the game can use against all five rules, every count is in its round's
    range, and every pattern has all its gaps.
- **P4. A new game every time, the same on both screens.** The room picks the game's piles when you're both
  ready, at random. Each round's pile reaches the browsers **only when that round's 3-2-1 starts** (not earlier).
  (The browser must have it to draw it, so a hacked page could count it then: accepted, as Dialed In's note.)
  - Moments are on the room's clock: **3 s** of 3-2-1 (3, 2, 1, a second each), then the pile for its time, then
    counting. Both screens move together.
- **P5. Counting.** Your count starts at **0**, from **0 to 99**; − / + (F / J) step it, and holding a button steps
  once, then after 0.38 s every 0.085 s. Lock in (Space) sends it; you can't change it after.
  - **Your time** is from the moment the pile is gone (in place: its time is up; flying: it's fully out of the
    window) to your Lock in, measured in your browser to the millisecond, so the network never costs you time.
    The room checks it can't be less than 0 or more than the room itself saw (plus 1 s for the network), and keeps
    the room's own when it is.
  - Lock in can't be pressed before the pile is gone (there's nothing to count yet).
  - **No time limit** (the mockup). But a round can't wait forever: **after 60 s of counting** whatever you have is
    locked in for you, at 60 s (see Decisions). A silent connection is let go and the round waits for it
    (as Colour Match, #55 P3).
  - Your partner sees "{You} is counting…" then "{You} locked in" and your camera's chip, never your number, until
    both are in.
  - Attack: a count outside 0–99 or not a whole number, a second lock-in, or one outside counting is refused (and
    the browser is told).
- **P6. Scoring.** Each round: **your time + 5 s for every cube off** (|your count − the pile's|). Shown to one
  decimal ("12.3 s"), the penalty as whole seconds ("10 s"). The game: the sum of the 10 rounds' totals; **lowest
  wins**.
  - **Ties:** equal to one decimal, as shown. A round tie: both glow (the mockup glowed only you: a fix, see
    Decisions). A game tie: "Draw".
- **P7. Rounds and the end.** After each reveal both press Next (the same Ready); the next 3-2-1 starts when you're
  both ready (0.5 s after the second Ready, 0.72 s after the second Next, once the screen before has slid away: #73,
  the owner). Space presses Next or takes it back ("Not yet") at the reveal, but not in its first 0.6 s, not when
  held down, and never at the last round (it's not written on screen; Next shows the Space key). The 10th round's
  reveal stays **6.5 s**, then who won, by itself ("That was the last round" where Next would be).
- **P8. Who won, Lobby / Again.** As Dialed In (#63 P7): you both choose the same one; Again goes back to the
  settings with the last level picked for both; "{Partner} wants to go back to the lobby" / "{Partner} is ready to
  go again"; "Waiting for {Partner}"; "You both need to pick the same one" in pink.
- **P9. Your partner leaves, or you reload.** As Dialed In (#63 P8): the game waits where it is with the same
  answers, a locked-in count kept; "Waiting for {partner} to come back", nothing counting (the 60 s too); Lobby
  alone goes on its own at 30 s.

**The screens (P10–P14: part 2, exactly the mockup)**

- **P10. The layout.** The mockup's three columns at 1280 × 800 and up (the game first on a narrow screen); the
  glass bar with 10 round pills (the current dark; a played one faded with a dot in the colour of whoever was
  quicker that round); the real call tiles (time top-right, size label top-left, name tag and signal bars
  bottom-left, buttons bottom-right) with the "🔒 Locked in" chip on the camera's bottom edge, half over it
  (the owner: a pattern to reuse); the reveal's sum card under each camera. It all fits **1280 × 800** with no
  scrolling.
- **P11. The pictures.** The mockup's cubes: lilac stone (top, left and right faces, dark outline; its dark-mode
  colours), the lilac window in both modes, the dotted floor, orange balls with a soft shadow that squash and
  bounce (0.72–0.98 s each, never in step); appearing with a quick fade in and out over its time; flying in a
  straight line from fully off the left to fully off the right.
- **P12. The words.** Exactly the mockup's: "Stacked"; "See a stack of cubes for a moment, then count them from
  memory, ignore the distractions, quickest and closest wins"; "Difficulty"; Easy "A nice warm-up", Normal
  "Careful not to blink", Hard "Good luck, you'll need it"; "How to play"; "Count down", "Count up", "Lock in";
  "Don't forget the cubes hiding underneath"; "Round 3 of 10"; "Get ready to count"; "How many cubes?";
  "{Partner} is counting…", "{Partner} locked in", "Waiting for {Partner}…", "Both locked in!"; "Locked in";
  "14 cubes"; "Perfect", "+2", "−1"; "Next" (with the Space key), "Not yet"; "That was the last round"; "You win!",
  "{Partner} wins!", "Draw"; "7/10" with the cube icon; Lobby, Again. Never your partner's made-up name: their
  real one.
- **P13. The reveal's sum, the mockup's timings.** "Perfect" / "+2" at 0.8 s; the time at 1.2 s; when off,
  "+ 5 s" at 1.55 s, "× 2" at 1.95 s, "= 10 s" at 2.35 s, the total at 2.85 s counting up over 0.7 s (1.6 s with
  nothing off); the quicker's glow at 3.65 s (1.9 s). Who won's tiles rise in one by one (0.07 s apart), all at one
  cube size.
- **P14. The animations** (all off or a plain fade with less motion): the 3-2-1's numbers pop; the count rolls in
  with a little bounce (up from below for +, down from above for −); the padlock closes as you lock in; screens
  slide in (0.42 s) and the round slides out (0.32 s) between rounds; the glow fades in (0.4 s).

**Live (P15–P18: part 3)**

- **P15. The home page.** Stacked goes fifth (Photobooth, Colour Match, Suit Yourself, Dialed In, Stacked), Doodle
  sixth (Coming soon): "A counting game that piles on the pressure", the cubes icon (lucide's Boxes), pink (Doodle
  turns blue, so the colours still alternate). At most 4 tiles a row, split evenly (6 → 3 and 3).
- **P16. Its own page** (`/stacked`), like the others: "Stacked", "Stack it up, count it down, sharpest eye takes
  the crown", Create ("Get a code and share with your partner") / Join ("Enter your code and be with your
  person"), and the mockup's picture on a loop (one fixed-size box, 15.6 s: clear 0.6 s, 3-2-1 0.7 s each, the pile
  2.2 s, counting 3.8 s, the reveal 6.9 s; you perfect and your partner one short, then you two over and your
  partner perfect; the two compact sum cards outlined in each colour, no names; silent; a still reveal with less
  motion; stops drawing off screen). A room made here starts on Stacked.
- **P17. The lobby.** In the Versus tab and All: "Stacked" with the cubes icon, the how-it's-played line, "About 4
  minutes". Random (in Versus and All) can land on it (tested by fixing the roll's random number). The two lists
  agree (#67 P5).
- **P18. Stats.** The activity's started / finished / left / played-again events, and one `stacked_done` per game
  (from the host): `level`, `perfects` (rounds each of you got exactly), `off` (each round's two misses), `seconds`
  (each round's two times, to one decimal), `draw`, `auto_locked` (rounds where the 60 s locked someone in), to
  tune the levels on real games. No counts you typed beyond those, no names or codes.

## The four PRs

1. **#67, the lobby** (its own spec): Versus / Co-op, Random in the open tab, cards as wide as the cameras.
2. **#68, the rules on the server**: the shared rules (levels, piles, scoring, rounds), the room refereeing them,
   the messages. Nothing visible changes. P1–P9.
3. **#71, the screens**, built from the mockup's own components, behind the preview switch
   (`PREVIEW_ACTIVITIES=stacked`). P10–P14.
4. **#73, live**: the home card, its page, the lobby, stats; then release 1.4.0. P15–P18.

All four are built at once, each on top of the one before (the owner, 2026-12-20), so the whole game can be tried
from #71 on; each is reviewed and merged in order, and the ones above are rebased after each merge.

## Matching the mockup (parts 2 and 3, the owner: "I don't wanna see deviations from it")

- The mockup's components are carried over, not redrawn: the cube drawing, the balls, the window, the settings,
  the 3-2-1, the counter and its keys, the padlock and the camera chip, the sum card, the round pills, who won's
  tiles, the page's picture, and their CSS (`cc-*`). Only the pretend partner, the panel and the local game are
  replaced by the room's state. The timings become named constants with the mockup's numbers. Unused looks from
  the comparisons are left behind.
- **Checked by independent reviewers** (fresh subagents, not the one building it): side-by-side screenshots of the
  mockup and the real game at the same moments (settings agreeing and differing, the 3-2-1, a pile in place, one
  flying, a pattern, balls, counting before and after lock in, the partner locked in, a reveal for each outcome
  (you quicker, them, a tie, perfect, off), the last round, who won for a win, a loss and a draw; light and dark;
  1280 × 800 and 1200 × 800), and a line-by-line comparison of the carried-over code; every difference fixed or
  written down here before the PR asks to merge.

## Not in scope

- Hiding the pile from a hacked page (the browser must draw it).
- A time limit you choose; more levels; three or more players; a running score across games.
- Clickable who-won tiles that replay a round (the cross-game list).
- The polish list (#after-games roadmap).

## Decisions

| Question                      | Answer (and who decided)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The name                      | Stacked, lucide's Boxes icon (the owner, round 4); the code `stacked`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Rounds and scoring            | 10 rounds; time + 5 s per cube off; lowest total wins (the owner, round 4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Levels                        | Easy / Normal / Hard, the mockup's table (the owner, rounds 3–4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Controls                      | − / + (F / J), Lock in (Space); counting from 0 (the owner, rounds 2–4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Fairness                      | The five rules of P3 (the owner, rounds 3, 7, 8 and 10)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| The look                      | Lilac stone cubes on a lilac window, both modes; dotted 5 × 5 floor; one cube size all game (the owner, rounds 4–5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Locked in                     | Just the padlock, on a chip on the camera's bottom edge; none at the reveal (the owner, rounds 7–9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Next                          | Both press it; Space too, hidden; the last round goes to who won by itself (the owner, rounds 4–9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Lines                         | Card "A counting game that piles on the pressure"; page "Stack it up, count it down, sharpest eye takes the crown"; the how-it's-played line; the hint; the levels' lines (the owner, rounds 6–10)                                                                                                                                                                                                                                                                                                                                                                                                    |
| Again                         | Back to the settings (the owner, round 8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Where the piles come from** | **A fixed set made ahead of time** (the owner approved, 2026-12-20): 100 per round per level (3,000 piles, about 100 KB), each checked by the tests against all five rules; the room picks one at random per round. Why: the room's free plan allows only about 10 ms of computer time per message, and making a fair pile takes about 7 ms on average with no upper bound, so making them live could fail a round; a fixed set costs nothing to run and is proven fair pile by pile. 100 per round is 100¹⁰ different games. (The alternative: the room makes them live from a seed, as the mockup.) |
| **Someone never locks in**    | **Locked in for you after 60 s of counting**, at 60 s (the owner approved, 2026-12-20) (the mockup had no end: the round would wait forever). 60 s is far past any real count.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **A round tie**               | **Both glow** (the mockup glowed only you; the owner approved, 2026-12-20)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Who measures the time**     | **Your browser** (so the network never costs you; the owner approved, 2026-12-20), checked by the room (never under 0, never more than it saw plus 1 s)                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| The lobby                     | Versus (#67)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Shipping                      | Four PRs at once, stacked; one release, 1.4.0 (the owner, 2026-12-20)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Cost and abuse (the 5 questions)

- **Cost:** as Dialed In (#63): the game lives in the booth's state only while you're in Stacked; a round is about
  6–8 small messages (ready ×2, lock ×2, next ×2, the room's answers), a game about 70. The 60 s lock sets one
  alarm a round (one storage write) and the room sets its usual one again after: about 20 writes a game (against
  100,000 a day). The 3-2-1 and the showing need no alarm (the browsers count them from the room's start time).
  The pile is a few dozen numbers in the message. With the fixed set, no computer time to make piles; the set adds
  about 100 KB to the room's code and the website's (estimate, measured in #68).
  - **Awake time (the one to watch):** each message keeps the room awake up to 10 s (cap: 20 minutes an hour, #40);
    a round is up to about 20 s, so a game up to about 4 minutes (estimate). Measured with `booth_ended` once real
    couples play.
- **Finding things:** nothing new: the game is inside a room you already got into.
- **Bothering the partner:** you can't see their count early (the room holds it), change it, or score yourself; a
  hacked page can claim a quicker time, but never less than 0 nor more than the room saw: accepted (it's your
  partner, and only your own score); spam is capped by the existing per-seat limits.
- **Growth:** nothing grows with users but messages, already counted.
- **Many at once:** both locking in at once, both pressing Ready or Next, two tabs (one message at a time; one
  lock-in per seat a round).

## Test plan

| Promise | Tests (part)                                                                                                                                                           |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | shared (levels, default, agreement, a change clears both); realtime (refused values, starts only when both ready) (1)                                                  |
| P2      | shared (the table, literally: every round's numbers) (1)                                                                                                               |
| P3      | shared (every pile in the set against the five rules, each written from its definition with the owner's cases as known-bad examples; counts in range; gaps; balls) (1) |
| P4      | realtime (a random game, the same for both, each round sent only at its 3-2-1, the clock) (1)                                                                          |
| P5      | realtime (hidden until both in, one lock-in, 0–99, the time checked both ways, before the pile is gone refused, the 60 s lock, a silent seat) (1)                      |
| P6      | shared (time + 5 s × off, sums, one decimal, ties) (1)                                                                                                                 |
| P7–P9   | realtime (both Next, Space's rules in web, the 6.5 s last reveal, Lobby / Again, reload mid-game, nothing counts while away) (1); e2e (2)                              |
| P10–P14 | web (each screen, the words, the sum's timings, the keys); e2e at 1280 × 800 and 1200 × 800; the reviews (2)                                                           |
| P15–P16 | web (the order, the card, the colours alternating, 3 and 3; the page's words, the loop's timings, silent, still, off screen); e2e (fits, a phone, the loop) (3)        |
| P17     | web (in Versus and All; the two lists agree); realtime (picked and rolled with no switch); e2e (Random rolled until it lands on it) (3)                                |
| P18     | web (the events, one `stacked_done` from the host, its values, the allow-list) (3)                                                                                     |

## Part 1, as built (#68)

`packages/shared/src/stacked.ts` (the settings, the timings, the scoring, the game's state and what each of you is
told), `stackedPiles.ts` (the table, the five rules and the generator, ported from the mockup's `piles.ts`; the set's
format), `stackedSet.ts` (the 3,000 piles, made by `packages/shared/scripts/make-stacked-piles.ts`); tests:
`stacked.test.ts` (P1 levels and default, P2 the table literally, P4 the clock, P5 the time's check and hidden counts,
P6 the totals, ties and who won, the messages, the booth and the lobby), `stackedSet.test.ts` (P3: the owner's five
known-bad piles against the rules, the set's format, every one of the 3,000 piles against all five rules, its round's
range or pattern and its balls, rule 5 again the long way for 300 of them, the generator);
`apps/realtime/test/stacked68.test.ts` (Coming soon, P1 agreement and attacks, P4 the set's pile, random, sent only
at its round's start, P5 hidden, one lock-in, 0–99, 0.5 s early, the time checked both ways, the 60 s (the browser's,
the grace, the stuck tab, a silent seat), P6 by the room, P7 Next, P8 Lobby / Again, P9 leaving at every moment, the
record's size and the writes). The room's code is in `apps/realtime/src/room.ts` (search "Stacked").

## Part 2, as built (#71)

`apps/web/src/features/stacked/draw.tsx` (the mockup's drawing, carried over: the cube pile with its floor and balls,
the counter's number, the padlock, the keys, the hold-to-repeat, the sum card and its timings), `Stacked.tsx` (the
screens: settings, the 3-2-1, the window with the pile in place or flying, counting, "Both locked in!", the reveal,
the last round, who won; the round pills in the glass bar; the moments in between, from the room's start time on the
room's clock), the `cc-*` CSS at the end of `apps/web/src/app/globals.css` (the locked looks only: lilac stone cubes,
the lilac window, the click padlock, the bounce count, the fixed sum card, the chip on the camera's edge), wired into
`RoomView.tsx` and `connection.ts` (four messages: the level, Ready / Next, Lock in, Lobby / Again). In the lobby
behind the preview switch only (part 3 makes it live). Tests: `apps/web/src/features/stacked/Stacked.test.tsx` (P10
the layout, names, colours, chip and pills; P11 each kind of pile, its timing and a pause mid-pile; P12 every line;
P13 the sum's moments and who won; P14 the motion and less motion; P5 and P7 on screen: the stopwatch, the 60 s and
its retry, Space; a second game; the keys; nothing sent while counting); `apps/web/e2e/stacked71.spec.ts` (two
browsers: settings agreeing and differing; one whole game, in Chrome only, with one of you at 1280 × 800 and the
other at 1200 × 800, no scrolling at every moment, then Again; in every browser a round to its reveal and on into
the next, and a reload mid-count); `apps/web/e2e/screenshots-71.spec.ts` (the fidelity review's screenshots, on
request).

## Part 3, as built (#73)

The home card in `apps/web/src/features/activities/activities.ts` (fifth, pink, lucide's Boxes; Doodle sixth and
blue; `perRow` already lays 6 out 3 and 3, P15); its page `apps/web/src/app/stacked/page.tsx` with
`apps/web/src/features/stacked/StackedLobby.tsx` and `StackedPicture.tsx` (the mockup's `CubesPicture` and its compact
`Tally`, carried over line by line onto part 2's drawing, P16); live in `packages/shared/src/lobby.ts` (in Versus,
`play`, P17); the stats in `apps/web/src/features/rooms/roomStats.ts` and `apps/web/src/lib/analytics.ts` (P18); the
lobby's cameras 0.75 rem shorter in `apps/web/src/features/photobooth/RoomView.tsx` so six games fit. The preview
switch is off in the browser tests. Tests: `apps/web/src/live73.test.tsx` (P15–P17: the order, the card, the colours,
3 and 3; the page's words; the picture's every moment, each loop's outcome, the padlock, the colours, silent, still,
off screen and in a hidden tab; a room made there starting on Stacked), `apps/web/src/features/rooms/
stackedStats73.test.ts` (P18: the four activity events, `stacked_done`'s values, once from the host, the allow-list),
`apps/realtime/test/stacked68.test.ts` (P17: picked and rolled with no switch, the roll's random number fixed),
`apps/web/e2e/live73.spec.ts` (3 and 3; the card to its page to a room that plays; the loop; a phone; the lobby's All
and Versus, Random in Versus rolled until it lands, the fit), `apps/web/e2e/screenshots-73.spec.ts` (the fidelity
review's screenshots, the mockup's beside them, on request); and the older tests that listed five games or Stacked as
Coming soon, changed with this spec.

## Changes

- 2026-12-20: drafted from mockup rounds 1–11.
- 2026-12-20: agreed by the owner, with the four proposed decisions approved (the fixed pile set, the 60 s lock-in, a
  round tie glowing both, the time measured in the browser and checked by the room).
- 2026-12-20 (part 1, building it; each closest to the mockup, for the owner to check):
  - **Who knows your count at 60 s.** Only your browser does (the room hears your count only when you lock in), so
    your browser locks you in itself at 60 s with what it shows (its time 60,000 ms): that's "whatever you have".
    The room's backstop, 1 s later, is for a stuck tab that never sent: it locks that seat in with **0 cubes at 60 s**.
    Why not count updates as you press − / +: they'd be up to a dozen messages a second while held (requests and
    awake time) for a case a working browser never needs. A seat gone silent is let go first, so the round waits.
  - **0.5 s early.** A lock-in up to 0.5 s before the room's pile is gone counts (as Dialed In: the browser's clock and
    the room's are never quite the same, and the pile is gone on your screen); the room's own time for it is 0.
  - **The 10th round's 6.5 s** is the screens' (as Dialed In's deciding round): the room moves to who won as soon as
    it's scored, and Lobby / Again work from then.
  - **Locking in while your partner is away** still works (as Dialed In); the room times it only up to when they left
    (its clock stands still), so a browser's stopwatch that ran on is over the room's + 1 s and the room's is kept.
    Part 2's stopwatch should stand still too.
  - **Only 5 fair piles exist for Hard round 7** (a 4 × 4 block two high with 4 missing): checked by trying every
    one of the 1,820 ways to take 4 from the top in each of the 4 places it could stand. The set has each of the 5
    twenty times; every other round has 100 different piles. So a game is one of about 5 × 100⁹, not 100¹⁰. Left as
    the table says for the owner to decide (e.g. 3 missing, or a 5 × 5 block).
  - **Times are whole ms, totals in ms**; ties are judged on what's shown, to a tenth of a second rounded half up
    (12.35 s shows 12.4). The rounds played keep each pile, its number in the set (`pileId`, so a pile can be
    reported as "Hard round 9, pile 42") and `auto` (locked in by the 60 s: the time kept is 60 s exactly), for the
    stats.
  - **The set is the room's alone**: 87 KB of code (55 KB of digits; 14 KB compressed), imported only by the room
    (`@magnolia/shared/stacked-set`); the website gets each pile in the room's messages and carries none of it.
- 2026-12-20 (part 1, the independent review):
  - **`auto` is set where it happens** (it was worked out from a 60 s time, wrong both ways): a lock-in whose
    browser time is exactly 60,000 ms is your browser's own 60 s lock-in, and the room's backstop marks its own. The
    round being played carries it too (`round.auto`, defaulting to neither: a small addition to the contract).
  - **The lock-in's time may have a fraction** (a stopwatch's `performance.now()`): the room rounds it to the ms
    (it was refused as a bad message).
  - **For the owner (not changed):** a pattern round's count is the same every game (the block less its gaps):
    Easy and Normal rounds 6 and 9 are always 13 and 14, Hard rounds 4, 7 and 9 always 22, 28 and 21. A couple who
    play twice could answer them without counting. Options: a range of gaps per round, or a block of varying size.
  - **Accepted, said plainly:** the time half of the score is your own browser's word, within the room's bound (a
    hacked page can claim 0); and while your partner is away you can keep looking at the counter (your time is then
    the room's, up to when they left).
- 2026-12-20 (part 2, building the screens; each closest to the mockup, for the owner to check):
  - **Real names and colours:** the mockup's "You" / "Partner" in fixed blue and pink are each person's name and
    chosen colour (the settings' dots, the tallies, the pills, who won), your own first.
  - **Real call tiles:** no local time outside the lobby (#30 P30); the partner's tile has no buttons; the signal bars
    only when the connection's quality is known. The "Locked in" chip sits on the tile's bottom edge as the mockup's,
    one layer higher (`z-30`, over the real tile's overlays) and on one line.
  - **A tied round's pill shows both dots** (the mockup gave a tie only your dot): it follows the approved "both glow"
    for a round tie. For the owner to confirm (the fidelity review).
  - **The 3-2-1's "3" is about 0.3 s short after Next:** the room starts the round as both press Next, while the
    reveal still slides out (0.32 s); the mockup waited for it. A contract change for part 1 would fix it (start the
    round 0.72 s after the second Next, 0.5 s after Ready); not changed here (part 1's files).
  - **Your partner away (P9):** "Waiting for {Partner} to come back" on the settings, the 3-2-1 and counting; the
    pile stops where it is and carries on from there; your stopwatch stands still; no 60 s while away.
  - **Who won (P8):** Lobby and Again as Dialed In's: the one pressed stays and reads "Not yet"; "{Partner} wants to go
    back to the lobby" / "{Partner} is ready to go again", and a line when you chose differently.
  - **Less motion:** the balls, the count's bounce and the slides are off; the padlock, the pop, the tiles' rise and
    the glow are plain fades at the same moments; the open padlock's flourish is hidden.
  - **The keys:** F and J also by their place on the keyboard (other layouts); nothing with Ctrl, ⌘ or Alt, nor in a
    pop-up or a text box; Space let go on a button doesn't press it too.
  - **A heading for screen readers** in each round ("How many cubes?", not shown).
  - **A reload:** into the reveal, it shows at once (no "Both locked in!"); onto who won, who won at once (not the
    last round's 6.5 s again).
  - **The 60 s lock-in is sent again each second** until it goes (a dropped connection at that moment).
  - **The page's bottom padding** is the room's (the mockup's left room for its control panel), so it fits 1280 × 800.
- 2026-12-20 (part 2, the reviews): the code review's pile jumping after a pause, a second game's slide-out, a reload
  on who won replaying the last round, the 60 s never retried and the keys on other layouts: all fixed, each with a
  test seen failing. The fidelity review (side by side in both modes at both widths, and line by line): no
  unintended difference; the Next button looked darker in the first screenshots (the mouse left over it), retaken.
- 2026-12-20 (part 2, opening its PR): #69 and #70 went to the 1.3.1 and 1.4.0 release PRs, so part 2 is #71 and
  part 3 #72 (the numbers above changed with them).
- 2026-12-20 (part 3, going live; each closest to the mockup, for the owner to check):
  - **The lobby's fit (#67's Changes):** with Stacked the list has six pills, 20 px taller than five, and the lobby
    scrolled by 12 px at 1280 × 800 (measured: 812 of 800). The cameras are `calc(100dvh - 31.75rem)` now (0.75 rem
    shorter), measured at 1280 × 800: the page 800 of 800 at every pick and while you differ, the cameras 389 × 292
    each (were 405 × 304). Chosen over a lower list cap because the mockup's list shows all six pills whole; its own
    page was the 12 px too tall.
  - **`stacked_done`'s values:** `perfects` is "host-guest" ("7-5"); `off` each round's two misses in whole cubes,
    without which way ("0-1,2-0", host first): enough to tune a level, and the fewer numbers the better; `seconds`
    each round's two kept times to one decimal as shown ("2.4-2.8"); `auto_locked` the rounds in which the 60 s locked
    either of you in. Exactly 10 rounds each, no leading zeros (the review). A game's misses with the public table
    give the pile's size within its range; a 60 s lock-in's miss (count 0) is the pile's size: accepted (no pile, no
    count typed, no name or code is sent).
  - **The page's picture** is the mockup's own, carried over: the piles are the mockup's (Easy round 2's rule, seeds 7
    to 11 in turn: 9, 6, 6, 6, 6 cubes, made by part 1's generator, the same piles as the mockup's; the website imports
    the generator, never the set). Its sum card is the mockup's compact Tally (no names, outlined in each colour, its
    rows folded until the reveal), kept in the picture's own file: part 2's sum card is the game's (names, full size).
    Its clock ticks every 0.1 s, as the mockup's; it stops off screen and in a hidden tab (the review) and carries on
    from where it was. With less motion: the first loop's reveal at 15.0 s, all added up, nothing moving.
  - **For the owner (not changed, the mockup's):** the picture's total doesn't count up at the reveal: its count-up
    starts when the card appears at the start of each loop, so by the reveal it shows the total at once (the other
    steps still pop in one by one). Easy to change (start it at the reveal) if wanted.
  - **The page** has the "Rejoin" card the other activities' pages have (the mockup had no real rooms).
- 2026-12-20 (part 3, the reviews): the code review (no high): the picture ticked on in a hidden tab (now it stops
  there too), `stacked_done` took 1 to 10 rounds and leading zeros (now exactly 10, none), and the colours' test
  couldn't tell blue from pink (sharpened); each fixed test-first. The fidelity review (pixel diffs of every pair:
  home, the page at six moments, the lobby; light and dark; 1280, 1200 and a phone; and line by line): no unintended
  difference; the counting and locked moments differ only by where a 0.2 s bounce was caught. With less motion the
  still reveal eased its rows open as it landed (fixed: nothing moves). Found in both, for the owner (not changed):
  the winner's glow is cut at the sum cards' row edge (its `overflow-hidden`, the mockup's), and a page opened with
  the picture out of view starts its loop when it's scrolled to.
- 2026-12-20 (part 3, the owner's decisions on part 2's notes):
  - **A tied round's pill shows both dots:** kept, as part 2 built it.
  - **The 3-2-1's "3" a whole second:** the room now starts the next round 0.72 s after the second Next
    (`STACKED_NEXT_START_MS`: the reveal slides out 0.32 s and the round slides in 0.42 s), so the 3 is on screen about
    1.4 s, a whole second of it once it has slid in (measured in Chrome: 0.67 s before); and the first round 0.5 s
    after the second Ready (`STACKED_READY_START_MS`; the round slides in over 0.42 s): the 3 about 1.5 s (1.0 s
    before). The pile reaches the browsers with the round, so that much before its 3-2-1 (still never at the settings
    or a reveal); the pile, the 60 s and the room's alarm all count from the later start. Tests:
    `apps/realtime/test/stacked68.test.ts` (the start after Ready and after Next, the alarm, a lock-in in the gap),
    `apps/web/src/features/stacked/Stacked.test.tsx` (the 3 until 1.5 s and 1.72 s), `apps/web/e2e/stacked71.spec.ts`
    (the 3's time on screen after each, every frame).
- 2026-12-20 (part 3, the fidelity review at the smallest sizes, by a fresh reviewer): the phone (390 × 844) and the
  lobby's smallest laptop (1,024 × 768), light and dark, every pair diffed: no unintended difference (the counting
  numbers and the padlock caught at a different point of their bounce and pop; the lobby's pick is the room's, not
  the mockup's). Not comparable: the strips under the mockup's own control panel (the bottom right at 1,024, the
  bottom at phone size). Cut off at 390 px, the same as the mockup's (not changed): the tab row's Co-op behind
  Random, and a picked game's line clamped to 2 lines.
- 2026-12-20 (part 3, CI): the look's phone Layout pictures changed: with a sixth game the phone lobby is taller,
  so pressing Ready scrolls the page about 100 px and the Layout step opens still scrolled (its glass header over the
  cameras). Nothing else differs (every other look picture under 0.3% of pixels, within its tolerance). The pictures
  are remade by the Update screenshots workflow; that a new step keeps the lobby's scroll is older behaviour, for the
  owner (not changed here).
- 2026-12-20 (part 3, opening its PR): #72 went to a CI PR (more browser-test machines), so part 3 is #73 (its
  files and notes above changed with it).
