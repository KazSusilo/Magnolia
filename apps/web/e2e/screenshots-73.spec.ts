import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * Progress screenshots of #73 (Stacked goes live): the home page, its page at several moments of the picture's loop,
 * the lobby (All, Versus, landed on Stacked); light and dark; 1280 × 800, 1200 × 800 and a phone (the lobby
 * at 1,024 × 768 too). With MOCKUP=<url of
 * the owner's running mockup> the same moments of the mockup too (read only), for the fidelity review's side by side.
 * Not a test: skipped unless asked.
 *   SCREENSHOTS=<folder> [MOCKUP=http://127.0.0.1:3001] pnpm exec playwright test screenshots-73 --project=chromium
 */
const dir = process.env.SCREENSHOTS;
const mockup = process.env.MOCKUP;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");
test.setTimeout(600_000);

const SIZES = {
  "1280": { width: 1280, height: 800 },
  "1200": { width: 1200, height: 800 },
  phone: { width: 390, height: 844 },
  // (The lobby's smallest laptop: its list never narrower than 1,024 px, #67.)
  "1024": { width: 1024, height: 768 },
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
const shot = (p: Page, name: string, fullPage = false) =>
  p.screenshot({ path: `${dir}/${name}.png`, fullPage });

for (const theme of THEMES)
  for (const size of ["1280", "1200", "phone"] as Size[])
    test(`home ${size} ${theme}`, async ({ browser }) => {
      for (const [who, base] of [["real", ""], ...(mockup ? [["mockup", mockup]] : [])] as const) {
        const { context, page } = await open(browser, size, theme);
        await page.goto(`${base}/`);
        await page.waitForTimeout(800);
        await shot(page, `home-${size}-${theme}-${who}`, size === "phone");
        await context.close();
      }
    });

/**
 * The page's picture at moments of its loop (its clock ticks every 0.1 s from the page opening; the moments are the
 * fake clock's, then a real second for the animations to settle).
 */
const MOMENTS: Array<[string, number]> = [
  ["321", 1_200],
  ["pile", 3_800],
  ["counting", 6_200],
  ["locked", 7_600],
  ["reveal-even", 13_500],
  ["reveal-odd", 15_600 + 13_500],
];
for (const theme of THEMES)
  for (const size of Object.keys(SIZES) as Size[])
    test(`page ${size} ${theme}`, async ({ browser }) => {
      const pages = [
        ["real", "/stacked"],
        ...(mockup ? [["mockup", `${mockup}/cubes`]] : []),
      ] as const;
      for (const [who, url] of pages)
        for (const [name, ms] of MOMENTS) {
          const { context, page } = await open(browser, size, theme);
          await page.clock.install({ time: 0 });
          await page.goto(url);
          await page.waitForTimeout(500);
          // (The last 4 s in real time, so the sums' animations play as they would.)
          await page.clock.runFor(Math.max(0, ms - 4000));
          await page.clock.resume();
          await page.waitForTimeout(Math.min(ms, 4000));
          await shot(page, `page-${name}-${size}-${theme}-${who}`, size === "phone");
          await context.close();
        }
    });

/** The real lobby: two people, both cameras on; All, Versus, then Random until it lands on Stacked. */
for (const theme of THEMES)
  for (const size of ["1280", "1200", "1024", "phone"] as Size[])
    test(`lobby ${size} ${theme}`, async ({ browser }) => {
      const a = await open(browser, size, theme);
      const s = await open(browser, size, theme);
      const code = await createBooth(a.page, "Alex");
      await joinBooth(s.page, code, "Sam");
      await expect(a.page.getByTestId("room-status")).toHaveText("Sam is here!");
      for (const p of [a.page, s.page])
        await p.getByRole("button", { name: "Turn on camera" }).click();
      await a.page.waitForTimeout(1500);
      await shot(a.page, `lobby-all-${size}-${theme}-real`);
      await a.page.getByRole("tab", { name: /^Versus/ }).click();
      await a.page.waitForTimeout(500);
      await shot(a.page, `lobby-versus-${size}-${theme}-real`);
      const title = a.page.getByTestId("pick-panel").getByRole("heading");
      for (let i = 0; i < 40; i++) {
        const before = (await title.textContent())!;
        if (before.includes("Stacked")) break;
        await a.page.getByRole("button", { name: "Random" }).click();
        await expect(title).not.toHaveText(before, { timeout: 6000 });
        await a.page.waitForTimeout(700);
      }
      await expect(title).toContainText("Stacked");
      await a.page.waitForTimeout(800);
      await shot(a.page, `lobby-landed-${size}-${theme}-real`);
      await a.context.close();
      await s.context.close();
      if (mockup) {
        const m = await open(browser, size, theme);
        await m.page.goto(`${mockup}/mockup/cubes/lobby`);
        await m.page.waitForTimeout(1500);
        await shot(m.page, `lobby-all-${size}-${theme}-mockup`);
        await m.context.close();
      }
    });
