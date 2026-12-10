import type { Page } from "@playwright/test";
import { createBooth, expect, test } from "./fixtures";

/**
 * Waits until the open pop-up has finished arriving, as a person would before reaching for ×: Create's human
 * check has loaded (it adds content, which grows a phone's bottom sheet upwards) and the pop-up has stopped
 * moving (it slides up on phones). Otherwise a tap can land where the × was a moment ago.
 */
async function settled(page: Page) {
  const dialog = page.getByRole("dialog");
  const create = dialog.getByRole("button", { name: "Create", exact: true });
  if (await create.count()) await expect(create).toBeEnabled();
  await expect(async () => {
    const before = await dialog.boundingBox();
    await page.waitForTimeout(100);
    expect(await dialog.boundingBox()).toEqual(before);
  }).toPass({ timeout: 3_000 });
}

test.describe("photobooth lobby", () => {
  test("home page card opens the lobby", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /photobooth/i }).click();
    await expect(page).toHaveURL(/\/photobooth$/);
    await expect(page.getByRole("heading", { level: 1, name: "Photobooth" })).toBeVisible();
  });

  test("create a booth: name is remembered and you land in your new room (changed by #32 P8: your tag shows just your name)", async ({
    page,
  }) => {
    await page.goto("/photobooth");
    await page.getByRole("button", { name: /^create/i }).click();
    const dialog = page.getByRole("dialog", { name: "Create a room" });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel(/your name/i).fill("Alex");
    await dialog.getByRole("button", { name: "Create", exact: true }).click();

    await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
    await expect(page.getByTestId("room-code")).toHaveText(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
    await expect(page.getByTestId("self-tile").getByText("Alex", { exact: true })).toBeVisible();
    await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);

    // Next time, the name is pre-filled.
    await page.goto("/photobooth?action=create");
    await expect(page.getByRole("dialog").getByLabel(/your name/i)).toHaveValue("Alex");
  });

  test("the code box tidies messy codes, and a code that doesn't exist is explained (changed by #32 P6: the new wording)", async ({
    page,
  }) => {
    await page.goto("/photobooth");
    await page.getByRole("button", { name: /^join/i }).click();
    const dialog = page.getByRole("dialog", { name: "Join a room" });

    await dialog.getByLabel("Room code").fill("hhh ggg");
    await expect(dialog.getByLabel("Room code")).toHaveValue("HHH-GGG");
    await dialog.getByRole("button", { name: "Join", exact: true }).click();

    await expect(
      dialog.getByText("No room with that code, check with your partner", { exact: false }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/photobooth\?action=join$/);
  });

  test("join explains a bad code instead of navigating (changed by #32 P6, P39: 'No room with that code')", async ({
    page,
  }) => {
    await page.goto("/photobooth?action=join");
    const dialog = page.getByRole("dialog", { name: "Join a room" });
    await dialog.getByLabel("Room code").fill("abc");
    await dialog.getByRole("button", { name: "Join", exact: true }).click();
    await expect(
      dialog.getByText("No room with that code, check with your partner", { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/photobooth\?action=join$/);
  });

  test("Back button and Esc close the pop-up without leaving the lobby", async ({ page }) => {
    await page.goto("/photobooth");
    await page.getByRole("button", { name: /^join/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/photobooth$/);

    await page.getByRole("button", { name: /^create/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/photobooth$/);
  });

  test("shared links are normalised and bad ones explained", async ({ page }) => {
    const code = await createBooth(page, "Alex");
    await page.goto(`/room/${code.toLowerCase()}`); // e.g. "abc-def"
    await expect(page).toHaveURL(new RegExp(`/room/${code.replace("-", "")}$`));
    await expect(page.getByTestId("room-code")).toHaveText(code);

    await page.goto("/room/ABCDEF"); // well-formed but no such booth
    await expect(page.getByRole("heading", { name: "No room here" })).toBeVisible();

    await page.goto("/photobooth/nope");
    await expect(page.getByRole("heading", { name: /doesn't look right/i })).toBeVisible();
  });

  test("#06 P3: Esc, the Close (×) button and clicking the background each close the pop-up", async ({
    page,
  }) => {
    const dialog = page.getByRole("dialog");
    const closers: [string, () => Promise<void>][] = [
      ["Esc", () => page.keyboard.press("Escape")],
      ["Close (×)", () => dialog.getByRole("button", { name: "Close" }).click()],
      // The top-left corner is the dimmed background on every screen size (the card is centred, or a bottom sheet).
      ["background", () => page.mouse.click(5, 5)],
    ];
    await page.goto("/photobooth");
    for (const [how, close] of closers) {
      for (const which of ["Create", "Join"] as const) {
        await page.getByRole("button", { name: new RegExp(`^${which}`) }).click();
        await expect(page.getByRole("dialog", { name: `${which} a room` }), how).toBeVisible();
        await settled(page);
        await close();
        await expect(dialog, `${how} closes ${which}`).toHaveCount(0);
        await expect(page).toHaveURL(/\/photobooth$/);
      }
    }
  });

  test("#06 P3: clicking inside the pop-up card doesn't close it", async ({ page }) => {
    await page.goto("/photobooth?action=join");
    const dialog = page.getByRole("dialog", { name: "Join a room" });
    await dialog.getByRole("heading", { name: "Join a room" }).click();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/photobooth\?action=join$/);
  });

  test("#06 P3: closing a pop-up opened from a direct link leaves you on /photobooth", async ({
    page,
  }) => {
    const closers: [string, () => Promise<void>][] = [
      ["Esc", () => page.keyboard.press("Escape")],
      ["Close (×)", () => page.getByRole("dialog").getByRole("button", { name: "Close" }).click()],
      ["background", () => page.mouse.click(5, 5)],
    ];
    for (const [how, close] of closers) {
      for (const action of ["join", "create"]) {
        await page.goto("/"); // somewhere else first: closing must not go back there
        await page.goto(`/photobooth?action=${action}`);
        await expect(page.getByRole("dialog")).toBeVisible();
        await settled(page);
        await close();
        await expect(page.getByRole("dialog"), `${how} closes ?action=${action}`).toHaveCount(0);
        await expect(page).toHaveURL(/\/photobooth$/);
        await expect(page.getByRole("heading", { level: 1, name: "Photobooth" })).toBeVisible();
      }
    }
  });

  test("#06 P3: keyboard focus stays inside an open pop-up (Tab and Shift+Tab)", async ({
    page,
  }) => {
    await page.goto("/photobooth?action=join");
    const dialog = page.getByRole("dialog", { name: "Join a room" });
    await expect(dialog.getByLabel("Room code")).toBeVisible();
    await dialog.getByLabel(/your name/i).focus();

    /** Where focus is: inside the pop-up, on the page behind it, or outside the page (the browser's own UI). */
    const where = () =>
      page.evaluate(() => {
        const active = document.activeElement;
        if (!active || active === document.body) return "outside the page";
        return active.closest("dialog[open]")
          ? "dialog"
          : `behind: ${active.outerHTML.slice(0, 80)}`;
      });

    for (const key of ["Tab", "Shift+Tab"]) {
      let inside = 0;
      for (let i = 0; i < 15; i++) {
        await page.keyboard.press(key);
        const at = await where();
        expect(at, `after ${i + 1} × ${key}`).not.toMatch(/^behind/);
        if (at === "dialog") inside++;
      }
      expect(inside, `${key} keeps cycling through the pop-up`).toBeGreaterThanOrEqual(10);
    }
  });

  for (const path of ["/photobooth/%E0%A4%A", "/photobooth/AB%ZZ", "/room/AB%ZZ"]) {
    test(`#06 P10: a link with a broken % (${path}) shows "doesn't look right", and Enter a code opens Join`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { name: "Hmm, that code doesn't look right" }),
      ).toBeVisible();
      await page.getByRole("link", { name: "Enter a code" }).click();
      await expect(page.getByRole("dialog", { name: "Join a room" })).toBeVisible();
      await expect(page).toHaveURL(/\/photobooth\?action=join$/);
    });
  }

  test("#06 P1/P3: on a phone (390px) the strips sit under the buttons and the pop-up is a bottom sheet (changed by #32 P4: the preview is a 2 cut card and a strip)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/photobooth");
    const join = await page.getByRole("button", { name: /^join/i }).boundingBox();
    const strips = await page
      .getByRole("img", { name: /^A sample 2 cut photo card/ })
      .boundingBox();
    expect(join && strips).toBeTruthy();
    expect(strips!.y).toBeGreaterThanOrEqual(join!.y + join!.height); // below the buttons

    await page.getByRole("button", { name: /^join/i }).click();
    const dialog = page.getByRole("dialog", { name: "Join a room" });
    await expect(dialog).toBeVisible();
    // It slides up: wait for it to settle, then it touches the bottom edge and spans the width.
    await expect(async () => {
      const sheet = (await dialog.boundingBox())!;
      expect(Math.abs(sheet.y + sheet.height - 844)).toBeLessThanOrEqual(1);
      expect(sheet.x).toBeLessThanOrEqual(1);
      expect(Math.abs(sheet.width - 390)).toBeLessThanOrEqual(1);
    }).toPass({ timeout: 3_000 });
  });

  test("#06 P1/P3: at 1280px the strips are beside the buttons and the pop-up is a centred card (changed by #32 P4: the preview is a 2 cut card and a strip)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/photobooth");
    const join = await page.getByRole("button", { name: /^join/i }).boundingBox();
    const create = await page.getByRole("button", { name: /^create/i }).boundingBox();
    const strips = await page
      .getByRole("img", { name: /^A sample 2 cut photo card/ })
      .boundingBox();
    expect(join && create && strips).toBeTruthy();
    expect(strips!.x).toBeGreaterThanOrEqual(join!.x + join!.width); // to the right…
    expect(strips!.y).toBeLessThan(join!.y + join!.height); // …on the same level, not below
    expect(strips!.y + strips!.height).toBeGreaterThan(create!.y);

    await page.getByRole("button", { name: /^join/i }).click();
    const dialog = page.getByRole("dialog", { name: "Join a room" });
    await expect(dialog).toBeVisible();
    await expect(async () => {
      const card = (await dialog.boundingBox())!;
      expect(800 - (card.y + card.height)).toBeGreaterThan(20); // not touching the bottom
      expect(Math.abs(card.x + card.width / 2 - 640)).toBeLessThanOrEqual(2); // centred
    }).toPass({ timeout: 3_000 });
  });

  test("copy link puts the room URL on the clipboard (changed by #30 P7: the room chip is the copy button; #32 P43: its link icon)", async ({
    page,
    context,
    browserName,
  }) => {
    // Only Chrome lets tests read the clipboard; the button itself is checked in the component tests.
    test.skip(browserName !== "chromium", "Clipboard reading is Chrome-only in Playwright");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Copy the invite link" }).click();
    await expect(page.getByRole("banner").getByTestId("copied-tick")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(new RegExp(`/room/${code.replace("-", "")}$`));
  });
});

test.describe("#06 P7: where keyboard focus starts in the pop-ups (real browsers)", () => {
  test("Create: on the name field", async ({ page }) => {
    await page.goto("/photobooth?action=create");
    const dialog = page.getByRole("dialog", { name: "Create a room" });
    await expect(dialog.getByLabel(/your name/i)).toBeFocused();
  });

  test("Join: on the code box, with or without a remembered name", async ({ page }) => {
    await page.goto("/photobooth?action=join");
    const dialog = page.getByRole("dialog", { name: "Join a room" });
    await expect(dialog.getByLabel("Room code")).toBeFocused();
    await page.evaluate(() => localStorage.setItem("magnolia:displayName", "Sam"));
    await page.reload();
    await expect(
      page.getByRole("dialog", { name: "Join a room" }).getByLabel("Room code"),
    ).toBeFocused();
  });
});
