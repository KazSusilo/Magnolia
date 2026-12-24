import type { Page } from "@playwright/test";
import { expectAccessible } from "./a11y";
import { expect, joinBooth, laptopSize, stopClock, test, tickUntil, windowSize } from "./fixtures";

/**
 * #62 Suit Yourself goes live, in real browsers (tests written from docs/specs/59-suit-yourself.md P17–P19 before the
 * code): two people, real servers, no preview switch, no seeded state.
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);

test("P17–P19: from the home page's card to its page; a room made there starts on Suit Yourself for both, and plays", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await expect(page.getByText("Word Chain")).toHaveCount(0);
  await page.getByRole("link", { name: /Suit Yourself/ }).click();
  await expect(page).toHaveURL(/\/suit-yourself$/);
  await expect(page.getByRole("heading", { level: 1, name: "Suit Yourself" })).toBeVisible();
  await expect(page.getByTestId("streak-picture")).toBeVisible();
  expect(await fits(page)).toBe(true);
  await expectAccessible(page);

  await page.getByRole("button", { name: /Create/ }).click();
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel(/your name/i).fill("Alex");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  const pick = (p: Page) => p.getByRole("radio", { name: /^Suit Yourself/ });
  await expect(pick(page)).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("pick-panel")).toContainText(
    "Call the next card four times in a row, its colour, higher or lower than the first, in between or outside the first two, then its suit",
  );
  // (Its longer line, the owner's: the lobby still fits, with it picked, and the line isn't cut off on a laptop.)
  expect(await fits(page)).toBe(true);
  const line = page.getByTestId("pick-panel").getByText(/^Call the next card/);
  expect(await line.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  const code = (await page.getByTestId("room-code").textContent())!.trim();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  await expect(pick(sam)).toHaveAttribute("aria-checked", "true");
  for (const p of [page, sam]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sam]) await expect(p.getByText("A fresh deck")).toBeVisible();
  await expect(async () => {
    const mine = await page.getByTestId("sy-bar").getByText("Your turn").count();
    const theirs = await sam.getByTestId("sy-bar").getByText("Your turn").count();
    expect(mine + theirs).toBe(1);
  }).toPass({ timeout: 15_000 });
  await context.close();
});

test(
  "P18: the page fits a phone, and its picture loops",
  // (#84 P10: a phone test: on the iPhone too, at its size. #84 P9: the loop on the fake clock.)
  { tag: "@phone" },
  async ({ page }) => {
    await windowSize(page, { width: 390, height: 844 });
    await stopClock(page);
    await page.goto("/suit-yourself");
    const turn = page.getByTestId("streak-turn");
    await expect(turn).toHaveAttribute("data-who", "you");
    await tickUntil(page, turn, "data-who", "partner", 15_000);
  },
);
