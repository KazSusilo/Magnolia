import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/**
 * Progress screenshots of the Shoot step (#17; Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/17-shoot pnpm exec playwright test screenshots-shoot --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("get ready and the shoot", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const shot = (name: string) =>
    page.screenshot({ path: `${dir}/desktop-${name}.png`, fullPage: true });
  const code = await createBooth(page, "Alex");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });

  const toGetReady = async () => {
    await page.getByRole("button", { name: "Select" }).click();
    await sam.page.getByRole("button", { name: "Select" }).click();
    await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(1200);
  };

  // The four layouts.
  await page.mouse.move(0, 0);
  await page.waitForTimeout(800);
  await shot("layout");

  // A 4-cut strip: always Halves.
  await toGetReady();
  await shot("get-ready-4-cut");

  // The Grid: a sideways card.
  await page.getByRole("button", { name: "Back", exact: true }).click();
  // (#30 P33: each picks; the card is the Grid once both have.)
  for (const p of [page, sam.page]) await p.getByRole("radio", { name: /^Grid/ }).click();
  await toGetReady();
  await shot("get-ready-grid");
  // The shoot (a Polaroid: 3 photos), mid-countdown, then a photo in.
  await page.getByRole("button", { name: "Back", exact: true }).click();
  for (const p of [page, sam.page]) await p.getByRole("radio", { name: /^Polaroid/ }).click();
  await toGetReady();
  await shot("get-ready-polaroid");
  // Automatic (1 by 1 off), with the 3 s timer: a photo every 3 s.
  await page.getByRole("button", { name: "1 by 1" }).click();
  await expect(page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.getByRole("button", { name: "Ready" }).click();
  await sam.page.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByTestId("countdown")).toHaveText("2", { timeout: 15_000 });
  await shot("shoot-countdown");
  await expect(page.getByRole("img", { name: "Photo 1, your half", exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForTimeout(1500);
  await shot("shoot-first-photo");
  await page.getByRole("button", { name: "See photo 1 bigger" }).click();
  await page.waitForTimeout(400);
  await shot("shoot-photo-big");
  await page.getByRole("button", { name: "See photo 1 bigger" }).click();
  await expect(page.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
    timeout: 30_000,
  });
  await shot("pick-next");
  await sam.context.close();
});
