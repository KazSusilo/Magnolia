import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/**
 * MOCKUP SCREENSHOTS (exp/couple-hardening-mockups, never merged): #42's phone mic/camera options and the camera
 * button hidden during the countdown. Not a test: skipped unless asked.
 *   SCREENSHOTS=<folder> pnpm exec playwright test mockups42 --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

async function person(browser: Browser, phone: boolean, option: string) {
  const context = await browser.newContext(phone ? PHONE : { viewport: { width: 1280, height: 800 } });
  await context.addInitScript((o) => localStorage.setItem("magnolia:mock42:option", o), option);
  return { context, page: await context.newPage() };
}

async function toGetReady(alex: Page, sam: Page) {
  await alex.getByRole("button", { name: "Turn on camera" }).click();
  await sam.getByRole("button", { name: "Turn on camera" }).click();
  await startPhotobooth(alex, sam);
  await expect(alex.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });
}

for (const [option, phone] of [
  ["none", true],
  ["A", true],
  ["B", true],
  ["A", false],
] as const) {
  test(`option ${option} on ${phone ? "a phone" : "a computer"}`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
    test.setTimeout(150_000);
    const name = `${phone ? "phone" : "desktop"}-${option}`;
    const alex = await person(browser, phone, option);
    const sam = await newPerson(browser);
    const code = await createBooth(alex.page, "Alex");
    await joinBooth(sam.page, code, "Sam");
    await toGetReady(alex.page, sam.page);
    await alex.page.waitForTimeout(1500);
    await alex.page.screenshot({ path: `${dir}/${name}-layout.png` });

    await alex.page.getByRole("button", { name: "Select" }).click();
    await sam.page.getByRole("button", { name: "Select" }).click();
    await expect(alex.page.getByRole("heading", { name: "Get ready" })).toBeVisible();
    await alex.page.waitForTimeout(1200);
    await alex.page.screenshot({ path: `${dir}/${name}-get-ready.png` });
    if (option === "B") {
      await alex.page.getByRole("button", { name: /mic and camera/ }).click();
      await alex.page.waitForTimeout(500);
      await alex.page.screenshot({ path: `${dir}/${name}-get-ready-menu-open.png` });
      await alex.page.keyboard.press("Escape");
    }

    // The countdown: the camera button is gone until the shoot stops.
    await alex.page.evaluate(() => localStorage.setItem("magnolia:mock42:shooting", "1"));
    await alex.page.getByRole("button", { name: "1 by 1" }).click();
    await alex.page.getByRole("button", { name: "Ready" }).click();
    await sam.page.getByRole("button", { name: "Ready" }).click();
    await expect(alex.page.getByTestId("countdown")).toBeVisible({ timeout: 15_000 });
    await alex.page.waitForTimeout(700);
    await alex.page.screenshot({ path: `${dir}/${name}-countdown.png` });
    if (option === "B") {
      await alex.page.getByRole("button", { name: /mic and camera/ }).click();
      await alex.page.waitForTimeout(400);
      await alex.page.screenshot({ path: `${dir}/${name}-countdown-menu-open.png` });
    }
    await alex.context.close();
    await sam.context.close();
  });
}
