import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, startPhotobooth, test } from "./fixtures";

/** #30 round 3 (P41), in real browsers: the shoot's layout (tests written from the spec before the code). */
test.use({ viewport: { width: 1280, height: 800 } });

async function together(page: Page, browser: Browser) {
  const code = await createBooth(page, "Alex");
  const context = await browser.newContext({ permissions: ["camera", "microphone"] });
  const sam = { context, page: await context.newPage() };
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return sam;
}
const box = async (p: Page, testId: string) => (await p.getByTestId(testId).boundingBox())!;
const fits = (p: Page) =>
  p.evaluate(
    () =>
      document.documentElement.scrollWidth <= innerWidth &&
      document.documentElement.scrollHeight <= innerHeight + 1,
  );

test("P41: Get ready: the photo slots on the cameras' left; everything fits 1280 × 800", async ({
  page,
  browser,
}) => {
  const sam = await together(page, browser);
  await startPhotobooth(page, sam.page);
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  const frame = await box(page, "photo-frame");
  const photos = await box(page, "get-ready-photos");
  expect(photos.x + photos.width).toBeLessThanOrEqual(frame.x + 1);
  expect(await fits(page)).toBe(true);
  await sam.context.close();
});

test("@media P41: the cameras are the same size on Get ready and during the shoot (nothing jumps)", async ({
  page,
  browser,
}) => {
  const sam = await together(page, browser);
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Turn on camera" }).click();
  await startPhotobooth(page, sam.page);
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  const before = await box(page, "photo-frame");
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByRole("heading", { name: /Photo 1 of/ })).toBeVisible();
  const after = await box(page, "photo-frame");
  expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1); // (not up or down either)
  const photos = await box(page, "shoot-photos");
  expect(photos.x + photos.width).toBeLessThanOrEqual(after.x + 1);
  expect(await fits(page)).toBe(true);
  await sam.context.close();
});
