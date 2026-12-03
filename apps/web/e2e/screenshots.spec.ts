import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * Progress screenshots for the PR (docs/progress/<PR>-<name>/). Not a test: skipped unless asked for.
 *   SCREENSHOTS=../../docs/progress/12-web-rooms pnpm exec playwright test screenshots --project=chromium --project=iphone
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");
test.skip(
  ({ browserName }) => browserName !== "chromium" && browserName !== "webkit",
  "Desktop Chrome + iPhone only",
);

test("booth screens", async ({ page, browser }, info) => {
  const prefix = info.project.name === "iphone" ? "phone" : "desktop";
  const shot = (p: typeof page, name: string) =>
    p.screenshot({ path: `${dir}/${prefix}-${name}.png`, fullPage: true });
  const phone = info.project.name === "iphone";
  const other = () =>
    phone
      ? browser.newContext({ ...info.project.use }).then(async (context) => {
          const { installFakeTurnstile } = await import("./fixtures");
          await installFakeTurnstile(context);
          return { context, page: await context.newPage() };
        })
      : newPerson(browser);

  await page.goto("/photobooth?action=create");
  await page
    .getByRole("dialog")
    .getByLabel(/your name/i)
    .fill("Alex");
  const createButton = page.getByRole("dialog").getByRole("button", { name: "Create booth" });
  await expect(createButton).toBeEnabled();
  await expect(createButton).toHaveCSS("opacity", "1");
  await shot(page, "create");

  const code = await createBooth(page, "Alex");
  await shot(page, "room-waiting");

  const sam = await other();
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  await shot(page, "room-host-with-partner");
  await shot(sam.page, "room-guest-with-partner");

  await page.getByRole("button", { name: "Refresh room" }).click();
  await shot(page, "refresh-confirm");
  await page.getByRole("dialog").getByRole("button", { name: "Refresh room" }).click();
  await expect(
    sam.page.getByRole("heading", { name: "The host refreshed this booth" }),
  ).toBeVisible();
  await shot(sam.page, "removed");
  await expect(page.getByTestId("room-code")).not.toHaveText(code);
  await shot(page, "room-after-refresh");

  await sam.page.goto("/photobooth?action=join");
  const dialog = sam.page.getByRole("dialog");
  for (const wrong of ["ZZZZZZ", "ZZZZZY"]) {
    await dialog.getByLabel("Booth code").fill(wrong);
    await dialog.getByRole("button", { name: "Join booth" }).click();
  }
  await expect(dialog.getByText(/3 attempts left/)).toBeVisible();
  await shot(sam.page, "join-attempts-left");

  await page.goto("/photobooth");
  await page.getByRole("region", { name: "Rejoin your booth" }).waitFor();
  await shot(page, "lobby-rejoin");

  await sam.page.goto("/photobooth/ABCDEF");
  await sam.page.getByRole("heading", { name: "No booth here" }).waitFor();
  await shot(sam.page, "no-booth");
  await sam.context.close();
});
