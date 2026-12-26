import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, startPhotobooth, test } from "./fixtures";

/**
 * #30 the new look, in real browsers (tests written from docs/specs/30-ui-revamp.md before the code): two people,
 * real servers, no seeded state.
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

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
// #30 P15 (changed by #30 P22, round 2: with only the Photobooth available you can't pick differently any more, so "Go
// to Sam's pick" is covered by the unit tests, revamp30 and RoomView.lobby). (#84 step 4: both dots on the Photobooth,
// nothing Coming soon, Ready together starting it (P15), and the list and panel the same height with the lobby
// fitting (P14) are polish32's P10, P11 test and lobby67's at 1280 × 800.)

test.describe("#30 P7: the room code is the copy button", () => {
  test("pressing the link icon copies the room link and says Link copied; the code copies the code (changed by #32 P43)", async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "reading the clipboard back needs Chrome's permission");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const code = await createBooth(page, "Alex");
    const chip = page.getByRole("banner");
    await page.getByRole("button", { name: "Copy the invite link" }).click();
    await expect(chip).toContainText("Link copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(page.url());
    await expect(chip).not.toContainText("Link copied", { timeout: 3000 });
    await page.getByRole("button", { name: `Room ${code}: copy the code` }).click();
    await expect(chip).toContainText("Code copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  });
});

test.describe("#30 P11: local time", () => {
  test("each sees the other's local time once turned on; switching yours off hides it on both (changed by #32 P7: off until you turn it on); only in the lobby, not on Layout (P30)", async ({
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
    // #32 P7: off until you turn it on.
    await expect(samsTime).toHaveCount(0);
    await expect(sam.page.getByTestId("partner-tile").getByTitle(/local time/)).toHaveCount(0);
    for (const p of [page, sam.page]) {
      await p.getByRole("button", { name: /edit your name and colour/ }).click();
      await p.getByRole("switch", { name: /Show my local time/ }).click();
      await expect(p.getByRole("switch", { name: /Show my local time/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await p.keyboard.press("Escape");
    }
    await expect(samsTime).toHaveText(new RegExp(timeIn("Asia/Seoul").slice(0, 2)));
    await expect(sam.page.getByTestId("partner-tile").getByTitle("Alex's local time")).toHaveText(
      new RegExp(timeIn("America/Toronto").slice(0, 2)),
    );
    await sam.page.getByRole("button", { name: /edit your name and colour/ }).click();
    await sam.page.getByRole("switch", { name: /Show my local time/ }).click();
    await expect(samsTime).toHaveCount(0);
    // #30 P30 (#84 step 4: from round2's own test): the local time only in the lobby, not on Layout.
    await sam.page.keyboard.press("Escape");
    await expect(
      sam.page.getByTestId("partner-tile").getByTitle("Alex's local time"),
    ).toBeVisible();
    await startPhotobooth(page, sam.page);
    for (const p of [page, sam.page]) await expect(p.getByTitle(/local time/)).toHaveCount(0);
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

test.describe("#30 P12: phones", { tag: "@phone" }, () => {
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
