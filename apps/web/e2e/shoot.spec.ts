import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * #17: the Shoot step in real browsers, with the fake camera (docs/specs/17-shoot.md). Chrome only for now (Safari
 * has no fake camera; Firefox's media lane covers the call itself).
 */
test.describe("@media the shoot", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Needs a fake camera: Chrome");

  test("P23: a photo you took is still there after you leave the booth and come back", async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    // 1 by 1, 3 s (a new booth's settings): both press Take photo.
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Take photo" }).click();
    const mine = page.getByRole("img", { name: "Photo 1, your half", exact: true });
    await expect(mine).toBeVisible({ timeout: 10_000 });
    // Once it counts (1 s after it: P21), Take photo is back.
    await expect(page.getByRole("button", { name: "Take photo" })).toBeVisible();

    await page.getByRole("button", { name: "Leave booth" }).click();
    await expect(page).toHaveURL(/\/photobooth$/);
    await page.goto(`/photobooth/${code}`);
    await expect(page.getByRole("img", { name: "Photo 1, your half", exact: true })).toBeVisible({
      timeout: 10_000,
    });
    await sam.context.close();
  });
});
