import type { Browser, Locator, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, newPerson, still, test } from "./fixtures";

/** #32 round 4 in real browsers (written from the spec, P42–P47, before the code). */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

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
/**
 * Runs `check` while the mouse is held down on it. (#34 P3b: each check waits for the value it expects, up to
 * 2 s: "two equal readings in a row" could be two readings before the press had even started moving.)
 */
async function whilePressed(page: Page, l: Locator, check: () => Promise<unknown>) {
  await l.hover();
  await page.mouse.down();
  try {
    await check();
  } finally {
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await still(l); // #84: released, back where it was (was a fixed 200 ms)
  }
}
const settles = <T>(read: () => Promise<T>) => expect.poll(read, { timeout: 2_000 });

test("P44: every edge is 4 px, yellow or not; actions sink, choices shrink; hover tints", async ({
  page,
  browser,
}) => {
  const sienna = await together(page, browser);
  // #84: exactly "Ready" ("Not ready" holds the word too, and a click on it was a second Not ready: CI's "Choose layout
  // never shows").
  const ready = page.getByRole("button", { name: "Ready", exact: true });
  expect(await edge(ready)).toBe(4);
  // An action sinks by its edge… (#34 P3b: waits for it to get there, however slow the machine)
  await whilePressed(page, ready, () =>
    settles(() => style(ready, "transform")).toBe("matrix(1, 0, 0, 1, 0, 4)"),
  );
  // …a thing you choose shrinks, keeping it.
  const pill = page.getByRole("radio", { name: /^Photobooth/ });
  await whilePressed(page, pill, async () => {
    await settles(() => style(pill, "transform")).toMatch(/^matrix\(0\.97, 0, 0, 0\.97/);
    expect(await edge(pill)).toBe(4);
  });
  // The chip: only the half you press sinks.
  const codeHalf = page.getByRole("button", { name: /copy the code/ });
  const linkHalf = page.getByRole("button", { name: "Copy the invite link" });
  await whilePressed(page, codeHalf, () =>
    settles(async () => [
      await style(codeHalf, "transform"),
      await style(linkHalf, "transform"),
    ]).toEqual(["matrix(1, 0, 0, 1, 0, 4)", "none"]),
  );
  await ready.click();
  const notReady = page.getByRole("button", { name: "Not ready" });
  // #84: read once its press has let go and it has turned into Not ready (a read mid-way gave 3.4 px on Safari).
  await still(notReady);
  expect(await edge(notReady)).toBe(4);
  await notReady.click();
  // #84: the room has taken it back (the button says Ready again) before anyone presses Ready.
  await expect(ready).toBeVisible();
  // Hover tint, on Layout (a pill you can hover that isn't yours).
  for (const p of [page, sienna.page])
    await p.getByRole("button", { name: "Ready", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
  const grid = page.getByRole("radio", { name: /^Grid/ });
  // (Safari doesn't run a page's transitions while another is in front: this one to the front first, #75.)
  await page.bringToFront();
  await grid.hover();
  await still(grid); // #84: the tint's transition finished (was a fixed 250 ms)
  // Only with a mouse: a touchscreen (the iPhone lane) never gets a stuck tint after a tap.
  const mouse = await page.evaluate(() => matchMedia("(hover: hover)").matches);
  expect(await style(grid, "filter")).toBe(mouse ? "brightness(0.95)" : "none");
  await page.mouse.move(0, 0);
  await still(grid);
  expect(await style(grid, "filter")).toMatch(/none|brightness\(1\)/);
  await sienna.context.close();
});

test("@media P46: tapping a photo stops a Timed run at once on your screen, keeps it, rings it; Stop keeps it too, for both, your partner's countdown gone within 0.5 s (#34 P5, P6); your camera button gone in the countdown, back after Stop (#42 P2) (both folded in by #84); carrying on closes it", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const sienna = await together(page, browser);
  for (const p of [page, sienna.page])
    await p.getByRole("button", { name: "Turn on camera" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("radio", { name: /^2 cut/ }).click();
  // #84: on both screens before either Selects (a Select names the layout its screen shows; seen on CI's camera lane).
  for (const p of [page, sienna.page]) await expect(p.getByText("You both picked")).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  await page.getByRole("button", { name: "1 by 1" }).click(); // Timed, 3 s
  await expect(sienna.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  // #42 P2 (#84 list 2: was harden42's own test): during the countdown your camera button is gone, the mic stays.
  await expect(page.getByTestId("countdown")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("camera-toggle")).toHaveCount(0);
  await expect(page.getByTestId("mic-toggle")).toBeVisible();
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
  await expect(sienna.page.getByTestId("countdown-bar")).toHaveCount(1);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByTestId("countdown-bar")).toHaveCount(0, { timeout: 300 });
  // #34 P5, P6 (#84 list 2: was instantStop34's own test): your partner's countdown stops within half a second of the
  // press (it used to run on for up to 1 s), and both of you keep the photo.
  await expect(sienna.page.getByTestId("countdown-bar")).toHaveCount(0, { timeout: 500 });
  for (const p of [page, sienna.page]) {
    await expect(p.getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 2_000 });
    const second = p.getByTestId("shoot-photos").getByRole("listitem").nth(1);
    await expect(second.getByRole("button")).toHaveCount(1);
  }
  // (#42 P2: and your camera button is back after Stop.)
  await expect(page.getByTestId("camera-toggle")).toBeVisible();
  await sienna.context.close();
});
