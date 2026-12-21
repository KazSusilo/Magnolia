import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * Progress screenshots of #69 (Stacked's screens), at the moments the fidelity review compares with the mockup, in
 * light and dark, at 1280 × 800 and 1200 × 800. Real play on real servers: the count is read off the pile while it
 * shows, so each outcome is played for. Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/69-stacked-screens pnpm exec playwright test screenshots-69 --project=chromium
 * (DRAW=1 also plays a whole game of 60 s rounds for a draw: about 11 minutes each.)
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

const SIZES = [
  { width: 1280, height: 800 },
  { width: 1200, height: 800 },
] as const;
const THEMES = ["light", "dark"] as const;

async function together(browser: Browser, size: { width: number; height: number }, theme: string) {
  const people: Page[] = [];
  for (const name of ["Alex", "Sam"]) {
    const context = await browser.newContext({
      viewport: size,
      colorScheme: theme as "light" | "dark",
      permissions: ["camera", "microphone"],
    });
    await silence(context);
    people.push(await context.newPage());
    void name;
  }
  const [alex, sam] = people as [Page, Page];
  const code = await createBooth(alex, "Alex");
  await joinBooth(sam, code, "Sam");
  await expect(alex.getByTestId("room-status")).toHaveText("Sam is here!");
  // Both cameras on (the test camera), as on a real date.
  for (const p of people) await p.getByRole("button", { name: "Turn on camera" }).click();
  for (const p of people) await p.getByRole("radio", { name: /^Stacked/ }).click();
  for (const p of people) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  for (const p of people) await expect(p.getByRole("heading", { name: "Stacked" })).toBeVisible();
  return { alex, sam };
}

/** The pile's count, read off it while it shows (every cube is drawn, the hidden ones under others). */
async function cubes(p: Page): Promise<number> {
  await expect(p.getByTestId("cc-showing")).toBeVisible({ timeout: 10_000 });
  return p.getByTestId("cc-showing").locator("[data-cube]").count();
}
const counting = (p: Page) => p.getByTestId("cc-window").getByText("How many cubes?");
async function set(p: Page, n: number, think = 1200) {
  await expect(counting(p)).toBeVisible({ timeout: 15_000 });
  // (A moment to think, as a person would: so the times aren't all 0.0 s.)
  await p.waitForTimeout(think);
  for (let k = 0; k < n; k++) await p.keyboard.press("j");
  await expect(p.getByTestId("count")).toContainText(String(n));
}
const lock = (p: Page) => p.keyboard.press(" ");
async function next(pages: Page[]) {
  for (const p of pages) await p.getByRole("button", { name: /^Next/ }).click();
}

for (const size of SIZES)
  for (const theme of THEMES)
    test(`stacked ${size.width} ${theme}`, async ({ browser, browserName }) => {
      test.skip(browserName !== "chromium", "Chrome only");
      test.setTimeout(DRAWING ? 1_200_000 : 400_000);
      const tag = `${theme}-${size.width}`;
      // (The mouse moved off first: a click left it over where Next appears, darkening it.)
      const shot = async (p: Page, n: string) => {
        await p.mouse.move(1, 1);
        await p.screenshot({ path: `${dir}/${tag}-${n}.png` });
      };
      const { alex, sam } = await together(browser, size, theme);
      const both = [alex, sam];
      await alex.waitForTimeout(600);
      await shot(alex, "01-settings-agree");
      // Differing: Alex wants Hard, on Sam's screen.
      await alex
        .getByRole("group", { name: "Difficulty" })
        .getByRole("button", { name: "Hard", exact: true })
        .click();
      await expect(sam.getByRole("button", { name: "Alex wants Hard" })).toBeVisible();
      await sam.waitForTimeout(500);
      await shot(sam, "02-settings-differ");
      await alex.waitForTimeout(300);
      await alex
        .getByRole("group", { name: "Difficulty" })
        .getByRole("button", { name: "Normal", exact: true })
        .click();
      await expect(sam.getByText("Careful not to blink")).toBeVisible();
      for (const p of both) await p.getByRole("button", { name: "Ready" }).click();

      // Round 1 (in place): the 3-2-1, the pile, counting; Alex perfect and quicker, Sam +2.
      await expect(alex.getByText("Round 1 of 10")).toBeVisible();
      await alex.waitForTimeout(1300);
      await shot(alex, "03-get-ready");
      let n = await cubes(alex);
      await alex.waitForTimeout(1200);
      await shot(alex, "04-pile-in-place");
      await expect(counting(alex)).toBeVisible();
      await alex.waitForTimeout(500);
      await shot(alex, "05-counting");
      await set(alex, n);
      await lock(alex);
      await alex.waitForTimeout(600);
      await shot(alex, "06-counting-locked-in");
      await expect(sam.getByText("Alex locked in")).toBeVisible();
      await sam.waitForTimeout(400);
      await shot(sam, "07-partner-locked-in");
      await set(sam, n + 2);
      await lock(sam);
      await expect(alex.getByTestId("tally")).toHaveCount(2);
      await alex.waitForTimeout(4200);
      await shot(alex, "08-reveal-you-quicker-perfect");
      await shot(sam, "09-reveal-them-quicker-off");
      await next(both);

      // Round 2 (flying): Sam perfect first, Alex −1.
      n = await cubes(alex);
      await alex.waitForTimeout(1500);
      await shot(alex, "10-pile-flying");
      await set(sam, n);
      await lock(sam);
      await set(alex, n - 1);
      await lock(alex);
      await expect(alex.getByTestId("tally")).toHaveCount(2);
      await alex.waitForTimeout(4200);
      await shot(alex, "11-reveal-them-quicker-off");
      await next(both);

      // Rounds 3 to 5: both perfect at the same moment, for a tie (to a tenth of a second).
      let tied = false;
      for (let r = 3; r <= 5; r++) {
        n = await cubes(alex);
        await Promise.all(both.map((p) => set(p, n, 1500)));
        await Promise.all(both.map(lock));
        await expect(alex.getByTestId("tally")).toHaveCount(2);
        await alex.waitForTimeout(4200);
        if (!tied && (await alex.getByTestId("glow").count()) === 2) {
          tied = true;
          await shot(alex, "12-reveal-tie");
        }
        await next(both);
      }
      // Round 6: the pattern.
      n = await cubes(alex);
      await alex.waitForTimeout(450);
      await shot(alex, "13-pile-pattern");
      for (const p of both) await set(p, n);
      for (const p of both) await lock(p);
      await expect(alex.getByTestId("tally")).toHaveCount(2);
      await next(both);
      // Round 7 (flying with a ball); round 8 (in place with a ball).
      for (let r = 7; r <= 8; r++) {
        n = await cubes(alex);
        await alex.waitForTimeout(r === 7 ? 1300 : 900);
        if (r === 8) await shot(alex, "14-pile-balls");
        for (const p of both) await set(p, n);
        for (const p of both) await lock(p);
        await expect(alex.getByTestId("tally")).toHaveCount(2);
        await next(both);
      }
      // Rounds 9 and 10; the last round's reveal, then who won (Alex wins: Sam's a loss).
      for (let r = 9; r <= 10; r++) {
        n = await cubes(alex);
        await set(alex, n);
        await lock(alex);
        await set(sam, n + 1);
        await lock(sam);
        await expect(alex.getByTestId("tally")).toHaveCount(2);
        if (r === 9) await next(both);
      }
      await alex.waitForTimeout(4200);
      await shot(alex, "15-last-round");
      for (const p of both)
        await expect(p.getByRole("heading", { name: /win!|wins!|Draw/ })).toBeVisible({
          timeout: 10_000,
        });
      await alex.waitForTimeout(1200);
      await shot(alex, "16-who-won-win");
      await shot(sam, "17-who-won-loss");

      // A draw: both locked in by the 60 s every round (exactly 60 s each) with the same count.
      if (!DRAWING) return;
      for (const p of both) await p.getByRole("button", { name: "Again" }).click();
      for (const p of both) await expect(p.getByRole("heading", { name: "Stacked" })).toBeVisible();
      for (const p of both) await p.getByRole("button", { name: "Ready" }).click();
      for (let r = 1; r <= 10; r++) {
        await expect(alex.getByText(`Round ${r} of 10`)).toBeVisible({ timeout: 15_000 });
        await expect(alex.getByTestId("tally")).toHaveCount(2, { timeout: 75_000 });
        if (r < 10) await next(both);
      }
      await expect(alex.getByRole("heading", { name: "Draw" })).toBeVisible({ timeout: 15_000 });
      await alex.waitForTimeout(1200);
      await shot(alex, "18-who-won-draw");
    });

const DRAWING = !!process.env.DRAW;
