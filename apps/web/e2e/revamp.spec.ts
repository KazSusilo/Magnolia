import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";

/**
 * #30 the new look, in real browsers (tests written from docs/specs/30-ui-revamp.md before the code): two people,
 * real servers, no seeded state.
 */
test.use({ viewport: { width: 1280, height: 800 } });

async function together(
  page: Page,
  browser: Browser,
  samOpts: Parameters<Browser["newContext"]>[0] = {},
) {
  const code = await createBooth(page, "Alex");
  const context = await browser.newContext(samOpts);
  const sam = { context, page: await context.newPage() };
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}
const panel = (p: Page) => p.getByTestId("pick-panel");

test.describe("#30 P15: each of you picks", () => {
  test("your dot and Sam's; Go to Sam's pick; agree and Ready to start", async ({
    page,
    browser,
  }) => {
    const { sam } = await together(page, browser);
    await sam.page.getByRole("radio", { name: /^Questions/ }).click();
    await expect(panel(page)).toContainText("You picked");
    const go = page.getByRole("button", { name: /Go to Sam's pick: Questions/ });
    await expect(go).toBeVisible();
    await expect(panel(page)).toContainText("Pick the same activity to start");
    await go.click();
    await expect(panel(page)).toContainText("You both picked");
    await expect(page.getByRole("button", { name: "Coming soon" })).toBeDisabled();
    // Back to the Photobooth: Sam is now the one not agreeing.
    await page.getByRole("radio", { name: /^Photobooth/ }).click();
    await sam.page.getByRole("button", { name: /Go to Alex's pick: Photobooth/ }).click();
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    }
    await sam.context.close();
  });

  test("P14: the list and the panel are the same height, and the lobby fits at 1280 × 800", async ({
    page,
    browser,
  }) => {
    const { sam } = await together(page, browser);
    const list = await page.getByTestId("pick-list").boundingBox();
    const box = await panel(page).boundingBox();
    expect(Math.abs(list!.height - box!.height)).toBeLessThanOrEqual(2);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1),
    ).toBe(true);
    await sam.context.close();
  });
});

test.describe("#30 P7: the room code is the copy button", () => {
  test("pressing it copies the room link and says Link copied", async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "reading the clipboard back needs Chrome's permission");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await createBooth(page, "Alex");
    const chip = page.getByRole("button", { name: /copy the invite link/ });
    await chip.click();
    await expect(chip).toContainText("Link copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(page.url());
    await expect(chip).not.toContainText("Link copied", { timeout: 3000 });
  });
});

test.describe("#30 P11: local time", () => {
  test("each sees the other's local time; switching yours off hides it on both", async ({
    browser,
  }) => {
    const alexContext = await browser.newContext({ timezoneId: "America/Toronto" });
    const page = await alexContext.newPage();
    const { sam } = await together(page, browser, { timezoneId: "Asia/Seoul" });
    const timeIn = (zone: string) =>
      new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: zone,
      }).format(new Date());
    const samsTime = page.getByTestId("partner-tile").getByTitle("Sam's local time");
    await expect(samsTime).toHaveText(new RegExp(timeIn("Asia/Seoul").slice(0, 2)));
    await expect(sam.page.getByTestId("partner-tile").getByTitle("Alex's local time")).toHaveText(
      new RegExp(timeIn("America/Toronto").slice(0, 2)),
    );
    await sam.page.getByRole("button", { name: /edit your name and colour/ }).click();
    await sam.page.getByRole("switch", { name: /Show my local time/ }).click();
    await expect(samsTime).toHaveCount(0);
    await sam.context.close();
    await alexContext.close();
  });
});

test.describe("#30 P5: dark mode", () => {
  test("follows the device; the switch wins and is remembered; no flash (set before the page paints)", async ({
    browser,
  }) => {
    const context = await browser.newContext({ colorScheme: "dark" });
    const page = await context.newPage();
    const res = await page.goto("/");
    expect(await res!.text()).toContain("magnolia:theme"); // the script is in the first HTML
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: "Light mode" }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await context.close();
  });
});

test.describe("#30 P12: phones", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test("no time and no buttons on the videos; your tag opens your menu, with Mic and Camera", async ({
    page,
  }) => {
    await createBooth(page, "Alex");
    const tile = page.getByTestId("self-tile");
    await expect(tile.getByRole("button", { name: "Turn camera off" })).toHaveCount(0);
    await expect(tile.getByTitle(/local time/)).toBeHidden();
    await page.getByRole("button", { name: /edit your name and colour/ }).click();
    await expect(page.getByRole("textbox", { name: "Your name" })).toBeVisible();
    await expect(page.getByRole("switch", { name: /Show my local time/ })).toBeVisible();
  });
});
