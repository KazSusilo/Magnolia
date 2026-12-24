import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, newPerson, test } from "./fixtures";

/** #34 in real browsers (written from docs/specs/34-instant-stop.md, P5–P6, before the code). */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

async function shooting(page: Page, browser: Browser) {
  const code = await createBooth(page, "Noah");
  const sienna = await newPerson(browser);
  await joinBooth(sienna.page, code, "Sienna");
  await expect(page.getByTestId("room-status")).toHaveText("Sienna is here!");
  for (const p of [page, sienna.page])
    await p.getByRole("button", { name: "Turn on camera" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("radio", { name: /^2 cut/ }).click();
  // #84: on both screens before either Selects (a Select names the layout its screen shows; seen on CI's camera lane).
  for (const p of [page, sienna.page]) await expect(p.getByText("You both picked")).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  await page.getByRole("button", { name: "1 by 1" }).click(); // Timed, 3 s
  await expect(sienna.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  return sienna;
}

test("@media P5, P6: Stop right after a photo freezes your partner's screen within 0.5 s, and both keep the photo", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const sienna = await shooting(page, browser);
  // The first photo has just been taken.
  await expect(page.getByRole("heading", { name: "Photo 2 of 4" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(sienna.page.getByTestId("countdown-bar")).toHaveCount(1);
  await page.getByRole("button", { name: "Stop" }).click();
  // Sienna's countdown stops within half a second of the press (it used to run on for up to 1 s).
  await expect(sienna.page.getByTestId("countdown-bar")).toHaveCount(0, { timeout: 500 });
  // Both keep the photo.
  for (const p of [page, sienna.page]) {
    await expect(p.getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 2_000 });
    const first = p.getByTestId("shoot-photos").getByRole("listitem").first();
    await expect(first.getByRole("button")).toHaveCount(1);
  }
  await sienna.context.close();
});
