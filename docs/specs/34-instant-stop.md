# 34: Faster checks, and Stop freezes both screens at once

**Status:** Implemented in #34 · **PR:** #34 · **Tag:** `progress/34-instant-stop`

## Goal

1. **Faster, steadier checks:** every PR's checks finish in about 3–4 minutes (today 5–6, once 16 when GitHub's
   package server stalled), so the last PRs before 1.0 move quickly.
2. **Stop means stop, on both screens:** today, pressing Stop (or tapping a photo) freezes _your_ countdown at
   once, but your partner's keeps going for up to 1 s, until the room hears about it. In 1.0 both screens freeze
   at the same moment, and the newest photo is still kept.

## Sketches

```
Today (Stop pressed 0.3 s after photo 3)          After #34
You:      [3 ✓] frozen at once                    You:      [3 ✓] frozen at once
Partner:  countdown runs on ~0.7 s, then stops    Partner:  frozen at once (as soon as the room's message lands)
Room:     hears "stop" only at 1.0 s, keeps 3     Room:     hears "stop" at once, keeps 3
```

No new screens; nothing looks different, it just happens sooner.

## Promises

### Part 1: CI (no change for users)

- **P1. No package installs during a run.** The browser test jobs run inside Playwright's official image
  (`mcr.microsoft.com/playwright:v1.65.2-noble`, the same version as the project's `@playwright/test`), so no
  `install-deps` step and no apt downloads for the browsers.
  - Boundary: the image version and `@playwright/test` must match; a check in the workflow fails the run with a
    clear message if they differ (so an upgrade can't silently test with the wrong browsers).
  - The camera-and-sound lane still gets its silent virtual sound device (pulseaudio); in the image that is one
    small package, not the whole browser dependency set.
- **P2. More machines side by side:** the camera-and-sound lane is split in 3 and the main lane in 4 (was 1 and
  3). Machines are free for a public repo.
- **P3. Nothing is skipped:** the same tests run as before (the totals per lane are compared before and after;
  numbers in the PR).
- **P3b. The press test is steady.** #32's "every edge is 4 px…" browser test failed on main once (iPhone lane,
  run 48672562269): its helper took two equal readings _before_ the button had started moving as "settled". It
  waits for the expected value instead (up to 2 s), and the e2e lane runs it 10× in every browser to show it.
- **P4. Target time:** the slowest job finishes in about 4 minutes on a normal run (estimate; measured on the PR's
  runs and written down).

### Part 2: Instant stop

- **P5. Stop goes to the room at once.** Pressing Stop (or tapping a photo in a timed shoot) sends the stop
  straight away, no waiting.
  - Both screens freeze as soon as the room's stop reaches them (typically well under 0.5 s; a test checks the
    partner's countdown stops within 0.5 s of the press).
- **P6. The newest photo is still kept.** The room keeps every photo whose moment has come by the time it hears
  the stop (by the room's clock), however recent: a stop 0.1 s after photo 3 keeps photo 3.
  - Boundary: a stop just _before_ a photo's moment does not keep that photo; it's never taken on either screen.
  - A browser that hasn't taken its half of a kept photo yet (its clock a little behind, or the message crossed)
    takes it the moment it hears the stop, so both halves exist.
  - A browser that took a photo the room didn't keep (its clock a little ahead) throws that photo away, as today.
- **P7. Dropouts are unchanged.** When someone leaves or goes silent, the room still keeps only photos at least
  1 s old (`photoGraceMs`): the person who left can't take their half any more.
- **P8. Stop works at any moment**, including exactly as a photo is taken, twice in a row, or by both people at
  once: one stop, the same photos on both screens.
- **P9. One by one is unchanged:** tapping a photo there doesn't stop anything (there's no countdown running).

## Not in scope

- The relay (TURN) and adaptive call quality: the next PR.
- Any change to how Stop looks or its wording.

## Decisions

1. **Which photos count on Stop:** every photo whose moment has passed on the room's clock (recommended), versus
   keeping today's 1 s wait. _Recommendation:_ the former; it's what makes the stop instant.
2. **Dropouts keep the 1 s rule** (recommended): the person who left can't send their half, so a newer photo would
   be half-empty.
3. **A Stop in the last instant before a photo** (~0.1–0.3 s, the network delay): the photo is kept. _Answer:_
   keep it (the user: too close to tell, and there are always more photos to take).
4. **CI image:** Playwright's official image (recommended; it's what Playwright documents for CI and is free) versus
   keeping the apt install with a retry.

## Cost and abuse

- **Cost:** the same one stop message as today, just sooner. The CI image is free (public Microsoft image; GitHub
  Actions minutes are free for public repos).
- **Finding things:** nothing new reachable.
- **Bothering the partner:** spamming Stop does nothing new: the first stop ends the run; later ones are ignored
  (as today). A hacked client can't pick a time in the past: the room uses its own clock.
- **Growth:** no change.
- **Many at once:** both pressing Stop, Stop during a swap, Stop exactly on a photo's moment (P8); the room handles
  messages one at a time, so there's one stop.

## Test plan

| Promise | Tests                                                                                                                                                         |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | `.github/scripts/playwright-image.mjs` (runs in every browser job; checked by hand against a workflow with the wrong version); the CI runs themselves         |
| P2–P4   | the CI runs (job times and test totals in the PR)                                                                                                             |
| P3b     | `e2e/polish32r4.spec.ts` (`settles`), 10× in four browsers                                                                                                    |
| P5      | web `RoomView.shoot.test.tsx` "#34 instant stop" (sent at once); `e2e/polish32r4.spec.ts` P46 (partner frozen within 0.5 s; was `instantStop34.spec.ts`, #84) |
| P6      | shared `instantStop34.test.ts` (0 ms, 0.1 s, 0.999 s after; 1 ms before); realtime `shoot.test.ts` "#34 instant stop"; web (clock behind, ahead); e2e         |
| P7      | shared `instantStop34.test.ts` (left, connection, camera-off); realtime `shoot.test.ts` (leaving, camera off 0.5 s after a photo)                             |
| P8      | realtime `shoot.test.ts` (both at once, three stops)                                                                                                          |
| P9      | unchanged; #17's and #32's 1-by-1 tests still pass                                                                                                            |

## Changes

- **2026-12-10, first CI run:** in the image, setup fell to about 55 s a job, but the slowest jobs still took
  5½ min: Playwright splits by test, not by how long each takes (the camera lane's halves took 4.6 and 1.6 min).
  P2 changed from "camera lane in 2" to "camera lane in 3, main lane in 4".
- **Measured (third run):** slowest job 4:37 (camera and sound), main browser tests at most 3:59; P4's "about
  4 min" is close. The rest is the camera tests themselves (a later PR could speed them).
- **The image is pinned by its sha256** (threat review): a moved tag can't change what runs.
- **The look job stays on GitHub's machine:** its pictures depend on that machine's fonts.
