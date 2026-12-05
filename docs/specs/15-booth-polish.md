# #15: Booth polish (your name on your tag; Refresh room removed)

**Status:** Implemented in #15 (merged 2026-12-05) · **PR:** #15 · **Tag:** `progress/15-booth-polish`

## Goal

Tidy the booth screen after #14: change your name right where it's shown (your own name tag) instead of a line
under the booth, and remove **Refresh room**, which leaving and making a new booth already covers. Less on
screen, and less server code for anyone to attack.

## Promises

**Your name, on your name tag**

- **P1. Your own name tag is the way to change your name**, alone or together, on every step. It reads "You
  (Alex)" ("You" with no name). It's a button: clicking or tapping it, or Enter/Space when it has focus, starts
  editing. At rest the tag **fits the name exactly** (no empty space); on hover or keyboard focus it widens
  to show a small pencil. Your partner's tag can't be edited (it's not a button).
  - Negative: the "Your partner sees you as Alex · Edit name" line under the booth is gone.
- **P2. Editing happens in place:** the tag becomes a text box with your current name, selected, so typing
  replaces it.
  - **Enter** or clicking/tapping away **saves**; **Esc cancels** (your name doesn't change). After Enter or Esc,
    focus goes back to your tag; after clicking away, it stays where you clicked.
  - At most **24 characters** (an emoji counts as one): the 25th can't be typed (or pasted in). The name is
    cleaned the same way as when you join, **by the server too**: spaces trimmed and collapsed, and control and
    **invisible characters removed** (zero-width spaces and joiners, text-direction controls that could flip or
    fake text, soft hyphens, blank "filler" letters), so what you see is what your partner sees, and a name of only
    invisible characters counts as empty. Emoji made of several joined emoji (👩‍❤️‍👨) stay whole.
  - If the screen changes while you're typing (your partner joins or leaves, or someone swaps sides), what you
    typed is saved, as if you'd clicked away.
  - Boundaries: exactly 24 characters is kept whole; an empty name (or only spaces) is allowed: you become
    "Partner" to your partner and "You" on your own tag.
- **P3. Your partner sees the new name straight away**, on their tile for you, and it's remembered for next time
  (the lobby suggests it), as today.
- **P4. No wasted or lost changes:** saving the same name sends nothing. The room accepts at most **one name
  change a second** per person (unchanged); if you save again within that second, the website waits out the rest
  of it, plus a small margin (**1.1 seconds** after your last change actually left), and then sends only your
  **latest** name, so the name your partner ends up seeing is always the last one you saved (never an older one,
  never an error). Reconnecting meanwhile: you come back with your latest name; the booth ending meanwhile:
  nothing more is sent.
- **P5. Accessibility:** your tag's button is named **"You (Alex), edit your name"** (", muted" in the middle while your mic is off, as the tag already showed; "You, edit your name" with
  no name): it starts with the words you see, so voice control ("click You Alex") works too; the text box is
  labelled "Your name";
  the whole thing works with the keyboard only; the page passes the accessibility checks (axe) while editing.

**Refresh room, removed**

- **P6. No Refresh room anywhere:** no button, no confirmation dialog. The server no longer understands it: a
  `refresh-room` message is answered like any unknown message ("Unrecognized message."), and changes nothing (same
  code, same people, nobody removed, no new room made).
- **P7. Everything only Refresh room used is removed too:** the "moved to a new booth" and "you've been removed"
  screens, the server's refresh limit (5 per booth), and the "this booth was refreshed" state for old codes (and
  its lobby message "The host refreshed this booth. Ask them for the new code."). Old codes now only mean
  "ended" or "not found". (Nothing has been deployed yet, so no live booth or link can depend on any of this.)
- **P8. What replaces it** (for a code that leaked to the wrong person): **Leave booth, then create a new booth**
  and share only the new code. Creating it needs the usual bot check and counts toward the usual daily limits
  (30 booths per device), exactly as a refresh did. Nothing else changes for strangers: a booth still holds 2,
  wrong codes are still limited (5 per device, then a 15-minute block).

**Bigger layout cards on big screens**

- **P9.** On windows **1440px or wider**, the page may grow wider (up to 1360px), so the videos get bigger, and
  the layout cards get bigger too (larger sketch and text), still lining up with the videos top and bottom, with
  everything fitting (no scrolling, no wrapped text). From 1280 to 1439px they stay as now; below 1280px, stacked
  as now.

**Housekeeping**

- **P10.** The open low-severity security alert (`minimatch`, used only by development tools, never shipped to
  the site) is fixed by updating it: **0 open alerts**. The DEVLOG gets #14's merge date.

## Not in scope

- Choosing your own colour (later).
- A "your partner renamed themselves" announcement (their tag simply changes).
- The partner cursor (after Shoot). The Shoot step itself (next).
- Specs for the PRs before #14 (their own docs-only PR).
- The waiting screen (alone, before your partner joins): how big the code is, and how the share link is shown. The
  user may want to change it; a later PR.

## Decisions

| Question                                                                              | Answer (and who decided)                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Edit your name from your name tag?                                                    | Yes (the user, during #14)                                                                                                                                                                                                                                   |
| Remove Refresh room?                                                                  | Yes, website and server (the user, during #14: "leaving and creating a new booth does the same job")                                                                                                                                                         |
| Clicking away while editing: save or cancel?                                          | **Save** (what you typed is what you meant; Esc is there to cancel). The user agreed.                                                                                                                                                                        |
| Bigger layout cards on 1440px+ screens (P9)?                                          | **Recommended: yes.** Most laptops (MacBooks at their default sizes, and most 1080p Windows laptops) are 1440px or wider, so this is the size you'd usually see; the preview fitted with room to spare. Smaller screens keep today's cards. The user agreed. |
| After Leave booth, should we point people to "create a new booth" if the code leaked? | **Recommended: no** for now: the lobby is one click away and already offers Create. Revisit if it confuses people. The user agreed.                                                                                                                          |

## Cost and abuse (the 5 questions)

- **Cost:** a name change is one incoming message (1/20 of a request), no storage write, as today; an unchanged
  name now sends nothing. Removing Refresh room removes a path that made new rooms and wrote storage (it counted
  toward the daily room limits, so this doesn't change the worst case, only removes code). A new booth instead
  of a refresh costs the same: one create.
- **Finding things:** no change; the remedy for a leaked code is a new code (P8).
- **Bothering the partner:** renaming is still at most once a second (server-side), names are cleaned and at most
  24 characters, and shown as text (never as HTML). A partner flickering your screen with names: at most one
  change a second, as today.
- **Growth:** nothing shared between booths changes.
- **Many at once:** both of you renaming at once: each changes only their own name (no conflict). Two tabs of
  you: the newest connection holds your seat, as today. Saving twice within a second: the latest wins (P4).

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | `RoomView.test.tsx` ("P1: your own tag is a button…", "with no name…"); e2e `rooms.spec.ts` (each person's own tag, in their own seat)                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| P2      | `RoomView.test.tsx` (click → box with your name selected; Enter saves; Esc cancels; clicking away saves; 24 characters, a 30-character paste cut to 24; emoji count as one; exactly 24 kept; empty allowed; the screen changing under you saves); shared `names.test.ts` (invisible characters, an all-invisible name is empty, couple emoji kept whole, a joiner left at the cut); realtime `seats.test.ts` (the server cleans names too); e2e `rooms.spec.ts` (Enter and Space on the tag, Esc, 24 characters typed, clicking away saves and keeps focus where you clicked) |
| P3      | e2e `rooms.spec.ts` (your partner sees the new name; the lobby suggests it next time); `RoomView.test.tsx` (remembered)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| P4      | `connection.test.ts` ("P4: renaming…": unchanged sends nothing; your tag changes at once; 1.1 s between changes, counted from when the last one really left the queue; three quick saves send the first and the latest; changing back sends nothing; a reconnect brings your latest name and nothing stale; the booth ending cancels the wait)                                                                                                                                                                                                                                |
| P5      | e2e `accessibility.spec.ts` (axe while editing); `RoomView.test.tsx` (names and labels: "You (Alex), edit your name"); e2e `video.spec.ts` (your tag still says "muted")                                                                                                                                                                                                                                                                                                                                                                                                      |
| P6      | realtime `seats.test.ts` ("Refresh room is gone"); shared `messages.test.ts`; `RoomView.test.tsx` (no button); e2e `rooms.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| P7      | realtime `retired.test.ts` (only "ended" or "not found"); shared `messages.test.ts` (no refresh messages, close codes or answers); `connection.test.ts`, `api.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                        |
| P8      | e2e `rooms.spec.ts` ("a code that leaked: leave and make a new booth"); realtime `seats.test.ts` (a new booth counts toward the day's rooms)                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| P9      | e2e `booth-layout.spec.ts` ("P9 (#15)…": bigger at 1440 and 1920, unchanged at 1280–1366, stops growing at 1360px; and "P2: the steps panel…" still lines up and fits at 1440 and 1920)                                                                                                                                                                                                                                                                                                                                                                                       |
| P10     | Dependabot: 0 open alerts after the `minimatch` override; DEVLOG                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Changes

- 2026-12-05: first draft, for the user to read before tests are written.
- 2026-12-05: agreed by the user (the three recommendations); the waiting screen noted as a later change.
- 2026-12-05: while building: the tag's accessible name now starts with what it shows ("You (Alex), edit your
  name", not "Edit your name (Alex)"): the accessibility check flagged the mismatch, which breaks voice control.
  Clicking away leaves focus where you clicked (Enter and Esc return it to the tag).
- 2026-12-05: while building: your own tag still says "muted" while your mic is off (the camera tests caught
  that the new button had hidden it).
- 2026-12-05: after the independent review: invisible characters are removed from names (they weren't, though
  promised); an unfinished edit is saved if the screen changes under it; the wait between name changes counts
  from when the last one actually left, plus a 0.1 s margin; emoji count as one character.
- 2026-12-05: after trying it: the tag fitted the name plus an invisible pencil (empty space at its end); now it
  fits the name, and widens to show the pencil on hover or focus. The box keeps just your name (not "You (…)"),
  so what you type is exactly what your partner sees.
