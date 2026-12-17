# 55: Colour Match

**Status:** Approved 2026-12-15; part 1 (the rules on the server) implemented in #55; part 2 (the screens) in #57;
part 3 (live) in #58 · **PRs:** #55, #57, #58 · **Tags:** `progress/55-colour-match-rules`,
`progress/57-colour-match-screens`, `progress/58-colour-match-live` · **Version:** 1.1.0 (a new
activity: a minor version, released when all three parts are in)

## Goal

A second thing to do together, with no camera needed: a colour shows for a moment, each of you makes it again from
memory with three bars, and whoever is closer gets the point. Quick (a few minutes), playful, and a reason to come
back after the photobooth.

## Sketches

Mockups: `exp/colour-match-mockups` (`/mockup-colour`, 15 rounds), shown to the owner in the browser; screenshots of
the agreed screens in `docs/specs/55-colour-match/`. Every screen keeps the room's glass bar and the same three
columns (you · the game · your partner), so the cameras never change shape.

```
 [Magnolia]   (1)(2)(3)  Alex 0 – 0 Sam          Leave  Room ABC-DEF  ☾      ← the glass bar: a pill per round
 ┌────────┐  ┌──────────────────────────┐  ┌────────┐
 │ Alex   │  │ Settings / the colour /  │  │  Sam   │                      ← you always on the left (#25)
 │ camera │  │ the bars / the reveal /  │  │ camera │
 │        │  │ who won                  │  │        │
 └────────┘  └──────────────────────────┘  └────────┘
```

1. **Settings** (`1-settings-different.png`, `2-settings-waiting.png`): "See the colour for" 1s · 3s · 5s; "Time to
   answer" 10s · 20s · 30s · No limit; "Match" Best of 3 · 5 · 7. Each choice has your dot and your partner's on its
   corner; a gold ring once you both picked it. Under a setting where you differ: "Sam wants 3s" (tap it to pick
   it). Ready (the photobooth's: "Not ready" once pressed, "Waiting for Sam" / "Sam is ready" under it); until you
   agree it can't be pressed and says "Pick the same settings to start".
2. **See it** (`3-see-it.png`): the colour, big, in the middle; the yellow bar draining and the seconds counting
   down; "Remember this colour".
3. **Match it** (`4-match-it.png`): your swatch and three unlabelled bars (hue, saturation, brightness), each painted
   with what moving it would do; a small solid circle in your current colour as the handle (no hex code while you
   pick); Lock in; "Sam is matching…" / "Sam locked in"; the bar draining if there's a time limit.
4. **Reveal** (`5-reveal.png`, `6-reveal-waiting.png`): your guess under your camera, your partner's under theirs,
   the colour in the middle; each one's hex code on a small white tag inside it (both guesses' bottom left, the
   colour's bottom centre); both scores out of 100 with +1 beside the winner's; "Sam gets the point"; Next round
   (the same Ready). The deciding round has no button: 3 s, then who won.
5. **Who won** (`7-winner-*.png`): "Alex wins!" (or a draw), the totals, and a chip per round in at most two centred
   rows (2 · 2-1 · 2-2 · 3-2 · 3-3 · 4-3); each chip: your guess on its left half, your partner's on its right, a
   thin line between, the colour as a circle in the middle; the scores under it, the winner's on yellow. Lobby /
   Again; "How was your date?" at the very bottom.

## Promises

**The game (P1–P8)**

- **P1. Settings, agreed together.** Three settings, each person picks: see it for **1, 3 or 5 s** (default 5);
  answer in **10, 20 or 30 s or no limit** (default no limit); **best of 3, 5 or 7** (default 3). The game uses a
  setting only once you both picked the same.
  - Your dot and your partner's show on each choice; a gold ring when they're the same.
  - "{Partner} wants {choice}" under each setting where you differ; tapping it picks it.
  - Ready can't be pressed until all three agree ("Pick the same settings to start"); then it's the photobooth's
    Ready ("Not ready" once pressed; "Waiting for {partner}" / "{Partner} is ready").
  - Changing any setting takes back both of your Readys (what you were ready for changed).
  - Attack: values other than the listed ones are refused by the room; the room only starts when both seats are
    ready on the same settings (two tabs, a hacked page or a race can't start it otherwise).
- **P2. The colour.** The room picks it (random, the same for both), when you're both ready: hue 0–359, saturation
  30–100, brightness 30–100 (no near-greys or near-blacks, which are no fun to match). It shows for the agreed
  time, counted on the room's clock so both screens count together (#17 P13).
  - The colour reaches the browsers only when its countdown starts (not earlier).
- **P3. Matching it.** Three unlabelled bars (hue, saturation, brightness; named for screen readers), each painted
  with what moving it would do, and a swatch of your guess. The handle is a small solid circle in your current
  colour. The bars start somewhere random each round (chosen in your browser). No hex codes while the colour shows
  or while you pick (nothing to memorise or copy): only on the reveal (P4b).
  - Lock in sends your guess; you can't change it after. With a time limit, when the time's up **whatever your bars
    show at that moment is locked in for you**: a complete colour, never a half-made one (the yellow bar drains
    meanwhile). The only exception: if your browser has lost its connection then, there's nothing to send, and
    the match waits for you (P7).
  - **No answer:** time ran out and you never moved the bars (their random start can't win a point by luck), or
    your browser sent nothing. Pressing Lock in always counts as an answer, moved or not.
  - A lock-in up to **1 s** after time's up still counts (network delay). A browser that's still connected but has
    sent nothing by then (a stuck tab) gets **no answer** for that round (P4). The room
    checks with one alarm, set for that moment. A connection that has gone silent without closing (a phone that lost
    signal) is let go then instead: the round stands still from when it was last heard, and its browser reconnects
    and gets its time back (P7).
  - Lock in opens 0.5 s before the colour's time is up (the two screens' clocks are never quite the same).
  - Your partner sees "{You} is matching…" then "{You} locked in", never your guess, until you've both locked in
    (the room holds the guesses and sends neither before both are in).
  - Attack: a guess outside the ranges, a second lock-in, or one outside the matching step is refused (and the
    browser is told, as it is for a settings change inside the 250 ms gap).
- **P4. Scoring.** The room scores each guess out of **100, to one decimal** (e.g. 82.6), from how different the
  two colours look to the human eye (the CIEDE2000 colour difference, in the standard Lab colour space):
  **100 − 2 × difference**, never below 0. So a colour you can't tell apart scores about 98, a near miss about 80,
  a different colour about 0. (A starting point: tuned on real rounds with the stats.)
  - The closer guess gets the round's point; equal to one decimal: a point each.
  - No answer scores 0 and never gets the point: if only one of you answered, they get it; if neither did, nobody
    does (the owner, 2026-12-15).
  - The browsers never score: a hacked page can't give itself a better score.
- **P4b. Hex codes on the reveal only.** Each swatch on the reveal carries its hex code (`#RRGGBB`, capitals) on a
  small white tag inside it: both guesses' at the bottom left, the colour's at the bottom centre. Worked out from
  the same numbers the room scored.
- **P5. Rounds and the end.** Best of N: first to ⌈N/2⌉ points (2, 3 or 4) wins, and the match ends the moment
  someone gets there. If you both get there on the same round (a tie on the deciding round), it's a draw.
  - A match is never longer than N rounds (3, 5 or 7): after round N it's over, whatever the score: more points
    wins, the same is a draw (e.g. nobody ever answered, or tied and then nobody answered). So rounds nobody
    answers can't go on forever (the owner, 2026-12-15).
  - After each reveal, both press Next round (the same Ready); the next colour shows once you're both ready.
  - The deciding round's reveal stays 3 s, then the winner screen: no button, "{Name} wins the match!" (or "It's a
    draw!") where Next round would be.
- **P6. Who won.** "{Name} wins!" or "Draw" (the owner, trying part 2), the totals, and a chip per round in at most two centred rows:
  2 rounds → 2; 3 → 2, 1; 4 → 2, 2; 5 → 3, 2; 6 → 3, 3; 7 → 4, 3. Every chip the same shape at every size (its
  corners in proportion). Then Lobby / Again (as on the photobooth's Done: you both choose the same one, #25), and
  "How was your date?" at the very bottom (#52 P6).
  - Again: the settings screen, with the last match's settings picked for both.
- **P7. Your partner leaves, or you reload.** The match waits where it is (the room keeps it, like the shoot):
  coming back, you're on the same step with the same scores; a guess you'd locked in stays locked. While your
  partner is away, the step says "Waiting for {partner} to come back" and nothing counts down.
  - Accepted (a couple's game): someone could drop their own connection to stop the clock and keep matching
    offline, and while one of you is away the other's time stands still too. Lobby alone after a dropout goes on its
    own at 30 s, as on the photobooth's Done (#42 P13).
- **P8. The layout.** The room's glass bar on every step, with a pill per round (the current one dark; a played one
  with its winner's dot, both dots for a tie) and the score "Alex 1 – 0 Sam" in each person's colour. The same three
  columns on every step (portrait cameras that never change shape). Everything fits a 1280 × 800 laptop screen
  without scrolling (the photobooth's rule, #30), whatever the settings and the number of rounds. On narrower
  screens it stacks like the photobooth. The camera is optional: the game works with it off.
  - Each person's colour (#20) is used for their dots, pills, score and recap side. The score numbers are their
    camera's colour (the owner: "the pink looks more dark red"), unless it's too pale to read on white (under 3:1:
    Violet, Orange, Baby Blue, Lime), when its darker shade is used in light mode; dark mode always the camera's.
  - A name nobody gave shows as "Partner" (not "Your partner") in the scores and the bar.
- **P8b. The mockup's animations** (the owner, round 18; brought into part 2 by the owner: "if we already
  designed it, implement it now"), all off for people who asked their device for less motion:
  - the colour fades in with a tiny grow (0.42 s);
  - Lock in gives a little press: the swatch dips and the button says "Locked in ✓" (0.45 s, then it's sent);
  - the scores count up from 0 (0.7 s); +1 pops in after the count;
  - the glass bar's score pulses when a point lands; the recap's chips rise in one by one (0.11 s apart);
  - the yellow bars drain smoothly (not a step a tick), standing still while the round does (P7);
  - the colour and the panels glide between screens (the browser's own screen transitions, 0.35 s).

**Around it (P9–P10)**

- **P9. Stats** (#52): the activity's events with `activity: "colour-match"`: started (from the lobby), finished
  (the who-won screen), left (with its screen: `settings`, `round`, `reveal`; not from who won, which is done) and
  played again (Again); and one `colour_match_done` per match: `see` (1, 3, 5), `answer` (10, 20, 30, or 0 for no
  limit), `best_of` (3, 5, 7), `rounds` (1–7), `draw` (yes/no), `no_answers` (rounds nobody answered) and `scores`,
  each round's two scores rounded to whole numbers, the host's first (e.g. `83-91,40-77`). Sent by the host's
  browser only, so a match counts once (each browser still sends its own started/finished/left). No colours, names
  or codes. Its page is `colour-match` in the page events.
- **P10. Off until it's finished, then on.** The game ships in three parts; the card stayed "Coming soon" until the
  last part (#58), which switches it on everywhere: the home page, the lobby, the room. The release (1.1.0) is
  merged then.
  - To try it before then (#57): `PREVIEW_ACTIVITIES=colour-match` in the room's git-ignored `.dev.vars` and
    `NEXT_PUBLIC_PREVIEW_ACTIVITIES=colour-match` in the website's git-ignored `.env.local`, and the automated
    tests' own servers. Never in production (tested: neither production config has it); with only one side set,
    the room still refuses it. Switched on early, a game doesn't count towards Random (below).

**Going live (#58, P11–P17, from the owner's mockup rounds: `exp/colour-match-live-mockups`)**

- **P11. The home page:** Colour Match second, next to the Photobooth (the live ones together, then Coming soon);
  its line "A memory game in every shade and form" (the owner). The lobby's line: "See a colour for a moment,
  then mix it from memory, closest gets the point"; "About 3 minutes". No full stops (the settings screen's line
  too).
- **P12. Its own page**, `/colour-match`, like the Photobooth's: "Colour Match", "Remember the hue, mix it anew,
  see who's closer of you two" (the owner), Create and Join, and a picture of a round on a loop (the owner's pick,
  round 5–6, with no words or names):
  - the colour, with a 3-2-1 countdown right under it; your square (your colour's edge) and your partner's
    (theirs) empty; your partner's shows "?" until the reveal;
  - then the colour's space is blank while your colour mixes with the three bars and the yellow bar drains; your
    Lock in press; then the reveal: every colour with its hex code, both scores counting up, +1 for the closer
    (you one round, your partner the next);
  - the bars always there (greyed out except while you mix), starting each round from your last colour (they
    never jump); only the colour squares fade between rounds;
  - smooth (no whole-number steps); for people who asked for less motion, a still picture of the reveal; it stops
    drawing while it's off screen.
- **P13. Start on the activity you came from:** a room made from an activity's page starts with that activity
  picked for you, and your partner joins on it (#30 P15: a newcomer starts on their partner's pick). Either of you
  can still change it.
- **P14. Leave goes home** (the home page shows every activity), and the room's other back link says "All
  activities".
- **P15. Random in the lobby:** once two activities are live, it sits in the panel's top-right corner (no extra
  row: the lobby still fits 1280 × 800). While its highlight runs, the panel keeps the pick from before; it changes
  once the roll lands. The highlight is gold in dark mode too (it was blended through pink).
- **P16. "You" in sentences:** "You get the point", "You win!", "You win the match!"; your partner by name ("Sam
  gets the point"), or "Your partner" with no name.
- **P17. Quiet tests:** the test browsers don't play sound through the computer's speakers, and the test Firefox
  doesn't wake the computer's real microphone (its echo cancellation and noise processing are off: they switched
  the owner's Bluetooth headphones into call mode). The sound tests still measure the sound inside the browser.

## The three parts

1. **#55, the rules on the server** (this PR): the shared rules (settings, the colour, scoring, rounds, the
   winner), the room refereeing them, the protocol. Nothing visible changes. P1–P5, P7 (the room's side).
2. **#57, the screens**: settings, see it, match it, reveal, who won, Lobby / Again, the glass bar, the mockup's
   animations; the owner's no-answer rule; the switch to try it locally. P1–P8b (the fit at 1280 × 800 checked for
   1–3 rounds and 7).
3. **#58, live**: the stats, the fit at 1280 × 800 for every case (2–7 rounds), the home page and Colour Match's
   own page, starting on the activity you came from, Leave going home, Random in the panel's corner, "You" in
   sentences, quiet tests. P8–P17.

## Not in scope

- Three or four players (the room is two seats for now).
- Other games' scoring modes (closest wins only); a running total across matches.
- Hiding the colour from someone determined to cheat (the browser has to show it; a phone camera could photograph
  it anyway): the room picks, scores and hides the guesses, which is what matters.
- Bringing "can't press until you agree" to the lobby and the photobooth (the owner liked it: proposed after this).
- Animations beyond the mockup's (P8b).

## Decisions

| Question                       | Answer (and who decided)                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| The settings                   | See 1/3/5 s, answer 10/20/30 s or no limit, best of 3/5/7 (the owner)                       |
| Defaults                       | 5 s, no limit, best of 3 (proposed; the owner agreed)                                       |
| Score                          | Out of 100, one decimal (the owner: "not 0–10, that copies dialed")                         |
| The controls                   | Three unlabelled bars (the owner); a small solid circle handle (the owner, round 10)        |
| Where the bars start           | Random every round (recommended; fair, the same each round)                                 |
| Layout                         | The same three columns throughout, portrait cameras (the owner, round 5)                    |
| Dots on the choices            | Both on the pill's corner (the owner, round 4–7)                                            |
| Help when you differ           | "{Partner} wants X" under each setting, tap to pick it; "Pick the same settings to start"   |
| Ready                          | The photobooth's Ready for the settings and Next round; a change takes back both (round 15) |
| After a round                  | Both press Next round (the owner); the deciding round: 3 s, then who won (the owner)        |
| The recap                      | Split chips with a thin line, at most two rows: 2 · 2-1 · 2-2 · 3-2 · 3-3 · 4-3 (the owner) |
| A tie on the deciding round    | A draw (recommended: no sudden death, keeps matches short)                                  |
| Nobody answers a round         | No points; a match ends after N rounds at most (the owner, 2026-12-15)                      |
| Cheating by reading the colour | Accepted (a couple's game); the room picks, scores and hides guesses                        |
| Shipping                       | Three PRs behind "Coming soon"; one release, 1.1.0 (the owner)                              |

## Cost and abuse (the 5 questions)

- **Cost:** the match is in the booth's state only while you're in Colour Match (none in the lobby or the
  photobooth, so their records stay as small as before). A best of 7 at its largest, with the longest names, is
  well under Cloudflare's 16,384-byte limit for each connection's record (tested). A timed round sets one alarm (one
  storage write) and the room sets its usual one again when it has fired: at most 2 writes a timed round, about 14 a
  best of 7 (tested, against 100,000 a day); a round with no limit sets none (tested).
- **Messages:** a round is about 6–8 small messages (ready ×2, lock ×2, next ×2, the room's answers), all while the room is
  awake anyway for the call; a best of 7 is about 60. No new storage writes: the match lives in the booth state,
  which is carried in the connections and saved when the last person leaves (as today, #40). No new requests to
  Cloudflare or anyone else. The existing per-seat message limits (#40) cap a flood.
  - **The room's awake time (the one to watch):** each message keeps the room awake up to 10 s, and a room may be
    awake 20 minutes an hour and 60 a day (#40). The call costs nothing (it's direct), but every Ready, Lock in and
    Next round does: up to about a minute a round, so a best of 7 up to about 7 minutes (estimate). Three long
    matches and a photobooth in one hour could reach the cap and close the room as busy. Measured with the server's
    `booth_ended` (its awake time) once real couples play; if they come close, fewer messages a round (e.g. Next
    round folded into Lock in) or a higher cap.
- **Finding things:** nothing new: the game is inside a booth you already got into.
- **Bothering the partner:** settings changes are rate-limited like every booth change; a partner can't see your
  guess early, change your guess, or score themselves; spamming Ready/Not ready is capped by the message limits.
- **Growth:** the room does a little arithmetic per lock-in; nothing grows with users but messages, already counted.
- **Many at once:** both locking in at the same instant, both pressing Ready, two tabs (the room handles one message
  at a time and accepts each seat's lock-in once); a lock-in arriving just after time's up still counts if it's
  within 1 s of the deadline (network delay).

## Test plan

| Promise | Tests (part)                                                                                                      |
| ------- | ----------------------------------------------------------------------------------------------------------------- |
| P1      | shared rules (values, agreement, a change clears both); realtime (refused values, start only when both ready) (1) |
| P2      | shared (ranges, randomness); realtime (same colour for both, sent only at the countdown) (1)                      |
| P3      | realtime (guesses hidden until both in, one lock-in, ranges, time's up) (1); web (bars, handle, Lock in) (2)      |
| P4      | shared (CIEDE2000 against published reference pairs; the 100 − 2 × difference curve; ties) (1)                    |
| P5      | shared + realtime (first to 2/3/4, ends at once, a draw, Next round needs both) (1); web (3 s, then who won) (2)  |
| P6      | web (the rows for 2–7, same shape, Lobby / Again, feedback at the bottom) (2)                                     |
| P7      | realtime (reload and come back mid-match, a lock-in kept, nothing counts while away) (1); e2e (2)                 |
| P8      | web (bar pills, score, colours) (2); e2e at 1280 × 800 for every step and 2–7 rounds (3)                          |
| P9      | web stats tests (3)                                                                                               |
| P10     | web + realtime (Coming soon until part 3; the lobby can't start it) (1, 3)                                        |

**Part 1, as built (#55):** `packages/shared/src/colourMatch.test.ts` (66: P1 values, P2 ranges, P3 guess ranges,
P4b hex, P4 CIEDE2000 on 26 published pairs and the curve, P5 first to 2/3/4 and draws, the round's clock and its
pause) and `apps/realtime/test/colourMatch55.test.ts` (57: P1 agreement, Readys and attacks; P2 the same colour for
both, only at the start; P3 hidden guesses, one lock-in, the colour's time, 1 s grace, no answer, the alarm; P4 the
room scores; P5 Next round, the end, a draw, best of 7; P6 Again and Lobby; P7 pause, resume, a kept lock-in; P10;
the record's size and no storage writes).

## Changes

- 2026-12-15: drafted from 15 rounds of mockups with the owner (2026-12-14/15).
- 2026-12-15, the owner's review: when time's up, whatever the bars show is locked in (a complete colour); hex
  codes while matching (yours, live) and on the reveal (all three), never while the colour shows; the awake-time
  cost written down, to measure.
- 2026-12-15, mockup rounds 16–18: hex codes on the reveal only (on a tag inside each swatch: guesses bottom left,
  the colour bottom centre), none while picking; six small animations kept (P8b, part 3).
- 2026-12-15, building part 1: a stuck tab that sends nothing by 1 s after time's up gets no answer (0) for that
  round, so a round can't hang; Colour Match's state is kept only while you're in it (the lobby and photobooth
  records stay as small as before).
- 2026-12-15, the independent review: a silent connection at time's up is let go (the round stands still for it)
  instead of freezing the round or scoring 0; refused settings changes and lock-ins are said out loud; Lobby alone
  goes on its own at 30 s on the who-won screen too; the cost corrected (a timed round is up to 2 writes).
- 2026-12-15, the owner, after part 1: a round with no answer from either of you gives no points (was a point
  each), and a match ends after N rounds whatever the score (more points wins, the same is a draw). Untouched bars
  at time's up are no answer, not a random guess. (Built in part 2, #57.)
- 2026-12-15, building part 2 (#57): the screens as in the mockups (no animations yet); a switch to try it locally
  before it's finished; the independent review: a lock-in the room never confirms comes back after 2 s (you can't
  get stuck), Again's next match keeps its 3 s reveal, no flash of the colour when your partner is back, "Waiting
  for {partner} to come back" on the settings screen too. Accepted: a reload in the 1 s after time's up counts as
  no answer; a Ready sent before the room has your newest setting is dropped (press it again).
- 2026-12-15, the owner, trying part 2: "if we already designed/coded it, implement it now": the mockup's
  animations (P8b) and smooth bars move from part 3 into part 2, with the deciding reveal's "{Name} wins the match!"
  line that part 2 had missed.
- 2026-12-15, the owner, trying part 2 again: the screen changes copied exactly from the mockup (the colour fades to
  the bars; no pop when the colour first shows); score numbers in each camera's colour; "Partner"; "Draw".
- 2026-12-15/16, the owner's mockup rounds for part 3 (`exp/colour-match-live-mockups`, rounds 1–6): Colour Match
  next to the Photobooth; its own page; the picture (8 ideas, then preview 8 refined: no words, partner's "?", the
  countdown closer, the bars staying, fades on the colour squares only, the winner taking turns); the tagline and
  card line; Random in the panel's corner (B–F compared), waiting for the roll to land; rooms starting on the
  activity you came from; Leave going home; "You get the point"; the gold roll in dark mode; quiet tests (the
  Bluetooth headphones, traced to the test Firefox's sound processing with the owner listening).
- 2026-12-16, building part 3 (#58): the independent review: the picture showed nothing with less motion (now the
  reveal, still) and kept drawing off screen; Create got stuck when the browser blocks storage; the lobby's label
  said "You both picked" during a roll; "Your partner" with no name; the page's own name in the stats;
  colour_match_done from the host only (it counted each match twice). Also found: the picture's loop could run out
  of stack (a large clock); `pnpm check` had been reusing old room and website results when only the shared rules
  changed (fixed in turbo.json).
- 2026-12-16 (#59, after #58): a tie at 0.0 (two complete misses) gets nobody the point (P4); best of 5 is the default
  (P1, was best of 3). The room's and the website's older tests now say best of 3 where they were written for it.
