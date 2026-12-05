# #6: The photobooth lobby (Create and Join pop-ups)

**Status:** Implemented in #6 (written after the fact, 2026-12-05) · **PR:** #6 · **Tag:**
`progress/06-photobooth-lobby`

## Goal

The way into the photobooth: a lobby at `/photobooth` where one of you **creates** a booth and the other
**joins** it with a code, and the room page you both land on. Kept to one tap for Create: the booth's choices
(layout and so on) are made together inside the room.

The promises below describe **today's behaviour** (the truth the tests check). What #6 itself shipped, where
later PRs changed it, is under "Changed since".

## Promises

**The lobby**

- **P1. `/photobooth`** has an **"All activities"** link back home, the heading **"Photobooth"**, and two big
  buttons stacked: **Create** ("Get a code to send your person.") and **Join** ("Got a code? Hop in."). Sample
  strips sit to the right on wide screens (768px and up) and below the buttons on phones.
- **P2. Sample strips** (SVG drawings, a placeholder until real strips exist): a **classic** strip with **8**
  photos (2 people × 4 shots) and a **half-shots** strip with **4** combined frames, described to screen readers
  as one picture ("Sample photo strips: …").

**The pop-ups**

- **P3. Pop-ups, not pages:** Create and Join open as pop-ups (the browser's own `<dialog>`). The open one is in
  the URL (`?action=create`, `?action=join`), so:
  - the **Back button closes it** and you stay on `/photobooth` (it doesn't leave the lobby);
  - a link can open it directly (`/photobooth?action=join`), and closing a pop-up you arrived at that way also
    leaves you on `/photobooth`.
  - **Esc**, the **Close** (×) button and clicking the dimmed background also close it. Keyboard focus stays
    inside while it's open. On phones (below 640px) it slides up from the bottom as a sheet.
- **P4. Your name: optional, cleaned, remembered on this device only.** Both pop-ups start with "Your name
  (optional)", hint "Shown to your partner. Remembered on this device only."
  - At most **24 characters** (an emoji counts as one); spaces trimmed and collapsed; control and invisible
    characters removed (the same cleaning the server uses since #15). Only spaces = no name.
  - Saved in this browser (`localStorage`, key `magnolia:displayName`) when you press Create or Join, and
    **pre-filled next time**. Saving it empty forgets it.
- **P5. Names and codes are shown as text, never as HTML** (a name like `<b>Sam</b>` appears literally, on your
  screen and your partner's).

**Create**

- **P6. Create is one step:** optional name, then **Create booth**, and you're in your new room
  (`/photobooth/ABCDEF`). The button is greyed out with "Checking you're a person…" until the bot check passes
  (since #12); the room's code comes from the server, which also gives you your seat key (kept on this device).
  - Negative: a refusal (for example too many booths today) is explained in the pop-up ("You've made a lot of
    booths today. Try again in 2 hours.") and a fresh bot check is fetched; you stay in the pop-up.

**Join**

- **P7. Join: name on top, then the code.** Focus starts **on the code box**, whether or not a name is
  remembered: the code is the one thing you must type (the name is optional). (Changed in #16, decided with the
  user; before, an empty name field got focus first.)
- **P8. A typo-friendly code box:** whatever you type becomes up to **6** uppercase characters (dashes, spaces
  and punctuation dropped), shown as **`ABC-DEF`** once the 4th character is typed (`hhh ggg` → `HHH-GGG`). Hint:
  "6 letters and numbers. Dashes optional."
  - **0, O, 1 and I** (never used in codes) are pointed out **straight away**: "Codes never use 0, O, 1 or I.
    Double-check those characters."
  - A **short** code is explained only **after** you press Join: "Codes are 6 characters, like ABC-DEF."
  - Neither of those asks the server; you stay in the pop-up, and the box is marked invalid for screen readers.
  - Since #12 a full code is checked with the server **inside the pop-up**: a wrong one stays there ("No booth
    with that code…", with attempts left), typing clears the message, and a busy network asks for the bot check
    there.

**The room page (as #6 promised it; the booth itself is #12–#15)**

- **P9. While you wait alone,** the room page shows the code big (**`ABC-DEF`**), **Copy code** (copies
  `ABC-DEF`), **Copy link** (copies the full link, `…/photobooth/ABCDEF`; the button says "Copied!" for 2
  seconds), a **Share** button on devices with a share sheet (phones), and the link written out. That you're
  waiting for your partner is said (to screen readers since #14; on screen by the "Waiting…" tag).
- **P10. Messy links are tidied:** `/photobooth/abc-def` (lowercase, with the dash) redirects to
  `/photobooth/ABCDEF`, so everyone lands on the same address. A code that can't be valid (wrong length or
  characters, or a broken `%` in the link) gets **"Hmm, that code doesn't look right"**, with **Enter a code**
  (opens the Join pop-up).

**Accessibility**

- **P11.** The lobby, both pop-ups (including Join's error messages) and the bad-code page pass the automatic
  accessibility checks (axe, WCAG 2.1 AA; added in #9).

## Not in scope

- Two people on the same code actually meeting (#11 server, #12 website), live video (#13), the booth's steps
  (#14).
- Real photo strips (the samples are drawings).

## Decisions

| Question                         | Answer (and who decided)                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------ |
| Pop-ups or pages?                | Pop-ups for the short tasks (Create, Join); the room is a real page (DEVLOG §5)                  |
| Pick the layout when creating?   | No: booth choices are a **group decision inside the room**, so Create stays one tap (DEVLOG §5)  |
| Where does the open pop-up live? | In the URL, so Back closes it and it can be linked to (PR description)                           |
| Names?                           | Optional, remembered on the device only, changeable in the room (PR description)                 |
| The whole booth flow?            | Layout → Shoot → Pick → Frame → Done, with +2 extra shots and retakes (designed here, DEVLOG §5) |

## Cost and abuse (the 5 questions)

- **Cost:** as #6 shipped it, none (no server). Today Create costs one request to the realtime server and Join
  one check, both behind the bot check and the limits from #11/#12 (see those specs).
- **Finding things:** codes avoid look-alike characters; guessing is limited by the server (#11), not here.
- **Bothering the partner:** a name is at most 24 characters, cleaned, and shown as text (P4, P5).
- **Growth:** static pages; nothing per user beyond #11's server.
- **Many at once:** two tabs share the remembered name (they stay in sync); pressing Create or Join twice sends
  one request (the button is busy).

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | e2e `photobooth-lobby.spec.ts` ("home page card opens the lobby"); e2e `home.spec.ts` (back via "All activities"). Layout: no test yet                                                                                                                                                                                                                                                                  |
| P2      | `SampleStrip.test.tsx` ("classic strip has 8 photos…", "half-shots strip has 4 combined frames", "preview is described for screen readers")                                                                                                                                                                                                                                                             |
| P3      | e2e `photobooth-lobby.spec.ts` ("Back button and Esc close the pop-up without leaving the lobby"); opening by link is used by every e2e test that visits `?action=…`. Close button, background click, direct-link close, focus, phone sheet: no test yet                                                                                                                                                |
| P4      | `displayName.test.ts`; shared `names.test.ts` (trim, control and invisible characters, 24 with emoji); `BoothDialogs.test.tsx` ("creates the room… remembers the name", "pre-fills the remembered name"); e2e `photobooth-lobby.spec.ts` ("create a booth: name is remembered…"); e2e `rooms.spec.ts` ("create, share the code, partner joins…": the joiner's name reaches the host)                    |
| P5      | No test yet (`names.test.ts` only shows cleaning leaves `<b>Sam</b>` alone, which is why the display matters)                                                                                                                                                                                                                                                                                           |
| P6      | `BoothDialogs.test.tsx` ("waits for the human check…", "creates the room on the server…", "explains a refusal and gets a fresh human check…"); e2e `photobooth-lobby.spec.ts` ("create a booth…")                                                                                                                                                                                                       |
| P7      | No test yet                                                                                                                                                                                                                                                                                                                                                                                             |
| P8      | `codeInput.test.ts`; `BoothDialogs.test.tsx` ("formats the code as you type", "checks a typo-friendly code…", "a wrong code stays in the pop-up…", "a busy network shows the human check…", "explains short codes only after trying…", "points out characters codes never use…"); e2e `photobooth-lobby.spec.ts` ("the code box tidies messy codes…", "join explains a bad code instead of navigating") |
| P9      | `RoomView.test.tsx` ("shows the code, the share link, and that you're waiting", "copies the link"); e2e `photobooth-lobby.spec.ts` ("copy link puts the room URL on the clipboard", Chrome only). Copy code, "Copied!" for 2 s, Share: no test yet                                                                                                                                                      |
| P10     | e2e `photobooth-lobby.spec.ts` ("shared links are normalised and bad ones explained"); e2e `accessibility.spec.ts` ("invalid room page"). Broken `%`, Enter a code: no test yet                                                                                                                                                                                                                         |
| P11     | e2e `accessibility.spec.ts` ("photobooth lobby…", "create pop-up", "join pop-up, including the error states", "invalid room page")                                                                                                                                                                                                                                                                      |

## Tested since #16 (these had no test)

Each item below got its test in #16: the test titles start with this spec's number and the promise (e.g. "#06
P5: …"), so `grep -rn "#06 P" apps packages` lists them. Two were **real bugs**, fixed in #16: keyboard focus didn't start on the
right field when a pop-up opened (P7: it landed on the Close button, or nowhere), and a booth link with a broken
%-code showed Next.js's bare "400 Bad Request" page instead of ours (P10). Anything still only checkable by hand is under
"Needs real devices".

- **P5 (security): names shown as text.** Render the room with a partner named `<img src=x onerror=alert(1)>`
  and check the tile's text is exactly that and no `img` element exists; same for your own tag. In
  `apps/web/src/features/photobooth/RoomView.test.tsx` (and once in e2e `rooms.spec.ts` through the real server).
- **P3: closing a pop-up opened from a link stays on the lobby.** Visit `/photobooth?action=join` directly,
  press Esc, expect `/photobooth` (not the previous site or a blank page). In `apps/web/e2e/photobooth-lobby.spec.ts`.
- **P3: Close button and background click.** Click "Close", and click outside the card: the dialog is gone and
  the URL is `/photobooth`. In `apps/web/e2e/photobooth-lobby.spec.ts`.
- **P3: focus stays inside.** Open Join, press Tab repeatedly: focus never lands on the lobby behind. In
  `apps/web/e2e/photobooth-lobby.spec.ts`.
- **P9: Copy code and Share.** Copy code writes `ABC-DEF` and shows "Copied!", which turns back after 2 s (fake
  timers); with `navigator.share` present, Share is shown and called with the room link, and absent it isn't
  shown. In `apps/web/src/features/photobooth/RoomView.test.tsx`.
- **P7: focus order.** With no remembered name, focus is on the name; with one, on the code box. In
  `apps/web/src/features/photobooth/BoothDialogs.test.tsx`.
- **P10: broken `%` and Enter a code.** `/photobooth/%E0%A4%A` shows "doesn't look right"; its Enter a code link
  opens the Join pop-up. In `apps/web/e2e/photobooth-lobby.spec.ts`.
- **P1, P3: phone layout.** At 390px the strips are below the buttons and the pop-up touches the bottom edge;
  at 1280px the strips are beside them. In `apps/web/e2e/photobooth-lobby.spec.ts`.

## Changed since

Today's behaviour (above) is the truth; this is what #6 originally did.

- **#11, #12: real rooms.** In #6 the code was made **in the browser** and Join opened any well-formed code
  without asking anyone; two people on one code didn't meet. Now the server makes codes, Create needs the bot
  check, Join checks the code inside the pop-up (wrong codes are counted and then blocked), and the lobby shows a
  **Rejoin your booth** card for a few minutes after you leave. A well-formed code with no booth now gets "No
  booth here".
- **#12: the name leaves the device.** In #6 the name was "never sent to our servers". Now it's sent to the room
  for the session so your partner sees it (the room doesn't keep it after you leave; `SECURITY.md`).
- **#12 → #15: Refresh room** (not part of #6) was added to the room page in #12 and **removed in #15**: a leaked
  code now means Leave booth, then create a new one.
- **#13, #14: the room page.** #6's placeholder ("Waiting for your partner to join…", two grey tiles) became the
  booth: the big code and Share only while you're alone; once you're both in, a small code chip with Copy code
  and Copy link.
- **#15: editing your name** moved from an "Edit name" line under the booth to your own name tag, and name
  cleaning now also removes invisible characters.

## Changes

- 2026-12-05: written after the fact from the PR description, DESIGN.md and the tests.
- 2026-12-05 (#16): every promise listed as untested got a test; see "Tested since #16".
- 2026-12-05 (#16): P7 changed with the user: Join's focus always starts on the code box.
