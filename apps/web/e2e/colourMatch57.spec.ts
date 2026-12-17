import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";

/**
 * #57 Colour Match in real browsers (tests written from docs/specs/55-colour-match.md before the code): two people,
 * real servers, no seeded state. (Live since #58.)
 */
test.use({ viewport: { width: 1280, height: 800 } });

async function together(page: Page, browser: Browser) {
  const code = await createBooth(page, "Alex");
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const sam = { context, page: await context.newPage() };
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}

/** Both pick Colour Match in the lobby and press Ready: its settings screen. */
async function inColourMatch(page: Page, browser: Browser) {
  const t = await together(page, browser);
  for (const p of [page, t.sam.page]) await p.getByRole("radio", { name: /^Colour Match/ }).click();
  for (const p of [page, t.sam.page]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  for (const p of [page, t.sam.page])
    await expect(p.getByRole("heading", { name: "Colour Match" })).toBeVisible();
  return t;
}

/**
 * Both pick 1 s to see the colour and best of 3 (quicker tests; #59 P11 made best of 5 the default), then Ready: the
 * first colour shows.
 */
async function started(page: Page, browser: Browser) {
  const t = await inColourMatch(page, browser);
  // (One choice at a time: the room ignores a second change from the same person within 250 ms.)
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
    await p.waitForTimeout(300);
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

test.describe("#57 Colour Match", () => {
  test("P1: different settings: Ready can't be pressed until you agree; tapping “Sam wants” agrees", async ({
    page,
    browser,
  }) => {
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
  });

  test("P2–P6: a whole match: the same colour for both, guesses hidden until both are in, the reveal, who won", async ({
    page,
    browser,
  }) => {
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
  });

  test("P7: Sam reloads mid-round: the same round, Alex's lock-in kept, then it carries on", async ({
    page,
    browser,
  }) => {
    const { sam } = await started(page, browser);
    await expect(page.getByRole("button", { name: "Lock in" })).toBeVisible();
    await page.getByRole("button", { name: "Lock in" }).click();
    await sam.page.reload();
    await expect(sam.page.getByText("Alex locked in")).toBeVisible({ timeout: 15_000 });
    await sam.page.getByRole("button", { name: "Lock in" }).click();
    for (const p of [page, sam.page])
      await expect(p.getByRole("img", { name: "Sam's guess" })).toBeVisible();
    await sam.context.close();
  });

  test("#57: nobody answers a best of 7: no points, over after round 7, a draw; the biggest recap fits 1280 × 800", async ({
    page,
    browser,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "the layout's the same everywhere; 90 s of waiting once is enough",
    );
    test.setTimeout(180_000);
    const { sam } = await inColourMatch(page, browser);
    for (const p of [page, sam.page]) {
      await p
        .getByRole("group", { name: "See the colour for" })
        .getByRole("button", { name: "1s", exact: true })
        .click();
      await p.waitForTimeout(300);
      await p
        .getByRole("group", { name: "Time to answer" })
        .getByRole("button", { name: "10s", exact: true })
        .click();
      await p.waitForTimeout(300);
      await p
        .getByRole("group", { name: "Match" })
        .getByRole("button", { name: "Best of 7", exact: true })
        .click();
    }
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
      await p.getByRole("button", { name: "Ready" }).click();
    }
    for (let round = 0; round < 7; round++) {
      // (This round's own pill, so an earlier round's reveal still on screen can't count.)
      await expect(page.getByRole("listitem", { name: `Round ${round + 1}: nobody` })).toBeVisible({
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
  });
});
