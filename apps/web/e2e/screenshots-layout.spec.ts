import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/**
 * Progress screenshots of the booth screen and the Layout step (Chrome only: it has a test camera). Not a test:
 * skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/14-booth-layout pnpm exec playwright test screenshots-layout --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("booth screen and layout step", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
  await page.setViewportSize({ width: 1280, height: 800 });
  const shot = (p: typeof page, name: string) =>
    p.screenshot({ path: `${dir}/desktop-${name}.png`, fullPage: true });
  const code = await createBooth(page, "Alex");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await page.waitForTimeout(1200);
  await shot(page, "alone-inviting");

  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  await shot(page, "layout-default");

  // (#30 P33: Sam's pick shows as Sam's, with Go to Sam's choice; then Alex goes to it.)
  await sam.page.getByRole("radio", { name: /^Grid/ }).click();
  await expect(page.getByRole("radio", { name: "Grid, Sam's pick" })).toBeVisible();
  await page.mouse.move(0, 0);
  await shot(page, "layout-partner-chose-grid");
  await page.getByRole("button", { name: /Go to Sam's choice: Grid/ }).click();
  await expect(page.getByRole("radio", { name: "Grid" })).toHaveAttribute("aria-checked", "true");
  await page.mouse.move(0, 0);
  await shot(page, "layout-both-chose-grid");

  await page.getByRole("button", { name: "Select" }).click();
  await expect(page.getByText("Waiting for Sam…")).toBeVisible();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500); // (let the button finish its animation)
  await shot(page, "layout-waiting-for-partner");

  await sam.page.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  await shot(page, "shoot-next");

  await sam.page.getByRole("button", { name: "Swap sides" }).click();
  await expect
    .poll(() =>
      page.locator('section[aria-label="Booth"] [data-role]').first().getAttribute("data-role"),
    )
    .toBe("guest");
  await page.waitForTimeout(800);
  await shot(page, "shoot-swapped");
  await sam.context.close();
});
