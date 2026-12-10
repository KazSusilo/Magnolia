import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/**
 * Progress screenshots for #15 (your name on your tag; bigger cards on big screens). Chrome only (a test camera).
 * Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/15-booth-polish pnpm exec playwright test screenshots-polish --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("name tag and bigger cards", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
  await page.setViewportSize({ width: 1280, height: 800 });
  const shot = (name: string) => page.screenshot({ path: `${dir}/desktop-${name}.png` });
  const code = await createBooth(page, "Alex");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await page.waitForTimeout(1200);
  await shot("alone");

  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  const tag = page.getByRole("button", { name: /edit your name and colour/ });
  await tag.hover();
  await page.waitForTimeout(300);
  await shot("name-tag-hover");
  await tag.click();
  await page.keyboard.type("Lex");
  await shot("name-tag-editing");
  await page.keyboard.press("Escape"); // (#30 P10: it saved as you typed; Esc closes the menu)
  // (Names change in the lobby since #20: then on to Layout.)
  await startPhotobooth(page, sam.page);
  // Focus off the tag: at rest. (#30 P24: the heading is for screen readers only, so it's focused, not clicked.)
  await page.getByRole("heading", { name: "Choose layout" }).focus();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  await shot("together-1280");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(800);
  await shot("together-1440-bigger-cards");
  await sam.context.close();
});
