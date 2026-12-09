import { createBooth, expect, joinBooth, test, startPhotobooth } from "./fixtures";

/**
 * Progress screenshots of Style and Done (#19; Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/19-style pnpm exec playwright test screenshots-style --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

for (const [layout, name, picks] of [
  [/4 cut/, "4-cut", [2, 5, 1, 4]],
  [/Grid/, "grid", [2, 5, 1, 4]],
  [/2 cut/, "2-cut", [3, 1]],
  [/Polaroid/, "polaroid", [2]],
] as const) {
  test(`style: ${name}`, async ({ page, playwright, browserName }) => {
    test.skip(browserName !== "chromium", "Needs a fake camera: Chrome only");
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    const shot = (n: string) =>
      page.screenshot({ path: `${dir}/desktop-${name}-${n}.png`, fullPage: true });
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    // Sam in a browser of their own (#27): one camera shared by two pages stays at 720p, so the photos (and the
    // download) wouldn't be the 1080p ones a real couple gets.
    const use = test.info().project.use;
    const samBrowser = await playwright.chromium.launch(use.launchOptions);
    const samContext = await samBrowser.newContext({
      baseURL: use.baseURL,
      permissions: ["camera", "microphone"],
    });
    const sam = { context: samContext, page: await samContext.newPage() };
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    await page.getByRole("radio", { name: layout }).click();
    await expect(sam.page.getByRole("radio", { name: layout })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    await page.getByRole("button", { name: "1 by 1" }).click(); // automatic, 3 s
    await expect(sam.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
      timeout: 40_000,
    });
    for (const photo of picks) {
      await page.getByRole("button", { name: new RegExp(`^Photo ${photo}\\b`) }).click();
    }
    await expect(page.getByRole("list", { name: "Your photos" }).getByText("Sending…")).toHaveCount(
      0,
      {
        timeout: 20_000,
      },
    );
    await page.mouse.move(0, 0);
    await shot("pick");
    for (const p of [page, sam.page]) {
      await p.getByRole("button", { name: "Next" }).click({ timeout: 30_000 });
    }
    await expect(
      page.getByRole("heading", { name: `Style your ${name === "4-cut" ? "strip" : "card"}` }),
    ).toBeVisible();
    const frames = page.getByRole("group", { name: "Styles" });
    await page.mouse.move(0, 0);
    await shot("white");
    for (const frame of ["Pink", "Gradient"]) {
      await page.waitForTimeout(600); // (the half-second gap between frame changes)
      await frames.getByRole("button", { name: frame }).click();
      await expect(frames.getByRole("button", { name: frame })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.mouse.move(0, 0);
      await shot(frame.toLowerCase());
    }
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Done" }).click();
    await expect(
      page.getByRole("heading", { name: `Your ${name === "4-cut" ? "strip" : "card"} is ready` }),
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await shot("done");
    const saving = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).click();
    await (await saving).saveAs(`${dir}/download-${name}.jpg`);
    await samBrowser.close();
  });
}
