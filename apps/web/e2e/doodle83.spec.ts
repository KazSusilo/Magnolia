import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #83 Doodle part 3 in real browsers (docs/specs/83-doodle-live.md, written before the screen was joined up): Clear
 * and Paper asked over the direct channel and agreed by the other person; Not now drops it on both. Two people, real
 * servers, no camera. @game: Chrome only (#75's lanes).
 *
 * (The base URL is read as doodle80.spec.ts reads it at the moment: the preview copy, until going live moves Doodle's
 * tests onto the normal one.)
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));

const sheet = (p: Page) => p.getByLabel("The page you both draw on");

/** Alex makes a room, Sam joins in their own browser, both pick Doodle and press Ready, and the pages connect. */
async function inDoodle(page: Page, browser: Browser) {
  const code = await createBooth(page, "Alex");
  const own = await browser.browserType().launch();
  const context = await own.newContext({ viewport: { width: 1280, height: 800 } });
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
    // (Clear and Paper come on once you're both caught up.)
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

/** The saved picture (P13), and the colour of its top-left pixel (the paper). */
async function save(p: Page) {
  await p.bringToFront();
  const download = p.waitForEvent("download");
  await p.getByRole("button", { name: "Save as picture" }).click();
  const file = await download;
  const { readFile } = await import("node:fs/promises");
  const bytes = await readFile(await file.path());
  const corner = await p.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const img = await createImageBitmap(new Blob([bin], { type: "image/png" }));
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const [r, gg, b] = g.getImageData(3, 3, 1, 1).data;
    return `#${[r, gg, b].map((v) => v!.toString(16).padStart(2, "0")).join("")}`;
  }, bytes.toString("base64"));
  return { bytes, corner };
}

test.describe("#83 Doodle: Clear and Paper need both of you", { tag: "@draw" }, () => {
  test(
    "P21: Not now drops the request on both screens, nothing changes; P21, P22: Clear asked by one, agreed by the other: the page is empty on both (#84: one room)",
    { tag: "@game" },
    async ({ page, browser }) => {
      const sam = await inDoodle(page, browser);
      await stroke(page);
      await stroke(sam, 0.3, 0.7, 0.7, 0.8);
      await expect.poll(() => inked(sam), { timeout: 20_000 }).toBeGreaterThan(200);
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(200);
      // Not now (#84 list 2: was its own test): Sam asks, Alex says Not now; the request is gone on both screens and
      // the page keeps its ink.
      await sam.bringToFront();
      await sam.getByRole("button", { name: "Clear the page" }).click();
      await page.bringToFront();
      const notNow = page.locator("[data-ask]");
      await expect(notNow).toContainText("Sam wants to clear the page");
      await notNow.getByRole("button", { name: "Not now" }).click();
      await expect(page.locator("[data-ask]")).toHaveCount(0);
      await sam.bringToFront();
      await expect(sam.getByText(/Waiting for Alex/)).toHaveCount(0);
      expect(await inked(sam)).toBeGreaterThan(100);
      expect(await inked(page)).toBeGreaterThan(100);
      // Clear: Alex asks, Sam agrees.
      await page.bringToFront();
      await page.getByRole("button", { name: "Clear the page" }).click();
      await expect(page.getByText("Waiting for Sam to agree to clear the page")).toBeVisible();
      await sam.bringToFront();
      const ask = sam.locator("[data-ask]");
      await expect(ask).toContainText("Alex wants to clear the page");
      await ask.getByRole("button", { name: "Agree" }).click();
      for (const p of [page, sam]) {
        await expect(p.getByText("Cleared for both of you")).toBeVisible();
        await expect.poll(() => inked(p), { timeout: 10_000 }).toBe(0);
      }
      await expect(page.getByText(/Waiting for Sam/)).toHaveCount(0);
      await sam.context().close();
    },
  );

  test(
    "P21, P23: Paper asked and agreed: the same paper on both saved pictures",
    { tag: "@game" },
    async ({ page, browser }) => {
      const sam = await inDoodle(page, browser);
      await sam.bringToFront();
      await sam.getByRole("button", { name: "Paper" }).click();
      await sam.getByRole("button", { name: "Night" }).click();
      await sam.getByRole("button", { name: "Grid" }).click();
      await sam.getByRole("button", { name: "Change the paper" }).click();
      await expect(
        sam.getByText("Waiting for Alex to agree to change the paper to Night, grid"),
      ).toBeVisible();
      await page.bringToFront();
      const ask = page.locator("[data-ask]");
      await expect(ask).toContainText("Sam wants to change the paper to Night, grid");
      await ask.getByRole("button", { name: "Agree" }).click();
      for (const p of [page, sam])
        await expect(p.getByText("Changed the paper to Night, grid for both of you")).toBeVisible();
      const [a, b] = [await save(page), await save(sam)];
      expect(a.corner).toBe("#211c38");
      expect(b.corner).toBe("#211c38");
      expect(Buffer.compare(a.bytes, b.bytes)).toBe(0);
      await sam.context().close();
    },
  );

  // (#84 list 2: Not now is checked in the Clear test's room, above.)
});
