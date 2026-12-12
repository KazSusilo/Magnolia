import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/**
 * Progress screenshots of #42 (Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/42-couple-hardening pnpm exec playwright test screenshots-42 --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
};

async function person(browser: Browser, phone: boolean) {
  const context = await browser.newContext(
    phone ? PHONE : { viewport: { width: 1280, height: 800 } },
  );
  return { context, page: await context.newPage() };
}

async function toGetReady(alex: Page, sam: Page) {
  await alex.getByRole("button", { name: "Turn on camera" }).click();
  await sam.getByRole("button", { name: "Turn on camera" }).click();
  await startPhotobooth(alex, sam);
  await expect(alex.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
    timeout: 20_000,
  });
  for (const p of [alex, sam]) await p.getByRole("button", { name: "Select" }).click();
  await expect(alex.getByRole("heading", { name: "Get ready" })).toBeVisible();
}

for (const phone of [true, false]) {
  test(`#42 on ${phone ? "a phone" : "a computer"}`, async ({ browser, browserName }) => {
    test.skip(browserName !== "chromium", "Needs a test camera: Chrome only");
    test.setTimeout(120_000);
    const name = phone ? "phone" : "desktop";
    const alex = await person(browser, phone);
    const sam = await newPerson(browser);
    const code = await createBooth(alex.page, "Alex");
    await joinBooth(sam.page, code, "Sam");
    await toGetReady(alex.page, sam.page);
    await alex.page.waitForTimeout(1200);
    await alex.page.screenshot({ path: `${dir}/${name}-get-ready.png` });
    // Camera off on Get ready: Ready can't be pressed, and says why.
    await alex.page.getByTestId("camera-toggle").click();
    await alex.page.waitForTimeout(500);
    await alex.page.screenshot({ path: `${dir}/${name}-camera-off.png` });
    await alex.page.getByTestId("camera-toggle").click();
    // The countdown: no camera button.
    await alex.page.getByRole("button", { name: "1 by 1" }).click();
    for (const p of [alex.page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    await expect(alex.page.getByTestId("countdown")).toBeVisible({ timeout: 15_000 });
    await alex.page.waitForTimeout(600);
    await alex.page.screenshot({ path: `${dir}/${name}-countdown.png` });
    await alex.context.close();
    await sam.context.close();
  });
}
