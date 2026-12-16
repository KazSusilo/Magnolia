import { expectAccessible } from "./a11y";
import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

// Accessibility results don't differ meaningfully between browsers, so scan once (in Chrome).
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Accessibility scans run in Chrome only",
);

test.describe("accessibility", () => {
  test("home page", async ({ page }) => {
    await page.goto("/");
    await expectAccessible(page);
  });

  test("#58: Colour Match's page, and its create pop-up", async ({ page }) => {
    await page.goto("/colour-match");
    await expectAccessible(page);
    await page.goto("/colour-match?action=create");
    await page.getByRole("dialog", { name: "Create a room" }).waitFor();
    await expectAccessible(page);
  });

  test("photobooth lobby, including the Rejoin card", async ({ page }) => {
    await page.goto("/photobooth");
    await expectAccessible(page);
    await createBooth(page, "Alex");
    await page.goto("/photobooth");
    await page.getByRole("region", { name: "Rejoin your room" }).waitFor();
    await expectAccessible(page);
  });

  test("create pop-up", async ({ page }) => {
    await page.goto("/photobooth?action=create");
    const create = page.getByRole("dialog").getByRole("button", { name: "Create", exact: true });
    // Scan once the human check has passed and the button has finished fading in from "disabled".
    await expect(create).toBeEnabled();
    await expect(create).toHaveCSS("opacity", "1");
    await expectAccessible(page);
  });

  test("join pop-up, including the error states (changed by #32 P6, P39: nothing while you type, 'No room…' on Join)", async ({
    page,
  }) => {
    await page.goto("/photobooth?action=join");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Room code").fill("ab0");
    await dialog.getByRole("button", { name: "Join", exact: true }).click();
    await dialog.getByText(/No room with that code/).waitFor();
    await expectAccessible(page);

    await dialog.getByLabel("Room code").fill("ZZZZZZ");
    await dialog.getByRole("button", { name: "Join", exact: true }).click();
    await dialog.getByText(/No room with that code/).waitFor();
    // Scan once Join room has finished fading back in from "disabled" (mid-fade, it reads as low contrast).
    const join = dialog.getByRole("button", { name: "Join", exact: true });
    await expect(join).toBeEnabled();
    await expect(join).toHaveCSS("opacity", "1");
    await expectAccessible(page);
  });

  test("room page: waiting, partner here, and editing your name (P5) (changed by #30 P10: in the tag menu)", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    await expectAccessible(page);

    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await expectAccessible(page);
    await expectAccessible(sam.page);

    await page.getByRole("button", { name: /edit your name and colour/ }).click();
    await page.getByRole("textbox", { name: "Your name" }).waitFor();
    // (The menu fades in for 0.1 s: check it once it's open, not half-faded.)
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
    );
    await expectAccessible(page);
    await sam.context.close();
  });

  test(
    "room page in a video call: camera button, live video, mute and camera controls (changed by #30 P8b: camera off is a named picture)",
    { tag: "@media" },
    async ({ page, browser }) => {
      const code = await createBooth(page, "Alex");
      const sam = await newPerson(browser);
      await joinBooth(sam.page, code, "Sam");
      await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
      await expectAccessible(page); // "Turn on camera" state
      await page.getByRole("button", { name: "Turn on camera" }).click();
      await sam.page.getByRole("button", { name: "Turn on camera" }).click();
      await expect(page.getByTestId("mic-toggle")).toBeVisible();
      await expect(page.getByTestId("partner-tile").getByText("Connecting video…")).toHaveCount(0, {
        timeout: 20_000,
      });
      await expectAccessible(page);
      await page.getByTestId("camera-toggle").click();
      // (#30 P8b: the outline picture, named for screen readers, with a "Camera off" badge.)
      await expect(
        sam.page.getByTestId("partner-tile").getByRole("img", { name: "Alex's camera is off" }),
      ).toBeVisible();
      await expectAccessible(sam.page);
      await sam.context.close();
    },
  );

  test("room page when the booth doesn't exist", async ({ page }) => {
    await page.goto("/room/ABCDEF");
    await page.getByRole("heading", { name: "No room here" }).waitFor();
    await expectAccessible(page);
  });

  test('#12 P21: the "Open somewhere else" screen (the booth opened in a second tab)', async ({
    page,
    context,
  }) => {
    const code = await createBooth(page, "Alex");
    const second = await context.newPage();
    await second.goto(`/room/${code.replace("-", "")}`);
    await expect(second.getByTestId("room-status")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Open somewhere else" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Use it here instead" })).toBeVisible();
    await expectAccessible(page);
  });

  test('#12 P21: the "Can\'t join this booth" screen (a full booth, opened by link)', async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    const third = await newPerson(browser);
    await third.page.goto(`/room/${code.replace("-", "")}`);
    await expect(third.page.getByRole("heading", { name: "Can't join this room" })).toBeVisible();
    await expectAccessible(third.page);
    await sam.context.close();
    await third.context.close();
  });

  test("invalid room page", async ({ page }) => {
    await page.goto("/photobooth/nope");
    await expectAccessible(page);
  });
});
