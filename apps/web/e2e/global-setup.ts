import { chromium, type FullConfig } from "@playwright/test";
import { installFakeTurnstile } from "./fixtures";

/**
 * Warm-up, before any test: create one throwaway booth through the real lobby, so the realtime server has loaded
 * its rooms and rate limiters (and the website its booth page) before the first test is timed.
 *
 * Why: the servers count as "up" as soon as `/health` answers, but that touches neither. With fresh storage on
 * every run, the first create on a CI machine could take longer than a test waits, so the very first test or
 * two sometimes needed a retry. One extra booth from 127.0.0.1 is well inside every limit.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]!.use.baseURL!;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL });
    await installFakeTurnstile(context);
    const page = await context.newPage();
    await page.goto("/photobooth?action=create");
    const dialog = page.getByRole("dialog", { name: "Create a booth" });
    await dialog.getByLabel(/your name/i).fill("Warm-up");
    await dialog.getByRole("button", { name: "Create booth" }).click({ timeout: 60_000 });
    await page.waitForURL(/\/photobooth\/[A-Z0-9]{6}$/, { timeout: 60_000 });
    await page.getByTestId("room-code").waitFor({ timeout: 60_000 });
  } finally {
    await browser.close();
  }
}
