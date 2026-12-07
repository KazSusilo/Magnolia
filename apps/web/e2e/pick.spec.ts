import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/**
 * #18: sending the photos over the real direct channel between two browsers, and Pick (docs/specs/18-pick.md).
 * Chrome only for now (Safari has no fake camera).
 */
test.describe("@media pick", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Needs a fake camera: Chrome");

  test("P1, P5–P8: a Polaroid shoot; each partner's full photo arrives; drag one onto the card; both Next", async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    await page.getByRole("radio", { name: /Polaroid/ }).click();
    await expect(sam.page.getByRole("radio", { name: /Polaroid/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    await page.getByRole("button", { name: "1 by 1" }).click(); // automatic, 3 s
    await expect(sam.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();

    // 3 photos, one every 3 s, then Pick on both screens.
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
        timeout: 20_000,
      });
    }
    // Each partner's real half arrived over the direct channel (no previews left).
    const photos = page.getByRole("list", { name: "Your photos" });
    for (const n of [1, 2, 3]) {
      await expect(
        photos.getByRole("img", { name: `Photo ${n}, Sam's half`, exact: true }),
      ).toBeVisible({
        timeout: 15_000,
      });
    }
    await expect(
      sam.page
        .getByRole("list", { name: "Your photos" })
        .getByRole("img", { name: "Photo 2, Alex's half", exact: true }),
    ).toBeVisible({ timeout: 15_000 });

    // Drag photo 2 onto the card: both screens show it.
    await page
      .getByRole("button", { name: /^Photo 2\b/ })
      .dragTo(page.getByRole("button", { name: /^Slot 1/ }));
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("button", { name: "Slot 1: photo 2" })).toBeVisible();
    }
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Next" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Style your card" })).toBeVisible();
    }
    await sam.context.close();
  });
});
