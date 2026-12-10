import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/** #30 P33: each of you picks a layout; it's the card's once you've both picked it (so both click it). */
async function bothChoose(name: RegExp, ...people: import("@playwright/test").Page[]) {
  for (const p of people) await p.getByRole("radio", { name }).click();
  for (const p of people)
    await expect(p.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
}

/**
 * Progress screenshots of Pick (#18; Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/18-pick pnpm exec playwright test screenshots-pick --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

for (const [layout, name, picks] of [
  [/^Classic/, "4-cut", [2, 5, 1]],
  [/^Grid/, "grid", [2, 5, 1]],
  [/^2 cut/, "2-cut", [3]],
  [/^Polaroid/, "polaroid", [2]],
] as const) {
  test(`pick: ${name}`, async ({ page, browser, browserName }) => {
    test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    const shot = (n: string) =>
      page.screenshot({ path: `${dir}/desktop-${name}-${n}.png`, fullPage: true });
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    await bothChoose(layout, page, sam.page); // (changed by #30 P33: both pick it)
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    await page.getByRole("button", { name: "1 by 1" }).click(); // automatic, 3 s
    await expect(sam.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
      timeout: 40_000,
    });
    await expect(page.getByRole("list", { name: "Your photos" }).getByText("Sending…")).toHaveCount(
      0,
      { timeout: 20_000 },
    );
    await page.mouse.move(0, 0);
    await shot("empty");
    for (const [n, photo] of picks.entries()) {
      const slot = n + 1;
      await page
        .getByRole("button", { name: new RegExp(`^Photo ${photo}\\b`) })
        .dragTo(page.getByRole("button", { name: new RegExp(`^Slot ${slot}`) }));
      await expect(
        page.getByRole("button", { name: `Slot ${slot}: photo ${photo}` }),
      ).toBeVisible();
    }
    await page.mouse.move(0, 0);
    await shot("picked");
    await sam.context.close();
  });
}
