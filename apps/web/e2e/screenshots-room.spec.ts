import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/** #30 P33: each of you picks a layout; it's the card's once you've both picked it (so both click it). */
async function bothChoose(name: RegExp, ...people: import("@playwright/test").Page[]) {
  for (const p of people) await p.getByRole("radio", { name }).click();
  for (const p of people)
    await expect(p.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
}

/**
 * Progress screenshots of #25 (Back to lobby, "room" wording; Chrome only: it has a test camera). Not a test:
 * skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/25-back-to-room pnpm exec playwright test screenshots-room --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

test("back to lobby", async ({ page, browser, browserName }) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const shot = (p: Page, n: string) => p.screenshot({ path: `${dir}/${n}.png`, fullPage: true });

  // The Photobooth page's pop-ups say room.
  await page.goto("/photobooth?action=create");
  await page.getByRole("dialog", { name: "Create a room" }).waitFor();
  await shot(page, "create-a-room");
  await page.goto("/photobooth?action=join");
  await page.getByRole("dialog", { name: "Join a room" }).waitFor();
  await shot(page, "join-a-room");

  const code = await createBooth(page, "Alex");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  const sam = await newPerson(browser);
  await sam.page.setViewportSize({ width: 1280, height: 800 });
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await bothChoose(/Polaroid/, page, sam.page); // (changed by #30 P33: both pick it)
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
  await page.getByRole("button", { name: /^Photo 2\b/ }).click();
  await expect(page.getByRole("list", { name: "Your photos" }).getByText("Sending…")).toHaveCount(
    0,
    { timeout: 20_000 },
  );
  for (const p of [page, sam.page]) {
    await p.getByRole("button", { name: "Next" }).click({ timeout: 30_000 });
  }
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Done" }).click();
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
    const saving = p.waitForEvent("download");
    await p.getByRole("button", { name: "Download" }).click();
    await saving;
  }
  await page.mouse.move(0, 0);
  await shot(page, "done-two-choices");

  await page.getByRole("button", { name: "Lobby", exact: true }).click();
  await expect(sam.page.getByText("Alex wants to go back to the lobby")).toBeVisible();
  await page.mouse.move(0, 0);
  await sam.page.mouse.move(0, 0);
  await shot(page, "done-waiting-for-sam");
  await shot(sam.page, "done-alex-wants-the-lobby");

  await sam.page.getByRole("button", { name: "Lobby", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What shall we do?" })).toBeVisible();
  await page.mouse.move(0, 0);
  await shot(page, "back-in-the-lobby");
  await sam.context.close();
});
