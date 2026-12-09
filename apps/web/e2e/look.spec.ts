import type { Browser, Page } from "@playwright/test";
import { expect, joinBooth, test } from "./fixtures";

/**
 * #30 P21, locking in the look: screenshot comparisons of each screen, light and dark, on a laptop (1280 × 800)
 * and a phone (390 × 844). Its own lane (`--project=look`, Chrome only).
 *
 * The reference pictures are made on Linux (CI's machine), never on a Mac: fonts render differently. They're made
 * by the "Update screenshots" workflow and committed; locally on a Mac this lane skips itself. What changes from
 * run to run is masked (the room code, video) or fixed (the clock, the time zones).
 */
test.skip(process.platform !== "linux", "the reference pictures are Linux renders (CI's machine)");

const AT = new Date("2026-12-08T12:40:00Z");
const SIZES = [
  { name: "laptop", width: 1280, height: 800 },
  { name: "phone", width: 390, height: 844 },
] as const;
const THEMES = ["light", "dark"] as const;

async function open(
  browser: Browser,
  size: (typeof SIZES)[number],
  theme: "light" | "dark",
  timezoneId = "America/Toronto",
) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    colorScheme: theme,
    timezoneId,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.clock.install({ time: AT });
  return { context, page };
}
const masks = (p: Page) => [p.getByTestId("room-code"), p.locator("video")];
const look = (p: Page, name: string) =>
  expect(p).toHaveScreenshot(`${name}.png`, {
    fullPage: true,
    mask: masks(p),
    animations: "disabled",
  });

for (const size of SIZES) {
  for (const theme of THEMES) {
    test.describe(`@look ${size.name}, ${theme}`, () => {
      test("home and the Photobooth page", async ({ browser }) => {
        const { context, page } = await open(browser, size, theme);
        await page.goto("/");
        await look(page, `home-${size.name}-${theme}`);
        await page.goto("/photobooth");
        await look(page, `photobooth-${size.name}-${theme}`);
        await page.goto("/photobooth?action=create");
        await expect(page.getByRole("dialog", { name: "Create a room" })).toBeVisible();
        await look(page, `create-${size.name}-${theme}`);
        await context.close();
      });

      test("the lobby: alone, together, picks that differ, your tag menu; Layout", async ({
        browser,
      }) => {
        const alex = await open(browser, size, theme, "America/Toronto");
        await alex.page.goto("/photobooth?action=create");
        const dialog = alex.page.getByRole("dialog", { name: "Create a room" });
        await dialog.getByLabel(/your name/i).fill("Alex");
        await dialog.getByRole("button", { name: "Create room" }).click();
        await expect(alex.page).toHaveURL(/\/room\//);
        const code = (await alex.page.getByTestId("room-code").textContent())!.trim();
        await look(alex.page, `lobby-alone-${size.name}-${theme}`);

        const sam = await open(browser, size, theme, "Asia/Seoul");
        await joinBooth(sam.page, code, "Sam");
        await expect(alex.page.getByTestId("room-status")).toHaveText("Sam is here!");
        await look(alex.page, `lobby-together-${size.name}-${theme}`);

        await sam.page.getByRole("radio", { name: /^Questions/ }).click();
        await expect(alex.page.getByRole("button", { name: /Go to Sam's pick/ })).toBeVisible();
        await look(alex.page, `lobby-differ-${size.name}-${theme}`);
        await sam.page.getByRole("radio", { name: /^Photobooth/ }).click();

        await alex.page.getByRole("button", { name: /edit your name and colour/ }).click();
        await expect(alex.page.getByRole("textbox", { name: "Your name" })).toBeVisible();
        await look(alex.page, `tag-menu-${size.name}-${theme}`);
        await alex.page.keyboard.press("Escape");

        for (const p of [alex.page, sam.page])
          await p.getByRole("button", { name: "Ready" }).click();
        await expect(alex.page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
        await look(alex.page, `layout-${size.name}-${theme}`);
        await sam.context.close();
        await alex.context.close();
      });
    });
  }
}
