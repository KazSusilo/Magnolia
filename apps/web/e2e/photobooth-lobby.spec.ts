import { expect, test } from "@playwright/test";

test.describe("photobooth lobby", () => {
  test("home page card opens the lobby", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /photobooth/i }).click();
    await expect(page).toHaveURL(/\/photobooth$/);
    await expect(page.getByRole("heading", { level: 1, name: "Photobooth" })).toBeVisible();
  });

  test("create a booth: name is remembered and you land in the room", async ({ page }) => {
    await page.goto("/photobooth");
    await page.getByRole("button", { name: /^create/i }).click();
    const dialog = page.getByRole("dialog", { name: "Create a booth" });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel(/your name/i).fill("Alex");
    await dialog.getByRole("button", { name: "Create booth" }).click();

    await expect(page).toHaveURL(/\/photobooth\/[A-Z0-9]{6}$/);
    await expect(page.getByTestId("room-code")).toHaveText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
    await expect(page.getByText("You (Alex)")).toBeVisible();

    // Next time, the name is pre-filled.
    await page.goto("/photobooth?action=create");
    await expect(page.getByRole("dialog").getByLabel(/your name/i)).toHaveValue("Alex");
  });

  test("join a booth with a messy code", async ({ page }) => {
    await page.goto("/photobooth");
    await page.getByRole("button", { name: /^join/i }).click();
    const dialog = page.getByRole("dialog", { name: "Join a booth" });

    await dialog.getByLabel("Booth code").fill("hhh ggg");
    await expect(dialog.getByLabel("Booth code")).toHaveValue("HHH-GGG");
    await dialog.getByRole("button", { name: "Join booth" }).click();

    await expect(page).toHaveURL(/\/photobooth\/HHHGGG$/);
    await expect(page.getByTestId("room-code")).toHaveText("HHH-GGG");
  });

  test("join explains a bad code instead of navigating", async ({ page }) => {
    await page.goto("/photobooth?action=join");
    const dialog = page.getByRole("dialog", { name: "Join a booth" });
    await dialog.getByLabel("Booth code").fill("abc");
    await dialog.getByRole("button", { name: "Join booth" }).click();
    await expect(dialog.getByText(/6 characters, like ABC-DEF/)).toBeVisible();
    await expect(page).toHaveURL(/\/photobooth\?action=join$/);
  });

  test("Back button and Esc close the pop-up without leaving the lobby", async ({ page }) => {
    await page.goto("/photobooth");
    await page.getByRole("button", { name: /^join/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/photobooth$/);

    await page.getByRole("button", { name: /^create/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/photobooth$/);
  });

  test("shared links are normalised and bad ones explained", async ({ page }) => {
    await page.goto("/photobooth/abc-def");
    await expect(page).toHaveURL(/\/photobooth\/ABCDEF$/);
    await expect(page.getByTestId("room-code")).toHaveText("ABC-DEF");

    await page.goto("/photobooth/nope");
    await expect(page.getByRole("heading", { name: /doesn't look right/i })).toBeVisible();
  });

  test("copy link puts the room URL on the clipboard", async ({ page, context, browserName }) => {
    // Only Chrome lets tests read the clipboard; the button itself is checked in the component tests.
    test.skip(browserName !== "chromium", "Clipboard reading is Chrome-only in Playwright");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/photobooth/ABCDEF");
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByRole("button", { name: "Copied!" })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/\/photobooth\/ABCDEF$/);
  });
});
