import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * Progress screenshots of the Layout step (Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/14-booth-layout pnpm exec playwright test screenshots-layout --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("layout step screens", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
  const shot = (p: typeof page, name: string) =>
    p.screenshot({ path: `${dir}/desktop-${name}.png`, fullPage: true });
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  await shot(page, "layout-default");

  await sam.page.getByRole("radio", { name: /Grid/ }).click();
  await expect(page.getByRole("status", { name: "Booth changes" })).toHaveText(
    "Sam chose the Grid",
  );
  await shot(page, "layout-partner-chose-grid");

  await page.waitForTimeout(600);
  await sam.page.getByRole("button", { name: "Swap sides" }).click();
  await expect(page.getByRole("status", { name: "Booth changes" })).toHaveText("Sam swapped sides");
  await page.waitForTimeout(800);
  await shot(page, "layout-swapped");
  await sam.context.close();
});
