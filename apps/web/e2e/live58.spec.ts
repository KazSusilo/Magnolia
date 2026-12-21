import type { Page } from "@playwright/test";
import { expect, joinBooth, test } from "./fixtures";

/**
 * #58 Colour Match goes live, in real browsers (tests written from docs/specs/55-colour-match.md P10–P15 before the
 * code): two people, real servers, no seeded state.
 */
test.use({ viewport: { width: 1280, height: 800 } });
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);

test("P11–P14: from the home page's card to Colour Match's page; the room starts on it for both; Leave goes home", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Colour Match/ }).click();
  await expect(page).toHaveURL(/\/colour-match$/);
  await expect(page.getByRole("heading", { level: 1, name: "Colour Match" })).toBeVisible();
  await expect(page.getByTestId("round-picture")).toBeVisible();
  expect(await fits(page)).toBe(true);
  // P13: created here, it starts on Colour Match: for you, and for your partner when they join.
  await page.getByRole("button", { name: /Create/ }).click();
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel(/your name/i).fill("Alex");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  const pick = (p: Page) => p.getByRole("radio", { name: /^Colour Match/ });
  await expect(pick(page)).toHaveAttribute("aria-checked", "true");
  const code = (await page.getByTestId("room-code").textContent())!.trim();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  await expect(pick(sam)).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("pick-panel")).toContainText("You both picked");
  // P15: Random shows (changed by #67 P2: on the tabs' row, not in the panel's corner); the lobby still fits.
  await expect(page.getByRole("button", { name: "Random" })).toBeVisible();
  expect(await fits(page)).toBe(true);
  // P14: Leave goes home.
  await sam.getByRole("button", { name: "Leave room" }).click();
  await sam
    .getByRole("dialog", { name: "Leave room" })
    .getByRole("button", { name: "Leave" })
    .click();
  await expect(sam).toHaveURL(/\/$/);
  await context.close();
});

test("P15: Random: the panel keeps the pick until the roll lands", async ({ page, browser }) => {
  await page.goto("/colour-match?action=create");
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel(/your name/i).fill("Alex");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/room\//);
  const code = (await page.getByTestId("room-code").textContent())!.trim();
  const context = await browser.newContext();
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  const title = page.getByTestId("pick-panel").getByRole("heading");
  await expect(title).toContainText("Colour Match");
  // (Changed by #67 P2: Random on the tabs' row.)
  await page.getByRole("button", { name: "Random" }).click();
  await page.waitForTimeout(800);
  // (Random always lands on another one: since #62, the Photobooth or Suit Yourself; since #66, Dialed In too; since
  // #69, Stacked, the tests' preview switch.)
  await expect(title).toContainText("Colour Match");
  await expect(title).toContainText(/Photobooth|Suit Yourself|Dialed In|Stacked/, {
    timeout: 4000,
  });
  await context.close();
});
