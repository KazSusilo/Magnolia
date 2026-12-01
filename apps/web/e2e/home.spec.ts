import { expect, test } from "@playwright/test";

test.describe("home page", () => {
  test("shows the activity grid", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("Magnolia");
    await expect(page.getByRole("heading", { level: 1, name: "Magnolia" })).toBeVisible();

    for (const name of ["Photobooth", "Draw Together", "Questions", "Mini-games"]) {
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    }
    await expect(page.getByText("Coming soon")).toHaveCount(3);
  });

  test("Photobooth card opens the photobooth page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /photobooth/i }).click();
    await expect(page).toHaveURL(/\/photobooth$/);
    await expect(page.getByRole("heading", { level: 1, name: "Photobooth" })).toBeVisible();

    await page.getByRole("link", { name: /all activities/i }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("coming-soon cards are not clickable links", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /draw together/i })).toHaveCount(0);
  });

  test("lays out in 2 columns on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const cards = page.getByRole("listitem");
    const first = await cards.nth(0).boundingBox();
    const second = await cards.nth(1).boundingBox();
    const third = await cards.nth(2).boundingBox();
    expect(first && second && third).toBeTruthy();
    expect(second!.y).toBeCloseTo(first!.y, 0); // same row
    expect(third!.y).toBeGreaterThan(first!.y); // wraps to a new row
  });
});
