import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/** The tiles' order on screen, left to right ("host" / "guest"). */
const order = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('section[aria-label="Booth"] [data-role]')]
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .map((t) => t.dataset.role),
  );

const chosen = (page: Page, name: RegExp) =>
  expect(page.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");

test.describe("choosing the layout and swapping sides, together", () => {
  test("a new booth: the classic strip, the host on the left, on both screens", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    for (const p of [page, sam.page]) {
      await chosen(p, /4-cut/);
      expect(await order(p)).toEqual(["host", "guest"]);
    }
    await sam.context.close();
  });

  test("either can choose a layout: both screens show it, with who chose it, and a reload keeps it", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await sam.page.getByRole("radio", { name: /Grid/ }).click();
    await chosen(page, /Grid/);
    await chosen(sam.page, /Grid/);
    await expect(page.getByRole("status", { name: "Booth changes" })).toHaveText(
      "Sam chose the Grid",
    );
    await page.reload();
    await chosen(page, /Grid/);
    await sam.context.close();
  });

  test("Swap sides flips both screens at once (like stepping round each other), and back", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    // Swap sides is on the Shoot step: get there together first.
    await page.getByRole("button", { name: "Ready" }).click();
    await sam.page.getByRole("button", { name: "Ready" }).click();
    await expect(sam.page.getByRole("button", { name: "Swap sides" })).toBeVisible();
    await sam.page.getByRole("button", { name: "Swap sides" }).click();
    await expect.poll(() => order(page)).toEqual(["guest", "host"]);
    await expect.poll(() => order(sam.page)).toEqual(["guest", "host"]);
    await sam.page.reload(); // kept across a reload
    await expect.poll(() => order(sam.page)).toEqual(["guest", "host"]);
    // Changes closer together than half a second are ignored by design (no flickering, no click fights);
    // a test reloads faster than any person could react, so it waits that out.
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: "Swap sides" }).click();
    await expect.poll(() => order(page)).toEqual(["host", "guest"]);
    await expect.poll(() => order(sam.page)).toEqual(["host", "guest"]);
    await sam.context.close();
  });
});

test.describe("Ready: moving on together", () => {
  const step = (p: Page) =>
    p.getByRole("list", { name: "Photobooth steps" }).locator('[aria-current="step"]');

  test("both press Ready: both screens move to the Shoot step; Back returns you both to Layout", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await page.getByRole("button", { name: "Ready" }).click();
    await expect(sam.page.getByText("Alex is ready")).toBeVisible();
    await expect(page.getByText("Waiting for Sam…")).toBeVisible();
    await sam.page.getByRole("button", { name: "Ready" }).click();
    for (const p of [page, sam.page]) await expect(step(p)).toHaveText(/Shoot/);
    await sam.page.getByRole("button", { name: "Back" }).click();
    for (const p of [page, sam.page]) await expect(step(p)).toHaveText(/Layout/);
    await sam.context.close();
  });
});
