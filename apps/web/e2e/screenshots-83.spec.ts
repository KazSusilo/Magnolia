import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * Progress screenshots of #83 (Doodle goes live): the home page, /doodle at moments of its loop, and the lobby (All
 * and Co-op with Doodle picked by you both; your partner's pick); light and dark; 1280 × 800, 1200 × 800 and a phone.
 * Named as the mockup's (exp/doodle-mockups, round 8: home, page, page-turn, page-done, page-ripple, lobby,
 * lobby-partner) for the fidelity check. Not a test: skipped unless asked.
 *   SCREENSHOTS=<folder> pnpm exec playwright test screenshots-83 --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");
test.setTimeout(600_000);

const SIZES = {
  desk: { width: 1280, height: 800 },
  d1200: { width: 1200, height: 800 },
  phone: { width: 390, height: 844 },
} as const;
const THEMES = ["light", "dark"] as const;
type Size = keyof typeof SIZES;
type Theme = (typeof THEMES)[number];

async function open(browser: Browser, size: Size, theme: Theme) {
  const context = await browser.newContext({
    viewport: SIZES[size],
    // (A phone's screen at 2x, as the mockup's pictures.)
    deviceScaleFactor: size === "phone" ? 2 : 1,
    colorScheme: theme,
    permissions: ["camera", "microphone"],
  });
  await silence(context);
  return { context, page: await context.newPage() };
}
const shot = (p: Page, name: string, fullPage = false) =>
  p.screenshot({ path: `${dir}/${name}.png`, fullPage });

for (const theme of THEMES)
  for (const size of Object.keys(SIZES) as Size[])
    test(`home ${size} ${theme}`, async ({ browser }) => {
      const { context, page } = await open(browser, size, theme);
      await page.goto("/");
      await page.waitForTimeout(800);
      await shot(page, `home-${size}-${theme}`, size === "phone");
      await context.close();
    });

/** The loop's moments (ms into it, on the fake clock): drawing; the photo pasted; turned; the finished piece; Clear. */
const MOMENTS: Array<[string, number]> = [
  ["drawing", 4_000],
  ["page", 8_800],
  ["turn", 11_000],
  ["done", 17_000],
  ["ripple", 19_680],
];
for (const theme of THEMES)
  for (const size of Object.keys(SIZES) as Size[])
    test(`page ${size} ${theme}`, async ({ browser }) => {
      for (const [name, ms] of MOMENTS) {
        const { context, page } = await open(browser, size, theme);
        // (The clock stopped before the page opens, so the picture's ticks are exactly the fake clock's.)
        await page.clock.install({ time: 0 });
        await page.clock.pauseAt(1_000);
        await page.goto("/doodle");
        await expect(page.getByTestId("doodle-picture")).toHaveAttribute("data-tick", "0");
        await page.clock.runFor(ms);
        const pic = page.getByTestId("doodle-picture");
        await expect(pic).toHaveAttribute("data-tick", String(Math.floor(ms / 40) * 40));
        await shot(page, `page-${name}-${size}-${theme}`, size === "phone");
        await context.close();
      }
    });

/** The real lobby: two people, both cameras on; Doodle picked by you both in All and in Co-op; your partner's pick. */
for (const theme of THEMES)
  for (const size of Object.keys(SIZES) as Size[])
    test(`lobby ${size} ${theme}`, async ({ browser }) => {
      const a = await open(browser, size, theme);
      const s = await open(browser, size, theme);
      const code = await createBooth(a.page, "Alex");
      await joinBooth(s.page, code, "Sam");
      await expect(a.page.getByTestId("room-status")).toHaveText("Sam is here!");
      for (const p of [a.page, s.page])
        await p.getByRole("button", { name: "Turn on camera" }).click();
      await s.page.getByRole("radio", { name: /^Doodle/ }).click();
      await expect(a.page.getByRole("radio", { name: /^Doodle/ })).toHaveAccessibleName(
        /Sam's pick/,
      );
      await a.page.waitForTimeout(1500);
      await shot(a.page, `lobby-partner-${size}-${theme}`);
      await a.page.getByRole("radio", { name: /^Doodle/ }).click();
      await expect(a.page.getByTestId("pick-panel")).toContainText("You both picked");
      await a.page.waitForTimeout(500);
      await shot(a.page, `lobby-all-${size}-${theme}`);
      await a.page.getByRole("tab", { name: /^Co-op/ }).click();
      await a.page.waitForTimeout(500);
      await shot(a.page, `lobby-${size}-${theme}`);
      await a.context.close();
      await s.context.close();
    });

/**
 * #83's end, as the mockup's round 8: Finish pressed (yours: "finish"; your partner's: "ask-finish"), the last look
 * ("done"), Keep drawing pressed ("done-keep"), and your partner's pick ("done-partner"). Two people, cameras on, a
 * line drawn by each.
 */
for (const theme of THEMES)
  for (const size of Object.keys(SIZES) as Size[])
    test(`end ${size} ${theme}`, async ({ browser }) => {
      const a = await open(browser, size, theme);
      const s = await open(browser, size, theme);
      const code = await createBooth(a.page, "Alex");
      await joinBooth(s.page, code, "Sam");
      await expect(a.page.getByTestId("room-status")).toHaveText("Sam is here!");
      for (const p of [a.page, s.page])
        await p.getByRole("button", { name: "Turn on camera" }).click();
      for (const p of [a.page, s.page]) await p.getByRole("radio", { name: /^Doodle/ }).click();
      for (const p of [a.page, s.page]) {
        await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
        await p.getByRole("button", { name: "Ready" }).click();
      }
      for (const p of [a.page, s.page])
        await expect(p.getByTestId("doodle")).toHaveAttribute("data-e2e-link", "connected", {
          timeout: 20_000,
        });
      const line = async (p: Page, y: number) => {
        const box = (await p.getByLabel("The page you both draw on").boundingBox())!;
        await p.bringToFront();
        await p.mouse.move(box.x + box.width * 0.2, box.y + box.height * y);
        await p.mouse.down();
        for (let i = 1; i <= 12; i++)
          await p.mouse.move(
            box.x + box.width * (0.2 + i * 0.05),
            box.y + box.height * (y + (i % 3) * 0.03),
            { steps: 2 },
          );
        await p.mouse.up();
      };
      await line(a.page, 0.35);
      await line(s.page, 0.6);
      await a.page.waitForTimeout(800);
      await a.page.bringToFront();
      await a.page.getByRole("button", { name: "Finish" }).click();
      await expect(a.page.getByText(/to agree to finish/)).toBeVisible();
      await a.page.waitForTimeout(400);
      await shot(a.page, `finish-${size}-${theme}`);
      await s.page.bringToFront();
      await expect(s.page.locator("[data-ask]")).toContainText("Alex wants to finish");
      await s.page.waitForTimeout(400);
      await shot(s.page, `ask-finish-${size}-${theme}`);
      await s.page.locator("[data-ask]").getByRole("button", { name: "Agree" }).click();
      for (const p of [a.page, s.page])
        await expect(p.getByRole("img", { name: "What you drew together" })).toBeVisible();
      await a.page.bringToFront();
      await a.page.waitForTimeout(600);
      await shot(a.page, `done-${size}-${theme}`);
      await a.page.getByRole("button", { name: "Keep drawing" }).click();
      await expect(a.page.getByRole("button", { name: "Not yet" })).toBeVisible();
      await a.page.waitForTimeout(400);
      await shot(a.page, `done-keep-${size}-${theme}`);
      await s.page.bringToFront();
      await expect(s.page.getByText("Alex wants to keep drawing")).toBeVisible();
      await s.page.waitForTimeout(400);
      await shot(s.page, `done-partner-${size}-${theme}`);
      await a.context.close();
      await s.context.close();
    });
