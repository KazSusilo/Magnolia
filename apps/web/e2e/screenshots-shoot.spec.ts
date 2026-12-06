import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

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
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });

  const toGetReady = async () => {
    await page.getByRole("button", { name: "Ready" }).click();
    await sam.page.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(1200);
  };

  // The six layouts (Grid vertical new, the Polaroid a real Polaroid shape).
  await page.mouse.move(0, 0);
  await page.waitForTimeout(800);
  await shot("layout-six");

  // A 4-cut strip: always Halves.
  await toGetReady();
  await shot("get-ready-4-cut");

  // The Grid: a sideways card, Halves or Full.
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await sam.page.getByRole("radio", { name: /^Grid(?! vertical)/ }).click();
  await toGetReady();
  await shot("get-ready-grid-halves");
  await page.getByRole("radio", { name: "Full" }).click();
  await expect(page.getByRole("radio", { name: "Full" })).toHaveAttribute("aria-checked", "true");
  await page.waitForTimeout(800);
  await shot("get-ready-grid-full");

  // The shoot (a Polaroid: 3 photos), mid-countdown, then a photo in.
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await sam.page.getByRole("radio", { name: /Polaroid/ }).click();
  await toGetReady();
  await shot("get-ready-polaroid");
  // Automatic (1 by 1 off), with the 3 s timer: a photo every 3 s.
  await page.getByRole("button", { name: "1 by 1" }).click();
  await expect(page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.getByRole("button", { name: "I'm ready" }).click();
  await sam.page.getByRole("button", { name: "I'm ready" }).click();
  await expect(page.getByTestId("countdown")).toHaveText("2", { timeout: 15_000 });
  await shot("shoot-countdown");
  await expect(page.getByRole("img", { name: "Photo 1, your half", exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForTimeout(1500);
  await shot("shoot-first-photo");
  await expect(page.getByRole("heading", { name: "All 3 photos taken" })).toBeVisible({
    timeout: 30_000,
  });
  await shot("shoot-done");
  await sam.context.close();
});
