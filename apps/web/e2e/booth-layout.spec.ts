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
      await chosen(p, /^Classic$/); // (changed by #30 P33: the 4 cut is called Classic)
      expect(await order(p)).toEqual(["host", "guest"]);
    }
    await sam.context.close();
  });

  test("either can choose a layout: both screens show it, with who chose it, and a reload keeps it (changed by #30 P33: each picks; Sam's pick shows as Sam's until Alex picks it too; by #32 P16: Select stays, 'Sam is looking at Grid', Grid the shortcut)", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("radio", { name: /^Grid/ }).click();
    await chosen(sam.page, /^Grid$/);
    // Alex: still on the 4 cut, Sam's pick marked; Select still there (#32 P16), and Sam's pick named under it.
    await chosen(page, /^Classic$/);
    await expect(page.getByRole("radio", { name: "Grid, Sam's pick" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(page.getByRole("button", { name: "Select" })).toBeEnabled();
    await expect(page.getByText("Sam is looking at Grid")).toBeVisible();
    await expect(page.getByRole("button", { name: /Go to/ })).toHaveCount(0);
    // Alex goes to Sam's choice (the "Grid" in that line): both on the Grid, with who made it so.
    await page.getByRole("button", { name: "Grid", exact: true }).click();
    await chosen(page, /^Grid$/);
    await chosen(sam.page, /^Grid$/);
    await expect(sam.page.getByRole("status", { name: "Booth changes" })).toHaveText(
      "Alex chose the Grid",
    );
    await expect(page.getByRole("button", { name: "Select" })).toBeVisible();
    await page.reload();
    await chosen(page, /^Grid$/);
    await expect(page.getByRole("radio", { name: /Sam's pick/ })).toHaveCount(0);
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

  test("both press Ready: both screens move to the Shoot step; no Back from it (changed by #32 P15: 'Alex selected Classic', 'Waiting for Sam'; by #32 P18: no Back)", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await page.getByRole("button", { name: "Select" }).click();
    await expect(sam.page.getByText("Alex selected Classic")).toBeVisible();
    await expect(page.getByText("Waiting for Sam", { exact: true })).toBeVisible();
    await sam.page.getByRole("button", { name: "Select" }).click();
    for (const p of [page, sam.page]) await expect(step(p)).toHaveText(/Shoot/);
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
      await expect(p.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
    }
    await sam.context.close();
  });
});

test("P9: the Ready button stays still when pressed; its message goes on a line under it (changed by #32 W: no …)", async ({
  page,
  browser,
}) => {
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  // (#30 P24: on a phone Select is in the panel under the videos and the list, below the fold: scroll to it first,
  // so the click's own scrolling isn't counted as the button moving.)
  await page.getByRole("button", { name: "Select" }).scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  const before = (await page.getByRole("button", { name: "Select" }).boundingBox())!;
  await page.getByRole("button", { name: "Select" }).click();
  const status = page.getByRole("status", { name: "Ready" });
  await expect(status).toHaveText("Waiting for Sam");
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
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled); // (the page itself didn't scroll)
  for (const k of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(after[k] - before[k]), k).toBeLessThan(0.5); // same place, same size
  }
  const line = (await status.boundingBox())!;
  expect(line.y).toBeGreaterThanOrEqual(after.y + after.height); // under the button
  await sam.context.close();
});

test.describe("P2: the steps panel next to the videos (changed by #30 P24: like the lobby, the list and the panel under the videos)", () => {
  const box = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;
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

  test("laptop/PC (1280px+): the list on the left and the panel on its right, under the videos, lined up top; a phone: the panel under the list (changed by #30 P24)", async ({
    page,
    browser,
    isMobile,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await expect(page.getByTestId("layout-panel")).toBeVisible();
    // The old side panel next to the videos is gone (#30 P24).
    await expect(page.getByRole("region", { name: "Steps", exact: true })).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready); // measure the real fonts, not the stand-ins

    /** Everything in the chooser fits: nothing spills, no layout's text wraps, every drawing the same size. */
    const fits = async (at: string) => {
      const fit = await page.evaluate(() => {
        const spill = (id: string) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
          return Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth);
        };
        const radios = [
          ...document.querySelectorAll<HTMLElement>('[role="radiogroup"] [role="radio"]'),
        ];
        const sketches = radios.map((r) => {
          const s = r.querySelector('[aria-hidden="true"]')!.getBoundingClientRect();
          return `${Math.round(s.width)}x${Math.round(s.height)}`;
        });
        return {
          spills: Math.max(spill("layout-list"), spill("layout-panel")),
          rowHeights: new Set(radios.map((r) => Math.round(r.getBoundingClientRect().height))).size,
          sketchSizes: new Set(sketches).size,
          count: radios.length,
        };
      });
      expect(fit.count, at).toBe(4);
      expect(fit.spills, at).toBeLessThanOrEqual(0);
      expect(fit.rowHeights, at).toBe(1); // a wrapped line would make one row taller
      expect(fit.sketchSizes, at).toBe(1); // (P24: all the same size)
    };
    const underTheVideos = async (at: string) => {
      const videos = await seen(page);
      const list = await box(page, "layout-list");
      const panel = await box(page, "layout-panel");
      expect(list.y, at).toBeGreaterThanOrEqual(videos.y + videos.height); // under the videos
      expect(panel.y, at).toBeGreaterThanOrEqual(videos.y + videos.height);
      return { list, panel };
    };
    if (isMobile) {
      const { list, panel } = await underTheVideos("phone");
      expect(panel.y).toBeGreaterThanOrEqual(list.y + list.height); // stacked: the panel under the list
      await fits("phone");
    } else {
      // Common window sizes, from a half-screen window to a desktop; also while waiting for your partner (an extra
      // line of text). (#84: every size not waiting, then every size waiting: the same ten screens with one Select
      // and one Deselect, not ten clicks; Safari took 23 s of its 30 s here, and ran out once on a busy machine.)
      for (const waiting of [false, true]) {
        if (waiting) await page.getByRole("button", { name: "Select" }).click();
        for (const [width, height] of [
          [1024, 768],
          [1280, 720],
          [1366, 768],
          [1440, 900],
          [1920, 1080],
        ] as const) {
          await page.setViewportSize({ width, height });
          await expect(page.getByRole("status", { name: "Ready" })).toHaveText(
            waiting ? "Waiting for Sam" : "",
          );
          const at = `${width}×${height}${waiting ? ", waiting" : ""}`;
          const { list, panel } = await underTheVideos(at);
          expect(panel.x, at).toBeGreaterThanOrEqual(list.x + list.width); // to the right of the list
          expect(Math.abs(panel.y - list.y), at).toBeLessThanOrEqual(2); // same top
          expect(panel.width, at).toBeGreaterThan(list.width); // the panel has the room (like the lobby)
          // Select stays in the panel.
          const select = (await page
            .getByTestId("layout-panel")
            .getByRole("button", { name: waiting ? "Deselect" : "Select" })
            .boundingBox())!;
          expect(select.y + select.height, at).toBeLessThanOrEqual(panel.y + panel.height);
          await fits(at);
        }
        if (waiting) await page.getByRole("button", { name: "Deselect" }).click();
      }
    }
    await sam.context.close();
  });
});

test("P14: your partner leaves and comes back: the same step and sides, and the colours follow the person (changed by #32 P18: no Back from Get ready, so nobody-ready is checked there)", async ({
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
  await expect(sam.page).toHaveURL(/\/$/); // (changed by #58 P14: Leave goes home);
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
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("button", { name: "Ready", exact: true })).toBeVisible(); // not "Not ready"
    await expect(p.getByRole("status", { name: "Ready" })).toHaveText("");
    await expect(p.getByRole("button", { name: "Back", exact: true })).toHaveCount(0);
  }
  await sam.context.close();
});

test("P9 (#15): from 1440px wide the page grows and the layout cards get bigger; 1280–1439px stays as before (changed by #30 P24: the cards are now the lobby's pills with small drawings, all the same size; only the page and videos grow)", async ({
  page,
  browser,
  isMobile,
}) => {
  test.skip(isMobile, "Laptop/PC sizes only");
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  await expect(page.getByRole("radio", { name: "Classic" })).toBeVisible(); // (#30 P33: the 4 cut)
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
    // (#30 P24 replaced the big layout cards with the lobby's pills: "bigger sketches and text" went with them.)
  }
  expect(at1280.sketch).toBeGreaterThan(0);
  // The page stops growing at 1360px: 1920 shows the same size as a 1360px page would.
  expect(at1920).toEqual(await measure(1600));
  await sam.context.close();
});
