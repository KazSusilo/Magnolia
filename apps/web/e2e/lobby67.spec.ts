import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #67 the lobby: Versus and Co-op, Random in the open tab, the cards as wide as the cameras, in real browsers
 * (tests written from docs/specs/67-lobby-versus-coop.md P2–P4 before the code): two people, real servers, no
 * seeded state. The spec's numbers: fits 1280 × 800, never narrower than 1,024 px, two columns from 1,536 px wide.
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)
// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));

async function together(page: Page, browser: Browser, size = { width: 1280, height: 800 }) {
  await page.setViewportSize(size);
  const code = await createBooth(page, "Alex");
  const context = await browser.newContext({ viewport: size });
  await silence(context);
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  for (const p of [page, sam])
    await expect(p.getByTestId("pick-panel")).toContainText("You both picked");
  return { sam, context };
}
const height = (p: Page) =>
  p.evaluate(() => ({ page: document.documentElement.scrollHeight, window: window.innerHeight }));
/** The two cameras' widths, rounded (#20 P4). */
const tileWidths = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('section[aria-label="Booth"] [data-role]')].map(
      (t) => Math.round(t.getBoundingClientRect().width),
    ),
  );
const box = async (p: Page, id: string) => (await p.getByTestId(id).boundingBox())!;
const openTab = (p: Page) => p.getByRole("tab", { selected: true });
/**
 * The room left under the cards (the page is never shorter than the window, so its height can't say): the window's
 * bottom less the cards' bottom and the page's own padding and margins below them. Negative: it scrolls.
 */
async function spare(p: Page): Promise<number> {
  return p.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('[data-testid="pick-panel"]')!;
    const list = document.querySelector<HTMLElement>('[data-testid="pick-list"]')!;
    const bottom = Math.max(
      panel.getBoundingClientRect().bottom,
      list.getBoundingClientRect().bottom,
    );
    let below = 0;
    for (let el = panel.parentElement; el; el = el.parentElement) {
      const cs = getComputedStyle(el);
      below +=
        parseFloat(cs.paddingBottom) +
        parseFloat(cs.marginBottom) +
        parseFloat(cs.borderBottomWidth);
    }
    return window.innerHeight - bottom - below;
  });
}

/** #67 P2 at a laptop's size, together: the tabs and Random on their row; the page no taller than the window. */
async function tabsRowAndFits(page: Page, size: { width: number; height: number }) {
  await expect(page.getByRole("tablist")).toBeVisible();
  await expect(page.getByRole("button", { name: "Random" })).toBeVisible();
  await expect(page.getByTestId("pick-panel").getByRole("button", { name: "Random" })).toHaveCount(
    0,
  );
  // (Random on the same row as the tabs, at its right end, above the list and the panel.)
  const tabs = (await page.getByRole("tablist").boundingBox())!;
  const random = (await page.getByRole("button", { name: "Random" }).boundingBox())!;
  const list = await box(page, "pick-list");
  const panel = await box(page, "pick-panel");
  expect(Math.abs(random.y + random.height / 2 - (tabs.y + tabs.height / 2))).toBeLessThan(4);
  expect(random.y + random.height).toBeLessThanOrEqual(list.y);
  expect(Math.abs(random.x + random.width - (panel.x + panel.width))).toBeLessThan(2);
  // The mockup's page: up to 90 rem (1,440 px) wide, centred; its top bar 12 px from the top and the sides.
  const bar = (await page.getByRole("banner").boundingBox())!;
  const side = Math.max(0, (size.width - 1440) / 2) + 12;
  expect(Math.abs(bar.x - side)).toBeLessThan(1);
  expect(Math.abs(bar.width - (Math.min(size.width, 1440) - 24))).toBeLessThan(1);
  expect(Math.abs(bar.y - 12)).toBeLessThan(1);
  const h = await height(page);
  const room = await spare(page);
  console.log(
    `#67 at ${size.width} × ${size.height}: page ${h.page} of ${h.window}; the lobby ${h.window - room} tall`,
  );
  expect(h.page).toBeLessThanOrEqual(h.window);
  expect(room).toBeGreaterThanOrEqual(0);
}
/** P2's sizes (#84 step 4: checked inside P3's tests). */
const P2_SIZES = ["1280×800", "1440×900", "1920×1080"];

test.describe("P2: the tabs' row, and the whole lobby fits with no scrolling", () => {
  // (#84 step 4: the tabs' row and the page's fit, at 1280 × 800, 1440 × 900 and 1920 × 1080 together, are checked in
  // P3's test at those sizes, the same two-person lobby: `tabsRowAndFits`.)
  test("1280 × 800: the cameras as big as the rest allows (under 1 rem to spare), at least 385 wide each and the same alone and together (#20 P4); alone it fits too", async ({
    page,
    browser,
  }, info) => {
    test.skip(info.project.name === "iphone", "a laptop's size");
    await createBooth(page, "Alex");
    await expect(page.getByRole("tablist")).toBeVisible();
    const alone = await height(page);
    expect(alone.page).toBeLessThanOrEqual(alone.window);
    expect(await spare(page)).toBeGreaterThanOrEqual(0);
    // #20 P4 (#84 list 2: was lobby.spec's own test): the two cameras at least 385 wide each, alone, and the same
    // together (below).
    const aloneTiles = await tileWidths(page);
    expect(aloneTiles).toHaveLength(2);
    for (const w of aloneTiles) expect(w).toBeGreaterThanOrEqual(385);
    await page.close();
    const mine = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await silence(mine);
    const p2 = await mine.newPage();
    const { context, sam } = await together(p2, browser);
    expect(await tileWidths(p2)).toEqual(aloneTiles);
    // Every pick (the panel's words differ in length) and while you differ ("Sam is looking at …"): it fits.
    let least = Infinity;
    for (const [mine, theirs] of [
      ["Photobooth", "Photobooth"],
      ["Colour Match", "Colour Match"],
      ["Suit Yourself", "Suit Yourself"],
      ["Dialed In", "Dialed In"],
      // (#73: Stacked, sixth in the list.)
      ["Stacked", "Stacked"],
      ["Suit Yourself", "Dialed In"],
    ] as const) {
      await p2.getByRole("radio", { name: new RegExp(`^${mine}`) }).click();
      await sam.getByRole("radio", { name: new RegExp(`^${theirs}`) }).click();
      await expect(p2.getByRole("radio", { name: new RegExp(`^${theirs}`) })).toHaveAttribute(
        theirs === mine ? "aria-checked" : "aria-label",
        theirs === mine ? "true" : /Sam's pick/,
      );
      const s = await spare(p2);
      console.log(`#67 spare at 1280 × 800 (${mine} / ${theirs}): ${s} px`);
      expect(s).toBeGreaterThanOrEqual(0);
      least = Math.min(least, s);
    }
    // As big as the rest allows: under 1 rem to spare in the tallest of them.
    expect(least).toBeLessThan(16);
    const cams = await box(p2, "lobby-cameras");
    console.log(`#67 cameras at 1280 × 800: ${cams.width} × ${cams.height}`);
    // (About 405 × 304 each: two 4:3 cameras and the 1 rem between them.)
    expect(cams.width).toBeGreaterThan(2 * 380 + 16);
    await context.close();
    await mine.close();
  });
});

test.describe("P3: the cards as wide as the cameras", () => {
  const SIZES = [
    { width: 1200, height: 800 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    // (Either side of 1,536 px wide; and wide but short laptops, review: the 2:3 split on the narrowest cards.)
    { width: 1535, height: 1080 },
    { width: 1536, height: 1080 },
    { width: 1536, height: 864 },
    { width: 1600, height: 900 },
    { width: 1920, height: 1080 },
  ];
  // (#84 list 2: one two-person lobby, its window resized to each size in turn, instead of a new lobby per size.)
  test(`${SIZES.map((s) => `${s.width} × ${s.height}`).join(", ")}: the list and panel as wide as the cameras, never under 1,024 px; no name cut short; P2 at ${P2_SIZES.join(", ")}: the tabs and Random on their row, the page no taller than the window`, async ({
    page,
    browser,
  }, info) => {
    test.skip(info.project.name === "iphone", "a laptop's sizes");
    const { context } = await together(page, browser, SIZES[0]);
    for (const size of SIZES)
      await test.step(`${size.width} × ${size.height}`, async () => {
        await page.setViewportSize(size);
        // (Two frames: the page laid out again at its new size.)
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        const cams = await box(page, "lobby-cameras");
        const list = await box(page, "pick-list");
        const panel = await box(page, "pick-panel");
        const left = list.x;
        const right = panel.x + panel.width;
        const width = right - left;
        const page_ = await page.evaluate(() => document.documentElement.clientWidth);
        console.log(`#67 at ${size.width}: cameras ${cams.width}, cards ${width}`);
        if (cams.width >= 1024) {
          expect(Math.abs(left - cams.x)).toBeLessThan(2);
          expect(Math.abs(right - (cams.x + cams.width))).toBeLessThan(2);
        } else {
          expect(Math.abs(width - Math.min(1024, page_ - 64))).toBeLessThan(2);
          // (Centred under the cameras.)
          expect(Math.abs(left + width / 2 - (cams.x + cams.width / 2))).toBeLessThan(2);
        }
        expect(width).toBeGreaterThanOrEqual(Math.min(1024, page_ - 64) - 1);
        // From 1,536 px wide: the list 2 parts to the panel's 3, two columns of pills (6 in All since #73); below, one.
        const pills = page.getByTestId("pick-list").getByRole("radio");
        await expect(pills).toHaveCount(6);
        const xs = new Set<number>();
        for (let i = 0; i < 6; i++) xs.add(Math.round((await pills.nth(i).boundingBox())!.x));
        // (Only when the cards are wider than the minimum too: 68 rem, 1,088 px; spec Changes.)
        if (size.width >= 1536 && width >= 1088) {
          expect(xs.size).toBe(2);
          expect(Math.abs(list.width / panel.width - 2 / 3)).toBeLessThan(0.02);
        } else {
          expect(xs.size).toBe(1);
        }
        // Names never cut short.
        const cut = await page
          .getByTestId("pick-list")
          .locator('[role="radio"] span.truncate')
          .evaluateAll((spans) =>
            spans.filter((s) => s.scrollWidth > s.clientWidth).map((s) => s.textContent),
          );
        expect(cut).toEqual([]);
        if (P2_SIZES.includes(`${size.width}×${size.height}`)) await tabsRowAndFits(page, size);
      });
    await context.close();
  });
});

test.describe("P4: Random picks from the open tab and stays in it", () => {
  test(
    "Random in Co-op lands on a Co-op one for you both (the Photobooth or, since #83, Doodle); your partner's screen goes to Co-op too, and stays; then Random in Versus lands on a Versus one, and you stay in Versus",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      test.setTimeout(60_000);
      const { sam, context } = await together(page, browser);
      // (You both move to Dialed In first, so the landing shows.)
      for (const p of [page, sam]) await p.getByRole("radio", { name: /^Dialed In/ }).click();
      await expect(page.getByTestId("pick-panel")).toContainText("You both picked");
      await page.getByRole("tab", { name: /Co-op/ }).click();
      await expect(sam.getByRole("tab", { name: /^All/ })).toHaveAttribute("aria-selected", "true");
      await page.waitForTimeout(3100);
      await page.getByRole("button", { name: "Random" }).click();
      await expect(openTab(sam)).toHaveText(/Co-op/);
      const status = page.getByRole("status", { name: "Random" });
      await expect(status).toHaveText(/^Random picked (Photobooth|Doodle) for you both$/, {
        timeout: 6000,
      });
      const landed = /Doodle/.test((await status.textContent())!) ? "Doodle" : "Photobooth";
      for (const p of [page, sam]) {
        await expect(p.getByRole("status", { name: "Random" })).toHaveText(
          `Random picked ${landed} for you both`,
          { timeout: 6000 },
        );
        await expect(p.getByRole("radio", { name: new RegExp(`^${landed}`) })).toHaveAttribute(
          "aria-checked",
          "true",
        );
        await expect(openTab(p)).toHaveText(/Co-op/);
      }
      // Random in Versus lands on a Versus one, and you stay in Versus (#84 list 2: was its own test, the same room).
      // (One roll per room every 3 s, #30 P17: past it first.)
      await page.waitForTimeout(3100);
      await page.getByRole("tab", { name: /Versus/ }).click();
      await page.getByRole("button", { name: "Random" }).click();
      for (const p of [page, sam]) {
        await expect(p.getByRole("status", { name: "Random" })).toHaveText(
          /^Random picked (Colour Match|Suit Yourself|Dialed In|Stacked) for you both$/,
          { timeout: 6000 },
        );
        await expect(openTab(p)).toHaveText(/Versus/);
      }
      await context.close();
    },
  );
});
