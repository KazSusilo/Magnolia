import { createBooth, expect, joinBooth, newPerson, startPhotobooth, test } from "./fixtures";

/**
 * Progress screenshots of #52 (Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/52-analytics pnpm exec playwright test screenshots-52 --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("the home footer, the privacy page (light and dark), and How was your date?", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("link", { name: "Privacy" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${dir}/1-home-footer.png`, fullPage: true });
  await page.getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await page.screenshot({ path: `${dir}/2-privacy-light.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => {
    document.documentElement.classList.add("dark");
  });
  await page.screenshot({ path: `${dir}/3-privacy-dark.png` });
  await page.evaluate(() => document.documentElement.classList.remove("dark"));
  await page.emulateMedia({ colorScheme: "light" });

  const code = await createBooth(page, "Alex");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  for (const p of [page, sam.page]) await p.getByRole("radio", { name: /^Polaroid/ }).click();
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
  await page.getByRole("button", { name: "1 by 1" }).click();
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
      timeout: 20_000,
    });
  }
  await page.getByRole("button", { name: /^Photo 2\b/ }).click();
  for (const p of [page, sam.page]) {
    await p.getByRole("button", { name: "Next" }).click({ timeout: 20_000 });
  }
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  await saving;
  await expect(page.getByRole("button", { name: "Again" })).toBeVisible();
  await page.screenshot({ path: `${dir}/4-done-feedback.png` });
  await page.getByRole("button", { name: "It was good" }).click();
  await expect(page.getByText("Thanks! 💛")).toBeVisible();
  await page.screenshot({ path: `${dir}/5-done-thanks.png` });
  await sam.context.close();
});
