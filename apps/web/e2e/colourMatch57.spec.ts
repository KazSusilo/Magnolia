import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, partnerContext, test } from "./fixtures";

/**
 * #57 Colour Match in real browsers (tests written from docs/specs/55-colour-match.md before the code): two people,
 * real servers, no seeded state. (Live since #58.)
 *
 * #75 P1: the one @smoke test (start, a round to its reveal, who won) runs in every browser; the rest (@game) in Chrome
 * only. The whole match (P2–P6) is played at real speed; the others on the test-only fast clock (#75 P3).
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

async function together(page: Page, browser: Browser) {
  const code = await createBooth(page, "Alex");
  const context = await partnerContext(browser, { width: 1280, height: 800 });
  const sam = { context, page: await context.newPage() };
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}

/** Both pick Colour Match in the lobby and press Ready: its settings screen. */
async function inColourMatch(page: Page, browser: Browser) {
  const t = await together(page, browser);
  const pick = (p: Page) => p.getByRole("radio", { name: /^Colour Match/ });
  for (const p of [page, t.sam.page]) await pick(p).click();
  // (#75 P9: Ready once the room has your pick, so it's a Ready for Colour Match, not for what was picked before.)
  for (const p of [page, t.sam.page]) await expect(pick(p)).toBeChecked();
  for (const p of [page, t.sam.page]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  // #75 P9: the settings screen itself (its settings), not the lobby's Colour Match card: a Ready that didn't count
  // fails here in seconds.
  for (const p of [page, t.sam.page])
    await expect(p.getByRole("group", { name: "See the colour for" })).toBeVisible({
      timeout: 10_000,
    });
  return t;
}

/**
 * Both pick 1 s to see the colour and best of 3 (quicker tests; #59 P11 made best of 5 the default), then Ready: the
 * first colour shows.
 */
async function started(page: Page, browser: Browser) {
  const t = await inColourMatch(page, browser);
  // (#84 P2: no wait between choices any more: a second change inside the room's 250 ms is sent again after it.)
  for (const p of [page, t.sam.page]) {
    const see = p
      .getByRole("group", { name: "See the colour for" })
      .getByRole("button", { name: "1s", exact: true });
    await see.click();
    await expect(see).toHaveAttribute("aria-pressed", "true");
  }
  for (const p of [page, t.sam.page]) {
    const best = p
      .getByRole("group", { name: "Match" })
      .getByRole("button", { name: "Best of 3", exact: true });
    await best.click();
    await expect(best).toHaveAttribute("aria-pressed", "true");
  }
  for (const p of [page, t.sam.page]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  return t;
}
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);

/**
 * On the fast clock (#75 P3): plays the rounds to who won, both locking in each round. The first round's reveal is
 * checked on both screens (it never decides a best of 3); after that, the deciding reveal's 3 s pass in a moment, so
 * each round waits for Next round or who won.
 */
async function toWhoWon(page: Page, sam: Page) {
  const won = (p: Page) => p.getByRole("heading", { name: /wins!|^You win!$|^Draw$/ });
  const next = (p: Page) => p.getByRole("button", { name: "Next round" });
  for (let round = 0; round < 3; round++) {
    for (const p of [page, sam])
      await expect(p.getByRole("button", { name: "Lock in" })).toBeVisible();
    await page.getByRole("slider", { name: "Hue" }).fill(String(40 + round * 100));
    await page.getByRole("button", { name: "Lock in" }).click();
    await expect(sam.getByText("Alex locked in")).toBeVisible();
    await sam.getByRole("button", { name: "Lock in" }).click();
    if (round === 0)
      for (const p of [page, sam]) {
        await expect(p.getByRole("img", { name: "Alex's guess" })).toBeVisible();
        await expect(p.getByRole("img", { name: "Sam's guess" })).toBeVisible();
        await expect(p.getByTestId("score-host")).toHaveText(/\d+\.\d/);
      }
    await expect(next(page).or(won(page))).toBeVisible({ timeout: 10_000 });
    if (await won(page).isVisible()) break;
    for (const p of [page, sam]) await next(p).click();
  }
  for (const p of [page, sam]) await expect(won(p)).toBeVisible({ timeout: 6000 });
}

test.describe("#57 Colour Match", { tag: "@colour-match" }, () => {
  test(
    "P1: different settings: Ready can't be pressed until you agree; tapping “Sam wants” agrees",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inColourMatch(page, browser);
      // (#59 P11: best of 5 is the default now, so Sam picks best of 3 to differ.)
      await sam.page
        .getByRole("group", { name: "Match" })
        .getByRole("button", { name: "Best of 3" })
        .click();
      await expect(page.getByText("Pick the same settings to start")).toBeVisible();
      await expect(page.getByRole("button", { name: "Ready" })).toBeDisabled();
      await page.getByRole("button", { name: "Sam wants best of 3" }).click();
      await expect(page.getByText("Pick the same settings to start")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Ready" })).toBeEnabled();
      expect(await fits(page)).toBe(true);
      await sam.context.close();
    },
  );

  test(
    "#84 P2: two quick changes (inside the room's 250 ms): your partner sees the second, and nothing says it failed",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inColourMatch(page, browser);
      const match = page.getByRole("group", { name: "Match" });
      // (One after the other at once: the second reaches the room well inside its gap.)
      await match.getByRole("button", { name: "Best of 3", exact: true }).click();
      await match.getByRole("button", { name: "Best of 7", exact: true }).click();
      await expect(sam.page.getByRole("button", { name: "Alex wants best of 7" })).toBeVisible();
      await expect(match.getByRole("button", { name: "Best of 7", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.getByText(/too quickly/)).toHaveCount(0);
      await sam.context.close();
    },
  );

  // (#75 Decision 4: Colour Match's one whole match at real speed, in Chrome.)
  test(
    "P2–P6: a whole match: the same colour for both, guesses hidden until both are in, the reveal, who won",
    { tag: "@game" },
    async ({ page, browser }) => {
      test.setTimeout(90_000);
      const { sam } = await started(page, browser);
      for (let round = 0; round < 3; round++) {
        // P2: the same colour on both screens.
        const colour = (p: Page) =>
          p
            .getByRole("img", { name: "The colour" })
            .evaluate((e) => (e as HTMLElement).style.background);
        if (round === 0) {
          const a = await colour(page);
          expect(await colour(sam.page)).toBe(a);
        }
        for (const p of [page, sam.page])
          await expect(p.getByRole("button", { name: "Lock in" })).toBeVisible();
        expect(await fits(page)).toBe(true);
        await page.getByRole("slider", { name: "Hue" }).fill(String(40 + round * 100));
        await page.getByRole("button", { name: "Lock in" }).click();
        // P3: Sam sees that Alex locked in, never the guess.
        await expect(sam.page.getByText("Alex locked in")).toBeVisible();
        await expect(sam.page.getByRole("img", { name: "Alex's guess" })).toHaveCount(0);
        await sam.page.getByRole("button", { name: "Lock in" }).click();
        // P4: the reveal on both, with both scores.
        for (const p of [page, sam.page]) {
          await expect(p.getByRole("img", { name: "Alex's guess" })).toBeVisible();
          await expect(p.getByRole("img", { name: "Sam's guess" })).toBeVisible();
          await expect(p.getByTestId("score-host")).toHaveText(/\d+\.\d/);
        }
        expect(await fits(page)).toBe(true);
        if (await page.getByRole("button", { name: "Next round" }).isVisible()) {
          for (const p of [page, sam.page])
            await p.getByRole("button", { name: "Next round" }).click();
        } else break;
      }
      // P5, P6: who won, after the deciding round's 3 s.
      for (const p of [page, sam.page])
        await expect(p.getByRole("heading", { name: /wins!|^You win!$|^Draw$/ })).toBeVisible({
          timeout: 6000,
        });
      await expect(page.getByText("How was your date?")).toBeVisible();
      expect(await fits(page)).toBe(true);
      // Again: the settings screen with the same settings.
      for (const p of [page, sam.page]) await p.getByRole("button", { name: "Again" }).click();
      for (const p of [page, sam.page]) {
        await expect(p.getByRole("heading", { name: "Colour Match" })).toBeVisible();
        await expect(
          p
            .getByRole("group", { name: "See the colour for" })
            .getByRole("button", { name: "1s", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
      }
      await sam.context.close();
    },
  );
});

test.describe("#57 Colour Match, on the fast clock (#75 P3)", { tag: "@colour-match" }, () => {
  test.use({ fastClock: true });

  test(
    "#75 P1: smoke: two people start it, play a round to its reveal, and reach who won, on both screens",
    { tag: "@smoke" },
    async ({ page, browser }) => {
      test.setTimeout(90_000);
      const { sam } = await started(page, browser);
      await toWhoWon(page, sam.page);
      await expect(page.getByText("How was your date?")).toBeVisible();
      await sam.context.close();
    },
  );

  test(
    "P7: Sam reloads mid-round: the same round, Alex's lock-in kept, then it carries on",
    { tag: "@game" },
    async ({ page, browser }) => {
      // (#75 P6: as long as its whole-match neighbour: the setup alone took 22 s of a 30 s limit on a busy CI iPhone.)
      test.setTimeout(90_000);
      const { sam } = await started(page, browser);
      await expect(page.getByRole("button", { name: "Lock in" })).toBeVisible();
      await page.getByRole("button", { name: "Lock in" }).click();
      await sam.page.reload();
      await expect(sam.page.getByText("Alex locked in")).toBeVisible({ timeout: 15_000 });
      await sam.page.getByRole("button", { name: "Lock in" }).click();
      for (const p of [page, sam.page])
        await expect(p.getByRole("img", { name: "Sam's guess" })).toBeVisible();
      await sam.context.close();
    },
  );

  test(
    "#57: nobody answers a best of 7: no points, over after round 7, a draw; the biggest recap fits 1280 × 800",
    { tag: "@game" },
    async ({ page, browser }) => {
      // (Chrome only, #75 P1: the layout's the same everywhere. On the fast clock, its 7 × 12 s of waiting is 7 × 3 s.)
      test.setTimeout(90_000);
      const { sam } = await inColourMatch(page, browser);
      // (#84 P2: no wait between choices any more. Two clicks inside the room's 250 ms used to lose the second: the
      // settings different, Ready never enabled, seen on #57's CI and hidden by a 300 ms wait; now it's sent again.)
      for (const p of [page, sam.page])
        for (const [group, name] of [
          ["See the colour for", "1s"],
          ["Time to answer", "10s"],
          ["Match", "Best of 7"],
        ]) {
          const choice = p
            .getByRole("group", { name: group })
            .getByRole("button", { name, exact: true });
          await choice.click();
          await expect(choice).toHaveAttribute("aria-pressed", "true");
        }
      for (const p of [page, sam.page]) {
        await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
        await p.getByRole("button", { name: "Ready" }).click();
      }
      for (let round = 0; round < 7; round++) {
        // (This round's own pill, so an earlier round's reveal still on screen can't count.)
        await expect(
          page.getByRole("listitem", { name: `Round ${round + 1}: nobody` }),
        ).toBeVisible({
          timeout: 15_000,
        });
        await expect(page.getByText("Nobody gets the point")).toBeVisible();
        if (round < 6)
          for (const p of [page, sam.page])
            await p.getByRole("button", { name: "Next round" }).click();
      }
      await expect(page.getByRole("heading", { name: "Draw", exact: true })).toBeVisible({
        timeout: 6000,
      });
      await expect(page.getByTestId("totals")).toHaveText("Alex 0 – 0 Sam");
      expect(await fits(page)).toBe(true);
      await sam.context.close();
    },
  );
});
