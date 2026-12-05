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
  const dialog = page.getByRole("dialog", { name: "Create a booth" });
  await expect(dialog.getByRole("button", { name: "Create booth" })).toBeEnabled();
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
  test.setTimeout(45_000);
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
  const dialog = page.getByRole("dialog", { name: "Create a booth" });
  await expect(dialog.getByRole("button", { name: "Create booth" })).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("The human check couldn't load.", {
    timeout: 20_000,
  });
  await dialog.getByRole("button", { name: "Try the check again" }).click();
  await expect(dialog.getByRole("button", { name: "Create booth" })).toBeEnabled();
});
