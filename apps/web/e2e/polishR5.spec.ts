import type { Browser, Locator, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/** #36 polish round 5 in real browsers (written from docs/specs/36-polish-r5.md before the code). */
test.use({ viewport: { width: 1280, height: 800 } });

const dark = (page: Page) =>
  page.addInitScript(() => localStorage.setItem("magnolia:theme", "dark"));
async function together(page: Page, browser: Browser, { inDark = false } = {}) {
  if (inDark) await dark(page);
  const code = await createBooth(page, "Noah");
  const sienna = await newPerson(browser);
  await joinBooth(sienna.page, code, "Sienna");
  await expect(page.getByTestId("room-status")).toHaveText("Sienna is here!");
  return sienna;
}
const css = (l: Locator, prop: string) =>
  l.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
const mouse = (page: Page) => page.evaluate(() => matchMedia("(hover: hover)").matches);
async function whilePressed(page: Page, l: Locator, check: () => Promise<unknown>) {
  await l.hover();
  await page.mouse.down();
  try {
    await check();
  } finally {
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
}
const settles = <T>(read: () => Promise<T>) => expect.poll(read, { timeout: 2_000 });

test("P1: the resting halo is the same pastel ring in dark mode as in light", async ({
  page,
  browser,
}) => {
  const light = await together(page, browser);
  const lightHalo = await css(page.getByTestId("self-tile"), "box-shadow");
  await light.context.close();
  const other = await browser.newContext();
  const page2 = await other.newPage();
  await page2.setViewportSize({ width: 1280, height: 800 });
  const darkPartner = await together(page2, browser, { inDark: true });
  await expect(page2.locator("html")).toHaveClass(/dark/);
  expect(await css(page2.getByTestId("self-tile"), "box-shadow")).toBe(lightHalo);
  await darkPartner.context.close();
  await other.close();
});

test("P4, P5, P6: the pencil always shows; your tag lifts 2 px; a colour shrinks while pressed and tints on hover", async ({
  page,
  browser,
}) => {
  const sienna = await together(page, browser);
  const tag = page.getByRole("button", { name: /edit your name and colour/ });
  const pencil = tag.locator(".tag-pencil");
  await page.mouse.move(0, 0);
  // Without hovering: the pencil is there.
  await settles(() => css(pencil, "opacity")).toBe("1");
  expect(await css(pencil, "width")).toBe("14px");
  if (await mouse(page)) {
    await tag.hover();
    await settles(() => css(tag, "transform")).toBe("matrix(1, 0, 0, 1, 0, -2)");
  }
  await tag.click();
  const lime = page.getByRole("radio", { name: /Lime/ });
  await expect(lime).toBeVisible();
  await whilePressed(page, lime, () =>
    settles(() => css(lime, "transform")).toMatch(/^matrix\(0\.97, 0, 0, 0\.97/),
  );
  if (await mouse(page)) {
    await lime.hover();
    await settles(() => css(lime, "filter")).toBe("brightness(0.95)");
  }
  // The local time switch: its track shrinks while pressed and tints on hover (added after trying it).
  const track = page
    .getByRole("switch", { name: "Show my local time" })
    .locator("span[aria-hidden]");
  const toggle = page.getByRole("switch", { name: "Show my local time" });
  await whilePressed(page, toggle, () =>
    settles(() => css(track, "transform")).toMatch(/^matrix\(0\.9/),
  );
  if (await mouse(page)) {
    await toggle.hover();
    await settles(() => css(track, "filter")).toMatch(/^brightness\(0\.9/);
  }
  // Sienna's colour (Blue) is greyed and doesn't react.
  const blue = page.getByRole("radio", { name: /^Blue/ });
  await whilePressed(page, blue, () => settles(() => css(blue, "transform")).toBe("none"));
  await sienna.context.close();
});

test("P8: Layout's previews stay white in dark mode (changed after trying it)", async ({
  page,
  browser,
}) => {
  const sienna = await together(page, browser, { inDark: true });
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
  const sketch = page.locator("[data-layout-sketch]").first();
  expect(await css(sketch, "background-color")).toBe("rgb(255, 255, 255)");
  await sienna.context.close();
});

test("@media P2, P4, P5, P10: the countdown's clean outline; the camera button; the bars settle", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const sienna = await together(page, browser);
  for (const p of [page, sienna.page])
    await p.getByRole("button", { name: "Turn on camera" }).click();
  // The camera and mic buttons lift 2 px on hover and push back down while pressed.
  const cameraButton = page.getByTestId("tile-buttons").getByRole("button").last();
  if (await mouse(page)) {
    await cameraButton.hover();
    await settles(() => css(cameraButton, "transform")).toBe("matrix(1, 0, 0, 1, 0, -2)");
    // (Released off the button: no click, the camera stays on.)
    await whilePressed(page, cameraButton, () =>
      settles(() => css(cameraButton, "transform")).toBe("none"),
    );
  }
  // The signal bars: whatever they showed at the start, they're gone once the picture is good.
  const bars = page.getByTestId("partner-tile").getByRole("button", { name: /connection/ });
  await expect(bars).toHaveCount(0, { timeout: 20_000 });
  // The countdown.
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("radio", { name: /^2 cut/ }).click();
  await expect(page.getByText("You both picked")).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Snap" }).click();
  const number = page.getByTestId("countdown");
  await expect(number).toBeVisible({ timeout: 5_000 });
  expect(await css(number, "filter")).toContain("url(");
  expect(await css(number, "-webkit-text-stroke-width")).toBe("0px");
  await sienna.context.close();
});
