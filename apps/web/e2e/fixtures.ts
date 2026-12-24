import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { quarantined } from "./quarantine";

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

/**
 * #75 P3: the game clock's speed the tests' rooms run at, when a test asks (`test.use({ fastClock: true })`): the
 * fastest that held (#75 Decision 3). The realtime test server honours it (E2E_FAST_CLOCK, 127.0.0.1 only).
 */
export const FAST_CLOCK = 4;

export const test = base.extend<{
  realTurnstile: boolean;
  fastClock: boolean;
  quarantine: void;
}>({
  /**
   * #84 P4: a quarantined test (e2e/quarantine.ts) is skipped here, saying why and until when; with
   * E2E_QUARANTINE=only (CI's non-required quarantine job) everything else is, so only those run.
   */
  quarantine: [
    async ({}, use, info) => {
      const q = quarantined(info.titlePath);
      if (process.env.E2E_QUARANTINE === "only") info.skip(!q, "not quarantined");
      else if (q) info.skip(true, `quarantined until ${q.expires}: ${q.issue}`);
      await use();
    },
    { auto: true },
  ],
  realTurnstile: [false, { option: true }],
  fastClock: [false, { option: true }],
  context: async ({ context, realTurnstile, fastClock }, provide) => {
    if (realTurnstile) await routeToRealTurnstile(context);
    // (The rooms this browser makes ask for the fast clock; the room tells your partner's screen its speed.)
    if (fastClock)
      await context.addInitScript((speed) => {
        (window as { __MAGNOLIA_FAST_CLOCK__?: number }).__MAGNOLIA_FAST_CLOCK__ = speed;
      }, FAST_CLOCK);
    await provide(context);
  },
});

export { expect };

/** Creates a booth from the lobby and returns its code (as shown, e.g. "ABC-DEF"). */
export async function createBooth(page: Page, name: string): Promise<string> {
  await page.goto("/photobooth?action=create");
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel(/your name/i).fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  await expect(page.getByTestId("room-status")).toBeVisible();
  return (await page.getByTestId("room-code").textContent())!.trim();
}

/** Joins a booth by typing its code into the Join pop-up. */
export async function joinBooth(page: Page, code: string, name: string) {
  await page.goto("/photobooth?action=join");
  const dialog = page.getByRole("dialog", { name: "Join a room" });
  await dialog.getByLabel(/your name/i).fill(name);
  await dialog.getByLabel("Room code").fill(code);
  await dialog.getByRole("button", { name: "Join", exact: true }).click();
}

/** Leave room asks first (#17 P25; "Leave room" since #20 P8): confirm it. */
export async function leaveBooth(page: Page) {
  await page.getByRole("button", { name: "Leave room" }).click();
  await page
    .getByRole("dialog", { name: "Leave room" })
    .getByRole("button", { name: "Leave" })
    .click();
}

/**
 * Both of you in the lobby press Ready for the Photobooth (#20 P3): resolves once both are on its Layout step.
 * (A room starts in the lobby since #20.)
 */
export async function startPhotobooth(...pages: Page[]) {
  for (const p of pages) {
    await expect(p.getByRole("heading", { name: "What shall we do?" })).toBeVisible();
  }
  for (const p of pages) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of pages) {
    await expect(p.getByRole("heading", { name: "Choose layout" })).toBeVisible();
  }
}

/**
 * #84: waits until every transition and animation on this element has finished (`getAnimations()`, which takes in a
 * change made just now), however slow the machine: instead of a fixed wait for a hover or a press to settle. Endless
 * ones (a pulse) are left out: they never finish.
 */
export async function still(l: Locator): Promise<void> {
  await l.evaluate((e) =>
    Promise.all(
      e
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => null)),
    ),
  );
}
