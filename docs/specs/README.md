# Specs

One spec per PR: **what we agreed it must do, before any code**. The tests are written from its promises; when
plans change while trying it, the spec is updated first (and its Changes log says so), then the tests, then the
code. So every behaviour traces back: promise → tests → code → PR.

How the other docs fit: [`DESIGN.md`](../DESIGN.md) is the whole system as it is now (and why);
[`SECURITY.md`](../../SECURITY.md) is the threat model; [`DEVLOG.md`](../DEVLOG.md) is the story of each PR; a
spec is the agreement for one PR.

## Index

| PR                      | Spec                                                                                                                  | Status                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| #1                      | [The home page](01-home-page.md)                                                                                      | Implemented in #1 (written after the fact)  |
| #2, #4, #5, #7, #9, #10 | [Setup PRs: security checks, releases, alert fixes, test setup, design doc](setup-prs.md)                             | Implemented (written after the fact)        |
| #6                      | [The photobooth lobby](06-photobooth-lobby.md)                                                                        | Implemented in #6 (written after the fact)  |
| #11                     | [Realtime rooms and abuse limits](11-realtime-rooms.md)                                                               | Implemented in #11 (written after the fact) |
| #12                     | [The website joins real rooms](12-web-rooms.md)                                                                       | Implemented in #12 (written after the fact) |
| #13                     | [Live video call](13-video-call.md)                                                                                   | Implemented in #13 (written after the fact) |
| #14                     | [The booth screen and the Layout step](14-booth-layout.md)                                                            | Implemented in #14                          |
| #15                     | [Booth polish: your name on your tag; Refresh room removed](15-booth-polish.md)                                       | Implemented in #15                          |
| #16                     | [Reliable browser tests, and specs for the earlier PRs](16-test-reliability-and-specs.md)                             | Implemented in #16                          |
| #17                     | [The Shoot step (Get ready, taking photos)](17-shoot.md)                                                              | Implemented in #17                          |
| #18                     | [Pick: your photos sent to your partner, then choosing them](18-pick.md)                                              | Implemented in #18                          |
| #19                     | [Style and Download](19-style.md)                                                                                     | Implemented in #19                          |
| #20                     | [The lobby: your name and colour, choose an activity, ready up](20-lobby.md)                                          | Implemented in #20                          |
| #25                     | [Back to the room; room links; "room" everywhere; photos only for your partner](25-back-to-room.md)                   | Implemented in #25                          |
| #27                     | [Sharper photos: a 1080p camera for the photos](27-sharper-photos.md)                                                 | Implemented in #27                          |
| #30                     | [The new look (Fusion), dark mode, picking together](30-ui-revamp.md)                                                 | Implemented in #30                          |
| #32                     | [Polish before 1.0: wording, spacing, Select while you differ](32-polish.md)                                          | Implemented in #32                          |
| #34                     | [Faster checks, and Stop freezes both screens at once](34-instant-stop.md)                                            | Implemented in #34                          |
| #36                     | [Polish round 5: halo, countdown, colours, signal bars](36-polish-r5.md)                                              | Implemented in #36                          |
| #38                     | [Call quality that adapts (and the relay, designed for later)](38-call-quality.md)                                    | Implemented in #38                          |
| #40                     | [Server limits that hold (hardening, part 1 of 3)](40-server-limits.md)                                               | Implemented in #40                          |
| #42                     | [What couples could hit (hardening, part 2 of 3)](42-couple-hardening.md)                                             | Implemented in #42                          |
| #44                     | [Going live (hardening, part 3 of 3)](44-deploy.md)                                                                   | Implemented in #44                          |
| #48                     | [Pre-launch fixes (and the version number)](48-prelaunch-fixes.md)                                                    | Implemented in #48                          |
| #52                     | [Analytics (PostHog, cookieless) and the privacy page](52-analytics.md)                                               | Implemented in #52                          |
| #55                     | [Colour Match](55-colour-match.md)                                                                                    | Draft                                       |
| #59                     | [Suit Yourself (the card game)](59-suit-yourself.md)                                                                  | Implemented in #59, #61, #62                |
| #63                     | [Dialed In (the listening game)](63-dialed-in.md)                                                                     | Implemented in #63, #65, #66                |
| #67                     | [The lobby: Versus and Co-op, Random in the open tab, cards as wide as the cameras](67-lobby-versus-coop.md)          | Implemented in #67                          |
| #68                     | [Stacked (the counting game)](68-stacked.md)                                                                          | Implemented in #68, #71, #73                |
| #74                     | [Stacked, a new pile every round](74-stacked-random.md)                                                               | Implemented in #74                          |
| #75                     | [Faster, steadier browser tests (games in Chrome, a test-only fast clock, the flaky tests fixed)](75-faster-tests.md) | Implemented in #75                          |
| #80                     | [Doodle (draw together)](80-doodle.md)                                                                                | Agreed; part 1 in #80                       |
| #82                     | [Doodle, the pixel tools and pictures (part 2 of 3)](82-doodle-pixels.md)                                             | Agreed (P15–P20 in #80); building           |
| #83                     | [Doodle: agreeing, the end, and live (part 3 of 3)](83-doodle-live.md)                                                | Agreed (P21–P28 in #80); built, in review   |
| #84                     | [No more flaky tests, faster runs](84-no-flakes-faster-ci.md)                                                         | Draft                                       |
| #85                     | [Two-speed CI and a faster checks job](85-two-speed-ci.md)                                                            | Built; for review                           |
| #91                     | [Doodle: no outline left after a magic-wand delete and a fill](91-doodle-wand-outline.md)                             | Built, in review                            |
| #94                     | [Rooms no longer lock after 20 minutes of play, with a warning before time runs out](94-room-time-limit.md)           | Draft                                       |

#3 was closed without merging; #8 is the open automatic release PR. The specs written after the fact (#1–#13)
come from each PR's description, the DESIGN doc and the tests; where later PRs changed something, each says so
in "Changed since", and the promises no test proved got tests in #16.

## Template

```markdown
# <PR#>: <name>

**Status:** Draft · Agreed · Implemented in #<n> · **PR:** #<n> · **Tag:** `progress/<NN>-<name>`

## Goal

One or two sentences: what this gives the couple, and why now.

## Sketches

For anything you'll see: a rough drawing (in a code block) of each screen it changes, before and after, so the
promises can be read against a picture.

## Promises

Numbered, in plain words, with real numbers (limits, sizes, wording). The tests name them (P1, P2…).

- **P1.** …
  - Positive: …
  - Negative / attack / cost / boundary (exactly at a limit, one over, after it resets): …

## Not in scope

## Decisions

| Question | Answer (and who decided) |
| -------- | ------------------------ |

## Cost and abuse (the 5 questions)

- **Cost:** what each action costs against the free allowances; can someone burn them?
- **Finding things:** can a stranger find, guess or leak their way in?
- **Bothering the partner:** can one person spam, trick or expose the other?
- **Growth:** what breaks at 10× or 100× the users?
- **Many at once:** races, two tabs, both clicking at the same instant.

## Test plan

| Promise | Tests |
| ------- | ----- |

## Changes

- <date>: what changed, and why (e.g. "after trying it: …").
```
