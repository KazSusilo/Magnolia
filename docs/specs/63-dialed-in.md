# 63: Dialed In (the listening game)

**Status:** Implemented in #63, #65, #66 · **PRs:** #63 (part 1, the rules), #65 (part 2, the
screens and the sound), #66 (part 3, live) · **Version:** 1.3.0 (a new activity: a minor version, released when all three parts are in)

## Goal

A fourth thing to do together, a listening game: a note plays for a moment, each of you turns a dial to find it
again by ear, and whoever is closer gets the point. Quick (about 3 minutes), a little silly (the lines on the
reveal), and something different from the camera and colour games. Inspired by dialed.gg's sound game, but its
own: a dial, Magnolia's look, two people at once.

Mockups: `exp/perfect-pitch-mockups` (16 rounds, 2026-12-17/18; it started as "Perfect Pitch"), the game against a
pretend partner at `/mockup/perfect-pitch`, its page at `/perfect-pitch`, the home tile at `/`. **Parts 2 and 3
must look, sound and move exactly like that mockup**; anything different is a bug unless it's written down here.
The code calls the game `dialed-in` (its page `/dialed-in`).

## Sketches

The same three columns as Colour Match (your camera · the game · your partner's), the room's glass bar on top.

```
 [Magnolia]   (1)(2)(3)  You 0 – 0 Sam            Leave  Room ABC-DEF  ☾      ← a pill per round, the score
 ┌────────┐  ┌──────────────────────────┐  ┌────────┐
 │🔇 You  │  │ Settings / 3-2-1 / the   │  │🔇 Sam  │      ← 🔇: the call's sound paused while you listen
 │ camera │  │ note / the dial / reveal │  │ camera │         and match
 │        │  │ / who won                │  │        │
 └────────┘  └──────────────────────────┘  └────────┘
 [your guess]                               [Sam's guess]                 ← at the reveal, under each camera
```

1. **Settings:** "Dialed In", "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point";
   "Hear the note for" 1s · 3s · 5s; "Time to answer" 10s · 20s · 30s · No limit; "Match" 🏆 First to 3 · 🏆 First to 5 (a trophy: what you need to win);
   the sound check (a play button for a test note, the volume slider between a muted and a loud speaker,
   "Headphones recommended"); Ready.
2. **Get ready:** a big 3, 2, 1 in a square card; "Get ready to listen" under it.
3. **Listen:** the note plays; the square shows sound bars bouncing behind a heavy blur (never the note's own
   picture); the yellow bar drains with the seconds; "Listen closely".
4. **Match:** your note's picture (the strings, in your colour, moving while it plays); the dial (the knob, the
   pitches written round it, your arrow, your Hz in the middle); the yellow bar and seconds if there's a limit;
   Lock in; "{Partner} is matching…" / "{Partner} locked in". Your guess plays all the time you're matching, after
   a moment of quiet, until you lock in; then the sound stops but your strings keep moving (never frozen).
5. **Reveal:** the note's strings (yellow, moving), "The note" and its Hz big with a play button beside it; under
   it the dial, dimmed, turned to the note, with three arrows (the note's bigger, behind; yours; your partner's);
   under each camera that person's guess: their strings, Hz with how far off beside it ("+10" when 10 Hz above the
   note, "−10" below, "±0" on it; in a dark gold, quieter than the note's yellow: the owner, trying part 2), a line
   from the table below, a play button, their
   score counting up, +1 for the closer; "You get the point" (or theirs, a tie, nobody); Next round. Nothing plays
   by itself.
6. **Who won:** the trophy and "You win!" / "{Name} wins!" / "Draw" on one line; the totals; a card per round in at
   most two centred rows (three thin rows each: yours, the note's in the middle, your partner's; each a little
   wave, always moving, and its Hz), the two scores under it, the winner's on yellow; Lobby / Again; "How was your date?".

## Promises

**The rules (P1–P8: part 1, the room)**

- **P1. Settings, agreed together.** Each person picks: hear the note for **1, 3 or 5 s** (default 3); time to
  answer **10, 20 or 30 s or no limit** (default 20); **first to 3 or first to 5** (default 3). As in Colour Match:
  both people's dots on each choice, a gold ring when you agree, "{Partner} wants {choice}" under a setting where
  you differ (tap it to pick it), Ready can't be pressed until all three agree ("Pick the same settings to start"),
  then the photobooth's Ready ("Not ready" once pressed; "Waiting for {partner}" / "{Partner} is ready"). Changing
  a setting takes back both Readys.
  - Attack: any other value is refused by the room; it only starts when both seats are ready on the same settings
    (two tabs, a hacked page, a race).
- **P2. The note.** The room picks it when you're both ready, random and the same for both, between **166 and
  1,082 Hz**: the middle 90% of the range (150–1,200 Hz) on the scale the ear hears (so a note is as likely to be
  low as high, and never right at the dial's ends). Its moments are on the room's clock, so both screens move
  together: **3 s** of 3-2-1, then the note for the agreed time, then matching.
  - The note's pitch reaches the browsers only when its 3-2-1 starts (not earlier). (The browser must have it to
    play it, so a hacked page could read it then: accepted, as Colour Match's colour.)
- **P3. Matching it.** Guesses are **150 to 1,200 Hz** (the dial's ends). The dial starts somewhere random each
  round (between 15% and 85% of the way round, chosen in your browser). Lock in sends your guess; you can't change
  it after.
  - With a time limit, when time's up **whatever your dial shows is locked in for you**. **No answer:** time ran
    out and you never moved the dial (its random start can't win by luck), or your browser sent nothing. Pressing
    Lock in always counts, moved or not.
  - Lock in opens **0.5 s** before the note stops (the two screens' clocks are never quite the same).
  - A lock-in up to **1 s** after time's up still counts (network delay); a stuck tab gets no answer; a silent
    connection is let go and the round stands still for it (all as Colour Match, #55 P3).
  - Your partner sees "{You} is matching…" then "{You} locked in", never your guess, until both are in.
  - Attack: a guess outside 150–1,200 Hz or not a number, a second lock-in, or one outside matching is refused (and
    the browser is told).
- **P4. Scoring.** Only what you see counts: your guess is the **whole Hz** the dial shows (the room rounds it), and
  the note is a whole Hz too (the owner, trying it: "both guessed 243 … yet someone got the point"). The room scores
  each guess out of **100, to one decimal**, by how far off it sounds, in cents (100 cents a semitone, about 6% of
  the note's Hz; 1,200 an octave, double or half):
  - **100 only exactly on the note** (the same whole Hz): the owner, "100 should be reserved for on the dot", so two
    100s means you both hit it, and 1 Hz off is already less (98.7 at 300 Hz, 99.6 at 1,000 Hz);
  - otherwise **exponential**: the score **halves for every 300 cents off** (about 19% of the note): score =
    100 × 0.5^(cents ÷ 300). Steepest near the note, where close guesses are, so they read clearly differently;
    never a cliff at 0 (the owner, after seeing it as a straight line: most guesses scored 75–97).
  - In Hz, for a note at 300 Hz (another note scales: twice the Hz off at 600 Hz, the same score):

    | Your guess | Hz off          | First (100 within 10 cents, a straight line to 0 at an octave) | Now (100 only on it, halves every ~19% off) |
    | ---------- | --------------- | -------------------------------------------------------------- | ------------------------------------------- |
    | 300        | 0               | 100                                                            | 100                                         |
    | 301        | 1               | 100                                                            | 98.7                                        |
    | 302        | 2               | 99.9                                                           | 97.4                                        |
    | 303        | 3               | 99.4                                                           | 96.1                                        |
    | 305        | 5               | 98.4                                                           | 93.6                                        |
    | 310        | 10              | 96.1                                                           | 87.7                                        |
    | 320        | 20              | 91.5                                                           | 77.2                                        |
    | 330        | 30              | 87.0                                                           | 68.3                                        |
    | 350        | 50              | 78.4                                                           | 54.0                                        |
    | 375        | 75              | 68.4                                                           | 41.0                                        |
    | 400        | 100             | 59.0                                                           | 31.6                                        |
    | 450        | 150             | 41.9                                                           | 19.8                                        |
    | 600        | 300 (an octave) | 0                                                              | 6.3                                         |

  - Below the note counts the same in cents, so it's a little fewer Hz: 290 scores 87.3, 310 scores 87.7 (both "10 Hz
    off", but 290 sounds further from 300). Both scores are on screen, so it's visible why.
  - Every whole Hz can be reached: the arrow keys move the dial exactly 1 Hz (P13). (Dragging alone, as on a phone,
    moves a few Hz at a time on high notes.)
  - No answer scores 0. The browsers never score.
- **P5. Who gets the point.** The higher score (as shown, one decimal). **Equal scores** (e.g. two 100s): whoever's
  guess is fewer whole Hz from the note gets it (the owner, round 14: "two 100s aren't a tie if one of you was
  closer"); the same number of Hz off (the same guess, or one either side): a point each; both 0 (nobody answered):
  nobody (as Colour Match, #59).
- **P6. Rounds and the end.** First to **3** (or **5**) points wins, the match ending the moment someone gets there;
  both getting there on the same round (a point each) is a draw. A match is never longer than **5** rounds (first
  to 3) or **9** (first to 5): after that, more points wins, the same is a draw.
  - After each reveal both press Next round (the same Ready); the next 3-2-1 starts when you're both ready.
  - The deciding round's reveal stays **3 s**, then who won, by itself: "You win the match!" / "{Name} wins the
    match!" / "It's a draw!" where Next round would be.
- **P7. Who won, Lobby / Again.** You both choose the same one (as everywhere); Again goes back to the settings with
  the last match's settings picked for both. As Suit Yourself's who won: before you choose, what your partner chose
  ("{Partner} wants to go back to the lobby" / "{Partner} is ready to go again"); after, "Waiting for {Partner}"; if
  you chose differently, "You both need to pick the same one" (in pink).
- **P8. Your partner leaves, or you reload.** As Colour Match: the match waits where it is, with the same scores, a
  locked-in guess kept; "Waiting for {partner} to come back", nothing counting down; Lobby alone goes on its own at
  30 s.

**The sound (P9–P11: part 2)**

- **P9. The tone.** A pure note (a sine wave) in a soft room (a short 1.4 s echo), fading in over 70 ms and out
  gently, made in the browser (nothing recorded, nothing sent). The mockup's sound engine, carried over as it is.
- **P10. Volume.** One volume for every sound in the game, set in the sound check; quiet to begin with (25%); kept
  in this browser for next time. The test note: 440 Hz for 1.5 s (press again to stop).
  - If the browser hasn't allowed sound yet (it needs a tap first), the game shows "Turn your sound on" with one
    button instead of starting the note silently.
- **P11. The call's sound, paused.** From the 3-2-1 until the reveal, each browser stops playing the other's voice
  (so neither of you hears the other's guess or hums along), and both cameras show a muted-speaker badge. At the
  reveal a speaker badge shows for about 1.5 s and fades: the call's sound is back. Cameras stay on.
  - Back after leaving mid-note: only what's left of the note plays (the room's clock stood still while you were
    away), never the whole note again, so leaving can't buy extra listening (the independent review, part 1).
  - While matching, **0.9 s of quiet** first (so your note coming in doesn't tell you if you're above or below),
    then your guess plays the whole time, gliding as you turn, until you lock in (or time's up).

**The screens (P12–P16: part 2, exactly the mockup)**

- **P12. The layout.** The mockup's three columns, the glass bar with a pill per round (the current dark; a played
  one with its winner's dot, both for a point each): only the rounds so far and the one being played, one more each
  round, never empty placeholders (the owner, trying it: they showed fewer rounds left than there could be); the
  score "You 1 – 0 Sam" in each person's colour. Everything fits a 1280 × 800 screen without scrolling at every
  moment, for 1 to 9 rounds (also checked at 1200 × 800); narrower screens stack like Colour Match. The camera is
  optional.
- **P13. The pictures.** The strings: a few thin glowing lines, tighter for a higher note, moving while it plays and
  still otherwise; in each person's colour, the note's in Magnolia's yellow. The sound bars behind the blur while
  the note plays. The knob: the seven pitches written round it, evenly spaced to the ear (150, 210, 300, 420, 600,
  850, 1200), turned by dragging round it, the scroll wheel, or the keyboard (the arrows exactly 1 Hz, for the last bit; Page Up/Down a lot).
- **P14. The lines.** Under each guess at the reveal, one line by its score (the owner, rounds 13–16; the bands moved
  with the exponential score so each still means about as far off as before, slightly tighter):

  | Score     | Lines                                                                                                     | How far off (note at 300 Hz) | Before (score → how far off) |
  | --------- | --------------------------------------------------------------------------------------------------------- | ---------------------------- | ---------------------------- |
  | 100       | "Are you cheating?" · "FBI hearing division?" · "Show-off"                                                | exactly on it                | 100 → within 1 Hz (0.6%)     |
  | 90 – 99.9 | "Smooth operator" · "Okay, Mozart" · "Your ears went to private school"                                   | within 8 Hz (2.7%)           | 95+ → within 12 Hz (4%)      |
  | 75 – 89.9 | "Respectfully, almost" · "Close enough for jazz" · "Your ears had a good day"                             | within 22 Hz (7.5%)          | 85+ → within 35 Hz (12%)     |
  | 55 – 74.9 | "Respectable. Barely." · "Not bad for a human" · "Points for confidence"                                  | within 48 Hz (16%)           | 70+ → within 71 Hz (24%)     |
  | 35 – 54.9 | "Off key, but brave" · "The vibes were there" · "Karaoke-level accuracy"                                  | within 90 Hz (30%)           | 50+ → within 125 Hz (42%)    |
  | 15 – 34.9 | "Did you mute the tab?" · "That was a guess, wasn't it?" · "Not even in the same key"                     | within 182 Hz (61%)          | 25+ → within 205 Hz (68%)    |
  | 0 – 14.9  | "Are you deaf or something?" · "Different postcode entirely" · "That's not a note, that's a cry for help" | further                      | below 25                     |

  (The % is of the note, and holds for any note; the Hz are for 300 Hz. Above the note; below it, slightly fewer Hz.)
  - **Never the same line twice** (the owner, round 16): two guesses in the same band in a round get different
    lines, and the same person in the same band two rounds running gets a different line from last time. How: the
    line turns one along each round, and the guest's is one along from the host's (with three a band, neither can
    repeat). Where the turning starts comes from the match's first note. The same on both screens.
  - No answer: "No answer" in a dashed card, no line.

- **P15. Words.** "Get ready to listen", "Listen closely", "Lock in" → "Locked in ✓", "{Name} is matching…",
  "{Name} locked in", "You get the point" / "{Name} gets the point" / "A tie: a point each" / "Nobody gets the
  point", "The note", "Headphones recommended", "Sound check"; "You" in sentences, "Partner" with no name (as
  Colour Match).
- **P16. The animations, the mockup's timings** (all instant or a plain fade with less motion): each screen fades up
  as it comes in (Suit Yourself's way); the 3-2-1's numbers pop; the yellow bars drain smoothly; the guess cards
  rise in; the scores count up (0.7 s) and +1 pops after; who won's cards rise in one by one (0.11 s apart) and their little waves keep moving (the owner, round 16); the
  knob's grip turns smoothly.

**Live (P17–P20: part 3)**

- **P17. The home page.** Dialed In goes fourth (Photobooth, Colour Match, Suit Yourself, Dialed In), Doodle moves
  to fifth (Coming soon): "A listening game with all the twists and tunes", the sound-bars icon, blue (Doodle turns
  pink, so the colours still alternate). At most 4 tiles a row, split evenly (5 → 3 and 2).
- **P18. Its own page** (`/dialed-in`), like the others: "Dialed In", "Catch the tone, dial it in, closest ear takes
  the win", Create / Join, and the mockup's picture on a loop (the owner's pick, A2: one fixed-size frame; two
  rounds in about 28 s, you closer in the first, your partner in the second; the 3-2-1 on the line under the box;
  the blurred bars, then your dial turning, then the reveal with the note's Hz on a yellow pill and the strip's
  "You" / "Partner" guesses; the dial resting on the last note; only what's inside fades; silent; a still reveal
  with less motion; stops drawing off screen). A room made here starts on Dialed In.
- **P19. The lobby.** In the picker: "Dialed In" with the sound-bars icon (the same as the home tile), "Hear a note
  for a moment, then adjust the dial to match the tone, closest gets the point", about 3 minutes.
  - **Random can land on it** (the owner, learning from Suit Yourself: "did we make sure that random actually allows
    us to pick the new game?"): in the room, Random lands on each of the four live games (tested by fixing the
    roll's random number, so each one is landed on for certain), and in the browser the roll lights Dialed In and
    the panel shows it. While it's only switched on early (part 2), Random can land on it too (#61).
  - **The two lists agree:** the website's list of activities and the room's are the same games in the same order
    (one test, so a new game can never be in one and missing from the other).
- **P20. Stats.** The activity's started / finished / left / played-again events, and one `dialed_in_done` per
  match (from the host): `hear` (1, 3, 5), `answer` (10, 20, 30, 0 for no limit), `first_to` (3, 5), `rounds`
  (1–9), `draw`, `no_answers` (rounds one of you didn't answer: two bad misses that score nobody still answered),
  and `scores` (each round's two, whole numbers, the host's first), to tune the scoring and
  the lines on real rounds. No notes, guesses, names or codes.

## The three parts

1. **#63, the rules on the server** (this PR): the shared rules (settings, the note, scoring, the point, rounds, the
   end), the room refereeing them, the messages. Nothing visible changes. P1–P8.
2. **The screens and the sound**, built from the mockup's own components, behind the preview switch
   (`PREVIEW_ACTIVITIES=dialed-in`). P9–P16.
3. **Live**: the home tile, its page, the lobby, stats; then release 1.3.0. P17–P20.

## Matching the mockup (parts 2 and 3, the owner: "I don't wanna see deviations from it")

- The mockup's components are carried over, not redrawn: the tone engine, the strings and bars, the knob and its
  arrows, the settings and sound check, the 3-2-1, the listen and match screens, the reveal and guess cards, the
  score count-up, who won's three-row cards, the camera badges, the page's picture, and their CSS (`pp-*`). Only
  the pretend partner and the local game are replaced by the room's state. The timings become named constants
  with the mockup's numbers.
- **Checked by independent reviewers** (fresh subagents, not the one building it): (1) side-by-side screenshots of
  the mockup and the real game at the same moments (settings, agreeing and differing, the sound check, the 3-2-1,
  listen, match before and after lock in, the partner locked in, a reveal for each outcome (you, them, a point
  each, nobody, a no answer), the deciding reveal, who won for 3, 5 and 9 rounds and a draw; light and dark; 1280
  × 800 and 1200 × 800), every difference listed; (2) a line-by-line comparison of the carried-over components and
  CSS with the mockup branch. Every difference is fixed, or written down here with a reason, before the PR asks to
  merge. The same for part 3's tile and page.

## Not in scope

- Hiding the note from a hacked page (the browser must have it to play it), and from someone with a tuner app.
- Dialing by humming or singing (no microphone).
- Who won's sideways dial card (the owner: maybe later); clickable recap cards that replay a round (the cross-game
  list, for Colour Match too).
- Three or more players; a running score across matches.
- The polish list (Colour Match's 3-2-1 before the colour, per-activity feedback wording and the rest).

## Decisions

| Question                  | Answer (and who decided)                                                                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The name                  | Dialed In (the owner, round 13; "Wavelength" kept for a later game); the code: `dialed-in`                                                                                  |
| The sound                 | A pure note in a soft room, made in the browser (the owner, round 4)                                                                                                        |
| The range                 | 150–1,200 Hz (the owner, round 3)                                                                                                                                           |
| The control               | A knob (dial B), pitches evenly spaced round it (the owner, rounds 5–6)                                                                                                     |
| Hearing your guess        | All the time while matching, after 0.9 s of quiet, until you lock in (the owner)                                                                                            |
| The note's picture        | Hidden while it plays (sound bars behind a blur); shown at the reveal (the owner)                                                                                           |
| The pictures              | The strings for every note; the bars behind the blur (the owner, round 8)                                                                                                   |
| The call's sound          | Paused both ways from the 3-2-1 to the reveal, with a badge (the owner)                                                                                                     |
| Volume                    | In the settings' sound check, quiet by default (the owner)                                                                                                                  |
| The reveal                | Nothing plays by itself; play buttons; Hz shown (the owner)                                                                                                                 |
| Settings and defaults     | Hear 1/3/5 s (3), answer 10/20/30 s or no limit (20), first to 3 or 5 (3) (the owner)                                                                                       |
| Scoring                   | 100 only on the note, then halving every 300 cents off; whole Hz only (the owner, trying part 2; was a straight line to 0 at an octave, round 16)                           |
| Equal scores              | Fewer whole Hz off gets the point, the same Hz off a point each (the owner, round 14; whole Hz: trying part 2)                                                              |
| The lines                 | Three a band, bands 100/90/75/55/35/15/0 (were 100/95/85/70/50/25/0); never the same as your partner's, nor as your own last round's in the same band (the owner, round 16) |
| Who won's cards           | Three rows, the note's in the middle (the owner, round 15)                                                                                                                  |
| Home tile                 | Fourth, Doodle fifth; "A listening game with all the twists and tunes"; sound bars (the owner)                                                                              |
| Its page                  | The line (the owner, round 4); picture A2 (the owner, round 9)                                                                                                              |
| The lobby's line and time | "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point", about 3 minutes (proposed; the owner agreed)                                    |
| The note's range          | The middle 90% of the dial (166–1,082 Hz), as the mockup: the dial's ends can't be used as walls for a free 100 (the owner: keep it)                                        |
| Stats                     | As P20: the owner's list (settings, rounds, no answers) plus each round's scores to tune the scoring (the owner agreed)                                                     |
| Shipping                  | Three PRs behind the preview switch, one release, 1.3.0 (as before)                                                                                                         |

## Cost and abuse (the 5 questions)

- **Cost:** as Colour Match (#55): the match lives in the booth's state only while you're in Dialed In; a round is
  about 6–8 small messages (ready ×2, lock ×2, next ×2, the room's answers), a first to 5 at its longest (9 rounds)
  about 70. A timed round sets one alarm for time's up (one storage write) and the room sets its usual one again
  after: at most 2 writes a round, about 18 a match (against 100,000 a day); no limit sets none. The 3-2-1 and the
  listening need no alarm (the browsers count them from the room's start time). The sound is made in the browser:
  no files, no requests, nothing to Cloudflare or anyone else. The record at its largest (9 rounds, longest names)
  is tested to stay well under Cloudflare's 16,384-byte limit.
  - **Awake time (the one to watch):** each message keeps the room awake up to 10 s (cap: 20 minutes an hour, #40);
    a round is up to about a minute, so a 9-round match up to about 9 minutes (estimate). Measured with
    `booth_ended` once real couples play, as for the other games.
- **Finding things:** nothing new: the game is inside a booth you already got into.
- **Bothering the partner:** you can't see or hear their guess early (the room holds it; the call's sound is paused
  in each browser), change it, or score yourself; loudness is each person's own volume; spam is capped by the
  existing per-seat limits.
- **Growth:** a logarithm per lock-in; nothing grows with users but messages, already counted.
- **Many at once:** both locking in at once, both pressing Ready, two tabs (one message at a time; one lock-in per
  seat a round); a lock-in within 1 s after time's up counts.

## Test plan

| Promise | Tests (part)                                                                                                                                                                                       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | shared (values, defaults, agreement, a change clears both); realtime (refused values, starts only when both ready) (1)                                                                             |
| P2      | shared (the range on the ear's scale, randomness); realtime (the same for both, sent only at the 3-2-1, the clock) (1)                                                                             |
| P3      | realtime (hidden until both in, one lock-in, 150–1,200, time's up, 1 s grace, untouched = no answer) (1)                                                                                           |
| P4      | shared (exactly 10 cents = 100, 10.1 below 100, a semitone, an octave = 0, beyond, both directions, one decimal) (1)                                                                               |
| P5      | shared (higher wins; two 100s, the closer; exactly as close; 0–0 nobody; no answer) (1)                                                                                                            |
| P6      | shared + realtime (first to 3/5, ends at once, a draw, 5 and 9 rounds at most, Next round needs both) (1)                                                                                          |
| P7, P8  | realtime (Lobby / Again, the settings kept; reload and come back mid-match, nothing counts while away) (1); e2e (2)                                                                                |
| P9–P11  | web (the volume kept, the sound check, "Turn your sound on", the call muted then back, 0.9 s quiet) (2)                                                                                            |
| P12–P16 | web (each screen, the lines table, never the same as the partner's or your last round's); e2e at 1280 × 800 and 1200 × 800; the reviews (2)                                                        |
| P19     | shared + realtime (Random lands on each live game, Dialed In included); web (its name, icon and line in the picker; the roll landing on it; the two lists agree) (2 with the switch, 3 live)       |
| P17     | web `live66.test.tsx` (the order, the card, the icon, the colours alternating, 4 a row at most); e2e `live66.spec.ts`, `home.spec.ts` (3 then 2, centred) (3)                                      |
| P18     | web `live66.test.tsx` (the page's words, Create / Join, the room starting on Dialed In; the picture's timings, 3-2-1, reveal, +1, silent, still, off screen); e2e (it fits, a phone, the loop) (3) |
| P19     | web `live66.test.tsx` (live in the picker, the two lists agree); realtime (picked and rolled with no switch); e2e (Random rolled until it lands on it) (3)                                         |
| P20     | web `dialedStats66.test.ts` (started, finished, Again, left from each screen, one `dialed_in_done` from the host, its values, the allow-list) (3)                                                  |

## Changes

- 2026-12-18: drafted from 16 rounds of mockups with the owner (2026-12-17/18), with the owner's last two line
  rules (never the same as your partner's; never your own last round's again in the same band); the owner: Random
  must be able to land on it and the lobby must show its name and icon (P19), tested; who won's waves keep moving.
- 2026-12-18, the owner's review: approved; the note's margin kept; the stats as P20. The thumbs ("How was your
  date?") record the room, not the game: to fix for every game in the cross-game stats review, not here.
- 2026-12-18, building part 1 (#63): a guess up to about 10.6 cents off still shows 100.0 at one decimal (P4); Lock
  in opens 0.5 s before the note stops (P3, as Colour Match); the independent review: Dialed In's messages leave a
  Colour Match room alone, and leaving during the 3-2-1 or the note stands it still (both tested); one clock
  (`dialedTimes`) shared by the room and the screens; for part 2, the note plays only what's left of it after a
  reconnect (P11).

- 2026-12-18, building part 2 (#65), written down where the real game has to differ from the mockup (its pretend
  partner never needed these):
  - Each person's own colour (their camera's) instead of the mockup's fixed blue and pink; the numbers in the readable
    shade for pale colours (`.cm-score`, as Colour Match). The real cameras instead of the mockup's placeholders.
  - The settings show the partner's real picks: their dot, "{Partner} wants …" over the mockup's 8 px gap under each
    setting (so nothing moves), and the photobooth's Ready box, as wide as the mockup's Ready, with its line ("Pick
    the same settings to start", "Waiting for {Partner}"). Next round is the mockup's own button; the partner's Ready
    ("Sam is ready" / "Waiting for Sam") is said under it without taking any room. "Waiting for {Partner} to come
    back" on the 3-2-1 and listen screens while they're away (P8).
  - Narrow screens: the game above the cameras (as Colour Match, P12); the mockup put the cameras first.
  - The sound badge goes just under a real camera's "Camera off" chip (the mockup had none there), with a thin ring
    so it shows on a white tile (the screenshot review).
  - "The two lists agree" (P19), exactly: every game the website's lobby shows is the room's, in the room's order, and
    every game the room lets you play (or Random land on) can be chosen on the website (Word Chain is still a room id
    the website doesn't show).
  - The code review: the sound check's note stops if the match starts while it plays; the note stops on the room's
    clock (not this browser's); two quick taps can't leave a note playing. Accepted: a time's-up lock-in that can't be
    sent (no connection) isn't sent again; the room's own time-out settles the round.
  - Open, for the owner: who won's small coloured numbers are the mockup's colours, under 4.5:1 on white for some
    (pink 3.6:1), as on Colour Match's who won (checked by every accessibility rule but contrast there).
  - The lobby's rows are 44 px instead of 48 (all of them, kept a full tap size): with a fifth game the list grew 20 px
    taller than the panel and the lobby no longer fit a 1280 × 800 laptop, in the mockup too (820 px, measured). The
    tests that count the rows or Random's landings now include Dialed In (the preview switch is on in the tests).
  - The browser tests are silent (the owner, wearing Bluetooth headphones): every test page gets a silent stand-in for
    the browser's sound, so nothing reaches the speakers or headphones.

- 2026-12-18, the owner trying part 2 on the dev (#65):
  - The lobby's line (and the settings'): "Hear a note for a moment, then adjust the dial to match the tone, closest
    gets the point".
  - After Lock in, the sound stops but your strings keep moving (they froze).
  - The glass bar: no empty placeholder pills (they read as "rounds left", and showed fewer than there could be);
    the rounds so far and the current one, growing each round (the owner picked this over counting the fewest left).
  - Who won says what your partner chose and when you've chosen differently, as Suit Yourself's (it said nothing).
  - A trophy beside First to 3 and First to 5: what you need to win.

- 2026-12-18, the owner trying part 2, the scoring (P4, P5, P14): both guessed "243" and one got the point (the
  hidden hundredths of a Hz decided). Now only what's shown counts: whole Hz for the guesses and the note; equal
  scores go to fewer Hz off, then a point each. And the score is exponential (halving every 300 cents off, was a
  straight line to 0 at an octave), so close guesses spread out; the lines' bands moved to 100/90/75/55/35/15 to
  keep about the same meaning (the tables in P4 and P14).

- 2026-12-18, the owner trying part 2: the reveal shows how far off each guess was, beside its Hz ("598 Hz +10"
  for a note of 588; "−10" below; "±0" on it), in a dark gold (related to the note, but quieter than its yellow).

- 2026-12-18, the owner: two 100s where one was on the dot and the other 1 Hz off isn't fair either. 100 is now only
  exactly on the note (no 10-cent "spot on" range); the arrow keys move exactly 1 Hz so any Hz can be reached. The
  tables in P4 and P14 show the first scoring and this one.

- 2026-12-19 (#66, part 3): live as P17–P20 say. Two things the spec didn't settle, decided while building:
  the page's picture scores its two guesses as the game now does (the mockup's numbers came from the first
  scoring: 85.7 and 34.3 became 66.3 and 16.1; everything else matches the mockup's screenshots), and
  `no_answers` counts rounds one of you didn't answer (Colour Match counts rounds nobody won, but in Dialed In two
  bad misses win nobody too).

- 2026-12-19, the owner trying part 3: on the page's picture the knob didn't follow the blue arrow, then jumped
  to it just before time's up. The knob's 450 ms glide restarted on every frame never got anywhere. The picture's
  knob now turns with its arrow while tuning (it still glides to the note); in the game the same while you drag
  (a click or an arrow key still glides).

## Part 3, as built (#66)

The home tile and `perRow` in `apps/web/src/features/activities/` (`activities.ts`, `ActivityGrid.tsx`, P17); its
page `apps/web/src/app/dialed-in/page.tsx` with `DialedInLobby.tsx` and `DialedInPicture.tsx` (the mockup's A2,
carried over line by line; P18); live in `packages/shared/src/lobby.ts` (P19); the stats in
`apps/web/src/features/rooms/roomStats.ts` and `apps/web/src/lib/analytics.ts` (P20). The preview switch is off in
the browser tests. Tests: `apps/web/src/live66.test.tsx` (20), `dialedStats66.test.ts` (14), `e2e/live66.spec.ts`
(4), and the older tests that listed four games or Coming soon, changed with this spec (5 shared, 3 room, 6 web, 2 browser).

## Part 2, as built (#65)

`apps/web/src/features/dialed-in/`: `tone.ts` (the sound, P9-P10), `SoundPicture.tsx` (the strings and bars, P13),
`PitchDial.tsx` (the knob), `DialedIn.tsx` (every screen, the bar, P11-P16), carried over from the mockup with its
unpicked options left out; the lines in `packages/shared/src/dialedIn.ts` (`DIALED_LINES`, `dialedLine`, P14). Tests:
`dialedIn65.test.ts` (shared, 6: the table, never your partner's, never your own last round's), `tone.test.ts` (7, a
pretend Web Audio: P9-P10), `DialedIn.test.tsx` (77: P1 and P6-P8 on screen, P9-P16, P19 with the switch, the
reviews' findings), `apps/web/e2e/dialedIn65.spec.ts` (5 in 4 browsers: the lobby and settings, a whole real match to
Again, no answer, a reload mid-match, 1200 × 800). The partner's voice: `PartnerTile`'s `silenced`; the wiring in
`RoomView.tsx` and `connection.ts`.

## Part 1, as built (#63)

`packages/shared/src/dialedIn.ts` (the rules), `dialedIn.test.ts` (55: P1 values and defaults, P2 the note's range
on the ear's scale and its clock, P3 hidden guesses, P4 the cents and the curve, P5 the point, P6 first to 3/5 and
5/9 rounds, the messages, the booth and the lobby); `apps/realtime/test/dialedIn63.test.ts` (79: Coming soon, Random
landing on every live game, P1 agreement and attacks, P2 the same note for both and only at the round's start, P3 one
lock-in, the dial's ends, 0.5 s early, 1 s grace, no answer, the alarm, P4–P5 by the room, P6 the end and 5/9 rounds,
P7 Again / Lobby, P8 leaving at every moment, the record's size and the writes). The room's code is in
`apps/realtime/src/room.ts` (search "Dialed In").
