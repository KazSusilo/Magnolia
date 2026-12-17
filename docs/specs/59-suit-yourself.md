# 59: Suit Yourself (the card game)

**Status:** Approved 2026-12-16; part 1 (the rules on the server) implemented in #59; part 2 (the screens) in
#61; part 3 (live) in #62 · **PRs:** #59 (part 1), #61 (part 2), #62 (part 3) · **Tag:** `progress/59-suit-yourself-rules` · **Version:** 1.2.0 (a new activity: a minor
version, released when all three parts are in)

## Goal

A third thing to do together: a card game of hunches and memory. Take turns calling the next card, four calls in a
row to win (red or black, higher or lower, in between or outside, then the suit), from one real deck that's only
reshuffled when it has to be, so paying attention to what's gone pays off. Short, a little tense, and funny on
camera.

Mockups: `exp/card-streak-mockups` (8 rounds, the game played against a pretend partner at `/mockup/card-streak`,
its page at `/card-streak`). **Part 2 must look and move exactly like that mockup** (P12–P16); anything different is
a bug unless it's written down here.

## Sketches

The table (the middle column; you and your partner's cameras either side, as in Colour Match):

```
┌──────────────────────────────────────────────────┐
│ ┌────┐         SUIT YOURSELF            ┌────┐   │
│ │ 🌷 │    2 3 4 5 6 7 8 9 10 J Q K A    │ 9♣ │   │   deck (number of cards left) · values · used pile
│ └────┘52        lowest → highest        └────┘   │   (only its top card)
│  Deck                                    Used    │
│  ┌────┐   ┌────┐   ┌────┐   ┌────┐               │
│  │ 4♦ │   │ J♠ │   │    │   │    │               │   the four places of a run
│  └────┘   └────┘   └────┘   └────┘               │
│  ♥♦|♣♠     ↑|↓     →←|←→    ♥|♦|♣|♠              │
│                                                  │
│            In between or outside?                │   the message row (one height)
│        ┌──────────────┐ ┌──────────────┐         │
│        │  →← In between│ │ ←→ Outside   │        │   your choices (a pick: the gold ring)
│        └──────────────┘ └──────────────┘         │
│  ⏱ ██████████████████░░░░░░░░░░░░░░  18s        │   30 s, yellow, red for the last 5
└──────────────────────────────────────────────────┘
Bar: Magnolia · (● Your turn) ●●◯○ · Leave · code · theme
```

## Promises

**The rules (P1–P9: part 1, the room)**

- **P1. One real deck.** 52 cards (no jokers). Values from lowest to highest: 2, 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K,
  A (Ace is always high). The room shuffles it with cryptographic randomness (an unbiased shuffle: every order
  equally likely). Every card drawn is used up until the next shuffle: you never see the same card twice between
  shuffles. Each new game (Again included) starts with a fresh, shuffled deck.
  - Attack: the deck's order never leaves the room: the browsers only ever get cards that have been drawn, at the
    moment they're drawn (a hacked page can't peek at the next card).
- **P2. A turn is a run of four trials, in order.** 1: red or black? 2: higher or lower than card 1? 3: in between
  or outside cards 1 and 2? 4: which suit (hearts, diamonds, clubs, spades)? Right: on to the next trial with the
  card kept in its place. Wrong: the run's cards all go to the used pile, and it's your partner's turn (the same
  deck; your streak starts again next turn).
  - In between means strictly between the two values; outside means strictly lower than the lower or higher than
    the higher.
  - Attack: only the person whose turn it is can pick, only one of the current trial's choices, only once per card;
    anything else is refused.
- **P3. Free passes ("Go again").** On trial 2, a card equal to card 1; on trial 3, a card equal to either card 1 or
  card 2: that card goes to the used pile and you pick the same trial again with the next card. Not right, not
  wrong.
  - The two cards of trial 3 can never be equal (an equal one on trial 2 was a free pass).
- **P4. Shuffling only when it must.** At the start of a turn, if fewer than **10** cards are left, all 52 go back
  together and are shuffled (10: four trials plus the most free passes a run can have, 3 on trial 2 and 3 on trial
  3). Never during a run. Boundary: 10 left, no shuffle; 9 left, shuffle.
- **P5. Who starts.** The first game: random. Again: whoever lost; after a draw, random.
- **P6. Winning, with equal turns.** If whoever started finishes all four, the other gets **one rebuttal run**: finish
  it and it's a draw; miss and the starter wins. If whoever went second finishes (not on a rebuttal), they win
  straight away (you've both had the same number of turns).
- **P7. 30 seconds a pick.** Each pick has 30 s, on the room's clock (both screens count together). At 0 the room
  picks one of that trial's choices at random ("Time's up"). A pick up to 1 s late still counts (network delay), as
  in Colour Match.
  - **The 30 s starts once the screens have shown what just happened**, so an animation never uses your time: after
    a new game's opening (fan, turn over, gather, riffle: **5.5 s**), a reshuffle (**3 s**), a right card (**1.8 s**),
    a free pass (**2.9 s**) or a miss and its sweep (**3.4 s**). A pick up to 1 s before then still counts (the
    two clocks are never quite the same); earlier is refused.
  - Each pick names how many picks came before it in this game, so a double click, a second tab or a late copy
    can't count twice.
  - **Nobody there:** if the same person's time runs out on **2 picks in a row**, the game pauses ("Paused" until
    either of you taps Continue) instead of playing itself forever.
- **P8. Partner away, or a reload.** As in Colour Match: the game waits where it is; coming back, everything is as it
  was (the deck, the run, the used pile's top card, whose turn); the clock stands still while your partner is
  away. Lobby alone after a dropout goes on its own at 30 s.
- **P9. The end.** Who won: Lobby / Again (you both choose the same one, as everywhere). Lobby is lilac; Again is
  yellow and **stays yellow** when pressed, saying "Not yet" (the owner's pattern, round 6). "How was your date?" at
  the bottom (#52).

**Also in part 1: two Colour Match fixes (agreed after #58)**

- **P10. A tie at 0.0 gets nobody the point** (a tie otherwise is still a point each).
- **P11. Best of 5 is the default** (was best of 3).

**The screens (P12–P16: part 2, exactly the mockup)**

- **P12. The layout.** The mockup's three columns (portrait cameras either side, the table in the middle), the
  room's glass bar, everything as sketched above: the deck with its number of cards left; the name; the values row
  between the deck and the used pile (wrapping on narrow tables); the used pile showing only its top card; the four
  places with their symbol labels (♥♦ | ♣♠ · ↑ | ↓ · →← | ←→ · ♥ | ♦ | ♣ | ♠); the message row at one fixed height;
  the choices; the timer bar. Fits a 1280 × 800 screen without scrolling at every moment, who won with "How was
  your date?" included (also checked at 1200 × 800). Narrower screens: the two cameras side by side, small, above the table.
- **P13. Whose turn.** The bar: a pill in that person's colour ("Your turn" / "{Name}'s turn", a "Rebuttal" tag on a
  rebuttal) and four dots (passed: filled; the current trial: ringed). Their camera lifts a little, with a light
  running slowly round their colour ring (5 s a lap); talking still pulses the ring itself. A banner on each change
  of turn: "Your turn", "{Name}'s turn", "Your rebuttal", "{Name}'s rebuttal", in that person's colour.
  - Your partner's turn: "{Name} is choosing…", their choices dimmed; their pick shows as the gold ring (no words),
    then their card is dealt.
- **P14. Short messages only** (the owner): "Right!", "Missed" / "{Name} missed", "Go again", "Time's up",
  "Shuffling the deck", "A fresh deck", "Shuffling". Who won: the trophy and "You win!" / "{Name} wins!" / "Draw!"
  on one line, with no line under it.
- **P15. The animations, the mockup's timings.** A pick and its card: the card slides from the deck (0.42 s) and
  turns over (0.45 s), never flashing in its place first; a miss shakes it, then the run sweeps onto the used pile,
  landing at the pile's own tilt; the next person's question and choices fade in (0.4 s). A new game: the fresh
  deck fans out face up, every card turns over, they gather in the middle, riffle, and glide into the deck's place,
  and only then "Your turn". A reshuffle: the used pile and the rest of the deck meet in the middle, riffle and
  glide back. The 30 s bar drains smoothly. With less motion, all of these are instant or a simple fade.
- **P16. The cards.** Classic faces (corner value and suit, red hearts and diamonds); the back: off-white with a gold
  double frame, with the trumpet lily in the middle (same size at every card size); its dark version (navy, gold) in
  dark mode.

**Live (P17–P20: part 3)**

- **P17. The home page.** Suit Yourself goes third (Photobooth, Colour Match, Suit Yourself), replacing Word
  Chain's Coming soon tile (Word Chain comes back later; Doodle stays Coming soon): "A card game of hunches,
  hearts, and high hopes" (with the Oxford comma).
- **P18. Its own page** (`/suit-yourself`), like Colour Match's: "Suit Yourself", "Read the cards, trust your gut,
  four in a row before the cut", Create / Join, and the mockup's picture on a loop (real turns with picks and
  misses, blue for you and pink for your partner, the gold highlight on the win). A room made here starts on Suit
  Yourself.
- **P19. The lobby.** In the picker: "Call the next card four times in a row, its colour, higher or lower than the first, in between or outside the first two, then its suit", about 5 minutes.
- **P20. Stats.** The activity's started / finished / left events (and played again), and one `suit_yourself_done`
  per game (from the host): **turns** (how long games really are: the cost estimate above), **time-outs** (is 30 s
  right; how often nobody's there) and the **result** (win or draw). No cards, no names. (The owner, part 3: only
  what would change a decision; shuffles, free passes and rebuttals dropped, to revisit later.)

## The three parts

1. **#59, the rules on the server** (this PR): the shared rules (deck, trials, free passes, shuffling, turns,
   winning, the timer), the room refereeing them, the messages; plus P10–P11. Nothing visible changes.
2. **The screens**: the table, whose turn, messages, animations, cards, who won, built from the mockup's own
   components (P12–P16), behind the preview switch.
3. **Live**: the home tile, its page, the lobby, stats (P17–P20), then release 1.2.0.

## Matching the mockup (part 2, the owner: "to a tee")

- The mockup's components are carried over, not redrawn: the card, the back, the deck, the fan, the riffle, the
  values row, the slot symbols, the turn bar, the camera ring, the timer bar, who won, and their CSS. Only the
  pretend partner and the local game are replaced by the room's state. The timings become named constants with the
  mockup's numbers.
- **Checked by independent reviewers** (fresh subagents, not the one building it): (1) side-by-side screenshots of
  the mockup and the real game at the same 16 moments (your turn, a pick, right, a free pass on each trial, a miss
  and the hand-over, the partner choosing and picking, the opening sequence at 5 points, a reshuffle, a rebuttal,
  who won, a draw; light and dark; 1280 × 800 and 1200 × 800), every difference listed; (2) a line-by-line
  comparison of the carried-over components and CSS with the mockup branch. Every difference is fixed or written
  down here with a reason before the PR asks to merge.

## Not in scope

- The site's logo (pinned: the trumpet lily is only on the card backs for now).
- Per-activity feedback wording ("How was Suit Yourself?"), Lobby / Again's pattern in the other activities, and
  the rest of the polish list: the polish pass.
- Three or more players; betting, points or a running score across games.
- Showing the whole used pile (only its top card, on purpose: you remember the rest).

## Decisions

| Question                  | Answer (and who decided)                                                                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The name                  | Suit Yourself (the owner, round 2); the code calls it `suit-yourself`                                                                                                                                     |
| Rules                     | Four trials, a miss passes the turn, the same deck carries on (the owner)                                                                                                                                 |
| Equal cards               | A free pass: the card is used, the same trial again (the owner)                                                                                                                                           |
| Ace                       | Always high; shown as the values row, not a note (the owner)                                                                                                                                              |
| When to shuffle           | Fewer than 10 left at a turn's start (recommended; the owner: "simple 10")                                                                                                                                |
| Winning                   | First to finish; the second gets a rebuttal; both finish: a draw (the owner)                                                                                                                              |
| Who starts                | Random, then the loser; random after a draw (the owner)                                                                                                                                                   |
| Timer                     | 30 s built in, random pick at 0 (the owner)                                                                                                                                                               |
| Used pile                 | Only its top card (the owner)                                                                                                                                                                             |
| Cards left                | A number on the deck (the owner)                                                                                                                                                                          |
| Whose turn                | Person's colour; the camera lifts with a slow light round its ring (the owner)                                                                                                                            |
| Picks                     | The gold ring (the owner)                                                                                                                                                                                 |
| Labels under the places   | Symbols (the owner)                                                                                                                                                                                       |
| Card back                 | Off-white, gold double frame, the trumpet lily; a dark version (the owner)                                                                                                                                |
| Lobby / Again             | Lobby lilac; Again yellow, stays yellow "Not yet" (the owner; a pattern for later)                                                                                                                        |
| Nobody there              | Pause after 2 time-outs in a row by the same person (recommended; the owner agreed)                                                                                                                       |
| The lobby's line and time | "Call the next card four times in a row, its colour, higher or lower than the first, in between or outside the first two, then its suit", about 5 minutes (proposed; the owner agreed, to see on the dev) |
| **3. Shipping**           | **Three PRs behind the preview switch, one release, 1.2.0 (recommended, as Colour Match)**                                                                                                                |

## Cost and abuse (the 5 questions)

- **Cost:** a pick is one small message in and one out to each of you; a game is roughly 30–80 picks (estimate:
  about 8 turns each, 1–4 picks a turn, plus free passes). The game lives in the booth's state only while you're
  playing; the deck is 52 cards, a few hundred bytes, well under Cloudflare's 16,384-byte record limit (to be
  tested at its largest).
  - **The 30 s timer is the one to watch:** each pick's timer is an alarm (one storage write, and a wake-up if it
    fires). Without P7's pause, two people who walked away would keep the room waking every 30 s forever (the
    alarm's wake-ups aren't messages, so the room's awake cap wouldn't stop them). With it, at most 2 time-outs, then
    it sleeps. A game sets at most one alarm a pick (about 30–80 writes, against 100,000 a day).
  - **Awake time:** every pick keeps the room awake up to 10 s (the existing cap, 20 minutes an hour, #40). A game
    of about 50 picks is up to about 8 minutes (estimate), so about two games and a photobooth an hour; measured
    with `booth_ended` once real couples play, as for Colour Match.
- **Finding things:** nothing new: the game is inside a booth you already got into.
- **Bothering the partner:** you can't pick on their turn, see the next card, or change a dealt card; spamming
  messages is capped by the existing per-seat limits.
- **Growth:** a shuffle and a comparison per pick; nothing grows with users but messages, already counted.
- **Many at once:** two tabs or both pressing at once (the room takes one message at a time; only the current
  player's first pick for a card counts); a pick arriving just after time's up counts within 1 s.

## Test plan

| Promise  | Tests (part)                                                                                                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1       | shared (52 distinct cards, values, an unbiased shuffle: every position ~1/52 over many shuffles); realtime (the order never in a message, each card once between shuffles, a fresh deck each game) (1) |
| P2, P3   | shared (every trial's right / wrong / free pass, the strict edges, 7-and-7 can't happen); realtime (only the current player, only valid choices, once per card) (1)                                    |
| P4       | shared + realtime (9 left shuffles, 10 doesn't, never mid-run, all 52 come back) (1)                                                                                                                   |
| P5, P6   | shared + realtime (random first, loser starts, rebuttal: finish = draw, miss = starter wins; second finisher wins) (1)                                                                                 |
| P7       | realtime (30 s on the room's clock, random pick at 0, 1 s grace, pause after 2 in a row, Continue) (1)                                                                                                 |
| P8       | realtime (leave and come back mid-run, reload; the clock stands still) (1); e2e (2)                                                                                                                    |
| P9       | realtime (Lobby / Again both choose, the loser starts) (1); web (the buttons' colours and "Not yet") (2)                                                                                               |
| P10, P11 | shared + realtime Colour Match tests (1)                                                                                                                                                               |
| P12–P16  | web (each screen and message); e2e at 1280 × 800 and 1200 × 800; the two fidelity reviews (2)                                                                                                          |
| P17–P20  | web, e2e and stats tests (3)                                                                                                                                                                           |

## Changes

- 2026-12-16 (writing part 1's tests): P7 now says when the 30 s starts (after each animation's length) and
  that a pick names its place in the game (once only).
- 2026-12-16 (the independent review, part 1): Continue pressed while your partner is away starts the fresh 30 s
  standing still until they're back (P8); a time-out's next 30 s start from when the room picked, after its card is
  shown (P7). Cost note: in fast play each pick's earlier alarm still wakes the room once (bounded by play).

- 2026-12-16 (starting part 2, #61): the mockup's free pass takes 2.82 s on screen (dealt and turned over 1 s,
  "Go again" 1.4 s, onto the used pile 0.42 s), so its 30 s now start after **2.9 s** (was 2.4: the next 30 s would
  have started before the card was on the pile). Part 2's choices, written down:
  - **The starter's fourth right card** says "Right!" (as any right card), then the run sweeps to the used pile and
    the rebuttal banner shows. The mockup's longer line there ("Four in a row! Alex gets one run to tie") isn't one
    of P14's short messages, and wouldn't fit the hand-over's 3.4 s.
  - **Your partner's pick** shows as the gold ring for 0.3 s before their card is dealt (the mockup's pretend
    partner showed it 0.7 s; the room sends the pick and its card together, and 0.7 s wouldn't fit inside 1.8 s).
  - **Paused** (P7): the message row says "Paused" and a yellow Continue replaces the choices (the mockup had no
    pause).
  - **Coming back or reloading** (P8) shows the table as it is now, without replaying what you missed; more than one
    pick arriving at once (a slow connection) also jumps straight to the latest.
  - **The lobby** lists Suit Yourself only where the preview switch is on (`PREVIEW_ACTIVITIES=suit-yourself`):
    production's lobby and home page don't change until part 3. There it takes Word Chain's place (third, as P17
    on the home page), so the lobby keeps its four.
  - **The page** uses the mockup's own width and top padding while in Suit Yourself (wider than the photobooth's,
    as the mockup); its bottom padding is the room's 20 px, not the mockup's 96 px (that only made room for the
    mockup's options panel, and with it who won didn't fit 1280 × 800).
  - **Colours:** each person's own colour from the room (the mockup always had you blue and your partner pink; a
    room's host starts pink).
  - **The timer bar** follows the room's 30 s: where the screen's animation is shorter than the room's allowance
    (a miss, 0.4–0.6 s; the rebuttal hand-over, about 0.9 s; the opening and a reshuffle, about 0.2 s), the bar
    waits full for that moment. Watching your partner, their card's 0.3 s ring makes their bar start about 0.3 s
    drained (yours never is).
  - **Your choices** can only be pressed once the room will take them: from 1 s before its 30 s start, and not
    while your partner is away (the clock stands still; their camera says they left). A pick the room didn't take
    (nothing changes for 3 s) can be made again.
  - **With less motion** the camera lift and the fan's gather are instant too (the mockup still moved them).
  - **The bar's middle** sits a little left of the mockup's: the room's own code chip (with its link) is wider than
    the mockup's stand-in.
- 2026-12-16 (the owner, trying the dev again, #61): who won says what your partner chose before you have ("Sam is
  ready to go again" / "Sam wants to go back to the lobby"), and when you chose different ones, "You both need to
  pick the same one" (the photobooth's Done screen's words; the room already clears both, as there).
- 2026-12-16 (the owner, trying the dev, #61): narrower screens put the two cameras side by side, small, above the
  table (stacked full width, each camera took most of the screen; the mockup did the same); Random can land on an
  activity switched on early (it only ever picked the released two); the opening no longer sticks on "A fresh deck"
  under the dev server's strict mode (React starts each screen twice there; the production build doesn't).
- 2026-12-16 (the two fidelity reviews, #61): fixed: your own time-out no longer waits before its card; your
  partner's timer stays showing under their gold ring (it vanished at once); the camera lift and the fan's gather are
  instant with less motion; your picked button keeps the mockup's hover; after "Right!" the question, its
  choices and your gold ring stay until the message has shown, then the next trial (the next question had shown as
  soon as the card landed: found comparing the screenshots afterwards).

- 2026-12-16 (part 3, #62): P20's stats cut to turns, time-outs and the result (the owner: "I can revisit the stats
  we collect later"). Random can land on any live activity, so with three it may land on either other one (Colour
  Match's #58 test said "always the Photobooth": true only with two). Word Chain leaves the home page and the lobby
  (as the mockup); the room still knows it, Coming soon.
  The page matches the mockup's (/card-streak) frame for frame, in light and dark; it adds the Rejoin card (shown only
  when you have a room to go back to), as Colour Match's page; with less motion its picture is the win, still (as
  Colour Match's picture, #58 review M1). Animations never hold the game up: a hidden tab or window can pause them,
  so each move is waited for no longer than its own length (found by the browser tests under load).

- 2026-12-17 (the owner, trying part 3, #62): the lobby's line, clearer and without a colon ("in or out" was
  ambiguous): "Call the next card four times in a row, its colour, higher or lower than the first, in between or outside the first two, then its suit". The owner's first wording (202 characters) was cut off by the panel's two lines, so this is its
  shorter form (the owner's pick; 133 characters, whole on a laptop, a phone still cuts its end).

## Part 1, as built (#59)

`packages/shared/src/suitYourself.test.ts` (42: P1 the deck, an unbiased shuffle, nothing undrawn in a browser's
copy, no card twice; P2 every trial, strict edges, only the current player, only this trial's choices, once per
card, nothing after the end; P3 free passes on trials 2 and 3, 7-and-7 can't happen; P4 9 shuffles, 10 doesn't,
never mid-run; P5 who starts; P6 the rebuttal, a draw, the second player winning; P7 the opening's 5.5 s, 1 s early
and late, each animation's time, the random pick, the pause after 2, a real pick resetting it, Continue; P8 pause and
resume; the review's M1, M2 and alternating time-outs), `packages/shared/src/colourMatch.test.ts` (P10, P11) and
`apps/realtime/test/suitYourself59.test.ts` (34: Coming soon; P1 the deck kept by the room, never in any message,
different shuffles; P2, P3 refereed, refusals out loud, two tabs; P4; P5, P6, P9 the end, Again, Lobby; P7 the alarm,
the random pick, the pause and no more alarms, Continue; P8 away and back; cost: the record's size, one write a pick;
the review's M1 (Continue while away; a silent partner at time's up), a random starter, a draw and the second
player's win through the room).

## Part 2, as built (#61)

`apps/web/src/features/suit-yourself/SuitYourself.test.tsx` (47: P12 the three columns, the deck's count, the
values row between the deck and the used pile and its marks, the used pile's top card only, the places' symbols,
each trial's question and choices, the 30 s on the room's clock (red for the last 5, starting when the room's do,
standing still while your partner's away); P13 the pill, the dots, the Rebuttal tag, the camera lifting, the
hand-over and rebuttal banners, your partner's gold ring before their card (and their timer under it); P2 and P7
on screen: a pick sent once naming its place, nothing on your partner's turn, again if the room didn't take it,
Paused and Continue; P14 every message, nothing longer; P9 who won, Lobby lilac and Again yellow staying yellow
"Not yet", "How was your date?"; P8 a reload at once, several picks at once; P15 dealt face down then turned over,
the fade, the swept miss on top of the pile; P16 the faces' colours, the back and its dark version) and
`apps/web/e2e/suitYourself61.spec.ts` (7, two real browsers: the opening then one person's turn and the same card
on both screens, fitting 1280 × 800; a miss handing over; a reload; your partner away; 1200 × 800; who won at both
sizes).

## Part 3, as built (#62)

`apps/web/src/live62.test.tsx` (P17 live in the room, third on the home page in Word Chain's place, its card and
link; P19 the lobby's line, time and list; P18 the page's name, tagline, Create / Join, the picture (four places,
hidden from screen readers, your turn then your partner's, ✓ and ✗ after each card, still on the win with less
motion), its page name in the stats, a room made there starting on Suit Yourself), `apps/web/src/features/rooms/
suitStats62.test.ts` (P20 started, finished, played again, left from "game", not from who won; one
suit_yourself_done a game from the host with only turns, time-outs and the result; nothing else on the
allow-list), `packages/shared/src/lobby.test.ts` (Random can land on it) and `apps/web/e2e/live62.spec.ts` (home →
its page → Create → both start on it and play; the page on a phone, its picture looping).
