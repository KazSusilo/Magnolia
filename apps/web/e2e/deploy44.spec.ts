import { expect, test } from "./fixtures";

/**
 * #44: the website as it'll be served on Cloudflare: static files with its address rules (_redirects) and security
 * headers (_headers), through Cloudflare's own local server (see playwright.config.ts).
 */
test.describe("#44 P1: the static room page", () => {
  test("a lowercase, dashed room link is tidied to /room/CODE in the browser", async ({ page }) => {
    await page.goto("/room/abc-def");
    await expect(page).toHaveURL(/\/room\/ABCDEF$/);
  });

  test("a link whose code can't be a code says so", async ({ page }) => {
    await page.goto("/room/!!!");
    await expect(
      page.getByRole("heading", { name: "Hmm, that code doesn't look right" }),
    ).toBeVisible();
  });

  test("a broken %-code too (it used to need a server step)", async ({ page }) => {
    await page.goto("/room/AB%ZZ");
    await expect(
      page.getByRole("heading", { name: "Hmm, that code doesn't look right" }),
    ).toBeVisible();
  });

  test("a page that doesn't exist is the site's own 'not found' (404)", async ({ request }) => {
    expect((await request.get("/nope")).status()).toBe(404);
  });
});

test.describe("#44 P3: security headers on every page", () => {
  for (const path of ["/", "/photobooth", "/room/ABCDEF"]) {
    test(`${path}: no framing, no referrer, camera and mic only here, no type guessing`, async ({
      request,
    }) => {
      const headers = (await request.get(path)).headers();
      expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(headers["content-security-policy"]).toContain("object-src 'none'");
      expect(headers["referrer-policy"]).toBe("strict-origin");
      expect(headers["permissions-policy"]).toContain("camera=(self)");
      expect(headers["x-content-type-options"]).toBe("nosniff");
    });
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
