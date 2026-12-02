import { test } from "@playwright/test";
import { expectAccessible } from "./a11y";

// Accessibility results don't differ meaningfully between browsers, so scan once (in Chrome).
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Accessibility scans run in Chrome only",
);

test.describe("accessibility", () => {
  test("home page", async ({ page }) => {
    await page.goto("/");
    await expectAccessible(page);
  });

  test("photobooth lobby", async ({ page }) => {
    await page.goto("/photobooth");
    await expectAccessible(page);
  });

  test("create pop-up", async ({ page }) => {
    await page.goto("/photobooth?action=create");
    await page.getByRole("dialog").waitFor();
    await expectAccessible(page);
  });

  test("join pop-up, including the error state", async ({ page }) => {
    await page.goto("/photobooth?action=join");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Booth code").fill("ab0");
    await dialog.getByText(/never use 0, O, 1 or I/).waitFor();
    await expectAccessible(page);
  });

  test("room page", async ({ page }) => {
    await page.goto("/photobooth/ABCDEF");
    await page.getByTestId("room-code").waitFor();
    await expectAccessible(page);
  });

  test("invalid room page", async ({ page }) => {
    await page.goto("/photobooth/nope");
    await expectAccessible(page);
  });
});
