import { createBooth, expect, joinBooth, test } from "./fixtures";

/**
 * Progress screenshots of #38 (Chrome only: it has a test camera and reports upload speed). Not a test: skipped
 * unless asked.
 *   SCREENSHOTS=../../docs/progress/38-call-quality pnpm exec playwright test screenshots-quality --project=chromium-media
 * Sam is in a browser of their own (a shared test camera can't switch to 1080p).
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("the 1080p label", { tag: "@media" }, async ({ page, playwright, browserName }) => {
  test.skip(browserName !== "chromium", "Chrome only");
  test.setTimeout(120_000);
  const use = test.info().project.use;
  const other = await playwright.chromium.launch(use.launchOptions);
  const context = await other.newContext({
    baseURL: use.baseURL,
    permissions: ["camera", "microphone"],
  });
  const sam = { context, page: await context.newPage() };
  const code = await createBooth(page, "Alex");
  await joinBooth(sam.page, code, "Sam");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByTestId("size-label")).toHaveText("1080p", { timeout: 45_000 });
  await page.screenshot({ path: `${dir}/desktop-label-1080p.png` });
  await page.getByTestId("partner-tile").screenshot({ path: `${dir}/tile-label-1080p.png` });
  await other.close();
});
