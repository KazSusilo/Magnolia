import { createBooth, expect, joinBooth, test, startPhotobooth } from "./fixtures";

/** #30 P33: each of you picks a layout; it's the card's once you've both picked it (so both click it). */
async function bothChoose(name: RegExp, ...people: import("@playwright/test").Page[]) {
  for (const p of people) await p.getByRole("radio", { name }).click();
  for (const p of people)
    await expect(p.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
}

/**
 * Progress screenshots of Style and Done (#19; Chrome only: it has a test camera). Not a test: skipped unless asked.
 *   SCREENSHOTS=../../docs/progress/19-style pnpm exec playwright test screenshots-style --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");

for (const [layout, name, picks] of [
  [/^Classic/, "4-cut", [2, 5, 1, 4]],
  [/^Grid/, "grid", [2, 5, 1, 4]],
  [/^2 cut/, "2-cut", [3, 1]],
  [/^Polaroid/, "polaroid", [2]],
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
    await bothChoose(layout, page, sam.page); // (changed by #30 P33: both pick it)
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
    // (changed by #30 P38: each picks a style, in tabs; the card takes it once both have.)
    const frames = (p: typeof page) => p.getByRole("radiogroup", { name: "Styles" });
    await page.mouse.move(0, 0);
    await shot("white");
    for (const [frame, tab] of [
      ["Pink", "Classic"],
      ["Gradient", "Your colours"],
    ] as const) {
      for (const p of [page, sam.page]) {
        await p.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
        await frames(p)
          .getByRole("radio", { name: new RegExp(`^${frame}`) })
          .click();
        await expect(frames(p).getByRole("radio", { name: frame, exact: true })).toHaveAttribute(
          "aria-checked",
          "true",
        );
        if (p === page) {
          // Alex's pick alone: Go to Sam's choice.
          await page.mouse.move(0, 0);
          await shot(`${frame.toLowerCase()}-alex-only`);
        }
      }
      await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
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
