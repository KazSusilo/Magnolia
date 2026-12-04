import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * Two (or three) real people in a real booth: separate browser profiles talking to the real realtime
 * server. These are the "does it actually work end to end" tests for rooms.
 */
test.describe("being in a booth together", () => {
  test("create, share the code, partner joins: both see each other", async ({ page, browser }) => {
    const code = await createBooth(page, "Alex");
    await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);

    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(sam.page.getByTestId("booth-chip")).toContainText(code); // (the small chip: you're both here)
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    // Only the host gets Refresh room.
    await expect(page.getByRole("button", { name: "Refresh room" })).toBeVisible();
    await expect(sam.page.getByRole("button", { name: "Refresh room" })).toHaveCount(0);
    await sam.context.close();
  });

  test("the partner can join straight from the shared link", async ({ page, browser }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await sam.page.goto(`/photobooth/${code.replace("-", "")}`);
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await sam.context.close();
  });

  test("leaving and coming back, and closing the tab", async ({ page, browser }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    // Sam leaves on purpose: Alex sees the seat is free again.
    await sam.page.getByRole("button", { name: "Leave booth" }).click();
    await expect(sam.page).toHaveURL(/\/photobooth$/);
    await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);

    // Sam comes back with the code.
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    // Sam's tab closes (or the phone dies): Alex notices.
    await sam.page.close();
    await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);

    // Sam reopens the browser: the lobby offers to rejoin, and they're back in their own seat.
    const again = await sam.context.newPage();
    await again.goto("/photobooth");
    await again
      .getByRole("region", { name: "Rejoin your booth" })
      .getByRole("link", { name: "Rejoin" })
      .click();
    await expect(again.getByTestId("room-status")).toHaveText("Alex is here!");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await sam.context.close();
  });

  test("both leave, the host comes back first: everyone keeps their role", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    await sam.page.getByRole("button", { name: "Leave booth" }).click();
    await page.getByRole("button", { name: "Leave booth" }).click();
    await expect(page).toHaveURL(/\/photobooth$/);
    await expect(page.getByRole("region", { name: "Rejoin your booth" })).toHaveCount(0);

    // The host comes back first, by typing the code…
    await joinBooth(page, code, "Alex");
    await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);
    await expect(page.getByRole("button", { name: "Refresh room" })).toBeVisible(); // still host
    // …then the partner.
    await joinBooth(sam.page, code, "Sam");
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await expect(sam.page.getByRole("button", { name: "Refresh room" })).toHaveCount(0); // still guest
    await sam.context.close();
  });

  test("losing the internet: Reconnecting…, then back in the same seat when it returns", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(60_000);
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    await context.setOffline(true);
    await expect(page.getByText("Reconnecting…")).toBeVisible();
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!"); // the room stays on screen
    await expect(sam.page.getByTestId("room-status")).toHaveText(/waiting for your partner/i, {
      timeout: 20_000,
    });

    await context.setOffline(false);
    await expect(page.getByText("Reconnecting…")).toHaveCount(0, { timeout: 30_000 });
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await expect(page.getByRole("button", { name: "Refresh room" })).toBeVisible(); // still host
    await sam.context.close();
  });

  test("reloading keeps your seat and your role", async ({ page, browser }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    await page.reload();
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await expect(page.getByRole("button", { name: "Refresh room" })).toBeVisible(); // still host

    await sam.page.reload();
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await expect(sam.page.getByRole("button", { name: "Refresh room" })).toHaveCount(0);
    await sam.context.close();
  });

  test("changing your name updates it for your partner", async ({ page, browser }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    await sam.page.getByRole("button", { name: "Edit name" }).click();
    await sam.page.getByLabel("Your name").fill("Samantha");
    await sam.page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("room-status")).toHaveText("Samantha is here!");
    await sam.context.close();
  });

  test("a third person is told the booth is full", async ({ page, browser }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    const third = await newPerson(browser);
    await joinBooth(third.page, code, "Extra");
    await expect(
      third.page.getByRole("dialog").getByText("This booth is already full."),
    ).toBeVisible();
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await sam.context.close();
    await third.context.close();
  });

  test("opening the booth in a second tab moves you there; the first tab can take it back", async ({
    page,
    context,
  }) => {
    const code = await createBooth(page, "Alex");
    const second = await context.newPage();
    await second.goto(`/photobooth/${code.replace("-", "")}`);
    await expect(second.getByTestId("room-status")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Open somewhere else" })).toBeVisible();

    await page.getByRole("button", { name: "Use it here instead" }).click();
    await expect(page.getByTestId("room-status")).toBeVisible();
    await expect(second.getByRole("heading", { name: "Open somewhere else" })).toBeVisible();
  });
});

test.describe("Refresh room", () => {
  test("removes the partner, kills the old code, and moves the host to a new code", async ({
    page,
    browser,
  }) => {
    const oldCode = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, oldCode, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    await page.getByRole("button", { name: "Refresh room" }).click();
    const confirm = page.getByRole("dialog", { name: "Refresh room?" });
    await expect(confirm.getByText(/including Sam/)).toBeVisible();
    await confirm.getByRole("button", { name: "Refresh room" }).click();

    await expect(page.getByTestId("room-code")).not.toHaveText(oldCode);
    await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);
    const newCode = (await page.getByTestId("room-code").textContent())!.trim();
    await expect(page).toHaveURL(new RegExp(`/photobooth/${newCode.replace("-", "")}$`));
    await expect(page.getByRole("button", { name: "Refresh room" })).toBeVisible(); // still host

    await expect(
      sam.page.getByRole("heading", { name: "The host refreshed this booth" }),
    ).toBeVisible();

    // The old code no longer works.
    await joinBooth(sam.page, oldCode, "Sam");
    await expect(sam.page.getByRole("dialog").getByText(/refreshed this booth/)).toBeVisible();

    // The new one does.
    await joinBooth(sam.page, newCode, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await sam.context.close();
  });

  test("a partner with the old link (who wasn't in the booth) is told it was refreshed, without using up attempts", async ({
    page,
    browser,
  }) => {
    const oldCode = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Refresh room" }).click();
    await page
      .getByRole("dialog", { name: "Refresh room?" })
      .getByRole("button", { name: "Refresh room" })
      .click();
    await expect(page.getByTestId("room-code")).not.toHaveText(oldCode);

    const sam = await newPerson(browser);
    // The old link, opened several times…
    for (let i = 0; i < 6; i++) {
      await sam.page.goto(`/photobooth/${oldCode.replace("-", "")}`);
      await expect(
        sam.page.getByRole("heading", { name: "This booth was refreshed" }),
      ).toBeVisible();
    }
    // …and the old code typed into Join:
    await joinBooth(sam.page, oldCode, "Sam");
    const dialog = sam.page.getByRole("dialog");
    await expect(dialog.getByText(/refreshed this booth/)).toBeVisible();

    // None of that counted: a real typo now shows the plain message, with no countdown yet.
    await dialog.getByLabel("Booth code").fill("ZZZZZZ");
    await dialog.getByRole("button", { name: "Join booth" }).click();
    await expect(
      dialog.getByText("No booth with that code. Check it with your partner.", { exact: true }),
    ).toBeVisible();
    await sam.context.close();
  });

  test("cancel leaves everything as it was", async ({ page }) => {
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Refresh room" }).click();
    await page
      .getByRole("dialog", { name: "Refresh room?" })
      .getByRole("button", { name: "Cancel" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("room-code")).toHaveText(code);
  });
});

test.describe("wrong codes", () => {
  test("counts down, then blocks for 15 minutes (even a correct code)", async ({
    page,
    browser,
  }) => {
    const host = await newPerson(browser);
    const realCode = await createBooth(host.page, "Alex");

    await page.goto("/photobooth?action=join");
    const dialog = page.getByRole("dialog", { name: "Join a booth" });
    const box = dialog.getByLabel("Booth code");
    const join = dialog.getByRole("button", { name: "Join booth" });
    const wrong = ["ZZZZZZ", "ZZZZZY", "ZZZZZX", "ZZZZZW", "ZZZZZV"];

    await box.fill(wrong[0]!);
    await join.click();
    await expect(
      dialog.getByText("No booth with that code. Check it with your partner.", { exact: true }),
    ).toBeVisible();
    for (const [i, left] of ["3 attempts left", "2 attempts left", "1 attempt left"].entries()) {
      await box.fill(wrong[i + 1]!);
      await join.click();
      await expect(dialog.getByText(new RegExp(left))).toBeVisible();
    }
    await box.fill(wrong[4]!);
    await join.click();
    await expect(dialog.getByText(/Too many tries\. Try again in 15 minutes\./)).toBeVisible();

    await box.fill(realCode);
    await join.click();
    await expect(dialog.getByText(/Too many tries/)).toBeVisible();
    await expect(page).toHaveURL(/action=join$/);
    await host.context.close();
  });
});
