import type { Browser } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * Progress screenshots of #67 (Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/67-lobby-versus-coop pnpm exec playwright test screenshots-67 --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");
test.beforeEach(async ({ context }) => silence(context));

async function together(browser: Browser, size: { width: number; height: number }, dark = false) {
  const colorScheme = dark ? "dark" : "light";
  const a = await browser.newContext({ viewport: size, colorScheme });
  const b = await browser.newContext({ viewport: size, colorScheme });
  await silence(a);
  await silence(b);
  const alex = await a.newPage();
  const sam = await b.newPage();
  const code = await createBooth(alex, "Alex");
  await joinBooth(sam, code, "Sam");
  await expect(alex.getByTestId("pick-panel")).toContainText("You both picked");
  // (The room code changes every run: hidden.)
  const mask = [alex.getByTestId("room-code")];
  return { alex, sam, mask, close: () => Promise.all([a.close(), b.close()]) };
}

for (const [name, size] of [
  ["1280", { width: 1280, height: 800 }],
  ["1440", { width: 1440, height: 900 }],
  ["1920", { width: 1920, height: 1080 }],
] as const) {
  test(`the lobby at ${name}`, async ({ browser }) => {
    const { alex, mask, close } = await together(browser, size);
    await alex.screenshot({ path: `${dir}/lobby-${name}.png`, mask });
    await close();
  });
}

test("Versus and Co-op, dark; Random rolling in Versus, and landed; Random in Co-op on both screens", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const dark = await together(browser, { width: 1280, height: 800 }, true);
  await dark.alex.getByRole("tab", { name: /Versus/ }).click();
  await dark.alex.screenshot({ path: `${dir}/versus-dark.png`, mask: dark.mask });
  await dark.alex.getByRole("tab", { name: /Co-op/ }).click();
  await dark.alex.screenshot({ path: `${dir}/coop-dark.png`, mask: dark.mask });
  await dark.close();

  const { alex, sam, mask, close } = await together(browser, { width: 1280, height: 800 });
  await alex.getByRole("tab", { name: /Versus/ }).click();
  await alex.getByRole("button", { name: "Random" }).click();
  await alex.waitForTimeout(1200);
  await alex.screenshot({ path: `${dir}/versus-rolling.png`, mask });
  await expect(alex.getByRole("status", { name: "Random" })).not.toHaveText("", { timeout: 6000 });
  await alex.screenshot({ path: `${dir}/versus-landed.png`, mask });
  await alex.waitForTimeout(3100);
  await alex.getByRole("tab", { name: /Co-op/ }).click();
  await alex.getByRole("button", { name: "Random" }).click();
  await expect(sam.getByRole("status", { name: "Random" })).toHaveText(
    "Random picked Photobooth for you both",
    { timeout: 6000 },
  );
  await sam.screenshot({
    path: `${dir}/coop-landed-partner.png`,
    mask: [sam.getByTestId("room-code")],
  });
  await close();
});
