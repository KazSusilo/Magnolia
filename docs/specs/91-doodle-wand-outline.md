# 91: Doodle: no outline left after a magic-wand delete and a fill

**Status:** Built, in review · **PR:** #91 · **PR title:** `fix: Doodle: no outline left after a magic-wand delete and a fill` ·
**Tag:** `progress/91-doodle-wand-outline`

## Goal

The owner, playing live: draw something, select it all with the magic wand, press Delete so the page looks blank,
then fill the whole page with the paint bucket. **The outlines of the old drawings still show**, as thin lines of
paper colour through the fill. A blank-looking page must fill as a blank page.

## What we found

Measured in real Chromium and Firefox (three lines drawn as the app draws them, the wand's area cut out of each,
then the bucket at a corner):

- **The wand leaves a faint dust behind.** A line's soft edge (the pixels the browser blends with what's around
  them) fades out to pixels of opacity 1 or 2 out of 255. The soft-edge step (#80 P15's `growEdge`) only takes
  pixels with at least 1 % of the line in them (alpha 3 or more against empty), so these stay: about **238 pixels**
  after three lines, each **full colour at almost no opacity**, e.g. `(255, 0, 0, 2)` for a red line. On their own
  they're invisible (under 1 %).
- **The bucket treats that dust as a line.** The flood compares colours as the browser stores them (not
  premultiplied: the colour isn't scaled by the opacity), so `(255, 0, 0, 2)` is 257 away from empty `(0, 0, 0, 0)`,
  far over the tolerance of 48. The flood stops at the dust, and the fill (which goes under the lines on an empty
  pixel) leaves those pixels unfilled: **about 132 pixels of paper colour** in the shape of the old lines.

Words used below:

- **Premultiplied colour:** each of red, green and blue multiplied by the opacity, as you actually see it. A pixel
  of red at opacity 2/255 is premultiplied `(2, 0, 0, 2)`: almost nothing, which is what it looks like.
- **Dust:** a pixel next to the wand's area with opacity 1 or 2 of 255 (under the soft edge's own 1 %).

## Promises

- **P1. A magic-wand delete leaves nothing of the line.** After the flood and the 3 rings of soft edge (unchanged),
  the wand also takes the dust next to its area: one more ring of its 8 neighbours whose opacity is 1 or 2 (of 255).
  - Positive: a line's selection deleted leaves **no pixel with any opacity** (alpha 0 everywhere), for real browser
    dust (`(255, 0, 0, 1)` and `(255, 0, 0, 2)`) and for drawn rings of Ink, White and red with 1 and 2 px soft edges.
  - Boundary: opacity 2 next to the area is taken; 3 in the 4th ring isn't (it's not dust, and the soft edge stays
    3 rings); dust 2 rings out (past a dust pixel) isn't.
  - Negative: the dust ring is the wand's only: the bucket's area is unchanged by it (#80 P15's "alpha 3 of 255 in,
    2 out" still holds for a fill over a line); inside a selection the wand still takes only what's inside it.
- **P2. The bucket also compares colours as you see them (premultiplied).** Two pixels are alike if they're within
  **48** (the sum of the four channels' differences) as stored, as before, **or** premultiplied. A pixel that's nearly
  invisible is nearly empty, whatever its colour, and nothing #82 joined is lost.
  - Positive: on an empty page with dust on it, a fill from an empty pixel covers **every** pixel; after a wand
    delete and a fill, the page is **exactly the fill colour** everywhere.
  - Boundary: red at opacity 24 is premultiplied `(24, 0, 0, 24)`, 48 from empty: joins; at 25 (50): doesn't.
  - Unchanged: everything that joined before still joins (#80 P15's 48 in, 49 out holds). White at 240 next to
    opaque White (15 off as stored, 60 premultiplied) still joins, so it doesn't use up a ring of the soft edge.
- **P3. Nothing else changes.** A fill on a coloured area still stops at a different colour; the fill under the
  lines leaves no halo and keeps their soft edges (#80 P15's measurements); a wand delete still leaves no ring where
  lines cross (#80 P17); a fill outside a thin (1 px) Ink ring doesn't leak inside it; the flood's cost stays within
  #82's work budgets (3.25 reads a page pixel for a whole page, 1.25 inside a ring).

## Not in scope

- The soft edge's own numbers (3 rings, t ≥ 0.01 against empty, ≥ 0.04 against a colour, 20 off, t ≤ 1.05): kept.
- The eraser's faint leftovers (a separate tool; a fill on them now works anyway, by P2).

## Decisions

- **Premultiplied compare, not "opacity under N counts as empty".** The brief offered both. Premultiplied is the
  same rule the soft edge already uses (#80 P15: "in premultiplied colour"), it needs no new number, and for opaque
  colours it's exactly the old compare. (Picked as closest to #82's spec; logged for the owner.)
- **The dust ring is the wand's, not the bucket's.** For a fill over a line, taking opacity-2 pixels would paint
  them solid, making the fill a pixel wider than the line and breaking #80 P15's "alpha 3 in, 2 out". A fill on an
  empty pixel doesn't need it (P2 already takes the dust).

## Cost and abuse

- **Cost:** none. All on your own screen; what travels is the same area as before (P1's ring adds at most one ring
  of pixels to it, still under the 240 KB cap that any area fits in).
- **Finding things / bothering the partner / many at once:** nothing new: the same actions, the same limits.
- **Growth:** the dust ring looks once at the area's neighbours (at most 8 a pixel on its edge); the flood reads the
  same pixels as before. #82's work budgets are checked unchanged.

## Test plan

| Promise | Tests                                                                                                                                                                                                                                                                                                                                                                                                |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1      | web unit `pixels91` (the browsers' measured dust; drawn rings of Ink, White and red with 1 and 2 px soft edges; opacity 2 in, 3 in the 4th ring out, 2 rings of dust out; dust not next to the area stays; the bucket's own area unchanged); e2e `doodlePixels82`'s #91 test (Red, Thin: no pixel left after Delete); the existing wand-in-a-box tests (`Doodle82sel`, e2e) for the selection's clip |
| P2      | web unit `pixels91` (a page of dust fills whole; red at 24 in, 25 out; near-opaque White still joins, its 4-pixel edge deleted leaves nothing; wand delete then fill: exactly the fill colour); e2e `doodlePixels82`'s #91 test (draw, wand, Delete, fill: exactly the fill colour; `@game`, so Chrome on CI; run in Firefox too on the laptop)                                                      |
| P3      | web unit `pixels91` (a coloured area stops at another colour; a thin Ink ring holds); the unchanged `pixels82` suite (halo, soft edges, crossing lines, tolerance, work budgets)                                                                                                                                                                                                                     |

## Changes

- 2026-12-29: written; the cause measured in Chromium and Firefox before any code.
- 2026-12-29: the browser test went into `doodlePixels82.spec.ts` (a new file would change the laptop-size file
  count `lanes75` pins at 21), and draws Red at Thin: with Alex's colour at the default size it passed on the old
  code (no dust).
- 2026-12-29: the mutation run's one survivor (dust only from 4 sides) got a test: dust at a corner is taken.
- 2026-12-29, after the independent review: P2 was "premultiplied" alone, which made near-opaque light pixels
  (White at 240 next to opaque White) drop out of the flood into the soft edge's first ring, so a White line with a
  4-pixel edge left an alpha-20 ring after a wand delete (a test showed it: 20 pixels). Now alike as stored **or**
  premultiplied (the review's suggestion), so nothing #82 joined is lost. Also from the review: dust at the page's
  edge got a test (no wrap to the row's other end), and the dust ring marks each pixel once instead of a list with
  repeats.
- 2026-12-29, noted for the owner (not changed): the wand on a page with only dust (a blank-looking page) now selects
  the whole page instead of saying "Nothing to select there", because the flood takes the dust and the dust counts
  as drawn. Before, the flood went round it. Left as it is: the bug case clears the dust anyway, and changing
  "drawn" also changes Select's box. Ask the owner.
- 2026-12-29: before/after crops in `docs/progress/91-doodle-wand-outline/`.
