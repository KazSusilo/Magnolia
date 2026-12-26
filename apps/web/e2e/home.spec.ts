import { expect, test } from "./fixtures";

test.describe("home page", () => {
  test("shows the activity grid (changed by #32 P2: the four activities)", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("Magnolia");
    await expect(page.getByRole("heading", { level: 1, name: "Magnolia" })).toBeVisible();

    for (const name of [
      "Photobooth",
      "Colour Match",
      "Suit Yourself",
      "Dialed In",
      "Stacked",
      "Doodle",
    ]) {
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    }
    // No "Coming soon" badge (#32 P2; changed by #58: Colour Match is live; by #62: Suit Yourself is live, in Word
    // Chain's place; by #66: Dialed In is live; by #83: Doodle, the last one, is live).
    await expect(page.getByText("Word Chain", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Coming soon", { exact: true })).toHaveCount(0);
    // Every card is a link now (changed by #32 P2: Draw Together is Doodle; by #83: Doodle is live, to /doodle; a
    // Coming soon card's not being a link is the unit tests', ActivityCard.test.tsx). (#84 step 4: was its own test.)
    await expect(page.getByRole("main").getByRole("link")).toHaveCount(6);
    await expect(page.getByRole("link", { name: /doodle/i })).toHaveAttribute("href", "/doodle");
  });

  test("Photobooth card opens the photobooth page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /photobooth/i }).click();
    await expect(page).toHaveURL(/\/photobooth$/);
    await expect(page.getByRole("heading", { level: 1, name: "Photobooth" })).toBeVisible();

    await page.getByRole("link", { name: /all activities/i }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("lays out in 2 columns on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const cards = page.getByRole("listitem");
    const first = await cards.nth(0).boundingBox();
    const second = await cards.nth(1).boundingBox();
    const third = await cards.nth(2).boundingBox();
    expect(first && second && third).toBeTruthy();
    expect(second!.y).toBeCloseTo(first!.y, 0); // same row
    expect(third!.y).toBeGreaterThan(first!.y); // wraps to a new row
  });

  test("#01 P5: lays out at most 4 a row on a wide screen (1280px), split evenly (changed by #66 P17: five cards, 3 then 2; by #73: six, 3 and 3)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    const cards = page.getByRole("main").getByRole("listitem");
    await expect(cards).toHaveCount(6);
    const boxes = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => cards.nth(i).boundingBox()));
    for (const box of boxes) expect(box).toBeTruthy();
    for (const box of boxes.slice(1, 3)) expect(box!.y).toBeCloseTo(boxes[0]!.y, 0); // the first row: 3
    for (const box of boxes.slice(4)) expect(box!.y).toBeCloseTo(boxes[3]!.y, 0); // the second: 3
    expect(boxes[3]!.y).toBeGreaterThan(boxes[0]!.y);
    for (const i of [1, 2, 4, 5]) expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x); // side by side, in order
    // (#84 step 4: from the games' own "goes live" home tests, live66, live73 and live83.) Each column lines up, and
    // the cards are in their order, each with its line: Dialed In fourth, Stacked fifth, Doodle sixth.
    for (const i of [0, 1, 2]) expect(Math.abs(boxes[i]!.x - boxes[i + 3]!.x)).toBeLessThan(2);
    await expect(cards.nth(3)).toContainText("Dialed In");
    await expect(cards.nth(4)).toContainText("Stacked");
    await expect(cards.nth(4)).toContainText("A counting game that piles on the pressure");
    await expect(cards.nth(5)).toContainText("Doodle");
    await expect(cards.nth(5)).toContainText("Draw on the same canvas to your heart's content");
    await expect(cards.nth(5).getByRole("link")).toHaveAttribute("href", "/doodle");
  });

  test("#01 P7: opening the home page sends no requests to any other host (e.g. Google Fonts)", async ({
    page,
    baseURL,
  }) => {
    const ours = new URL(baseURL!).host;
    const seen: string[] = [];
    page.on("request", (request) => seen.push(request.url()));
    page.on("websocket", (socket) => seen.push(socket.url()));

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Magnolia" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    // The fonts did load (from our own site), so the check below isn't passing because nothing was fetched.
    await page.evaluate(() => document.fonts.ready);

    const network = seen.filter((url) => /^(https?|wss?):/.test(url));
    expect(network.length).toBeGreaterThan(0);
    const elsewhere = network.filter((url) => new URL(url).host !== ours);
    expect(elsewhere, "requests to other hosts").toEqual([]);
  });

  test("#01 P7: the photobooth lobby and its pop-up talk only to the site and the local test servers", async ({
    page,
    baseURL,
  }) => {
    const ours = new URL(baseURL!).host;
    const seen: string[] = [];
    page.on("request", (request) => seen.push(request.url()));
    page.on("websocket", (socket) => seen.push(socket.url()));

    await page.goto("/photobooth");
    await expect(page.getByRole("heading", { level: 1, name: "Photobooth" })).toBeVisible();
    await page.getByRole("button", { name: /^create/i }).click();
    // Wait for the (stand-in) human check, so its requests are recorded too.
    await expect(
      page.getByRole("dialog").getByRole("button", { name: "Create", exact: true }),
    ).toBeEnabled();
    await page.waitForLoadState("networkidle");

    const elsewhere = seen
      .filter((url) => /^(https?|wss?):/.test(url))
      .filter((url) => {
        const { host, hostname } = new URL(url);
        // 127.0.0.1 (any port) is the test-only human-check stand-in and realtime server.
        return host !== ours && hostname !== "127.0.0.1";
      });
    expect(elsewhere, "requests to other hosts").toEqual([]);
  });
});
