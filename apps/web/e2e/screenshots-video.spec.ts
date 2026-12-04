import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * Progress screenshots of the video call (Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/13-video-call pnpm exec playwright test screenshots-video --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("video call screens", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
  const shot = (p: typeof page, name: string) =>
    p.screenshot({ path: `${dir}/desktop-${name}.png`, fullPage: true });
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  await shot(page, "call-before-camera");

  await page.getByRole("button", { name: "Join call" }).click();
  await expect(sam.page.getByTestId("partner-tile")).toContainText("Join the call to see and hear");
  await shot(sam.page, "call-partner-waiting-for-you");

  await sam.page.getByRole("button", { name: "Join call" }).click();
  await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  await shot(page, "call-both-on");

  await page.getByRole("button", { name: "Unmute" }).click();
  await sam.page.getByRole("button", { name: "Unmute" }).click();
  await expect(page.getByTestId("partner-tile")).toHaveAttribute("data-speaking", "true", {
    timeout: 20_000,
  });
  await shot(page, "call-partner-speaking");
  await page.getByRole("button", { name: "Mute" }).click();
  await sam.page.getByRole("button", { name: "Mute" }).click();

  await sam.page.getByTestId("camera-toggle").click();
  await expect(page.getByTestId("partner-tile")).toContainText("camera is off");
  await shot(page, "call-partner-camera-off");
  await sam.context.close();
});

test("sound-only screens", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
  const shot = (p: typeof page, name: string) =>
    p.screenshot({ path: `${dir}/desktop-${name}.png`, fullPage: true });
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  await page.getByRole("button", { name: "Join with sound only" }).click();
  await sam.page.getByRole("button", { name: "Join call" }).click();
  await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  await shot(page, "call-sound-only");
  await sam.context.close();
});
