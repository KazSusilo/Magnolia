import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

/**
 * The human check: every test uses the local stand-in that the test website loads from 127.0.0.1:3199
 * (e2e/fake-turnstile-server.mjs), so nothing here needs to intercept Cloudflare's address any more (#16).
 * One test (`turnstile.spec.ts`) uses the real widget: it asks the (test) page for Cloudflare's own script.
 */
async function routeToRealTurnstile(context: BrowserContext) {
  await context.addInitScript(() => {
    window.__MAGNOLIA_REAL_TURNSTILE__ = true;
  });
}

/** A second (or third) person: their own browser profile, so their own device ID and seat keys. */
export async function newPerson(
  browser: Browser,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

export const test = base.extend<{ realTurnstile: boolean }>({
  realTurnstile: [false, { option: true }],
  context: async ({ context, realTurnstile }, provide) => {
    if (realTurnstile) await routeToRealTurnstile(context);
    await provide(context);
  },
});

export { expect };

/** Creates a booth from the lobby and returns its code (as shown, e.g. "ABC-DEF"). */
export async function createBooth(page: Page, name: string): Promise<string> {
  await page.goto("/photobooth?action=create");
  const dialog = page.getByRole("dialog", { name: "Create a booth" });
  await dialog.getByLabel(/your name/i).fill(name);
  await dialog.getByRole("button", { name: "Create booth" }).click();
  await expect(page).toHaveURL(/\/photobooth\/[A-Z0-9]{6}$/);
  await expect(page.getByTestId("room-status")).toBeVisible();
  return (await page.getByTestId("room-code").textContent())!.trim();
}

/** Joins a booth by typing its code into the Join pop-up. */
export async function joinBooth(page: Page, code: string, name: string) {
  await page.goto("/photobooth?action=join");
  const dialog = page.getByRole("dialog", { name: "Join a booth" });
  await dialog.getByLabel(/your name/i).fill(name);
  await dialog.getByLabel("Booth code").fill(code);
  await dialog.getByRole("button", { name: "Join booth" }).click();
}

/** Leave booth asks first (#17 P25): confirm it. */
export async function leaveBooth(page: Page) {
  await page.getByRole("button", { name: "Leave booth" }).click();
  await page
    .getByRole("dialog", { name: "Leave the booth?" })
    .getByRole("button", { name: "Leave" })
    .click();
}
