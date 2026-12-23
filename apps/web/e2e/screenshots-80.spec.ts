import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * Progress screenshots of #80 (Doodle part 1), on the website's preview copy (Doodle switched on): the lobby with
 * Doodle picked, a blank page, a page both have drawn on, the brush's pop-over, the eraser's; light and dark; 1280 × 800,
 * 1200 × 800 and a phone. Not a test: skipped unless asked.
 *   SCREENSHOTS=<folder> pnpm exec playwright test screenshots-80 --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");
test.setTimeout(600_000);
test.use({ baseURL: "http://127.0.0.1:3102" });

const SIZES = {
  "1280": { width: 1280, height: 800 },
  "1200": { width: 1200, height: 800 },
  phone: { width: 390, height: 844 },
} as const;
const THEMES = ["light", "dark"] as const;
type Size = keyof typeof SIZES;
type Theme = (typeof THEMES)[number];

async function open(browser: Browser, size: Size, theme: Theme) {
  const context = await browser.newContext({
    viewport: SIZES[size],
    colorScheme: theme,
    permissions: ["camera", "microphone"],
  });
  await silence(context);
  return { context, page: await context.newPage() };
}
const shot = (p: Page, name: string) => p.screenshot({ path: `${dir}/${name}.png` });
const sheet = (p: Page) => p.getByLabel("The page you both draw on");

async function stroke(p: Page, x0: number, y0: number, x1: number, y1: number) {
  const box = (await sheet(p).boundingBox())!;
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  await p.mouse.move(...at(x0, y0));
  await p.mouse.down();
  for (let k = 1; k <= 16; k++) {
    const t = k / 16;
    await p.mouse.move(
      ...at(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * 0.08),
    );
  }
  await p.mouse.up();
}

for (const theme of THEMES)
  for (const size of Object.keys(SIZES) as Size[])
    test(`Doodle, ${theme}, ${size}`, async ({ browser }) => {
      const alex = await open(browser, size, theme);
      const sam = await open(browser, "1280", theme);
      const code = await createBooth(alex.page, "Alex");
      await joinBooth(sam.page, code, "Sam");
      await expect(alex.page.getByTestId("room-status")).toHaveText("Sam is here!");
      for (const p of [alex.page, sam.page])
        await p.getByRole("radio", { name: /^Doodle/ }).click();
      await alex.page.waitForTimeout(600);
      await shot(alex.page, `lobby-${theme}-${size}`);
      for (const p of [alex.page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
      for (const p of [alex.page, sam.page]) await expect(sheet(p)).toBeVisible();
      await alex.page.waitForTimeout(800);
      await shot(alex.page, `blank-${theme}-${size}`);
      await stroke(alex.page, 0.2, 0.3, 0.6, 0.4);
      await stroke(sam.page, 0.3, 0.7, 0.8, 0.6);
      await alex.page.waitForTimeout(800);
      await shot(alex.page, `drawn-${theme}-${size}`);
      // (The brush is picked already: one tap opens its pop-over; a second would close it.)
      await alex.page.getByRole("button", { name: /^Brush \(/ }).click();
      await alex.page.waitForTimeout(400);
      await shot(alex.page, `brush-${theme}-${size}`);
      // The eraser's own sizes: the first tap picks it, the next opens them.
      await alex.page.getByRole("button", { name: /^Eraser/ }).click();
      await alex.page.getByRole("button", { name: /^Eraser/ }).click();
      await alex.page.waitForTimeout(400);
      await shot(alex.page, `eraser-${theme}-${size}`);
      await sam.context.close();
      await alex.context.close();
    });
