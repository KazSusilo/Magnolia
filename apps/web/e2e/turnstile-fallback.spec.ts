import { expect, test } from "./fixtures";

/** #16: the human check in the tests, and when it never arrives. */
test("P1: the tests' human check is the local stand-in; nothing is fetched from Cloudflare", async ({
  page,
}) => {
  const toCloudflare: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).hostname === "challenges.cloudflare.com") toCloudflare.push(r.url());
  });
  await page.goto("/photobooth?action=create");
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await expect(dialog.getByRole("button", { name: "Create", exact: true })).toBeEnabled();
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll("script[src]")].some((s) =>
        (s as HTMLScriptElement).src.startsWith("http://127.0.0.1:3199/"),
      ),
    ),
  ).toBe(true);
  expect(toCloudflare).toEqual([]);
});

test("P2: a human check that never arrives: after 15 s it says so, and Try again recovers", async ({
  page,
}) => {
  // The page's clock is ours (Playwright's clock), so the 15 s wait is skipped, not waited out: the same check,
  // without 15 real seconds in every browser.
  await page.clock.install();
  let stall = true;
  // The first load hangs forever (what Safari hit); later ones go through.
  await page.route("http://127.0.0.1:3199/**", async (route) => {
    if (stall) {
      stall = false;
      return; // never answered
    }
    await route.continue();
  });
  await page.goto("/photobooth?action=create");
  const dialog = page.getByRole("dialog", { name: "Create a room" });
  await expect(dialog.getByRole("button", { name: "Create", exact: true })).toBeDisabled();
  // Boundary: not yet at 14 s…
  await page.clock.fastForward(14_000);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  // …and at 15 s it says so.
  await page.clock.fastForward(1_000);
  await expect(dialog.getByRole("alert")).toContainText("The human check couldn't load.");
  await dialog.getByRole("button", { name: "Try the check again" }).click();
  await expect(dialog.getByRole("button", { name: "Create", exact: true })).toBeEnabled();
});
