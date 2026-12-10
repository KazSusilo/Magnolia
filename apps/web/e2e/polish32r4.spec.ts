import type { Browser, Locator, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/** #32 round 4 in real browsers (written from the spec, P42–P47, before the code). */
test.use({ viewport: { width: 1280, height: 800 } });

async function together(page: Page, browser: Browser) {
  const code = await createBooth(page, "Noah");
  const sienna = await newPerson(browser);
  await joinBooth(sienna.page, code, "Sienna");
  await expect(page.getByTestId("room-status")).toHaveText("Sienna is here!");
  return sienna;
}
const style = (l: Locator, prop: "boxShadow" | "transform" | "filter") =>
  l.evaluate((e, p) => getComputedStyle(e)[p as "boxShadow"], prop);
/** The vertical offset of the first shadow with no blur: a button's raised edge. */
const edge = async (l: Locator) => {
  const m = /0px (\d+(?:\.\d+)?)px 0px/.exec(await style(l, "boxShadow"));
  return m ? Number(m[1]) : 0;
};
/** While the mouse is held down on it. */
async function whilePressed<T>(page: Page, l: Locator, read: () => Promise<T>): Promise<T> {
  await l.hover();
  await page.mouse.down();
  // (Read once the press has finished moving: a slow machine can still be mid-transition after 250 ms.)
  let v = await read();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(100);
    const next = await read();
    if (JSON.stringify(next) === JSON.stringify(v)) break;
    v = next;
  }
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await page.waitForTimeout(200);
  return v;
}

test("P44: every edge is 4 px, yellow or not; actions sink, choices shrink; hover tints", async ({
  page,
  browser,
}) => {
  const sienna = await together(page, browser);
  const ready = page.getByRole("button", { name: "Ready" });
  expect(await edge(ready)).toBe(4);
  // An action sinks by its edge…
  expect(await whilePressed(page, ready, () => style(ready, "transform"))).toBe(
    "matrix(1, 0, 0, 1, 0, 4)",
  );
  // …a thing you choose shrinks, keeping it.
  const pill = page.getByRole("radio", { name: /^Photobooth/ });
  const [t, e] = await whilePressed(page, pill, async () => [
    await style(pill, "transform"),
    await edge(pill),
  ]);
  expect(t).toMatch(/^matrix\(0\.97, 0, 0, 0\.97/);
  expect(e).toBe(4);
  // The chip: only the half you press sinks.
  const codeHalf = page.getByRole("button", { name: /copy the code/ });
  const linkHalf = page.getByRole("button", { name: "Copy the invite link" });
  expect(
    await whilePressed(page, codeHalf, async () => [
      await style(codeHalf, "transform"),
      await style(linkHalf, "transform"),
    ]),
  ).toEqual(["matrix(1, 0, 0, 1, 0, 4)", "none"]);
  await ready.click();
  const notReady = page.getByRole("button", { name: "Not ready" });
  expect(await edge(notReady)).toBe(4);
  await notReady.click();
  // Hover tint, on Layout (a pill you can hover that isn't yours).
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
  const grid = page.getByRole("radio", { name: /^Grid/ });
  await grid.hover();
  await page.waitForTimeout(250);
  // Only with a mouse: a touchscreen (the iPhone lane) never gets a stuck tint after a tap.
  const mouse = await page.evaluate(() => matchMedia("(hover: hover)").matches);
  expect(await style(grid, "filter")).toBe(mouse ? "brightness(0.95)" : "none");
  await page.mouse.move(0, 0);
  await page.waitForTimeout(250);
  expect(await style(grid, "filter")).toMatch(/none|brightness\(1\)/);
  await sienna.context.close();
});

test("@media P46: tapping a photo stops a Timed run at once on your screen, keeps it, rings it; Stop keeps it too; carrying on closes it", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const sienna = await together(page, browser);
  for (const p of [page, sienna.page])
    await p.getByRole("button", { name: "Turn on camera" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("radio", { name: /^2 cut/ }).click();
  await expect(page.getByText("You both picked")).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  await page.getByRole("button", { name: "1 by 1" }).click(); // Timed, 3 s
  await expect(sienna.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  const slots = page.getByTestId("shoot-photos").getByRole("listitem");
  // The first photo has just been taken: tap it straight away.
  await expect(page.getByRole("heading", { name: "Photo 2 of 4" })).toBeVisible({
    timeout: 15_000,
  });
  await slots.first().getByRole("button").click();
  // Your countdown freezes at once…
  await expect(page.getByTestId("countdown-bar")).toHaveCount(0, { timeout: 300 });
  // …the room stops it within a second, keeping the photo you tapped, for both of you.
  for (const p of [page, sienna.page])
    await expect(p.getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 2_000 });
  expect(await slots.first().getByRole("button").count()).toBe(1);
  await expect(page.getByTestId("shoot-big")).toBeVisible();
  expect(await style(slots.first(), "boxShadow")).toMatch(/0px 0px 0px 3px/); // (the gold ring)
  // Carrying on closes it.
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("shoot-big")).toHaveCount(0);
  expect(await style(slots.first(), "boxShadow")).not.toMatch(/0px 0px 0px 3px/);
  // Stop right after a photo keeps it too (it used to be dropped).
  await expect(page.getByRole("heading", { name: "Photo 3 of 4" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByTestId("countdown-bar")).toHaveCount(0, { timeout: 300 });
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 2_000 });
  expect(await slots.nth(1).getByRole("button").count()).toBe(1);
  await sienna.context.close();
});
