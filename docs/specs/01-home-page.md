# #1: The home page (activity grid, graph-paper theme)

**Status:** Implemented in #1 (written after the fact, 2026-12-05) · **PR:** #1 · **Tag:** none (released as
`v0.1.0`)

## Goal

The first real page: a front door that says what Magnolia is and lets you pick an activity. Only the photobooth
is live; the others are shown as "Coming soon" so we can see what people want next (`DESIGN.md` §4). It also set
the look every later page uses: graph paper, handwritten headings, pink and blue for the two partners.

## Promises

- **P1. The page at `/`** is titled **"Magnolia"** (browser tab) and its main heading is **"Magnolia"**.
- **P2. Four activities, in this order:** **Photobooth**, **Draw Together**, **Questions**, **Mini-games**, each
  with an icon, its name and a one-line description. They all come from one list
  (`apps/web/src/features/activities/activities.ts`): adding an activity is one entry there.
- **P3. Only Photobooth can be opened.** It's a link to `/photobooth`. The other three show a **"Coming soon"**
  tag, are **not links** (nothing to click, nothing a keyboard can land on) and are marked disabled for screen
  readers (`aria-disabled="true"`).
  - Negative: exactly 3 "Coming soon" tags; no link named "Draw Together".
- **P4. Photobooth opens `/photobooth`**, which has an **"All activities"** link back to `/`. (In #1 that page was
  a placeholder; #6 made it the lobby.)
- **P5. Layout:** **2 columns on a phone** (e.g. 390px wide: the first two cards share a row, the third starts a
  new one) and **4 columns on wide screens** (1024px and up).
- **P6. The theme** (design tokens in `globals.css`):
  - Graph-paper background: a faint line every **24px**, a slightly darker one every 5 squares (**120px**).
  - Headings in **Caveat** (handwritten), body text in **Inter**.
  - **Pink and blue are the two partners' colours** (host pink, guest blue), not a gender thing.
- **P7. The fonts are served from our own site:** they're downloaded at build time, so opening the page sends
  **no requests to Google** (or any other third party).
- **P8. Accessible:** the page passes the automatic accessibility checks (axe, WCAG 2.1 AA; added in #9, which
  darkened the pink and blue text colours slightly to reach the 4.5:1 contrast minimum).

## Not in scope

- The photobooth itself (#6 onwards). Draw Together, Questions and Mini-games (after the MVP).
- Counting clicks on "Coming soon" cards (interest is judged from feedback for now).

## Decisions

| Question                           | Answer (and who decided)                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Grid style, heading font?          | Graph paper and Caveat, chosen by the user from options (DEVLOG §2)                                                        |
| What do pink and blue mean?        | The two partners (host pink, guest blue), chosen by the user (DEVLOG §2); changeable per person later (DESIGN decision 30) |
| Show activities that aren't built? | Yes, as "Coming soon": launch with the photobooth only and learn what to build next (DESIGN §4, decision 8)                |

## Cost and abuse (the 5 questions)

- **Cost:** none. A static page; no server, storage or third-party calls.
- **Finding things:** nothing to find; no input, no data.
- **Bothering the partner:** none (no partner on this page).
- **Growth:** static files from the host's free tier; nothing per user.
- **Many at once:** nothing shared.

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                        |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | e2e `home.spec.ts` ("shows the activity grid": tab title and heading); `app/page.test.tsx` ("shows the app name")                                                                                                                                                            |
| P2      | e2e `home.spec.ts` ("shows the activity grid": the four names, literally); `app/page.test.tsx` ("lists every activity": one card per list entry)                                                                                                                             |
| P3      | `ActivityCard.test.tsx` ("renders an available activity as a link", "renders a coming-soon activity as disabled, not a link"); `app/page.test.tsx` ("only links to available activities"); e2e `home.spec.ts` (3 "Coming soon"; "coming-soon cards are not clickable links") |
| P4      | e2e `home.spec.ts` ("Photobooth card opens the photobooth page", and back); e2e `photobooth-lobby.spec.ts` ("home page card opens the lobby")                                                                                                                                |
| P5      | e2e `home.spec.ts` ("lays out in 2 columns on a phone"). 4 columns: no test yet                                                                                                                                                                                              |
| P6      | No test yet (seen in screenshots only)                                                                                                                                                                                                                                       |
| P7      | No test yet                                                                                                                                                                                                                                                                  |
| P8      | e2e `accessibility.spec.ts` ("home page")                                                                                                                                                                                                                                    |

## Tested since #16 (these had no test)

Each item below got its test in #16: the test titles start with this spec's number and the promise (e.g. "#01
P5: …"), so `grep -rn "#01 P" apps packages` lists them. Anything still only checkable by hand is under
"Needs real devices".

- **P7 (privacy): no third-party requests.** Load `/` in Playwright, record every request, and fail if any goes
  to a host other than the site's own (in particular `fonts.googleapis.com` / `fonts.gstatic.com`). In
  `apps/web/e2e/home.spec.ts`.
- **P2: the order.** Assert the four card names in order (Photobooth, Draw Together, Questions, Mini-games), as a
  literal list rather than read from `ACTIVITIES`. In `apps/web/src/app/page.test.tsx` or `e2e/home.spec.ts`.
- **P5: 4 columns on wide screens.** At 1280px wide, all four cards share one row. In `apps/web/e2e/home.spec.ts`.
- **P6: the theme.** Check the computed styles: the body's background size includes `24px` and `120px`, `h1`
  uses the Caveat font family and body text Inter, and the pink/blue tokens are the agreed values. In
  `apps/web/e2e/home.spec.ts` (or screenshot comparison once the UI settles, as `docs/TESTING.md` plans).

## Changes

- 2026-12-05: written after the fact from the PR description, DESIGN.md and the tests.
- 2026-12-05 (#16): every promise listed as untested got a test; see "Tested since #16".
