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

/**
 * #84: waits until every transition and animation on the page that's settling has finished (after the next frame, so
 * one started by a change just made counts): instead of a fixed wait for a screen to slide in. Left out: endless ones
 * (a pulse) and ones with more than 2 s still to run (a countdown bar lasting the whole answer time is the screen's
 * clock, not the screen settling; waiting for it would wait out the round). `only`: just these CSS animations (a
 * screen sliding in, not the pops that follow it).
 */
export async function settled(p: Page, only?: string[]): Promise<void> {
  await p.evaluate(async (only) => {
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const settling = (a: Animation) => {
      const t = a.effect?.getComputedTiming();
      if (!t || t.iterations === Infinity) return false;
      if (only && !only.includes((a as CSSAnimation).animationName)) return false;
      return Number(t.endTime) - Number(t.localTime ?? 0) <= 2_000;
    };
    await Promise.all(
      document
        .getAnimations()
        .filter(settling)
        .map((a) => a.finished.catch(() => null)),
    );
  }, only);
}

/** #84 P10: the laptop window the laptop-size test files run at. */
export const LAPTOP = { width: 1280, height: 800 };
/** #84 P10: the lanes that are a phone (playwright.config.ts). */
export const PHONE_PROJECTS = ["iphone"];
const onPhone = () => PHONE_PROJECTS.includes(test.info().project.name);

/**
 * #84 P10: a laptop-size test file's window (`test.use(laptopSize)`): 1280 × 800, except on the iPhone lane. There only
 * the file's @smoke and @phone tests run (playwright.config.ts finds these files by this line), at the phone's own
 * size, instead of everything at a laptop's.
 */
export const laptopSize = {
  viewport: async (
    {}: object,
    provide: (v: { width: number; height: number } | null) => Promise<void>,
  ) => {
    await provide(onPhone() ? (test.info().project.use.viewport ?? null) : LAPTOP);
  },
};

/**
 * #84 P10: the partner's own browser, the same kind as the first person's: a laptop window of `size`, or on the iPhone
 * lane the same phone (its size, touch and screen).
 */
export async function partnerContext(
  browser: Browser,
  size: { width: number; height: number } = LAPTOP,
): Promise<BrowserContext> {
  if (!onPhone()) return browser.newContext({ viewport: size });
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = test.info().project.use;
  return browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
}

/** #84 P10: sizes a laptop-size test's window to `size`; on the iPhone lane it stays the phone's own size. */
export async function windowSize(page: Page, size: { width: number; height: number }) {
  if (!onPhone()) await page.setViewportSize(size);
}

/**
 * #84 P9: a page's own picture loop on Playwright's fake clock (`await stopClock(page)` before opening it): moves the
 * clock on a tenth of a second at a time until `l`'s `attr` is `value`, at most `within` ms of the page's time. Instead
 * of waiting the loop's real seconds; its timings are the pictures' own unit tests'.
 */
export async function tickUntil(
  page: Page,
  l: Locator,
  attr: string,
  value: string,
  within: number,
): Promise<void> {
  const step = 100;
  for (let t = 0; t < within; t += step) {
    if ((await l.getAttribute(attr)) === value) return;
    await page.clock.runFor(step);
  }
  await expect(l, `${attr} "${value}" within ${within} ms of the page's clock`).toHaveAttribute(
    attr,
    value,
  );
}

/** #84 P9: the page's clock stopped before it opens, so its pictures move only as the test moves them (tickUntil). */
export async function stopClock(page: Page): Promise<void> {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1_000);
}
