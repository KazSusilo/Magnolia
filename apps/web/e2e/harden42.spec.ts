import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/**
 * #42: what couples could hit, in real browsers (docs/specs/42-couple-hardening.md). Chrome and Firefox (they have a
 * test camera; Safari doesn't).
 */
async function bothChoose(name: RegExp, ...people: Page[]) {
  for (const p of people) await p.getByRole("radio", { name }).click();
  for (const p of people)
    await expect(p.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
  // #84: and each screen has the other's pick too, before anyone Selects (a Select names the layout its screen shows).
  for (const p of people) await expect(p.getByText("You both picked")).toBeVisible();
}

test.describe("@media #42", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium" && browserName !== "firefox", "Needs a test camera");
    test.setTimeout(90_000);
  });

  /** Alex and Sam, cameras on, on Get ready (automatic, 3 s; 2 cut: 4 photos). */
  async function onGetReady(page: Page, browser: import("@playwright/test").Browser) {
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    await bothChoose(/^2 cut/i, page, sam.page);
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
    await page.getByRole("button", { name: "1 by 1" }).click();
    await expect(sam.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    return sam;
  }

  test("P1: Ready, then camera off: your Ready is taken back, and Sam's Ready doesn't start the shoot", async ({
    page,
    browser,
  }) => {
    const sam = await onGetReady(page, browser);
    await page.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByRole("button", { name: "Not ready" })).toBeVisible();
    await page.getByTestId("camera-toggle").click();
    await expect(page.getByRole("button", { name: "Ready" })).toBeDisabled();
    await expect(page.getByText("Turn on your camera to take photos")).toBeVisible();
    await sam.page.getByRole("button", { name: "Ready" }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByTestId("countdown")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
    await sam.context.close();
  });

  test("P2: during the countdown your camera button is gone (the mic stays); back after Stop", async ({
    page,
    browser,
  }) => {
    const sam = await onGetReady(page, browser);
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByTestId("countdown")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("camera-toggle")).toHaveCount(0);
    await expect(page.getByTestId("mic-toggle")).toBeVisible();
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByTestId("camera-toggle")).toBeVisible();
    await sam.context.close();
  });

  test("P5: a photo already on the card can be dragged to another slot", async ({
    page,
    browser,
  }) => {
    const sam = await onGetReady(page, browser);
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
      timeout: 40_000,
    });
    const photo = (n: number) => page.getByRole("button", { name: new RegExp(`^Photo ${n}\\b`) });
    await expect(photo(2)).toBeEnabled({ timeout: 15_000 });
    await photo(2).dragTo(page.getByRole("button", { name: /^Slot 1/ }));
    await expect(page.getByRole("button", { name: "Slot 1: photo 2" })).toBeVisible();
    // The photo on the card, moved to slot 2.
    await page
      .getByRole("button", { name: "Slot 1: photo 2" })
      .dragTo(page.getByRole("button", { name: /^Slot 2/ }));
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("button", { name: "Slot 2: photo 2" })).toBeVisible();
      await expect(p.getByRole("button", { name: "Slot 1, empty" })).toBeVisible();
    }
    await sam.context.close();
  });
});

test.describe("@media #42 P3 on a phone", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "Needs a test camera and a phone screen: Chrome");
    test.setTimeout(90_000);
  });

  test("past the lobby your mic and camera buttons are on your tile, and they work", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    const tile = page.getByTestId("self-tile");
    await expect(tile.getByTestId("mic-toggle")).toBeVisible();
    await expect(tile.getByTestId("camera-toggle")).toBeVisible();
    await tile.getByTestId("camera-toggle").tap();
    await expect(tile.getByTestId("camera-toggle")).toHaveAttribute("aria-pressed", "false");
    await expect(tile.getByRole("button", { name: "Turn camera on" })).toBeVisible();
    await sam.context.close();
    await context.close();
  });
});
