import type { Browser, Page } from "@playwright/test";
import { expectAccessible } from "./a11y";
import { expect, joinBooth, laptopSize, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #83 Doodle goes live, in real browsers (tests written from docs/specs/80-doodle.md P25–P28 and 83-doodle-live.md's
 * "Going live" before the code): real servers, no preview switch, no seeded state. The "goes live" pages, as #73's:
 * in every browser (#75's lanes: not one game's file).
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)
// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
const noSideways = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const TAGLINE = "Pick a colour, create the scene, one canvas supporting your wildest dream";
const ABOUT = "Draw, colour, and create together on one shared canvas";

/** From the home page's Doodle card to /doodle, then Create: you're in your room's lobby. */
async function cardToRoom(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByRole("link", { name: /Doodle/ }).click();
  await expect(page).toHaveURL(/\/doodle$/);
  await expect(page.getByRole("heading", { level: 1, name: "Doodle" })).toBeVisible();
  await expect(page.getByText(TAGLINE)).toBeVisible();
  await page.getByRole("button", { name: /Create/ }).click();
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel(/your name/i).fill("Alex");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  return (await page.getByTestId("room-code").textContent())!.trim();
}
async function partner(browser: Browser, code: string, viewport = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ viewport });
  await silence(context);
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  return { context, sam };
}
const doodlePick = (p: Page) => p.getByRole("radio", { name: /^Doodle/ });

test("P25: the home page: six cards, 3 and 3, Doodle sixth, live, linking to /doodle", async ({
  page,
}) => {
  await page.goto("/");
  const cards = page.getByRole("list").first().getByRole("listitem");
  await expect(cards).toHaveCount(6);
  const boxes = await Promise.all(
    [0, 1, 2, 3, 4, 5].map(async (i) => (await cards.nth(i).boundingBox())!),
  );
  const top = (i: number) => Math.round(boxes[i]!.y);
  expect([top(1), top(2)].every((y) => y === top(0))).toBe(true);
  expect([top(4), top(5)].every((y) => y === top(3))).toBe(true);
  expect(top(3)).toBeGreaterThan(top(0));
  await expect(cards.nth(5)).toContainText("Doodle");
  await expect(cards.nth(5)).toContainText("Draw on the same canvas to your heart's content");
  await expect(cards.nth(5)).not.toContainText("Coming soon");
  await expect(cards.nth(5).getByRole("link")).toHaveAttribute("href", "/doodle");
  await expect(page.getByText("Coming soon", { exact: true })).toHaveCount(0);
});

test("P25, P26: from the card to /doodle to Create: a room on Doodle for both, and into its page", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await page.goto("/doodle");
  await expect(page.getByTestId("doodle-picture")).toBeVisible();
  expect(await fits(page)).toBe(true);
  await expectAccessible(page);
  const code = await cardToRoom(page);
  await expect(doodlePick(page)).toHaveAttribute("aria-checked", "true");
  const panel = page.getByTestId("pick-panel");
  await expect(panel.getByRole("heading")).toContainText("Doodle");
  await expect(panel).toContainText(ABOUT);
  await expect(panel).toContainText("The two of you");
  await expect(panel).toContainText("As long as you like");
  expect(await fits(page)).toBe(true);
  const { context, sam } = await partner(browser, code);
  // (Your partner joins on it.)
  await expect(doodlePick(sam)).toHaveAttribute("aria-checked", "true");
  for (const p of [page, sam]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sam])
    await expect(p.getByLabel("The page you both draw on")).toBeVisible({ timeout: 15_000 });
  await context.close();
});

test(
  "P25, P26 on a phone: card, page and Create to a room on Doodle; nothing spills out sideways",
  // (#84 P10: a phone test: on the iPhone too.)
  { tag: "@phone" },
  async ({ page, browser }) => {
    test.setTimeout(90_000);
    const phone = { width: 390, height: 844 };
    await page.setViewportSize(phone);
    await page.goto("/doodle");
    expect(await noSideways(page)).toBe(true);
    const pic = page.getByTestId("doodle-picture");
    await pic.scrollIntoViewIfNeeded();
    await expect(pic).toBeVisible();
    const code = await cardToRoom(page);
    await expect(doodlePick(page)).toHaveAttribute("aria-checked", "true");
    expect(await noSideways(page)).toBe(true);
    const { context, sam } = await partner(browser, code, phone);
    await expect(doodlePick(sam)).toHaveAttribute("aria-checked", "true");
    await context.close();
  },
);

test("P27: its picture plays on its clock: in one fixed-size box (28 rem), ticking, then round again", async ({
  page,
}) => {
  test.setTimeout(60_000);
  // (The clock stopped before the page opens: the picture moves only as the test moves it, tick by tick.)
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1_000);
  await page.goto("/doodle");
  const pic = page.getByTestId("doodle-picture");
  const h = async () => Math.round((await pic.boundingBox())!.height);
  expect(await h()).toBe(448);
  await expect(pic).toHaveAttribute("data-tick", "0");
  // (The fake clock: 10 s on, it's 10,000 ms into the loop, a drawing on it; the box never changes size.)
  await page.clock.runFor(10_000);
  await expect(pic).toHaveAttribute("data-tick", "10000");
  // (Stopped, it stays put.)
  await page.waitForTimeout(500);
  await expect(pic).toHaveAttribute("data-tick", "10000");
  expect(await pic.locator("svg path[stroke]").count()).toBeGreaterThan(5);
  expect(await h()).toBe(448);
  // 20,960 ms a loop: back to the blank page.
  await page.clock.runFor(10_960);
  await expect(pic).toHaveAttribute("data-tick", "0");
  await expect(pic.locator("svg path[stroke]")).toHaveCount(0);
});

test("P28: the lobby: Doodle in All and Co-op with its line; Random in Co-op lands on it", async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  await page.goto("/photobooth?action=create");
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel(/your name/i).fill("Alex");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  const code = (await page.getByTestId("room-code").textContent())!.trim();
  const { context, sam } = await partner(browser, code);
  const tab = (name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
  // All: six, Doodle sixth and pickable; the page still fits.
  await expect(doodlePick(page)).toBeVisible();
  await expect(doodlePick(page)).not.toHaveAttribute("aria-disabled", "true");
  expect(await fits(page)).toBe(true);
  await tab("Versus").click();
  await expect(doodlePick(page)).toHaveCount(0);
  await tab("Co-op").click();
  await expect(page.getByTestId("pick-list").getByRole("radio")).toHaveCount(2);
  await expect(doodlePick(page)).toBeVisible();
  // (From the Photobooth, the only other one in Co-op is Doodle.)
  await page.getByRole("button", { name: "Random" }).click();
  for (const p of [page, sam]) {
    await expect(p.getByRole("status", { name: "Random" })).toHaveText(
      "Random picked Doodle for you both",
      { timeout: 6000 },
    );
    await expect(doodlePick(p)).toHaveAttribute("aria-checked", "true");
  }
  const panel = page.getByTestId("pick-panel");
  await expect(panel).toContainText(ABOUT);
  await expect(panel).toContainText("As long as you like");
  await context.close();
});
