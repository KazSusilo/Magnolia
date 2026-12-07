import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * #20 the lobby, in real browsers (tests written from docs/specs/20-lobby.md before the code): two people, real
 * servers, no seeded state.
 */
test.use({ viewport: { width: 1280, height: 800 } });

const lobbyHeading = (p: Page) => p.getByRole("heading", { name: "What shall we do?" });
const tileWidths = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('section[aria-label="Booth"] [data-role]')].map(
      (t) => Math.round(t.getBoundingClientRect().width),
    ),
  );
const pageScrolls = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);

async function together(page: Page, browser: import("@playwright/test").Browser) {
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}

test.describe("#20 the lobby", () => {
  test("P1, P3: you both start in the lobby; both press Ready: you're both on the Photobooth's Layout", async ({
    page,
    browser,
  }) => {
    const { sam } = await together(page, browser);
    for (const p of [page, sam.page]) await expect(lobbyHeading(p)).toBeVisible();
    await page.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByRole("status", { name: "Ready" })).toHaveText("Waiting for Sam…");
    await expect(sam.page.getByRole("status", { name: "Ready" })).toHaveText("Alex is ready");
    await sam.page.getByRole("button", { name: "Ready" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Choose layout" })).toBeVisible();
      await expect(lobbyHeading(p)).toHaveCount(0);
    }
    await sam.context.close();
  });

  test("P4: bigger cameras in the lobby at 1280 × 800 (today 375 wide): the same alone and together, no scrolling", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    await expect(lobbyHeading(page)).toBeVisible();
    const alone = await tileWidths(page);
    expect(alone).toHaveLength(2);
    for (const w of alone) expect(w).toBeGreaterThanOrEqual(430);
    expect(await pageScrolls(page)).toBe(false);
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    expect(await tileWidths(page)).toEqual(alone);
    expect(await pageScrolls(page)).toBe(false);
    await sam.context.close();
  });

  test("P6: clicking the code copies it", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: `Copy code ${code}` }).click();
    await expect(page.getByRole("banner")).toContainText("Copied!");
  });

  test("P12, P14, P15: Alex picks Teal: Sam sees it on Alex's video at once, and Teal is crossed out for Sam", async ({
    page,
    browser,
  }) => {
    const teal = "rgb(20, 184, 166)";
    const { sam } = await together(page, browser);
    await page.getByRole("button", { name: "Change your colour" }).click();
    await page
      .getByRole("dialog", { name: "Your colour" })
      .getByRole("button", { name: "Teal" })
      .click();
    const border = (p: Page, id: string) =>
      p.getByTestId(id).evaluate((el) => getComputedStyle(el).borderTopColor);
    await expect.poll(() => border(page, "self-tile")).toBe(teal);
    await expect.poll(() => border(sam.page, "partner-tile")).toBe(teal);
    await sam.page.getByRole("button", { name: "Change your colour" }).click();
    await expect(
      sam.page
        .getByRole("dialog", { name: "Your colour" })
        .getByRole("button", { name: "Teal, Alex's colour" }),
    ).toBeDisabled();
    await sam.context.close();
  });

  test("P10: once the Photobooth starts, no 🖌 or ✏; a reload keeps your colour", async ({
    page,
    browser,
  }) => {
    const violet = "rgb(167, 139, 250)";
    const { sam } = await together(page, browser);
    await sam.page.getByRole("button", { name: "Change your colour" }).click();
    await sam.page
      .getByRole("dialog", { name: "Your colour" })
      .getByRole("button", { name: "Violet" })
      .click();
    await sam.page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Ready" }).click();
    await sam.page.getByRole("button", { name: "Ready" }).click();
    await expect(sam.page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    await expect(sam.page.getByRole("button", { name: "Change your colour" })).toHaveCount(0);
    await expect(sam.page.getByRole("button", { name: /edit your name$/ })).toHaveCount(0);
    await sam.page.reload();
    await expect(sam.page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    await expect
      .poll(() =>
        sam.page.getByTestId("self-tile").evaluate((el) => getComputedStyle(el).borderTopColor),
      )
      .toBe(violet);
    await sam.context.close();
  });

  test("P9: Sam drops out on Layout: Alex stays there; Sam comes back to Layout, not the lobby", async ({
    page,
    browser,
  }) => {
    const { code, sam } = await together(page, browser);
    await page.getByRole("button", { name: "Ready" }).click();
    await sam.page.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    await sam.context.close();
    await expect(page.getByTestId("partner-tile")).toContainText(
      "Sam left. They can rejoin with the code.",
    );
    await expect(page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    const back = await newPerson(browser);
    await joinBooth(back.page, code, "Sam");
    await expect(back.page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    await back.context.close();
  });
});

test.describe("#20 review: on a phone-sized screen", () => {
  test.use({ viewport: { width: 375, height: 700 } });

  test("P12: the colour panel shows whole (its ✕ and every colour can be clicked, nothing cut off)", async ({
    page,
  }) => {
    await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Change your colour" }).click();
    const panel = page.getByRole("dialog", { name: "Your colour" });
    for (const name of ["Close", "Blue", "Teal"]) {
      const target = panel.getByRole("button", { name, exact: true });
      // What's really on screen at the button's middle is the button (not clipped by the video's edge).
      const onTop = await target.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!at && (at === el || el.contains(at));
      });
      expect(onTop, name).toBe(true);
    }
  });
});

test.describe("#20 the cursors", { tag: "@media" }, () => {
  test("P19: with both cameras on, Alex's pointer moving shows as an arrow on Sam's screen", async ({
    page,
    browser,
    browserName,
  }) => {
    test.skip(browserName !== "chromium" && browserName !== "firefox", "needs a fake camera");
    const { sam } = await together(page, browser);
    for (const p of [page, sam.page]) {
      await p.getByRole("button", { name: "Turn on camera" }).click();
    }
    // Once the direct connection is up, a move on Alex's page arrives on Sam's.
    await expect(async () => {
      await page.mouse.move(300 + Math.random() * 50, 300);
      await expect(sam.page.getByTestId("partner-cursor")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 30_000 });
    await sam.context.close();
  });
});
