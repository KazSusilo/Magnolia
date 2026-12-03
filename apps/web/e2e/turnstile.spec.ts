import { createBooth, test } from "./fixtures";

/**
 * The one test that loads Cloudflare's real Turnstile widget (with Cloudflare's always-pass test key),
 * to prove the real integration works. Every other test uses a local stand-in (see fixtures.ts).
 * Chrome only: it depends on reaching challenges.cloudflare.com.
 */
test.use({ realTurnstile: true });
test.skip(({ browserName }) => browserName !== "chromium", "Real-widget check runs in Chrome only");

test("the real Turnstile widget lets a person create a booth", async ({ page }) => {
  test.setTimeout(60_000);
  await createBooth(page, "Alex");
});
