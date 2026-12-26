import { expect, test } from "./fixtures";

/**
 * #44: the website as it'll be served on Cloudflare: static files with its address rules (_redirects) and security
 * headers (_headers), through Cloudflare's own local server (see playwright.config.ts).
 */
test.describe("#44 P1: the static room page", () => {
  // (#84 step 4: a lowercase, dashed link tidied in the browser is photobooth-lobby's "shared links are normalised".)
  test("a link whose code can't be a code says so", async ({ page }) => {
    await page.goto("/room/!!!");
    await expect(
      page.getByRole("heading", { name: "Hmm, that code doesn't look right" }),
    ).toBeVisible();
  });

  // (#84 step 4: a broken %-code is photobooth-lobby's #06 P10, /room/AB%ZZ among them.)
  test(
    "a page that doesn't exist is the site's own 'not found' (404)",
    // #84 P8: Chrome only (a plain request, no browser).
    { tag: "@chrome" },
    async ({ request }) => {
      expect((await request.get("/nope")).status()).toBe(404);
    },
  );
});

test.describe("#44 P3: security headers on every page", () => {
  for (const path of ["/", "/photobooth", "/room/ABCDEF"]) {
    test(
      `${path}: no framing, no referrer, camera and mic only here, no type guessing`,
      // #84 P8: Chrome only (plain requests, no browser).
      { tag: "@chrome" },
      async ({ request }) => {
        const headers = (await request.get(path)).headers();
        expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
        expect(headers["content-security-policy"]).toContain("object-src 'none'");
        expect(headers["referrer-policy"]).toBe("strict-origin");
        expect(headers["permissions-policy"]).toContain("camera=(self)");
        expect(headers["x-content-type-options"]).toBe("nosniff");
      },
    );
  }

  test("nothing on the page breaks the policy (no blocked scripts, styles or connections)", async ({
    page,
  }) => {
    const blocked: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) blocked.push(m.text());
    });
    await page.goto("/photobooth?action=create");
    await expect(page.getByRole("dialog", { name: "Create a room" })).toBeVisible();
    await page.waitForTimeout(1000);
    expect(blocked).toEqual([]);
  });
});
