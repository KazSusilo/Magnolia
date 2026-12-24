import type { Page } from "@playwright/test";
import { expectAccessible } from "./a11y";
import { expect, joinBooth, laptopSize, stopClock, test, tickUntil, windowSize } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #66 Dialed In goes live, in real browsers (tests written from docs/specs/63-dialed-in.md P17–P19 before the code):
 * two people, real servers, no preview switch, no seeded state.
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)
// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);

test("P17: the home page: at most 4 a row, split evenly (changed by #73: six cards, 3 and 3; Dialed In fourth)", async ({
  page,
}) => {
  await page.goto("/");
  const cards = page.getByRole("list").first().getByRole("listitem");
  await expect(cards).toHaveCount(6);
  const boxes = await Promise.all(
    [0, 1, 2, 3, 4, 5].map(async (i) => (await cards.nth(i).boundingBox())!),
  );
  const top = (i: number) => Math.round(boxes[i]!.y);
  expect([top(0), top(1), top(2)].every((y) => y === top(0))).toBe(true);
  expect([top(4), top(5)].every((y) => y === top(3))).toBe(true);
  expect(top(3)).toBeGreaterThan(top(0));
  await expect(cards.nth(3)).toContainText("Dialed In");
  // (#83: Doodle sixth, live.)
  await expect(cards.nth(5)).toContainText("Doodle");
  await expect(cards.nth(5)).not.toContainText("Coming soon");
});

test("P17–P19: from the home page's card to its page; a room made there starts on Dialed In for both, and plays", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByRole("link", { name: /Dialed In/ }).click();
  await expect(page).toHaveURL(/\/dialed-in$/);
  await expect(page.getByRole("heading", { level: 1, name: "Dialed In" })).toBeVisible();
  await expect(
    page.getByText("Catch the tone, dial it in, closest ear takes the win"),
  ).toBeVisible();
  await expect(page.getByTestId("dialed-picture")).toBeVisible();
  expect(await fits(page)).toBe(true);
  await expectAccessible(page);

  await page.getByRole("button", { name: /Create/ }).click();
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel(/your name/i).fill("Alex");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  const pick = (p: Page) => p.getByRole("radio", { name: /^Dialed In/ });
  await expect(pick(page)).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("pick-panel")).toContainText(
    "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point",
  );
  await expect(page.getByTestId("pick-panel")).toContainText("About 3 minutes");
  expect(await fits(page)).toBe(true);
  const code = (await page.getByTestId("room-code").textContent())!.trim();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await silence(context);
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  await expect(pick(sam)).toHaveAttribute("aria-checked", "true");
  for (const p of [page, sam]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sam]) {
    await expect(p.getByRole("heading", { name: "Dialed In" })).toBeVisible();
    await expect(p.getByRole("group", { name: "Hear the note for" })).toBeVisible();
  }
  await context.close();
});

test(
  "P18: on a phone nothing spills out sideways, and its picture loops (the note, your dial, the reveal)",
  // (#84 P10: a phone test: on the iPhone too, at its size. #84 P9: the loop on the fake clock.)
  { tag: "@phone" },
  async ({ page }) => {
    await windowSize(page, { width: 390, height: 844 });
    await stopClock(page);
    await page.goto("/dialed-in");
    // (The page itself scrolls on a phone, as the others do; nothing spills out sideways.)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const pic = page.getByTestId("dialed-picture");
    await pic.scrollIntoViewIfNeeded();
    await tickUntil(page, pic, "data-phase", "match", 10_000);
    await tickUntil(page, pic, "data-phase", "reveal", 10_000);
    await expect(pic.getByTestId("picture-line").locator(".bg-primary")).toHaveText(/^\d+ Hz$/);
    await tickUntil(page, pic, "data-round", "2", 15_000);
  },
);

test(
  "P19: in the lobby, Random can land on it (rolled until it does)",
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
    const panel = page.getByTestId("pick-panel");
    const title = panel.getByRole("heading");
    // (#83: rolled in Versus, where it is: with Doodle live, All has five others to land on. Each roll in Versus lands
    // on one of the other three: a miss 2 times in 3, so 40 misses in a row about once in 11 million runs.)
    await page.getByRole("tab", { name: /^Versus/ }).click();
    for (let i = 0; i < 40; i++) {
      const before = (await title.textContent())!;
      if (before.includes("Dialed In")) break;
      // (Changed by #67 P2: Random on the tabs' row.)
      await page.getByRole("button", { name: "Random" }).click();
      await expect(title).not.toHaveText(before, { timeout: 6000 });
      // (The room takes one roll from each of you every 3 s: the roll itself plays for 2.5 s.)
      await page.waitForTimeout(700);
    }
    await expect(title).toContainText("Dialed In");
    for (const p of [page, sam])
      await expect(p.getByRole("radio", { name: /^Dialed In/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    await expect(panel).toContainText("About 3 minutes");
    await context.close();
  },
);
