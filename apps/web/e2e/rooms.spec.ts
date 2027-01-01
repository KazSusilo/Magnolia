import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test, leaveBooth } from "./fixtures";

/**
 * What the tag shows on screen (changed by #30 P42: the tag also holds a short "You", hidden on a big tile and shown
 * on a small one, so its text is read as you see it).
 */
const VISIBLE = { useInnerText: true };
/**
 * Your own name tag (a button that edits your name), on the tile for your seat: so it also says which seat you're in.
 * (Changed by #30 P9, P10: it opens your tag menu, "…, edit your name and colour (Pink)".)
 */
const ownTag = (p: Page, role: "host" | "guest") =>
  p
    .locator(`section[aria-label="Booth"] [data-role="${role}"]`)
    .getByRole("button", { name: /edit your name and colour/ });

/**
 * Two (or three) real people in a real booth: separate browser profiles talking to the real realtime
 * server. These are the "does it actually work end to end" tests for rooms.
 */
test.describe("being in a booth together", () => {
  test(
    "create, share the code, partner joins: both see each other",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      const code = await createBooth(page, "Alex");
      await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);

      const sam = await newPerson(browser);
      await joinBooth(sam.page, code, "Sam");
      await expect(sam.page.getByTestId("booth-chip")).toContainText(code); // (the small chip: you're both here)
      await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
      await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

      // Each of you is in your own seat (your tag is the one you can edit); nobody has Refresh room (P6).
      await expect(ownTag(page, "host")).toBeVisible();
      await expect(ownTag(sam.page, "guest")).toBeVisible();
      for (const p of [page, sam.page]) {
        await expect(p.getByRole("button", { name: /refresh/i })).toHaveCount(0);
      }
      await sam.context.close();
    },
  );

  test(
    "the partner can join straight from the shared link",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      const code = await createBooth(page, "Alex");
      const sam = await newPerson(browser);
      await sam.page.goto(`/room/${code.replace("-", "")}`);
      await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
      await sam.context.close();
    },
  );

  test("leaving and coming back, and closing the tab", async ({ page, browser }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    // Sam leaves on purpose: Alex sees the seat is free again.
    await leaveBooth(sam.page);
    await expect(sam.page).toHaveURL(/\/$/); // (changed by #58 P14: Leave goes home);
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
      .getByRole("region", { name: "Rejoin your room" })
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

    await leaveBooth(sam.page);
    await leaveBooth(page);
    await expect(page).toHaveURL(/\/$/); // (changed by #58 P14: Leave goes home);
    await expect(page.getByRole("region", { name: "Rejoin your room" })).toHaveCount(0);

    // The host comes back first, by typing the code…
    await joinBooth(page, code, "Alex");
    await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);
    await expect(ownTag(page, "host")).toBeVisible(); // still host
    // …then the partner.
    await joinBooth(sam.page, code, "Sam");
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await expect(ownTag(sam.page, "guest")).toBeVisible(); // still guest
    await sam.context.close();
  });

  test("#12 P12: losing the internet: Reconnecting…, then back in the same seat within 5 s of it returning", async ({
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

    // #12 P12: back online it reconnects straight away (~2 s in the browser), in the same seat: within 5 s, for both.
    await context.setOffline(false);
    const backOnline = Date.now();
    await expect(page.getByText("Reconnecting…")).toHaveCount(0, { timeout: 5_000 });
    const left = Math.max(0, 5_000 - (Date.now() - backOnline));
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!", {
      timeout: left,
    });
    expect(Date.now() - backOnline).toBeLessThanOrEqual(5_000);
    await expect(ownTag(page, "host")).toBeVisible(); // still host
    await sam.context.close();
  });

  test("reloading keeps your seat and your role", async ({ page, browser }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

    await page.reload();
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await expect(ownTag(page, "host")).toBeVisible(); // still host

    await sam.page.reload();
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await expect(ownTag(sam.page, "guest")).toBeVisible();
    await sam.context.close();
  });

  test(
    "a third person is told the booth is full",
    // #84 P8: Chrome only (the room refuses a third person, tested in its own tests; the message is drawn in the same spot every browser already draws in photobooth-lobby).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      const code = await createBooth(page, "Alex");
      const sam = await newPerson(browser);
      await joinBooth(sam.page, code, "Sam");
      await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");

      const third = await newPerson(browser);
      await joinBooth(third.page, code, "Extra");
      await expect(
        third.page.getByRole("dialog").getByText("This room is already full."),
      ).toBeVisible();
      await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
      await sam.context.close();
      await third.context.close();
    },
  );

  test("opening the booth in a second tab moves you there; the first tab can take it back", async ({
    page,
    context,
  }) => {
    const code = await createBooth(page, "Alex");
    const second = await context.newPage();
    await second.goto(`/room/${code.replace("-", "")}`);
    await expect(second.getByTestId("room-status")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Open somewhere else" })).toBeVisible();

    await page.getByRole("button", { name: "Use it here instead" }).click();
    await expect(page.getByTestId("room-status")).toBeVisible();
    await expect(second.getByRole("heading", { name: "Open somewhere else" })).toBeVisible();
  });
});

test.describe("P1–P3: your name, on your name tag", () => {
  test("rename yourself from your tag: your partner sees it at once; Esc closes, back on your tag; clicking away closes (changed by #30 P10: the tag menu saves as you type, so there's no Enter to save or Esc to cancel; by #32 P8: the tag shows just your name)", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    const samSeesAlex = sam.page.getByTestId("partner-tile");
    await expect(samSeesAlex).toContainText("Alex");
    const box = page.getByRole("textbox", { name: "Your name" });

    // Click, type: it saves as you type.
    await ownTag(page, "host").click();
    await expect(box).toHaveValue("Alex");
    await expect(box).toBeFocused();
    await page.keyboard.type("Lex"); // the name was selected, so this replaces it
    await expect(ownTag(page, "host")).toHaveText("Lex", VISIBLE);
    await expect(samSeesAlex).toContainText("Lex");
    // (#84 step 4: from the old "changing your name updates it for your partner": the line saying who's here too.)
    await expect(sam.page.getByTestId("room-status")).toHaveText("Lex is here!");
    // Esc closes the menu (the name stays: it's already saved) and focus goes back to your tag.
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(ownTag(page, "host")).toHaveText("Lex", VISIBLE);
    await expect(ownTag(page, "host")).toBeFocused();

    // Keyboard only: Enter on the tag opens the menu; Esc closes it, back on the tag.
    await page.keyboard.press("Enter");
    await expect(box).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(ownTag(page, "host")).toBeFocused();

    // Space on the tag opens it too; the box takes 24 characters at most, however many you type.
    await page.keyboard.press("Space");
    await expect(box).toBeFocused();
    await page.keyboard.type("x".repeat(30));
    await expect(box).toHaveValue("x".repeat(24));
    await expect(ownTag(page, "host")).toHaveText("x".repeat(24), VISIBLE);
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(ownTag(page, "host")).toBeFocused();

    // Clicking away closes it; what you typed is kept.
    await ownTag(page, "host").click();
    await expect(box).toBeFocused();
    await page.keyboard.type("Alexa");
    await page.getByTestId("pick-panel").getByRole("heading", { name: "Photobooth" }).click();
    await expect(box).toHaveCount(0);
    await expect(ownTag(page, "host")).toHaveText("Alexa", VISIBLE);
    await expect(samSeesAlex).toContainText("Alexa");
    await sam.context.close();
  });

  test("works while you wait alone, and the lobby remembers your new name next time (changed by #30 P10: saves as you type; by #32 P8: just your name)", async ({
    page,
  }) => {
    await createBooth(page, "Alex");
    await ownTag(page, "host").click();
    await page.keyboard.type("Lex");
    await page.keyboard.press("Escape");
    await expect(ownTag(page, "host")).toHaveText("Lex", VISIBLE);
    await leaveBooth(page);
    await expect(page).toHaveURL(/\/$/); // (changed by #58 P14: Leave goes home);
    await page.goto("/photobooth?action=create");
    await expect(
      page.getByRole("dialog", { name: "Create a room" }).getByLabel(/your name/i),
    ).toHaveValue("Lex");
  });
});

test.describe("P8: a code that leaked: leave and make a new booth", () => {
  test(
    "the new booth has a new code; the stranger is left behind in the old one",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      const oldCode = await createBooth(page, "Alex");
      const stranger = await newPerson(browser);
      await joinBooth(stranger.page, oldCode, "Stranger");
      await expect(page.getByTestId("room-status")).toHaveText("Stranger is here!");

      await leaveBooth(page);
      await expect(page).toHaveURL(/\/$/); // (changed by #58 P14: Leave goes home);
      const newCode = await createBooth(page, "Alex");
      expect(newCode).not.toBe(oldCode);
      await expect(page.getByTestId("room-status")).toHaveText(/waiting for your partner/i);
      await expect(stranger.page.getByTestId("room-status")).toHaveText(
        /waiting for your partner/i,
      );
      await stranger.context.close();
    },
  );
});

test.describe("wrong codes", () => {
  test(
    "counts down, then blocks for 15 minutes (even a correct code) (changed by #32 P6: the new wording, 'tries')",
    // #84 P8: Chrome only (the countdown and the block are the room's decision, tested in its own tests; the dialog's errors show in every browser in photobooth-lobby).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      const host = await newPerson(browser);
      const realCode = await createBooth(host.page, "Alex");

      await page.goto("/photobooth?action=join");
      const dialog = page.getByRole("dialog", { name: "Join a room" });
      const box = dialog.getByLabel("Room code");
      const join = dialog.getByRole("button", { name: "Join", exact: true });
      const wrong = ["ZZZZZZ", "ZZZZZY", "ZZZZZX", "ZZZZZW", "ZZZZZV"];

      await box.fill(wrong[0]!);
      await join.click();
      await expect(
        dialog.getByText("No room with that code, check with your partner", { exact: true }),
      ).toBeVisible();
      for (const [i, left] of [
        "\\(3 tries left\\)",
        "\\(2 tries left\\)",
        "\\(1 try left\\)",
      ].entries()) {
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
    },
  );
});

test("P1: your tag fits what it shows (no empty space): your dot, name and pencil, at rest and on hover alike (changed by #30 P9: the tag starts with your colour dot; by #32 P8: just your name; by #36 P6: the pencil always shows)", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Hover is a mouse thing");
  await createBooth(page, "Alex");
  const tag = ownTag(page, "host");
  // The space before and after what the tag shows (its colour dot … the pencil), inside the tag's edges.
  const gaps = () =>
    tag.evaluate((button) => {
      const pencil = button.querySelector(".tag-pencil")!.getBoundingClientRect();
      const dot = button.querySelector("span[aria-hidden]")!.getBoundingClientRect();
      const b = button.getBoundingClientRect();
      return { before: dot.left - b.left, after: b.right - pencil.right, width: b.width };
    });
  const settle = () =>
    page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished),
      ),
    );
  await page.mouse.move(0, 0);
  await settle();
  const rest = await gaps();
  expect(Math.abs(rest.after - rest.before)).toBeLessThanOrEqual(1.5); // just the padding on each side
  await tag.hover();
  await settle();
  const hovered = await gaps();
  // (#36 P6: the pencil is there already, so hovering only lifts the tag; it doesn't widen.)
  expect(Math.abs(hovered.width - rest.width)).toBeLessThanOrEqual(1);
});

test.describe("privacy and names on screen", () => {
  test(
    '#12 P6 (#25 P8): in a room the tab title is exactly "Room · Magnolia" and never shows the code',
    // #84 P8: Chrome only (the title is plain text: nothing for a browser to draw differently).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      const code = await createBooth(page, "Alex");
      const bare = code.replace("-", "");
      await expect(page).toHaveTitle("Room · Magnolia");

      // Still generic once the partner is in (nothing rewrites it later), on both screens.
      const sam = await newPerson(browser);
      await joinBooth(sam.page, code, "Sam");
      await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
      for (const p of [page, sam.page]) {
        await expect(p).toHaveTitle("Room · Magnolia");
        const title = await p.title();
        expect(title).not.toContain(code);
        expect(title).not.toContain(bare);
      }
      await sam.context.close();
    },
  );

  test(
    "#06 P5 / #12 P5: a partner named like HTML is shown as that text on both screens; nothing runs (changed by #32 P8: your tag shows just the name)",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      // Names are at most 24 characters (#06 P4), so this is an attack that fits: an <img> whose onerror sets a global.
      const evil = "<img src=x onerror=_x=1>";
      expect(evil).toHaveLength(24);

      const code = await createBooth(page, "Alex");
      const sam = await newPerson(browser);
      await joinBooth(sam.page, code, evil);

      await expect(page.getByTestId("room-status")).toHaveText(`${evil} is here!`);
      await expect(page.getByTestId("partner-tile")).toContainText(evil);
      await expect(ownTag(sam.page, "guest")).toHaveText(evil, VISIBLE);

      for (const p of [page, sam.page]) {
        await expect(p.locator('img[src="x"]')).toHaveCount(0);
        expect(await p.evaluate(() => (window as unknown as { _x?: unknown })._x)).toBeUndefined();
      }
      await sam.context.close();
    },
  );
});

test.describe("#25 P5, P6: room links", () => {
  // (#84 step 4: P5, a new room's page is /room/CODE, is checked by createBooth in nearly every test.)
  test(
    "P6: an old /photobooth/CODE link (lowercase, with the dash) takes you to /room/CODE, into the room",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page, browser }) => {
      const code = await createBooth(page, "Alex");
      const sam = await newPerson(browser);
      await sam.page.goto(`/photobooth/${code.toLowerCase()}`);
      await expect(sam.page).toHaveURL(new RegExp(`/room/${code.replace("-", "")}$`));
      await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
      await sam.context.close();
    },
  );

  test(
    "P6: the old link's redirect is permanent (301, changed by #44: Cloudflare's rule), to /room/CODE, tidied by the room page",
    // #84 P8: Chrome only (a redirect is Cloudflare's, the same for every browser).
    { tag: "@chrome" },
    async ({ request, page }) => {
      const res = await request.get("/photobooth/abc-def", { maxRedirects: 0 });
      expect(res.status()).toBe(301);
      expect(new URL(res.headers()["location"]!, "http://x").pathname).toBe("/room/abc-def");
      await page.goto("/photobooth/abc-def");
      await expect(page).toHaveURL(/\/room\/ABCDEF$/);
    },
  );

  test(
    "P6 (negative): a malformed old link: the 'doesn't look right' page (changed by #44: at /room/<what you opened>)",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page }) => {
      await page.goto("/photobooth/nope");
      await expect(
        page.getByRole("heading", { name: "Hmm, that code doesn't look right" }),
      ).toBeVisible();
      await expect(
        page.getByText("Room codes are 6 characters, like ABC-DEF.", { exact: false }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/room\/nope$/);
    },
  );

  test(
    "P6 (attack): an old link can't send you anywhere else (only ever to /room/ on this site)",
    // #84 P8: Chrome only (plain requests, no browser).
    { tag: "@chrome" },
    async ({ request }) => {
      for (const path of [
        "/photobooth/%2F%2Fevil.example",
        "/photobooth/..%2F..%2Fx",
        "/photobooth/ABCDEF%3Fx=1",
      ]) {
        const res = await request.get(path, { maxRedirects: 0 });
        const to = res.headers()["location"];
        // (Changed by #44: Cloudflare's rule keeps what came after /photobooth/; the room page then shows "doesn't
        // look right". Still never another site.)
        if (to) {
          const url = new URL(to, "http://x");
          expect(url.host).toBe("x");
          expect(url.pathname.startsWith("/room/")).toBe(true);
        } else expect(res.status()).toBe(200);
      }
    },
  );
});

test.describe("#75 Decision 6: a rename held up on the way", () => {
  test("your first change reaches the room late (0.4 s): your partner still ends up with your latest name", async ({
    page,
    browser,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "the delay is the same in every browser: once, in Chrome",
    );
    // (Only this test: Alex's first name change waits 0.4 s on its way to the room, as on a busy machine or phone.)
    let held = false;
    await page.routeWebSocket(/\/rooms\/.*\/ws/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((m) => {
        if (!held && typeof m === "string" && m.includes('"set-name"')) {
          held = true;
          setTimeout(() => server.send(m), 400);
        } else server.send(m);
      });
      server.onMessage((m) => ws.send(m));
    });
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    const samSeesAlex = sam.page.getByTestId("partner-tile");
    await expect(samSeesAlex).toContainText("Alex");
    await ownTag(page, "host").click();
    await page.keyboard.type("Lex");
    await expect(ownTag(page, "host")).toHaveText("Lex", VISIBLE);
    expect(held).toBe(true);
    await expect(samSeesAlex).toContainText("Lex", { timeout: 6_000 });
    await sam.context.close();
  });
});
