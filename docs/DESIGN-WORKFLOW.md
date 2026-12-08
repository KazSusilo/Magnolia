# Design workflow (UI PRs)

How Magnolia's look is designed, built and checked, with the skills in `.claude/skills/` (vendored, pinned; see
its README). Decided 2026-12-08 after researching the popular frontend skills. Every UI PR follows it, alongside the
usual PR loop (spec → failing tests → code → checks → reviews → docs).

## The skills, and what each is for

| Skill                            | For                                                                                                                                 | Phase                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `frontend-design` (Anthropic)    | A distinct look, not the generic AI one: plan colours, fonts and wireframes first, check them against clichés, build, self-critique | Explore, mockups                              |
| `ui-ux-pro-max` (community)      | A catalogue to search for ideas: palettes, font pairings, styles, UX rules (offline)                                                | Explore, ideas only: it never sets our tokens |
| `shadcn` (shadcn/ui)             | Building with shadcn/ui correctly (Tailwind v4, our setup); components added with the shadcn CLI, not hand-written                  | Build                                         |
| `web-design-guidelines` (Vercel) | A 100+ rule review: accessibility, focus, forms, touch, animation, dark mode                                                        | Review                                        |
| `react-best-practices` (Vercel)  | A performance review: loading waterfalls, bundle size, re-renders                                                                   | Review                                        |

**Not used, on purpose:** Taste Skill (made for marketing landing pages; its own HTML/CSS system and a hook that
blocks finishing), Impeccable (downloads a prebuilt binary and installs hooks that run it on every edit), the GSAP
skills (GSAP isn't open source and is built for scroll/SVG effects we don't need), Motion's AI Kit (its guidance is
served from a remote server and can change; we'd read Motion's docs instead), Anthropic's webapp-testing (our own
Playwright setup already takes the screenshots).

## The fixed rules (every design keeps them)

- The graph-paper background; the two partners' colours (host and guest, chosen in the lobby).
- **Phones and laptops both**: every screen is designed at 390 px wide and at 1280 px, side by side, from the start
  (one responsive site, not a separate app).
- **Accessible**: readable contrast, visible keyboard focus, real labels, big enough touch targets.
- **Reduced motion**: when someone's device asks for less motion, animations get gentler (a fade instead of a
  movement), never gone entirely.
- **Animation with CSS first** (free, nothing to download); a library (Motion, MIT) only for an effect CSS can't do,
  decided in that PR's spec.
- Colours only as named tokens (shadcn's `--background`, `--foreground`, `--primary`…), never raw colours in
  components, so dark mode is a second set of values.

## The 3 dials (to steer a direction with numbers)

Each 1–10: **variance** (1 tidy and symmetrical … 10 artsy and asymmetric), **motion** (1 almost static … 10
cinematic), **density** (1 airy … 10 packed like a dashboard). A direction is described with them, e.g. "variance 3,
motion 4, density 3", and changed with them ("like that, motion 6").

## The steps

1. **Brief**: the feeling (e.g. "warm, for couples, an app, not a marketing page"), the fixed rules above, and the
   dials for each direction.
2. **Explore** (`frontend-design`, ideas from `ui-ux-pro-max`): each direction's plan: 4–6 named colours, the
   fonts' roles, wireframes, the animation style; checked against generic-AI clichés and revised.
3. **Mockups**: the chosen screens in each direction, clickable on 127.0.0.1 (never exposed), on a throwaway branch.
   Screenshots at 390 and 1280 px, looked at and fixed before the user sees them. The user picks, or mixes.
4. **Spec**: sketches of every screen that changes, the tokens mapped to shadcn's names (light now, dark slots
   ready), the promises and tests as usual.
5. **Build** (`shadcn`): shadcn components themed to the chosen direction; screenshots at both widths after each
   screen, looked at and fixed.
6. **Review**: `web-design-guidelines` and `react-best-practices` on the changed files (every finding fixed or
   explained); `frontend-design`'s self-critique with the screenshots; the accessibility e2e checks; the independent
   review.
7. **Lock it in** (once the user is happy with the look): screenshot comparison tests, so it can't change by
   accident.
