import type { Page } from "@playwright/test";
import { expectAccessible } from "./a11y";
import { expect, joinBooth, laptopSize, stopClock, test, tickUntil, windowSize } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #73 Stacked goes live, in real browsers (tests written from docs/specs/68-stacked.md P15–P17 before the code): two
 * people, real servers, no preview switch, no seeded state.
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)
// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
const ABOUT =
  "See a stack of cubes for a moment, then count them from memory, ignore the distractions, quickest and closest wins";

// (#84 step 4: the home page's grid is home.spec's, at 1280 px in every browser.)
test("P15–P17: from the home page's card to its page; a room made there starts on Stacked for both, and plays", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByRole("link", { name: /Stacked/ }).click();
  await expect(page).toHaveURL(/\/stacked$/);
  await expect(page.getByRole("heading", { level: 1, name: "Stacked" })).toBeVisible();
  await expect(
    page.getByText("Stack it up, count it down, sharpest eye takes the crown"),
  ).toBeVisible();
  await expect(page.getByTestId("stacked-picture")).toBeVisible();
  expect(await fits(page)).toBe(true);
  await expectAccessible(page);

  await page.getByRole("button", { name: /Create/ }).click();
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel(/your name/i).fill("Alex");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  const pick = (p: Page) => p.getByRole("radio", { name: /^Stacked/ });
  await expect(pick(page)).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("pick-panel")).toContainText(ABOUT);
  await expect(page.getByTestId("pick-panel")).toContainText("About 4 minutes");
  expect(await fits(page)).toBe(true);
  const code = (await page.getByTestId("room-code").textContent())!.trim();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await silence(context);
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  await expect(pick(sam)).toHaveAttribute("aria-checked", "true");
  for (const p of [page, sam]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sam]) {
    await expect(p.getByRole("heading", { name: "Stacked" })).toBeVisible();
    await expect(p.getByRole("group", { name: "Difficulty" })).toBeVisible();
  }
  await context.close();
});

test("P16: its picture loops (the 3-2-1, the pile, counting, the reveal, then again)", async ({
  page,
}) => {
  // (#84 P9: the loop on the fake clock, moved on by the test.)
  await stopClock(page);
  await page.goto("/stacked");
  const pic = page.getByTestId("stacked-picture");
  // (The mockup's box: 28 rem tall, whatever it shows.)
  const h = async () => Math.round((await pic.boundingBox())!.height);
  expect(await h()).toBe(448);
  for (const phase of ["ready", "show", "count", "reveal"]) {
    await tickUntil(page, pic, "data-phase", phase, 16_000);
    expect(await h()).toBe(448);
  }
  await expect(pic.getByTestId("picture-count")).toHaveText(/^\d+$/);
  await tickUntil(page, pic, "data-loop", "1", 16_000);
});

test(
  "P16: on a phone nothing spills out sideways, and its picture plays",
  // (#84 P10: a phone test: on the iPhone too, at its size. #84 P9: the loop on the fake clock.)
  { tag: "@phone" },
  async ({ page }) => {
    await windowSize(page, { width: 390, height: 844 });
    await stopClock(page);
    await page.goto("/stacked");
    // (The page itself scrolls on a phone, as the others do; nothing spills out sideways.)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const pic = page.getByTestId("stacked-picture");
    await pic.scrollIntoViewIfNeeded();
    await tickUntil(page, pic, "data-phase", "count", 16_000);
    await tickUntil(page, pic, "data-phase", "reveal", 16_000);
  },
);

test(
  "P17: in the lobby's Versus tab and All; Random in Versus can land on it (rolled until it does)",
  // #84 P9: Chrome only (where Random lands is the room's decision, tested in its own tests; the roll itself shows in
  // every browser: live58's P15).
  { tag: "@chrome" },
  async ({ page, browser }) => {
    test.setTimeout(150_000);
    await page.goto("/photobooth?action=create");
    const dialog = page.getByRole("dialog", { name: "Create a room" });
    await dialog.getByLabel(/your name/i).fill("Alex");
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
    const code = (await page.getByTestId("room-code").textContent())!.trim();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await silence(context);
    const sam = await context.newPage();
    await joinBooth(sam, code, "Sam");
    const tab = (name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
    // All: six, Stacked fifth; the page still fits with six (#67's fit, P17).
    await expect(page.getByRole("radio", { name: /^Stacked/ })).toBeVisible();
    expect(await fits(page)).toBe(true);
    await tab("Versus").click();
    await expect(page.getByRole("radio", { name: /^Stacked/ })).toBeVisible();
    await expect(page.getByRole("radio", { name: /^Photobooth/ })).toHaveCount(0);
    await tab("Co-op").click();
    await expect(page.getByRole("radio", { name: /^Stacked/ })).toHaveCount(0);
    await tab("Versus").click();
    const panel = page.getByTestId("pick-panel");
    const title = panel.getByRole("heading");
    const random = page.getByRole("button", { name: "Random" });
    // (Each roll in Versus lands on one of the other three: a miss 2 times in 3, so 40 misses in a row about once in
    // 11 million runs.)
    for (let i = 0; i < 40; i++) {
      const before = (await title.textContent())!;
      if (before.includes("Stacked")) break;
      await random.click();
      await expect(title).not.toHaveText(before, { timeout: 6000 });
      // (The room takes one roll from each of you every 3 s: the roll itself plays for 2.5 s.)
      await page.waitForTimeout(700);
    }
    await expect(title).toContainText("Stacked");
    for (const p of [page, sam])
      await expect(p.getByRole("radio", { name: /^Stacked/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    await expect(panel).toContainText(ABOUT);
    await expect(panel).toContainText("About 4 minutes");
    expect(await fits(page)).toBe(true);
    await context.close();
  },
);
