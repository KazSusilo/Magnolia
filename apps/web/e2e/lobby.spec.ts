import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, newPerson, test } from "./fixtures";

/**
 * #20 the lobby, in real browsers (tests written from docs/specs/20-lobby.md before the code): two people, real
 * servers, no seeded state.
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

/**
 * A video's person colour (#30 P8: the halo, a ring drawn from --person-color, replaced the border), read as the
 * colour the browser actually paints for the tag's dot, which uses the same --person-color.
 */
const tileColour = (p: Page, id: string) =>
  p
    .getByTestId(id)
    .getByTestId("tile-corner")
    .evaluate(
      (corner) => getComputedStyle(corner.querySelector("span[aria-hidden]")!).backgroundColor,
    );

async function together(page: Page, browser: import("@playwright/test").Browser) {
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}

test.describe("#20 the lobby", () => {
  // (#84 step 4: P1, P3, both starting in the lobby and both Ready taking you to Layout, are polish32's P10, P11.)
  // (#84 list 2: P4, the cameras' size alone and together at 1280 × 800, is in lobby67's 1280 × 800 cameras test.)
  test("P6: clicking the code copies it (changed by #30 P7: one chip copies the room link; #32 P43: the code copies the code)", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: `Room ${code}: copy the code` }).click();
    const bar = page.getByRole("banner");
    await expect(bar.getByTestId("copied-tick")).toBeVisible();
    await expect(bar).toContainText("Code copied");
  });

  test(
    "P12, P14, P15: Alex picks Lime: Sam sees it on Alex's video at once, and Lime is crossed out for Sam (changed by #30 P8, P10: the tag menu, the halo) (changed by #36 P3: Teal is gone, Lime instead)",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      const lime = "rgb(163, 230, 53)";
      const { sam } = await together(page, browser);
      await page.getByRole("button", { name: /edit your name and colour/ }).click();
      await page.getByRole("radio", { name: "Lime", exact: true }).click();
      await expect(page.getByRole("radio", { name: "Lime", exact: true })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await expect.poll(() => tileColour(page, "self-tile")).toBe(lime);
      await expect.poll(() => tileColour(sam.page, "partner-tile")).toBe(lime);
      await sam.page.getByRole("button", { name: /edit your name and colour/ }).click();
      const taken = sam.page.getByRole("radio", { name: "Lime, Alex's colour" });
      await expect(taken).toHaveAttribute("aria-disabled", "true");
      // Tapping it anyway changes nothing (force: it's marked disabled, so Playwright would otherwise wait).
      await taken.click({ force: true });
      await expect(taken).toHaveAttribute("aria-checked", "false");
      await expect.poll(() => tileColour(sam.page, "self-tile")).not.toBe(lime);
      await sam.context.close();
    },
  );

  test("P10: once the Photobooth starts, no 🖌 or ✏; a reload keeps your colour (changed by #30 P9: your tag is a button only in the lobby; by #32 P8: it shows just your name)", async ({
    page,
    browser,
  }) => {
    const violet = "rgb(167, 139, 250)";
    const { sam } = await together(page, browser);
    const samsTag = sam.page.getByRole("button", { name: /edit your name and colour/ });
    await samsTag.click();
    await sam.page.getByRole("radio", { name: "Violet", exact: true }).click();
    await sam.page.keyboard.press("Escape");
    await expect(sam.page.getByRole("radio", { name: "Violet", exact: true })).toHaveCount(0);
    await expect(samsTag).toBeFocused();
    await page.getByRole("button", { name: "Ready" }).click();
    await sam.page.getByRole("button", { name: "Ready" }).click();
    await expect(sam.page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    await expect(sam.page.getByRole("button", { name: /edit your name and colour/ })).toHaveCount(
      0,
    );
    await expect(sam.page.getByRole("button", { name: /colour/i })).toHaveCount(0);
    await expect(sam.page.getByTestId("self-tile")).toContainText("Sam");
    await expect(sam.page.getByTestId("self-tile")).not.toContainText("You (Sam)");
    await sam.page.reload();
    await expect(sam.page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    await expect.poll(() => tileColour(sam.page, "self-tile")).toBe(violet);
    await sam.context.close();
  });

  // (#84 list 2: P9, your partner gone and back on the same step, is booth-layout's P14, and closing the tab is
  // rooms.spec's "leaving and coming back, and closing the tab".)
});

test.describe("#20 review: on a phone-sized screen", { tag: "@phone" }, () => {
  test.use({ viewport: { width: 375, height: 700 } });

  test("P12: the colour panel shows whole (every colour can be clicked, nothing cut off) (changed by #30 P10: it's the tag menu, with no ✕)", async ({
    page,
  }) => {
    await createBooth(page, "Alex");
    await page.getByRole("button", { name: /edit your name and colour/ }).click();
    const targets = [
      page.getByRole("textbox", { name: "Your name" }),
      // (changed by #36 P3: Teal is gone, so Lime.)
      ...["Pink", "Blue", "Lime", "Violet"].map((name) =>
        page.getByRole("radio", { name, exact: true }),
      ),
      page.getByRole("switch", { name: /Show my local time/ }),
    ];
    for (const target of targets) {
      const name = (await target.getAttribute("aria-label")) ?? (await target.textContent()) ?? "";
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
