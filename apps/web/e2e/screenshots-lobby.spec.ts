import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * Progress screenshots for #20 (the lobby). Chrome only (a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/20-lobby pnpm exec playwright test screenshots-lobby --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("the lobby", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
  await page.setViewportSize({ width: 1280, height: 800 });
  const shot = (p: typeof page, name: string) => p.screenshot({ path: `${dir}/${name}.png` });
  const code = await createBooth(page, "Alex");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await page.waitForTimeout(1200);
  await page.mouse.move(0, 0);
  await shot(page, "1-lobby-alone");

  await page.getByRole("button", { name: "Change your colour" }).click();
  await page.waitForTimeout(300);
  await shot(page, "5-colour-panel");
  await page
    .getByRole("dialog", { name: "Your colour" })
    .getByRole("button", { name: "Violet" })
    .click();
  await page.keyboard.press("Escape");

  const sam = await newPerson(browser);
  await sam.page.setViewportSize({ width: 1280, height: 800 });
  await joinBooth(sam.page, code, "Sam");
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Ready" }).click();
  // Alex's pointer over the Photobooth card, seen on Sam's screen.
  const card = page
    .getByRole("list", { name: "Activities" })
    .getByRole("button", { name: /Photobooth/ });
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await expect(sam.page.getByTestId("partner-cursor")).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
  await shot(page, "2-lobby-together");
  await shot(sam.page, "6-partner-cursor");

  await sam.page.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  await shot(page, "3-activity-top-bar");

  await sam.context.close();
  await expect(page.getByTestId("partner-tile")).toContainText("Sam left");
  await page.waitForTimeout(300);
  await shot(page, "4-partner-left");

  // A phone, alone in a new lobby, with the colour panel open.
  const phone = await newPerson(browser);
  await phone.page.setViewportSize({ width: 390, height: 844 });
  await createBooth(phone.page, "Alex");
  await phone.page.getByRole("button", { name: "Change your colour" }).click();
  await phone.page.waitForTimeout(300);
  await shot(phone.page, "7-phone-lobby-colour");
  await phone.context.close();
});
