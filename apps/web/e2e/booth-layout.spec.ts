import type { Page } from "@playwright/test";
import {
  createBooth,
  expect,
  joinBooth,
  newPerson,
  test,
  leaveBooth,
  startPhotobooth,
} from "./fixtures";

/** The tiles' order on screen, left to right ("host" / "guest"). */
const order = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('section[aria-label="Booth"] [data-role]')]
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .map((t) => t.dataset.role),
  );

const chosen = (page: Page, name: RegExp) =>
  expect(page.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");

test.describe("choosing the layout and swapping sides, together", () => {
  test("a new booth: the classic strip, the host on the left, on both screens", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    for (const p of [page, sam.page]) {
      await chosen(p, /4 cut/);
      expect(await order(p)).toEqual(["host", "guest"]);
    }
    await sam.context.close();
  });

  test("either can choose a layout: both screens show it, with who chose it, and a reload keeps it", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("radio", { name: /^Grid/ }).click();
    await chosen(page, /^Grid/);
    await chosen(sam.page, /^Grid/);
    await expect(page.getByRole("status", { name: "Booth changes" })).toHaveText(
      "Sam chose the Grid",
    );
    await page.reload();
    await chosen(page, /^Grid/);
    await sam.context.close();
  });

  test("Swap sides flips both screens at once (like stepping round each other), and back", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    // Swap sides is on the Shoot step: get there together first.
    await page.getByRole("button", { name: "Select" }).click();
    await sam.page.getByRole("button", { name: "Select" }).click();
    await expect(sam.page.getByRole("button", { name: "Swap sides" })).toBeVisible();
    await sam.page.getByRole("button", { name: "Swap sides" }).click();
    await expect.poll(() => order(page)).toEqual(["guest", "host"]);
    await expect.poll(() => order(sam.page)).toEqual(["guest", "host"]);
    await sam.page.reload(); // kept across a reload
    await expect.poll(() => order(sam.page)).toEqual(["guest", "host"]);
    // Changes closer together than half a second are ignored by design (no flickering, no click fights);
    // a test reloads faster than any person could react, so it waits that out.
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: "Swap sides" }).click();
    await expect.poll(() => order(page)).toEqual(["host", "guest"]);
    await expect.poll(() => order(sam.page)).toEqual(["host", "guest"]);
    await sam.context.close();
  });
});

test.describe("Ready: moving on together", () => {
  const step = (p: Page) =>
    p.getByRole("list", { name: "Photobooth steps" }).locator('[aria-current="step"]');

  test("both press Ready: both screens move to the Shoot step; Back returns you both to Layout", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await page.getByRole("button", { name: "Select" }).click();
    await expect(sam.page.getByText("Alex is ready")).toBeVisible();
    await expect(page.getByText("Waiting for Sam…")).toBeVisible();
    await sam.page.getByRole("button", { name: "Select" }).click();
    for (const p of [page, sam.page]) await expect(step(p)).toHaveText(/Shoot/);
    await sam.page.getByRole("button", { name: "Back", exact: true }).click();
    for (const p of [page, sam.page]) await expect(step(p)).toHaveText(/Layout/);
    await sam.context.close();
  });
});

test("P9: the Ready button stays still when pressed; its message goes on a line under it", async ({
  page,
  browser,
}) => {
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  const before = (await page.getByRole("button", { name: "Select" }).boundingBox())!;
  await page.getByRole("button", { name: "Select" }).click();
  const status = page.getByRole("status", { name: "Ready" });
  await expect(status).toHaveText("Waiting for Sam…");
  // Buttons lift 2px while hovered (easing in over 0.15 s): that's hover feedback, not moving. Measure at rest.
  await page.mouse.move(0, 0);
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition)
        .map((a) => a.finished),
    ),
  );
  const after = (await page.getByRole("button", { name: "Deselect" }).boundingBox())!;
  for (const k of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(after[k] - before[k]), k).toBeLessThan(0.5); // same place, same size
  }
  const line = (await status.boundingBox())!;
  expect(line.y).toBeGreaterThanOrEqual(after.y + after.height); // under the button
  await sam.context.close();
});

test.describe("P2: the steps panel next to the videos", () => {
  const box = async (page: Page, name: string) =>
    (await page.getByRole("region", { name, exact: true }).boundingBox())!;
  /** What you see of the videos: from the top of the tiles to the bottom of their Mute/Camera buttons (the section's
   * own box can be stretched by the grid, so it isn't what lines up). */
  const seen = (page: Page) =>
    page.evaluate(() => {
      const kids = [...document.querySelectorAll('section[aria-label="Booth"] > *')].map((k) =>
        k.getBoundingClientRect(),
      );
      const top = Math.min(...kids.map((k) => k.top));
      const bottom = Math.max(...kids.map((k) => k.bottom));
      const left = Math.min(...kids.map((k) => k.left));
      const right = Math.max(...kids.map((k) => k.right));
      return { x: left, y: top, width: right - left, height: bottom - top };
    });

  test("laptop/PC (1280px+): side by side, lined up with the videos top and bottom; narrower or a phone: under the videos", async ({
    page,
    browser,
    isMobile,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await expect(page.getByRole("region", { name: "Steps" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready); // measure the real fonts, not the stand-ins

    const stacked = async () => {
      const videos = await seen(page);
      const panel = await box(page, "Steps");
      expect(panel.y).toBeGreaterThanOrEqual(videos.y + videos.height);
    };
    if (isMobile) {
      await stacked();
    } else {
      // Narrower than a laptop screen (a half-screen window, a tablet): stacked like a phone.
      await page.setViewportSize({ width: 1024, height: 768 });
      await stacked();
      // Common laptop and desktop window sizes; also while waiting for your partner (an extra line of text).
      for (const [width, height] of [
        [1280, 720],
        [1366, 768],
        [1440, 900],
        [1920, 1080],
      ] as const) {
        await page.setViewportSize({ width, height });
        for (const waiting of [false, true]) {
          if (waiting) await page.getByRole("button", { name: "Select" }).click();
          await expect(page.getByRole("status", { name: "Ready" })).toHaveText(
            waiting ? "Waiting for Sam…" : "",
          );
          const videos = await seen(page);
          const panel = await box(page, "Steps");
          const at = `${width}×${height}${waiting ? ", waiting" : ""}`;
          expect(panel.x, at).toBeGreaterThanOrEqual(videos.x + videos.width); // to the right
          expect(Math.abs(panel.y - videos.y), at).toBeLessThanOrEqual(2); // same top
          expect(
            Math.abs(panel.y + panel.height - (videos.y + videos.height)),
            at,
          ).toBeLessThanOrEqual(2); // same bottom
          // ...and everything in it fits: nothing scrolls or spills out, and no layout's text wraps.
          const fit = await page.evaluate(() => {
            const panel = document.querySelector<HTMLElement>('section[aria-label="Steps"]')!;
            const rows = [...panel.querySelectorAll<HTMLElement>('[role="radio"]')].map((r) =>
              Math.round(r.getBoundingClientRect().height),
            );
            return {
              spills: panel.scrollHeight - panel.clientHeight,
              rowHeights: new Set(rows).size,
            };
          });
          expect(fit.spills, at).toBeLessThanOrEqual(0);
          expect(fit.rowHeights, at).toBe(1); // a wrapped line would make one row taller
          if (waiting) await page.getByRole("button", { name: "Deselect" }).click();
        }
      }
    }
    await sam.context.close();
  });
});

test("P14: your partner leaves and comes back: the same step and sides, and the colours follow the person", async ({
  page,
  browser,
}) => {
  // A tile's colour. The screen rebuilds when your partner arrives or the step changes, and a tile caught at that
  // instant (already replaced) reads as "": so every check waits for the colour rather than reading it once.
  const color = (p: Page, role: string) =>
    p
      .locator(`section[aria-label="Booth"] [data-role="${role}"]`)
      .evaluate((t) => getComputedStyle(t).getPropertyValue("--person-color").trim());
  const settledColor = async (p: Page, role: string) => {
    let value = "";
    await expect.poll(async () => (value = await color(p, role))).not.toBe("");
    return value;
  };
  const expectColor = (p: Page, role: string, expected: string) =>
    expect.poll(() => color(p, role)).toBe(expected);
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  const alexColor = await settledColor(page, "host");
  const samColor = await settledColor(page, "guest");
  expect(alexColor).not.toBe(samColor);
  // Get to Shoot together and swap: Sam on the left.
  await page.getByRole("button", { name: "Select" }).click();
  await sam.page.getByRole("button", { name: "Select" }).click();
  await sam.page.getByRole("button", { name: "Swap sides" }).click();
  await expect.poll(() => order(page)).toEqual(["guest", "host"]);

  // Sam leaves: Alex waits with Sam's empty tile still on the left, and keeps their own colour.
  await leaveBooth(sam.page);
  await expect(sam.page).toHaveURL(/\/photobooth$/);
  // (#20 P9: you stay on the step; their tile says so.)
  await expect(page.getByTestId("partner-tile")).toContainText(
    "Sam left. They can rejoin with the code.",
  );
  expect(await order(page)).toEqual(["guest", "host"]);
  await expectColor(page, "host", alexColor);

  // Sam comes back: straight to Shoot, still swapped, on both screens; nobody is marked ready.
  await joinBooth(sam.page, code, "Sam");
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Get ready" })).toBeVisible();
    await expect.poll(() => order(p)).toEqual(["guest", "host"]);
    await expectColor(p, "host", alexColor);
    await expectColor(p, "guest", samColor);
  }
  // Changes closer together than half a second are ignored by design; a test is faster than any person.
  await page.waitForTimeout(600);
  await sam.page.getByRole("button", { name: "Back", exact: true }).click();
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("button", { name: "Select" })).toBeVisible(); // not "Deselect"
    await expect(p.getByRole("status", { name: "Ready" })).toHaveText("");
  }
  await sam.context.close();
});

test("P9 (#15): from 1440px wide the page grows and the layout cards get bigger; 1280–1439px stays as before", async ({
  page,
  browser,
  isMobile,
}) => {
  test.skip(isMobile, "Laptop/PC sizes only");
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  await expect(page.getByRole("radio", { name: /4 cut/ })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const measure = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    return page.evaluate(() => {
      const tile = document.querySelector('section[aria-label="Booth"] [data-role]')!;
      const radio = document.querySelector('[role="radio"]')!;
      const sketch = radio.querySelector('[aria-hidden="true"]')!;
      return {
        tile: tile.getBoundingClientRect().width,
        sketch: sketch.getBoundingClientRect().height,
        text: parseFloat(getComputedStyle(radio).fontSize),
      };
    });
  };
  const at1280 = await measure(1280);
  const at1366 = await measure(1366);
  const at1440 = await measure(1440);
  const at1920 = await measure(1920);
  expect(at1366).toEqual(at1280); // below 1440: unchanged
  for (const big of [at1440, at1920]) {
    expect(big.tile).toBeGreaterThan(at1280.tile); // bigger videos (a wider page)
    expect(big.sketch).toBeGreaterThanOrEqual(at1280.sketch * 1.5); // bigger sketches
    expect(big.text).toBeGreaterThanOrEqual(16); // and bigger text (14px below 1440)
  }
  expect(at1280.text).toBe(14);
  // The page stops growing at 1360px: 1920 shows the same size as a 1360px page would.
  expect(at1920).toEqual(await measure(1600));
  await sam.context.close();
});
