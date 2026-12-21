# 74: Stacked, a new pile every round

**Status:** Agreed (the owner, 2026-12-21), implemented in #74 · **PR:** #74 · **Title:** `fix: Stacked, a new pile every round` · **Version:** 1.4.2 (a fix to
1.4.0's game, the owner) · **Tag:** `progress/74-stacked-random`

## Goal

Make Stacked truly random, so no game and no round looks like another, in the answer or in the shape. Today the
room picks each round from 100 piles kept ahead of time, 7 rounds always have the same answer, and random rounds
land on their smallest count about half the time. The owner: _"The behaviour I want is nothing to be repeatable. I
don't want one game to look like another, I don't want one round to look like another. I want them to be random all
the time, whether that be the answer or the structure displayed. Yes we can still progressively get harder as we
get deeper into the rounds."_ The five fairness rules (#68 P3) still hold for every pile.

What the owner already agreed (2026-12-20): the room builds the piles live; the 3,000-pile set (the **bank** from
here on) stays only as a rare fallback. Their question, _"How can we guarantee that the map will be ready?"_, is
answered in P6 with numbers.

## Words used here

- **Pile:** the cubes for one round (#68). **Check:** one run of the five fairness rules on a pile being built (the
  expensive part: 0.2 to 1.7 ms each on the laptop, depending on the pile's size).
- **Generator:** the code that builds a fair pile from a random start. It's #68's, with the two fixes below.
- **Seed:** the random number a pile is built from (the same seed always gives the same pile). Each pile gets a
  new one from the runtime's secure random numbers (`crypto.getRandomValues`, the same as Suit Yourself's deck).
- **Alarm:** a wake-up the room sets for itself (a Durable Object alarm). Each one is 1 request and 1 storage write
  against the free plan.
- **Slice:** a small, fixed amount of the generator's work done in one wake-up, then put down and picked up in the
  next. It's needed because the free plan stops any one wake-up at about **10 ms** of computer time (CPU), and
  building a hard pile can take longer than that.
- **The bank:** the 3,000 piles made ahead of time (`stackedSet.ts`), remade for the new table.
- **Fallback:** a round that had to take a bank pile because its live pile wasn't built in time.

## Sketches

Nothing on screen changes. What changes is when and where the room makes each pile:

```
 Lobby: Stacked picked ──► the room builds round 1 for Easy, Normal and Hard (3 small piles, kept secret)
 Settings: both Ready ───► round 1 starts with its pile ──► the room builds rounds 2, 3 … 10 in order, in slices,
                           one slice per alarm, as fast as alarms come (all done in about 1 s, typically)
 Each Next ──────────────► that round's pile, already built, is sent with the round (as today)
 Not built in time? ─────► a bank pile (rare: under 1 in 1,000 rounds), counted in the stats
```

## Promises

**The piles (the generator)**

- **P1. Every count is equally likely.** A random round first picks its count, evenly from its range, then builds a
  fair pile with exactly that many cubes. (Today the dents stop at the range's minimum, so random rounds land on
  their minimum 40-58% of the time; Easy round 1 is 4 cubes 55% of the time.)
  - Positive: over 1,000 piles per round (fixed seeds), each count's share is within the statistical bound of an
    even split (the chi-square value under its 99.9% line: 13.8 for 3 counts, 16.3 for 4, 18.5 for 5, 20.5 for 6,
    22.5 for 7, 26.1 for 9). Measured for this spec: Easy round 1 is 4, 5 and 6 cubes 34%, 32%, 34% (was 55%, 25%,
    20%).
  - Boundary: both ends of every range happen (the minimum and the maximum each at least once in 1,000).
  - Negative: no pile is ever outside its range or over its round's tallest stack.
- **P2. Pattern rounds vary too.** A pattern round (a full block with some cubes missing on top) picks how many
  are missing from a range, so its answer changes from game to game. The new table, the levels still getting harder
  as the rounds go on (shorter looks, bigger blocks):

  | Round    | Today                         | New (block, missing, cubes)                                      | Shown |
  | -------- | ----------------------------- | ---------------------------------------------------------------- | ----- |
  | Easy 6   | 4 × 4, 3 missing: always 13   | 4 × 4, 2-4 missing: 12-14                                        | 1.5 s |
  | Easy 9   | 4 × 4, 2 missing: always 14   | 4 × 4, 2-5 missing: 11-14                                        | 1.0 s |
  | Normal 6 | 4 × 4, 3 missing: always 13   | 4 × 4, 2-5 missing: 11-14                                        | 1.2 s |
  | Normal 9 | 4 × 4, 2 missing: always 14   | 4 × 4, 2-5 missing: 11-14                                        | 0.9 s |
  | Hard 4   | 5 × 5, 3 missing: always 22   | 5 × 5, 2-5 missing: 20-23                                        | 0.9 s |
  | Hard 7   | 4 × 4 two high, 4 missing: 28 | see Decisions (recommended: 5 × 5, one high, 3-5 missing: 20-22) | 0.8 s |
  | Hard 9   | 5 × 5, 4 missing: always 21   | 5 × 5, 3-5 missing: 20-22                                        | 0.6 s |
  - Every number in the range happens, evenly (as P1). Each level's "up to" still holds (Easy 14, Normal 18,
    Hard 28) and #68 P2's other numbers (sizes, times, balls) don't change, except Hard 7's block if the owner picks the recommendation (4 × 4 to 5 × 5).

- **P3. Every pile is fair.** Every pile the room can show, live or from the bank, passes all five of #68's rules
  (the same rule functions, unchanged), is in its round's range or pattern, and has its round's balls.
- **P4. Nothing looks alike.**
  - In one game, no two rounds show the same pile.
  - In one room, a round never shows a pile it showed in the room's **last 3 games** (the room remembers a short
    fingerprint of the last 30 piles; a match is thrown away and built again). The memory is the room's alone: it's forgotten when the room closes (the owner).
  - Variety, measured with the shipped code (1,000 piles per round, the full table in P12): Easy round 1 has 307
    different piles out of 1,000 (its 3 × 3, one-high piles have few possible shapes); Easy round 5 (4 × 4) 645;
    Hard round 10 (5 × 5) 1,000. A game is one of more than 10²⁵ (estimate, from those counts).
  - The shape is random within the rules. Piles still rise towards the back: that's rule 5 (a tall stack in front
    would hide a spot behind it), not a repeat.
  - Attack: the next pile can't be worked out from this one: each pile's seed is new and secure, never taken from
    the one before.

**When and where they're built (the room)**

- **P5. Built live, in slices that always fit.** The generator stops after a fixed number of checks and picks up
  where it stopped on the next wake-up (its state is small: the seed's state, one 32-bit number, and the pile so
  far). A slice is at most **12 checks** on a 3 × 3 pile, **4** on a 4 × 4, **2** on a 5 × 5: about 3-3.5 ms on the laptop (measured over 3,000 Hard games: 2.6 ms at the 99.9th percentile), so under 10 ms even on a computer 2-3×
  slower plus the room's own work. One slice per wake-up, never more.
  - Why checks and not milliseconds: inside Cloudflare's runtime the clock stands still while code runs (a
    security measure), so the room can't time itself; it counts checks instead.
  - The generator starts each try near its target (a staircase within 3 cubes of it), so a pile needs few dents:
    the most checks any pile took in 30,000 (1,000 per round per level) is 40, against 742 with the count fix alone. See Decisions.
  - Boundary: a pile that hasn't finished after **400 checks** is given up (in the shipped code's runs the most a pile took was 40) and its round takes a bank pile (P7).
  - A slice that gets cut off anyway (the runtime stops it) loses only its own work: the alarm is tried again by
    Cloudflare and the slice redone from the last saved point; a slice cut off twice gives up its pile (P7), so the
    room can never loop.
- **P6. Ready in time (the owner's question).** Round 1's pile for each level is built as soon as Stacked is picked
  in the lobby (or the room arrives on Stacked's settings), and kept for Again. When the game starts, the room builds
  rounds 2 to 10 in order, one slice per alarm, each alarm set for straight away. The numbers:
  - **What's needed** (measured with the shipped code, 1,000 whole games per level): all 9 piles take **12.6** slices
    on average for Easy, **13.5** for Normal and **22.7** for Hard; at most 19, 27 and 37 (99th percentile 17, 20, 34).
    Round 1's three piles take 3-6 slices.
  - **The time there is.** A round can't be quicker than 3.8 s from one Next to the next, even with both of you
    locking in at once and pressing Next at once (0.72 s slide + 3 s of 3-2-1 + the shortest look 0.6 s − the 0.5 s
    early lock-in). Each round's time adds to the next, because the room builds ahead: by round 10 there have been at
    least 34 s.
  - **The guarantee.** If the room gets just **7 slices per 3.8 s** (an alarm every 540 ms), no round in 3,000 games
    of each level at that fastest pace was late (measured). At 4 slices per round, 43 of 3,000 Hard games would be
    (so 7 is the line, with margin). Alarms set for "now" usually come within tens of milliseconds (estimate, to be
    measured on the preview), so typically all 9 piles are ready in about 1 s, before round 1's pile has even shown;
    real rounds are 10-15 s, not 3.8.
  - **Round 1.** At most 6 slices: ready within about 0.3 s of Stacked being picked (estimate at 50 ms an alarm), long
    before the two Readys (the lobby's Ready, then the settings' Ready). Stacked picked and both Readys pressed
    faster than that: a fallback, counted (P7).
  - Measured on the preview deploy before merging (P11): the time between chained alarms, and the CPU time of the
    slowest alarm (Cloudflare's free logs).
- **P7. The bank, as a rare fallback.** If a round's pile isn't built when the round starts, the round takes a
  random bank pile for that round (not one shown in the room's last 3 games), and the building moves on to the next
  round. The bank is remade with the new generator and table (100 per round per level, 3,000, each checked against
  all five rules, as #68).
  - **How rare:** under **1 in 1,000 rounds**, by a test (see the Test plan) that plays 1,000 games per level at the
    fastest pace with 7 slices per round and fails if more than 10 of its 10,000 rounds take the bank (measured for this spec at that pace: none in 3,000 games per level). About 30 s for Hard, in its own test file.
  - Counted: each round played says where its pile came from (`from: "live"` or `"bank"`, instead of #68's
    `pileId`), and `stacked_done` gets **`banked`**: how many of the game's 10 rounds took a bank pile (0-10), in its
    allow-list. So the owner sees it on real games.
- **P8. Secret until its round, the same on both screens.** Built piles and their seeds live only in the room
  (with the booth, in the connections' records, never in what's sent). A pile reaches the browsers only with its
  round (as #73: 0.5 s after the second Ready, 0.72 s after the second Next, before its 3-2-1); seeds never leave the
  room at all, not even afterwards. Both browsers get the same pile at the same moment (unchanged).
  - Attack: no message a browser gets before a round (settings, any reveal, a reload, a rejoin) contains that round's
    pile, any later round's, or any seed.
- **P9. Leaving, reloading, Again.** Building carries on while either of you is here. When you both leave, what's
  built (and the fingerprints) is saved with the booth when the last person leaves (the write that already happens;
  no extra one) and building carries on when someone is back. A reload or a partner rejoining changes nothing (the
  game's piles stay the same). Again starts with the round 1 pile kept for that level (built during the game).
  Lobby keeps round 1's three; the game's unused piles are dropped when the next game starts (until then they only
  count as "shown" for P4).

**Cost and abuse (server-side caps)**

- **P10. Nothing a person does makes the room build more.** The room builds only round 1 for each level (once, kept
  until used) and the 9 piles of a game that has started. Pressing Ready, Not ready, changing the level, Again,
  Lobby and back, reloading: none of them starts more building. A room builds at most **1,000 slices an hour** (back-to-back Hard games of 2.5 minutes, 24 an hour, need about 600 on average); past that, rounds take bank
  piles until the hour resets, counted as P7.
  - Boundary: the 1,000th slice in an hour is built; the 1,001st isn't (the round takes the bank); after the hour it
    builds again.
- **P11. A game's cost has a ceiling.** A Hard game adds at most **50** alarms (requests and writes) to today's (43
  slices at most, measured, plus round 1's refill and the alarm that goes back to the room's usual one); Easy and
  Normal at most 35. On the preview deploy, 10 Hard games: no alarm over 8 ms of CPU, and the time between chained
  alarms written down here.

**Still random (the owner's condition for starting near the count)**

- **P12. Genuinely random, measured.** Starting each try near its count must not make the piles less random where
  it matters:
  - **The answer:** over 1,000 games (fixed seeds), every round's count (random and pattern rounds alike) is even
    over its range: its chi-square value under the 99.9% line for its number of counts (13.8 for 3, 16.3 for 4, 18.5
    for 5, 20.5 for 6, 22.5 for 7, 26.1 for 9), and no count's share more than 1.5× or under 0.5× an even share.
  - **The shape:** the number of different piles in 1,000 for every round is written in the table below, with and
    without the shortcut, and the tests hold the shipped generator to at least the "with" column's floor (90% of
    what was measured, rounded down).
  - The table (measured with the shipped code, 1,000 piles per round from fixed seeds, Node 24 on the laptop). "With"
    is the shipped generator (each try starts within 3 cubes of its count); "without" starts each try anywhere, as
    the count fix alone would. Pattern rounds (marked •) don't use the shortcut, so their two columns match.

    | Round | Easy with | Easy without | Normal with | Normal without | Hard with | Hard without |
    | ----- | --------- | ------------ | ----------- | -------------- | --------- | ------------ |
    | 1     | 307       | 383          | 375         | 447            | 390       | 425          |
    | 2     | 426       | 495          | 399         | 393            | 639       | 794          |
    | 3     | 423       | 478          | 312         | 316            | 781       | 870          |
    | 4     | 387       | 393          | 619         | 768            | 806 •     | 806 •        |
    | 5     | 645       | 779          | 674         | 778            | 969       | 979          |
    | 6     | 682 •     | 682 •        | 750 •       | 750 •          | 996       | 998          |
    | 7     | 656       | 775          | 926         | 966            | 876 •     | 876 •        |
    | 8     | 930       | 973          | 964         | 982            | 1,000     | 1,000        |
    | 9     | 769 •     | 769 •        | 757 •       | 757 •          | 877 •     | 877 •        |
    | 10    | 931       | 951          | 996         | 996            | 1,000     | 1,000        |

  - **The honest difference:** the shortcut costs some shape variety on the small piles: up to a fifth fewer
    different piles in 1,000 (Easy round 1: 307 against 383; Hard round 2: 639 against 794; Normal round 4: 619
    against 768), and next to none on the big ones (Hard rounds 5-10, Easy and Normal rounds 8 and 10). The answer
    (the count) is just as even either way. What it buys: a whole Hard game takes 23 slices on average, at most 37 in
    1,000 games, against 140 and 465 without it; and without it a Hard round 10 pile took up to 742 checks (past the
    400-check give-up) and 719 ms. So without it, P5 and P6 couldn't be kept on the free plan.
  - A repeat within a game or the last 3 games is still impossible either way (P4: a match is built again).

**The brake (#40)**

- **P13. Past the brake, no building.** While the brake is on (90% of any free allowance used today, rows written
  included, #40 P5), the room builds no piles: every round takes a bank pile (counted, P7) and no building alarm is
  set. When the brake lifts, building starts again.
  - Attack: many rooms each building flat out can't push the day's writes past the brake's 90% by much (each room's
    copy of the brake reads the figures at most 5 minutes old).

## Not in scope

- Changing the five rules, the look, the timings, the scoring or anything on screen (#68's promises stand).
- Making the rule checks themselves faster (not needed with P5's numbers; a later PR if real games show fallbacks).
- Turning piles around (mirrored piles would add variety, but the rules haven't been proven the same mirrored).
- Hiding a pile from a hacked page once its round is sent (#68: accepted).

## Decisions

| Question                           | Answer (and who decided)                                                                                                                                                                                                                                                                  |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build piles live                   | **Yes**, the bank only as a fallback (the owner, 2026-12-20)                                                                                                                                                                                                                              |
| Version                            | 1.4.2, a `fix:` (the owner)                                                                                                                                                                                                                                                               |
| **Hard round 7**                   | **A 5 × 5 block one high with 3-5 missing (20-22 cubes), still 0.8 s; its answer never fixed** (the owner, 2026-12-21). Why: a block two high has only 2-5 fair piles under the rules, so it could never be "never alike"; this keeps the round between Hard 4 (0.9 s) and Hard 9 (0.6 s) |
| **The pattern rounds' ranges**     | **P2's table; every pile still passes all five rules, no exceptions** (the owner, 2026-12-21)                                                                                                                                                                                             |
| **Start each try near its target** | **Yes, on condition it stays genuinely random** (the owner, 2026-12-21): P12 tests it (every round's count even over its range, statistically, and how many different piles each round has, with and without it, written down honestly)                                                   |
| **How rare must a fallback be**    | **Under 1 in 1,000 rounds, tested** (the owner, 2026-12-21); a late pile takes a bank pile rather than holding up the 3-2-1                                                                                                                                                               |
| **No repeats: how far back**       | **The room's last 3 games, per room** (the owner, 2026-12-21): 30 short fingerprints; forgotten when the room closes                                                                                                                                                                      |
| Where the building happens         | Alarms only, one slice each, set for straight away (proposed, not questioned). Doing slices inside messages too would save some alarms but slow every message of the game                                                                                                                 |
| Where the building's state lives   | In the connections' records beside the booth (like the booth itself: no storage write per slice), never in what's sent; saved with the booth when the last person leaves (proposed, not questioned)                                                                                       |
| **The brake and storage writes**   | **In this PR** (the owner, 2026-12-21): the brake already counts the day's rows written (#40, found while building: the draft said it didn't); this PR makes the room build nothing while the brake is on, so past 90% of any allowance every round takes the bank (P13)                  |

## Cost and abuse (the 5 questions)

- **Cost:** each slice is one alarm: 1 Durable Object request and 1 storage write; its CPU is under 10 ms (P5). The
  room is awake anyway during a game (each message keeps it awake up to 10 s), so the alarms add almost no awake
  time (estimate). Per game (mean, measured slices):

  | Level  | Alarms added (mean / max) | A game's requests (today → new) | A game's writes (today → new) |
  | ------ | ------------------------- | ------------------------------- | ----------------------------- |
  | Easy   | 15 / 30                   | about 4 → 19                    | about 20 → 35                 |
  | Normal | 16 / 28                   | about 4 → 20                    | about 20 → 36                 |
  | Hard   | 25 / 46                   | about 4 → 29                    | about 20 → 45                 |

  (Today's: about 70 messages a game at 20 to a request, plus about 20 writes, #68.) A day's allowance is then about
  **3,400 Hard games** in requests (100,000 a day) and **2,200** in writes (100,000 a day). The tightest is still awake
  time: a game is up to about 4 minutes awake, 30 GB-s, so about **430 games a day** of 13,000 GB-s, as before. Over
  any limit the free plan fails requests until midnight UTC: **no bill**.

- **Abuse:** a person can't make the room build more than P10 allows: building is tied to games started, and a game
  takes at least 34 s. The worst a room can do is P10's 1,000 alarms an hour (1,000 requests and 1,000 writes): it would take 100 room-hours flat out to use a day's writes. The brake (#40) counts requests, awake time and rows written; while it's on, the room builds nothing (P13).
- **Finding things:** nothing new: the game is inside a room you already got into; nothing new is sent.
- **Bothering the partner:** you can't see or steer the next pile (seeds are secure and never sent), can't make a
  round wait (a late pile takes the bank, it doesn't hold the round), and can't make your partner's game repeat.
- **Growth:** the cost is per game, inside each room; 10× the couples is 10× the alarms, within the table above.
- **Many at once:** an alarm and a message at the same moment: the room handles one at a time (Durable Objects
  run one thing at a time), and the slice and the round start read the same records. Both pressing Next at once:
  one round starts, with one pile. Two tabs: the records are the room's, not the tab's.

### Attacks

| Risk                                                 | What stops it                                                                               | How it's tested (planned)                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Spamming Ready / Not ready / the level to make piles | Building only for games started; round 1's piles kept until used (P10)                      | realtime: 200 toggles, no new building                                                        |
| Again / Lobby in a loop                              | A game takes at least 34 s; 1,000 slices an hour per room (P10)                             | realtime: the cap at 1,000, 1,001, after the hour                                             |
| Reading the next pile early                          | Built piles and seeds never in what's sent (P8)                                             | realtime: every message checked for later piles                                               |
| Guessing the next pile from this one                 | A new secure seed per pile (P4)                                                             | shared: seeds are never derived (code review) + realtime: no seed in any message              |
| A slow pile stalling a round                         | 400-check cap, then the bank (P5, P7)                                                       | shared and realtime: a forced give-up                                                         |
| A slice cut off for CPU, looping                     | Redone once from the saved point, then given up (P5)                                        | realtime: a slice that throws, twice                                                          |
| Reconnect / reload to get a different pile           | The game's piles are fixed once built; a reload gets the same (P9)                          | realtime: reload mid-game, the same piles                                                     |
| Burning the day's writes from many rooms             | 1,000 an hour per room; room creation limits (#40); no building while the brake is on (P13) | realtime: the cap; the brake on (writes at 90%): every round from the bank, no building alarm |

### What could be missing

- **The real alarm speed and CPU** are estimates until the preview deploy (P11). If chained alarms turn out slower
  than one per 540 ms, the fallback rate goes up (the stats would show it): the fix then is the faster checks left out
  of scope.
- **The brake's figures are up to 5 minutes old** (#40): a burst can go a little past 90% before it's on.
- **Cloudflare's CPU on the free plan** may be slower than the laptop; P5's slice is about 3 ms on the laptop to leave
  room for 2-3× slower.

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | shared: 1,000 piles per random round (fixed seeds, so it never flakes): each count's chi-square under the literal 99.9% lines above; both ends of every range seen; never out of range; Easy round 1's 4 cubes under 40% (the bug was 55%)                                                                                                                                                                                                                      |
| P2      | shared: the table literally (each pattern round's block, layers, missing range, time); 1,000 piles per pattern round: every missing count in its range seen, evenly (as P1)                                                                                                                                                                                                                                                                                     |
| P3      | shared: every pile built in P1 and P2's runs, and every bank pile, against all five rules (#68's functions, with #68's known-bad piles still failing), in range, its balls                                                                                                                                                                                                                                                                                      |
| P4      | shared: different seeds give different piles (at least P4's measured counts, as literal floors); realtime: 3 games in a room, no round's pile repeats; a forced match is built again; seeds come only from the secure generator (the room's random source swapped in the test)                                                                                                                                                                                  |
| P5      | shared: the generator stopped and resumed after every check gives the same pile as run straight through (30 seeds per round; all 1,000 a round are built slice by slice, saved and read back between slices); no slice over 12 / 4 / 2 checks and no pile near the 400-check give-up in 1,000 per round; the 400-check give-up; realtime: no alarm does more than one slice (the room's check counter, in workerd); a slice that throws twice gives up its pile |
| P6, P7  | shared: 1,000 games per level at the fastest pace with 7 slices per round: at most 10 bank rounds in 10,000 (fails above); realtime (workerd, vitest-pool-workers): 20 whole games, alarms run 7 times between rounds, no bank round; a Next with no alarms run takes a bank pile, marked `bank`; round 1 ready after Stacked is picked and 6 alarms                                                                                                            |
| P7      | web: `stacked_done` has `banked` (0-10), the allow-list refuses anything else; shared: the remade bank, every pile fair, 100 per round; realtime: a bank pile isn't one of the last 3 games'                                                                                                                                                                                                                                                                    |
| P8      | realtime: every message to either browser, through a whole game (settings, each 3-2-1, reveals, a reload, a rejoin), never holds a later round's pile or any seed; both browsers' piles are the same; the pile arrives with its round (0.5 s / 0.72 s before the 3-2-1)                                                                                                                                                                                         |
| P9      | realtime: partner leaves and comes back mid-build, the same piles; both leave, one storage write as today, building carries on when back; Again uses the kept round 1; Lobby keeps round 1's three                                                                                                                                                                                                                                                              |
| P10     | realtime: Ready / level toggles and Again / Lobby loops start no building; the 1,000th slice built, the 1,001st not (bank), building again after the hour                                                                                                                                                                                                                                                                                                       |
| P11     | realtime: a whole Hard game adds at most 50 alarms and 50 writes (Easy, Normal 35); the preview deploy's numbers written into this spec                                                                                                                                                                                                                                                                                                                         |
| P12     | shared: 1,000 games per level, every round's counts even (chi-square under the literal lines, shares within 0.5×-1.5×); different piles per 1,000 per round at least the table's floors                                                                                                                                                                                                                                                                         |
| P13     | realtime: the brake on (the analytics' rows written at 90%), a whole game: every round from the bank, no building alarm; off again: building again                                                                                                                                                                                                                                                                                                              |

Mutation testing: one planted bug per promise (e.g. the count picked from the minimum, a pattern's missing count
fixed, a rule skipped, a seed reused, a slice of 13 checks, the pile sent a round early, the cap at 1,001).

## Changes

- 2026-12-20: drafted from the owner's ask, with measurements (Node 24 on the laptop, scripts kept privately):
  today's generator (Hard round 10: mean 87 ms, 1 in 1,000 over 648 ms), the target-first fix (count even), and
  starting near the target (Hard round 10: mean 3.2 ms, at most 16.7 ms in 1,000; whole games in slices: Hard 23 on
  average, 43 at most in 3,000).
- 2026-12-21: agreed by the owner with the recommended answers (Hard 7 a 5 × 5 one high, 3-5 missing; P2's ranges;
  starting near the count on condition it stays random: P12 added; under 1 in 1,000 fallbacks; the last 3 games,
  forgotten when the room closes; the brake in this PR: P13 added). Found while building: the brake already counts
  rows written (the draft said it didn't), so P13 is the room building nothing while it's on.
- 2026-12-21, while building (closest to the spec where it was unclear):
  - P5: the "slice under 5 ms in Node" test was dropped: CI is about 4× slower than the laptop and runs under
    coverage, so a millisecond test would be flaky. The checks per slice are what's tested (the room can't time
    itself anyway); the laptop measured 2.3 ms at the 99.9th percentile slice and 2.6 ms at the most, in 30,000
    piles. The real CPU time is P11's preview check.
  - P4: a pile that comes out matching one shown lately is built again with a new seed, up to 3 times; then its
    round takes the bank (never a repeat).
  - P7: a round's `from` is "bank" when missing from an old saved game (a booth saved before this PR), so old
    records still read.
  - The bank's script now runs with `npx tsx` (its new imports are TypeScript); the bank remade: 100 different
    piles per round, every one against all five rules.
  - Tests: the room's tests set the clock a year ahead, so the test runner's real alarms never fire by themselves
    and every alarm is counted.
  - P12's table filled in, and P4, P5 and P6's numbers updated to the shipped code's.
- 2026-12-21, the independent review (all verified, fixed test-first):
  - High: a reload in a new tab (the old connection replaced) lost the building's records, or rolled them back to
    the copy saved when you both last left (so a round 1 pile already shown could come back). Now the newest copy
    is taken before any old connection is closed and goes with the new one (P9; 3 tests, seen failing).
  - P7's "a bank pile isn't one of the last 3 games'" had no test; added. The cut-off test now makes a slice really
    throw twice. P13's test now checks no building alarm is set and that building starts again when the brake lifts.
  - While the brake was on, every message asked it again and logged it (40 messages, 40 log lines): now asked at
    most once every 5 minutes for building.
  - The alarm handler now always sets the next alarm (whatever `getAlarm()` says while it runs), so the chain of
    "now" alarms can't stall on that runtime detail; checked on the preview (P11).
  - P9's Lobby wording matched to the code.
- 2026-12-21, mutation testing (30 planted, 28 caught): the second copy of the reload fix did nothing (each copy
  alone passed), so it was removed. The "kick an alarm after a message" mutant also survived at first, and I removed
  the kick; that was wrong. The test runner runs an alarm whatever its time, which hid that without the kick the
  first slice waits for the next deadline (the 10 s hello). The kick is back, and two tests now check that the
  alarm is set for "now" (caught). One mutant is equivalent: skipping rule 5 in pattern
  rounds, which can't fail on a one-high block (checked on 30,651 such piles); kept for taller patterns. New tests
  from the survivors: the 400-check limit is the default; with nobody here, no alarm is left due for building.
- 2026-12-21, rebased onto #75 (a test-only fast game clock): building is not a game timer, so its alarms, its
  hour and the brake stay on the real clock. A test checks this on a 4× room: alarms for real "now", round 1's piles
  in 6 alarms, a game's in order.
