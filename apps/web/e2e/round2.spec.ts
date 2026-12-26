import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, startPhotobooth, test } from "./fixtures";

/**
 * #30 round 2 (P23-P25, P30), in real browsers: where things sit (tests written from docs/specs/30-ui-revamp.md
 * before the code). Laptop size.
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

async function together(page: Page, browser: Browser) {
  const code = await createBooth(page, "Alex");
  const context = await browser.newContext();
  const sam = { context, page: await context.newPage() };
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return sam;
}
const box = async (p: Page, testId: string) => (await p.getByTestId(testId).boundingBox())!;
const tiles = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('section[aria-label="Booth"] [data-role]')].map(
      (t) => {
        const r = t.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      },
    ),
  );

// (#84 step 4: P23 is polish32's P10, P11 test: the panel wider than the list, the same height; the fit, lobby67's.)
test("P24: Layout like the lobby: cameras on top, the list left, a preview of the card right", async ({
  page,
  browser,
}) => {
  const sam = await together(page, browser);
  await startPhotobooth(page, sam.page);
  const cams = await tiles(page);
  const list = await box(page, "layout-list");
  const panel = await box(page, "layout-panel");
  expect(Math.max(...cams.map((c) => c.bottom))).toBeLessThanOrEqual(list.y + 1);
  expect(list.x + list.width).toBeLessThanOrEqual(panel.x + 1);
  const preview = page.getByTestId("layout-preview");
  await expect(preview).toHaveAttribute("data-layout", "4-cut");
  // (changed by #30 P33: each of you picks; the preview shows yours, Select once you agree)
  await page.getByRole("radio", { name: /^Grid/ }).click();
  await expect(preview).toHaveAttribute("data-layout", "grid");
  await sam.page.getByRole("radio", { name: /^Grid/ }).click();
  await expect(
    page.getByTestId("layout-panel").getByRole("button", { name: "Select" }),
  ).toBeVisible();
  await sam.context.close();
});

test("P25: Get ready: cameras centred, never overlapping; the photos on their right; the controls centred under them; P41: the slots on the frame's left, everything fits 1280 × 800", async ({
  page,
  browser,
}) => {
  const sam = await together(page, browser);
  await startPhotobooth(page, sam.page);
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  const [a, b] = (await tiles(page)).sort((x, y) => x.left - y.left);
  // The halos are 5 px rings: the tiles (and their rings) may touch, never overlap.
  expect(b!.left - a!.right).toBeGreaterThanOrEqual(10 - 0.5);
  const camsLeft = a!.left;
  const camsRight = b!.right;
  const camsCentre = (camsLeft + camsRight) / 2;
  expect(Math.abs(camsCentre - 640)).toBeLessThanOrEqual(4); // centred on the page
  // (changed by #30 P41: the photos on the cameras' left)
  const photos = await box(page, "get-ready-photos");
  expect(photos.x + photos.width).toBeLessThanOrEqual(camsLeft + 1);
  // No sideways scrolling (#30 P21), with the 4-cut's 6 photo slots.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // #30 P41 (#84 step 4: from round3's own test): the slots on the frame's left, and everything fits 1280 × 800.
  const frame = await box(page, "photo-frame");
  expect(photos.x + photos.width).toBeLessThanOrEqual(frame.x + 1);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(
    true,
  );
  const controls = await box(page, "shoot-controls");
  expect(controls.y).toBeGreaterThanOrEqual(Math.max(a!.bottom, b!.bottom));
  // The main button (Ready) exactly under the cameras' centre (the row is symmetric about it).
  const ready = (await page
    .getByTestId("shoot-controls")
    .getByRole("button", { name: "Ready" })
    .boundingBox())!;
  expect(Math.abs(ready.x + ready.width / 2 - camsCentre)).toBeLessThanOrEqual(2);
  await sam.context.close();
});

// (#84 step 4: P30, the local time only in the lobby, is revamp's #30 P11 test.)
