import type { Browser, BrowserContext, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";
import { silence } from "./silentAudio";

// TEMPORARY fidelity screenshots (delete after).
const OUT = "/Users/asusilo/.claude/jobs/6ef37574/tmp/fidelity/real";
const theme = (c: BrowserContext, t: string) =>
  c.addInitScript(`try{localStorage.setItem("magnolia:theme","${t}")}catch(e){}`);
const dial = (p: Page) => p.getByRole("slider", { name: "Pitch" });

async function setup(page: Page, context: BrowserContext, browser: Browser, t: string, w: number) {
  const size = { width: w, height: 800 };
  await silence(context);
  await theme(context, t);
  await page.setViewportSize(size);
  const code = await createBooth(page, "Alex");
  const c2 = await browser.newContext({ viewport: size });
  await silence(c2);
  await theme(c2, t);
  const sam = await c2.newPage();
  await joinBooth(sam, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  for (const p of [page, sam]) await p.getByRole("radio", { name: /^Dialed In/ }).click();
  for (const p of [page, sam]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  for (const p of [page, sam]) await expect(p.getByRole("heading", { name: "Dialed In" })).toBeVisible();
  return { sam, c2 };
}

async function move(p: Page, by: number) {
  await expect(dial(p)).toBeVisible({ timeout: 15_000 });
  await dial(p).focus();
  for (let i = 0; i < Math.abs(by); i++) await p.keyboard.press(by > 0 ? "PageUp" : "PageDown");
}

for (const [t, w, full] of [
  ["light", 1280, true],
  ["dark", 1280, true],
  ["light", 1200, false],
  ["dark", 1200, false],
] as const) {
  test(`fidelity ${t} ${w}`, async ({ page, context, browser }) => {
    test.setTimeout(400_000);
    const tag = `${t}-${w}`;
    const { sam, c2 } = await setup(page, context, browser, t, w);
    const shot = (p: Page, n: string) => p.screenshot({ path: `${OUT}/${tag}-${n}.png` });
    await page.waitForTimeout(1000);
    await shot(page, "01-settings-host");
    await shot(sam, "01-settings-guest");
    // Differ
    await page.getByRole("group", { name: "Hear the note for" }).getByRole("button", { name: "5s", exact: true }).click();
    await expect(sam.getByRole("button", { name: "Alex wants 5s" })).toBeVisible();
    await page.waitForTimeout(600);
    await shot(sam, "01b-settings-differ-guest");
    await shot(page, "01b-settings-differ-host");
    await page.getByRole("group", { name: "Hear the note for" }).getByRole("button", { name: "3s", exact: true }).click();
    await expect(sam.getByText("Pick the same settings to start")).toHaveCount(0);
    // Host ready first: status shot
    await page.getByRole("button", { name: "Ready" }).click();
    await page.waitForTimeout(600);
    await shot(page, "01c-settings-host-ready");
    await shot(sam, "01c-settings-guest-partner-ready");
    await sam.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByText("Get ready to listen")).toBeVisible();
    await page.waitForTimeout(600);
    await shot(page, "02-321");
    await expect(page.getByText("Listen closely")).toBeVisible({ timeout: 6000 });
    await page.waitForTimeout(500);
    await shot(page, "03-listen");
    await expect(dial(page)).toBeVisible({ timeout: 8000 });
    await page.waitForTimeout(600);
    await shot(page, "04-match");
    await move(page, 2);
    await page.getByRole("button", { name: "Lock in" }).click();
    await page.waitForTimeout(400);
    await shot(page, "05-match-locked-host");
    await shot(sam, "05-match-partner-locked-guest");
    await move(sam, -3);
    await sam.getByRole("button", { name: "Lock in" }).click();
    let round = 1;
    for (;;) {
      await expect(page.getByText("The note")).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1600);
      const txt = await page.locator("main").innerText().catch(() => "");
      const out = /You get the point/.test(txt) ? "you" : /gets the point/.test(txt) ? "partner" : /a point each/.test(txt) ? "tie" : /Nobody/.test(txt) ? "nobody" : "x";
      const na = /No answer/.test(txt) ? "-noanswer" : "";
      const deciding = /win the match!|wins the match!|draw!/i.test(txt) ? "-deciding" : "";
      await shot(page, `06-reveal-r${round}-${out}${na}${deciding}-host`);
      await shot(sam, `06-reveal-r${round}-guest`);
      if (deciding || (!full && round >= 2)) break;
      for (const p of [page, sam]) await p.getByRole("button", { name: "Next round" }).click();
      round++;
      await expect(dial(page)).toBeVisible({ timeout: 15_000 });
      if (round === 2) {
        // both at the bottom: same guess (a tie or nobody)
        await move(page, -25); await move(sam, -25);
        await page.getByRole("button", { name: "Lock in" }).click();
        await sam.getByRole("button", { name: "Lock in" }).click();
      } else if (round === 3) {
        // host no answer (20 s)
        await move(sam, 1);
        await sam.getByRole("button", { name: "Lock in" }).click();
      } else {
        const a = round % 2 ? 1 : -4;
        await move(page, a); await move(sam, -a);
        await page.getByRole("button", { name: "Lock in" }).click();
        await sam.getByRole("button", { name: "Lock in" }).click();
      }
    }
    if (full) {
      await expect(page.getByRole("heading", { name: /win!|wins!|Draw/ })).toBeVisible({ timeout: 8000 });
      await page.waitForTimeout(2200);
      await shot(page, "10-won-host");
      await shot(sam, "10-won-guest");
    }
    await c2.close();
  });
}
