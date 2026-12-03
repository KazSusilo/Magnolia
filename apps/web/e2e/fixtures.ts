import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

/**
 * A stand-in for Cloudflare's Turnstile script, so tests don't depend on loading it from the internet.
 * It hands out a token straight away (like Cloudflare's always-pass test key) and a fresh one on reset.
 * The realtime server still verifies every token with Cloudflare's always-pass TEST secret.
 * One test (`turnstile.spec.ts`) uses the real widget.
 */
const FAKE_TURNSTILE = `
  (() => {
    const widgets = {};
    let next = 0;
    const issue = (id) => setTimeout(() => widgets[id] && widgets[id].callback("e2e-" + Date.now() + "-" + id), 30);
    window.turnstile = {
      render(el, options) {
        const id = "w" + next++;
        widgets[id] = options;
        el.textContent = "Human check (test stand-in)";
        issue(id);
        return id;
      },
      reset(id) { issue(id); },
      remove(id) { delete widgets[id]; },
    };
  })();
`;

export async function installFakeTurnstile(context: BrowserContext) {
  await context.route("https://challenges.cloudflare.com/turnstile/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: FAKE_TURNSTILE }),
  );
}

/** A second (or third) person: their own browser profile, so their own device ID and seat keys. */
export async function newPerson(
  browser: Browser,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  await installFakeTurnstile(context);
  return { context, page: await context.newPage() };
}

export const test = base.extend<{ realTurnstile: boolean }>({
  realTurnstile: [false, { option: true }],
  context: async ({ context, realTurnstile }, provide) => {
    if (!realTurnstile) await installFakeTurnstile(context);
    await provide(context);
  },
});

export { expect };

/** Creates a booth from the lobby and returns its code (as shown, e.g. "ABC-DEF"). */
export async function createBooth(page: Page, name: string): Promise<string> {
  await page.goto("/photobooth?action=create");
  const dialog = page.getByRole("dialog", { name: "Create a booth" });
  await dialog.getByLabel(/your name/i).fill(name);
  await dialog.getByRole("button", { name: "Create booth" }).click();
  await expect(page).toHaveURL(/\/photobooth\/[A-Z0-9]{6}$/);
  await expect(page.getByTestId("room-status")).toBeVisible();
  return (await page.getByTestId("room-code").textContent())!.trim();
}

/** Joins a booth by typing its code into the Join pop-up. */
export async function joinBooth(page: Page, code: string, name: string) {
  await page.goto("/photobooth?action=join");
  const dialog = page.getByRole("dialog", { name: "Join a booth" });
  await dialog.getByLabel(/your name/i).fill(name);
  await dialog.getByLabel("Booth code").fill(code);
  await dialog.getByRole("button", { name: "Join booth" }).click();
}
