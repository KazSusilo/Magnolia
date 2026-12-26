import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, partnerContext, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #83 Doodle part 3's end in real browsers (docs/specs/80-doodle.md P21, P24, P28; written before the screen was
 * joined to the room): Finish needs both (a pressed one lilac "Not yet"), the last look with Save, Keep drawing back to
 * the same page, Lobby, and the stats seen by the local stand-in (never PostHog), with nothing drawn in them. Two
 * people, real servers, no camera. The happy path is @smoke (every browser: Doodle's second, lanes75's SMOKE_TESTS);
 * the rest @game (Chrome).
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));

type Event = { event: string; properties?: Record<string, unknown> };
const STATS = "http://127.0.0.1:3199/posthog-events";

const sheet = (p: Page) => p.getByLabel("The page you both draw on");

/** Alex makes a room, Sam joins in their own browser, both pick Doodle and press Ready, and the pages connect. */
async function inDoodle(page: Page, browser: Browser) {
  const code = await createBooth(page, "Alex");
  const own = await browser.browserType().launch();
  const context = await partnerContext(own, { width: 1280, height: 800 });
  context.on("close", () => void own.close());
  await silence(context);
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  for (const p of [page, sam]) await p.getByRole("radio", { name: /^Doodle/ }).click();
  // #84: Ready only once each screen shows Doodle picked (a Ready names the pick you saw; one for the old pick is rightly
  // not counted, so the room waited for Sam: seen in Firefox, 1 in 10).
  for (const p of [page, sam])
    await expect(p.getByRole("radio", { name: /^Doodle/ })).toBeChecked();
  for (const p of [page, sam]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  for (const p of [page, sam]) {
    await expect(sheet(p)).toBeVisible();
    await expect(p.getByTestId("doodle"), "never connected").toHaveAttribute(
      "data-e2e-link",
      "connected",
      { timeout: 20_000 },
    );
    await expect(p.getByRole("button", { name: "Clear the page" })).toBeEnabled({
      timeout: 10_000,
    });
  }
  return sam;
}

async function stroke(p: Page, x0 = 0.3, y0 = 0.4, x1 = 0.7, y1 = 0.6) {
  await p.bringToFront();
  const box = await sheet(p).boundingBox();
  if (!box) throw new Error("no page");
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  await p.mouse.move(...at(x0, y0));
  await p.mouse.down();
  for (let k = 1; k <= 12; k++)
    await p.mouse.move(...at(x0 + ((x1 - x0) * k) / 12, y0 + ((y1 - y0) * k) / 12));
  await p.mouse.up();
}

/** How many of the page's pixels are drawn on (not the white paper), read off the canvas you see. */
async function inked(p: Page) {
  await p.bringToFront();
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return p.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("canvas[data-page]");
    const g = c?.getContext("2d");
    if (!c || !g) return -1;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (765 - d[i]! - d[i + 1]! - d[i + 2]! > 60) n++;
    return n;
  });
}

/** Both press Finish: the last look on both screens. */
async function finishBoth(page: Page, sam: Page) {
  await page.bringToFront();
  const finish = page.getByRole("button", { name: "Finish" });
  await finish.click();
  const notYet = page.getByRole("button", { name: "Not yet" });
  await expect(notYet).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Waiting for Sam to agree to finish")).toBeVisible();
  await sam.bringToFront();
  const ask = sam.locator("[data-ask]");
  await expect(ask).toContainText("Alex wants to finish");
  await ask.getByRole("button", { name: "Agree" }).click();
  // (#84 P10: the picture, there at every size; a phone's last look has no "Your Doodle" heading, by design: its unit
  // tests, LastLook83.test.tsx.)
  for (const p of [page, sam])
    await expect(p.getByRole("img", { name: "What you drew together" })).toBeVisible({
      timeout: 10_000,
    });
}

test.describe("#83 Doodle: Finish, the last look, and the lobby", { tag: "@draw" }, () => {
  // #83: Doodle's second smoke test (lanes75's SMOKE_TESTS): the end in every browser, Safari and iPhone too, where
  // the drawing's direct path differs (the local STUN stand-in and the connected signal, as doodle80's).
  test(
    "P21, P24: the happy path: Finish (both), the last look and How was your date?, Keep drawing back to the same page, Finish again, Lobby",
    { tag: "@smoke" },
    async ({ page, browser }) => {
      const sam = await inDoodle(page, browser);
      await stroke(page);
      await expect.poll(() => inked(sam), { timeout: 20_000 }).toBeGreaterThan(200);
      const drawn = await inked(page);
      await finishBoth(page, sam);
      for (const p of [page, sam]) {
        await expect(p.getByRole("img", { name: "What you drew together" })).toBeVisible();
        await expect(p.getByText("How was your date?")).toBeVisible();
      }
      // Keep drawing: Alex asks, Sam agrees; the same page on both.
      await page.bringToFront();
      await page.getByRole("button", { name: "Keep drawing" }).click();
      await sam.bringToFront();
      await expect(sam.getByText("Alex wants to keep drawing")).toBeVisible();
      await sam.getByRole("button", { name: "Agree" }).click();
      for (const p of [page, sam]) await expect(sheet(p)).toBeVisible({ timeout: 10_000 });
      await expect.poll(() => inked(page), { timeout: 10_000 }).toBe(drawn);
      await expect.poll(() => inked(sam), { timeout: 10_000 }).toBeGreaterThan(200);
      // Finish again, then Lobby: Alex asks, Sam agrees.
      await finishBoth(page, sam);
      await page.bringToFront();
      await page.getByRole("button", { name: "Lobby" }).click();
      await sam.bringToFront();
      await expect(sam.getByText("Alex wants to go back to the lobby")).toBeVisible();
      await sam.getByRole("button", { name: "Agree" }).click();
      for (const p of [page, sam])
        await expect(p.getByRole("button", { name: "Ready" })).toBeVisible({ timeout: 10_000 });
      await sam.context().close();
    },
  );

  test(
    "P21, P24: Finish asked and agreed, the last look on both (the picture, Save), then Lobby, both",
    { tag: "@game" },
    async ({ page, browser }) => {
      const sam = await inDoodle(page, browser);
      await stroke(page);
      await expect.poll(() => inked(sam), { timeout: 20_000 }).toBeGreaterThan(200);
      await finishBoth(page, sam);
      for (const p of [page, sam]) {
        await expect(p.getByRole("img", { name: "What you drew together" })).toBeVisible();
        await expect(p.getByLabel("The page you both draw on")).toHaveCount(0);
      }
      // Save: a 1600 × 1200 picture of the page.
      await page.bringToFront();
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Save" }).click();
      expect((await download).suggestedFilename()).toMatch(
        /^magnolia-doodle-\d{4}-\d{2}-\d{2}\.png$/,
      );
      // Lobby: Sam asks, Alex agrees.
      await sam.bringToFront();
      await sam.getByRole("button", { name: "Lobby" }).click();
      await expect(sam.getByText("Waiting for Alex…")).toBeVisible();
      await page.bringToFront();
      await expect(page.getByText("Sam wants to go back to the lobby")).toBeVisible();
      await page.getByRole("button", { name: "Agree" }).click();
      for (const p of [page, sam])
        await expect(p.getByRole("button", { name: "Ready" })).toBeVisible({ timeout: 10_000 });
      await sam.context().close();
    },
  );

  test(
    "P24: Keep drawing (both): back to the same page, the drawing kept; Not now on Finish drops it on both",
    { tag: "@game" },
    async ({ page, browser }) => {
      const sam = await inDoodle(page, browser);
      // Not now first: the asker's line goes on both.
      await page.getByRole("button", { name: "Finish" }).click();
      await sam.bringToFront();
      await sam.locator("[data-ask]").getByRole("button", { name: "Not now" }).click();
      await page.bringToFront();
      await expect(page.getByRole("button", { name: "Finish" })).toBeVisible();
      await expect(page.getByText(/Waiting for Sam/)).toHaveCount(0);
      await stroke(page);
      await expect.poll(() => inked(sam), { timeout: 20_000 }).toBeGreaterThan(200);
      const before = await inked(page);
      await finishBoth(page, sam);
      await page.getByRole("button", { name: "Keep drawing" }).click();
      await expect(page.getByRole("button", { name: "Not yet" })).toBeVisible();
      await sam.bringToFront();
      await expect(sam.getByText("Alex wants to keep drawing")).toBeVisible();
      await sam.getByRole("button", { name: "Agree" }).click();
      for (const p of [page, sam]) await expect(sheet(p)).toBeVisible({ timeout: 10_000 });
      await expect.poll(() => inked(page), { timeout: 10_000 }).toBe(before);
      // Still drawing together after it.
      await stroke(sam, 0.2, 0.8, 0.8, 0.9);
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(before);
      await sam.context().close();
    },
  );

  test(
    "P28: the stats: started and finished with activity draw, one doodle_done from the host, a picture kept; nothing drawn in them",
    { tag: "@game" },
    async ({ page, browser }) => {
      const sam = await inDoodle(page, browser);
      await stroke(page);
      await expect.poll(() => inked(sam), { timeout: 20_000 }).toBeGreaterThan(200);
      const alexOnly = await inked(page);
      await stroke(sam, 0.3, 0.7, 0.7, 0.8);
      // (Sam's line has reached the host, who counts it, before Finish.)
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(alexOnly);
      // Night, lined, asked by Sam and agreed: this test's own doodle_done (other tests finish at the same time).
      await sam.bringToFront();
      await sam.getByRole("button", { name: "Paper" }).click();
      await sam.getByRole("button", { name: "Night" }).click();
      await sam.getByRole("button", { name: "Lined" }).click();
      await sam.getByRole("button", { name: "Change the paper" }).click();
      await page.bringToFront();
      await page.locator("[data-ask]").getByRole("button", { name: "Agree" }).click();
      for (const p of [page, sam])
        await expect(
          p.getByText("Changed the paper to Night, lined for both of you"),
        ).toBeVisible();
      await finishBoth(page, sam);
      await page.bringToFront();
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Save" }).click();
      await download;
      const all = async () => (await (await page.request.get(STATS)).json()) as Event[];
      let booth = "";
      await expect
        .poll(
          async () => {
            const done = (await all()).filter(
              (e) => e.event === "doodle_done" && e.properties?.paper === "night-lined",
            );
            booth = String(done.at(-1)?.properties?.booth ?? "");
            return done.length;
          },
          { timeout: 15_000 },
        )
        .toBeGreaterThan(0);
      const ofBooth = async () => (await all()).filter((e) => e.properties?.booth === booth);
      // (Each event is sent on its own: Save's may land after the last look's.)
      await expect
        .poll(
          async () =>
            (await ofBooth()).some(
              (e) => e.event === "keepsake_saved" && e.properties?.format === "picture",
            ),
          { timeout: 15_000 },
        )
        .toBe(true);
      const mine = await ofBooth();
      const done = mine.filter((e) => e.event === "doodle_done");
      expect(done).toHaveLength(1);
      expect(done[0]!.properties).toMatchObject({
        actions: "1-1",
        pictures: "0-0",
        paper: "night-lined",
        clears: 0,
      });
      expect([0, 1, 2]).toContain(done[0]!.properties?.minutes);
      expect(mine.filter((e) => e.event === "activity_started")).not.toHaveLength(0);
      expect(
        mine.filter((e) => e.event === "activity_finished").map((e) => e.properties?.activity),
      ).toContain("draw");
      // Nothing about the drawing, the room or who: no colours, codes or names in any of them.
      const text = JSON.stringify(mine);
      expect(text).not.toMatch(/#[0-9a-f]{6}/i);
      expect(text).not.toContain("Alex");
      expect(text).not.toContain("Sam");
      await sam.context().close();
    },
  );
});
