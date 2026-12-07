import type { Browser, Page } from "@playwright/test";
import {
  createBooth,
  expect,
  joinBooth,
  newPerson,
  test,
  leaveBooth,
  startPhotobooth,
} from "./fixtures";

/**
 * #17: the Shoot step in real browsers, with the fake camera (docs/specs/17-shoot.md). Chrome only for now (Safari
 * has no fake camera; Firefox's media lane covers the call itself).
 */
test.describe("@media the shoot", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Needs a fake camera: Chrome");

  /** Two people in a booth, cameras on, on Get ready (a layout chosen by both). */
  async function atGetReady(page: Page, browser: Browser, layout?: RegExp) {
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    if (layout) {
      await page.getByRole("radio", { name: layout }).click();
      await expect(sam.page.getByRole("radio", { name: layout })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    }
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Get ready" })).toBeVisible();
    }
    return { code, sam };
  }

  test("P8, P11, P13, P17: automatic, 3 s: both screens count together, each photo fills both rows, then straight to Pick", async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const { sam } = await atGetReady(page, browser, /Polaroid/);
    await page.getByRole("button", { name: "1 by 1" }).click(); // automatic
    await expect(sam.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    // The same countdown on both screens.
    for (const p of [page, sam.page])
      await expect(p.getByTestId("countdown")).toHaveText("2", { timeout: 5_000 });
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("img", { name: "Photo 1, your half", exact: true })).toBeVisible();
    }
    // All 3 photos (one every 3 s), then Pick on both screens.
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
        timeout: 15_000,
      });
    }
    await sam.context.close();
  });

  test("P10, P12: 1 by 1: Take photo (both), Stop in its place while counting, Take photo back after the photo", async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const { sam } = await atGetReady(page, browser);
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Take photo" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    // Swap sides greys out from the "1" (P18).
    await expect(page.getByTestId("countdown")).toHaveText("1", { timeout: 5_000 });
    await expect(page.getByRole("button", { name: "Swap sides" })).toBeDisabled();
    await expect(page.getByRole("img", { name: "Photo 1, your half", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Take photo" })).toBeEnabled(); // (greyed out for the second until the photo counts)
    await expect(page.getByRole("button", { name: "Swap sides" })).toBeEnabled();
    await sam.context.close();
  });

  test("P20: your partner leaving mid-countdown stops it on your screen, and says so", async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const { sam } = await atGetReady(page, browser);
    await page.getByRole("button", { name: "Timer: 3 seconds" }).click(); // 5 s
    await expect(page.getByRole("button", { name: "Timer: 5 seconds" })).toBeVisible();
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Take photo" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await sam.context.close(); // (gone mid-countdown)
    await expect(page.getByText("Sam left, so the shoot stopped")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("countdown")).toHaveCount(0);
  });

  test("P23: a photo you took is still there after you leave the booth and come back", async ({
    page,
    browser,
  }) => {
    test.setTimeout(60_000);
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    // 1 by 1, 3 s (a new booth's settings): both press Take photo.
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Take photo" }).click();
    const mine = page.getByRole("img", { name: "Photo 1, your half", exact: true });
    await expect(mine).toBeVisible({ timeout: 10_000 });
    // Once it counts (1 s after it: P21), Take photo is back.
    await expect(page.getByRole("button", { name: "Take photo" })).toBeEnabled(); // (greyed out for the second until the photo counts)

    await leaveBooth(page);
    await expect(page).toHaveURL(/\/photobooth$/);
    await page.goto(`/photobooth/${code}`);
    await expect(page.getByRole("img", { name: "Photo 1, your half", exact: true })).toBeVisible({
      timeout: 10_000,
    });
    await sam.context.close();
  });
});
