import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #91 Doodle in real browsers (docs/specs/91-doodle-wand-outline.md): draw, select it all with the magic wand,
 * Delete, then the paint bucket on the blank page: the page is exactly the fill colour, no outline of the old lines
 * (the owner's bug, playing live). Chrome only on CI (@game, #75's lanes).
 */
test.use(laptopSize); // #84 P10: 1280 × 800

// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));

const sheet = (p: Page) => p.getByLabel("The page you both draw on");

/** Alex makes a room, Sam joins in a browser of their own, both pick Doodle and press Ready: the page. */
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
  for (const p of [page, sam])
    await expect(p.getByRole("radio", { name: /^Doodle/ })).toBeChecked();
  for (const p of [page, sam]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  for (const p of [page, sam])
    await expect(
      p.getByTestId("doodle"),
      "Doodle's drawing connection never connected",
    ).toHaveAttribute("data-e2e-link", "connected", { timeout: 20_000 });
  return sam;
}

async function onPage(p: Page, fx: number, fy: number) {
  const box = await sheet(p).boundingBox();
  if (!box) throw new Error("no page");
  return [box.x + box.width * fx, box.y + box.height * fy] as const;
}

async function stroke(p: Page, x0: number, y0: number, x1: number, y1: number) {
  await p.bringToFront();
  await p.mouse.move(...(await onPage(p, x0, y0)));
  await p.mouse.down();
  for (let k = 1; k <= 12; k++)
    await p.mouse.move(...(await onPage(p, x0 + ((x1 - x0) * k) / 12, y0 + ((y1 - y0) * k) / 12)));
  await p.mouse.up();
}

async function tap(p: Page, fx: number, fy: number) {
  await p.bringToFront();
  await p.mouse.click(...(await onPage(p, fx, fy)));
}

/** The page as the screen shows it: how many pixels aren't exactly `hex` (fully opaque, as the paper makes them). */
async function notExactly(p: Page, hex: string) {
  await p.bringToFront();
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return p.evaluate((hex) => {
    const c = document.querySelector<HTMLCanvasElement>("canvas[data-page]")!;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] !== r || d[i + 1] !== g || d[i + 2] !== b) n++;
    return n;
  }, hex);
}

/** Your brush's colour, from its button ("Brush (#RRGGBB, size N)"). */
async function brushHex(p: Page) {
  const label = await p.getByRole("button", { name: /^Brush \(/ }).getAttribute("aria-label");
  return /#[0-9A-F]{6}/i.exec(label ?? "")![0].toLowerCase();
}

test.describe("#91 Doodle, the magic wand and the bucket", { tag: ["@draw", "@game"] }, () => {
  test("P1, P2: draw, select it all with the wand, Delete, fill: the page is exactly the fill colour, no outline", async ({
    page,
    browser,
  }) => {
    const sam = await inDoodle(page, browser);
    // Red, Thin: the line the browsers leave dust of (measured: full red at opacity 1 or 2 of 255).
    await page.getByRole("button", { name: /^Brush \(/ }).click();
    await page.getByRole("button", { name: "Red", exact: true }).click();
    await page.getByRole("group", { name: "Brush sizes" }).getByRole("button", { name: /Thin/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("group", { name: "Brush sizes" })).toHaveCount(0);
    // A slanted, closed shape and a line across it: one drawing, joined.
    await stroke(page, 0.45, 0.2, 0.9, 0.35);
    await stroke(page, 0.9, 0.35, 0.75, 0.85);
    await stroke(page, 0.75, 0.85, 0.4, 0.6);
    await stroke(page, 0.4, 0.6, 0.45, 0.2);
    await stroke(page, 0.45, 0.2, 0.75, 0.85);
    const fill = await brushHex(page);
    await expect.poll(() => notExactly(sam, "#ffffff"), { timeout: 20_000 }).toBeGreaterThan(1000);
    // The wand on the line, Delete, and Esc (so the bucket isn't kept inside the selection).
    await page.keyboard.press("w");
    await tap(page, 0.6, 0.525); // (the middle of the line across)
    await page.keyboard.press("Delete");
    await page.keyboard.press("Escape");
    for (const p of [page, sam])
      await expect.poll(() => notExactly(p, "#ffffff"), { timeout: 20_000 }).toBe(0);
    // The bucket on the blank page: every pixel the fill's colour, on both screens.
    await page.keyboard.press("g");
    await tap(page, 0.1, 0.1);
    for (const p of [page, sam])
      await expect.poll(() => notExactly(p, fill), { timeout: 20_000 }).toBe(0);
    await sam.context().close();
  });
});
