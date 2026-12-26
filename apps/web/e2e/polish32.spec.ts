import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, newPerson, test } from "./fixtures";

/** #32 polish in real browsers: spacing, nothing moving, picking while you differ (written from the spec first). */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

const box = async (p: Page, sel: ReturnType<Page["getByTestId"]>) => (await sel.boundingBox())!;
/** The bottom of a button including its raised edge (the lip under it, 4–5 px). */
const lip = (s: string) => {
  const m =
    /(?:^|,\s*)(?:rgba?\([^)]*\)\s+)?0px\s+(\d+(?:\.\d+)?)px\s+0px(?:\s+0px)?(?:\s+rgba?\([^)]*\))?\s*(?:,|$)/.exec(
      s,
    );
  return m ? Number(m[1]) : 0;
};

async function together(
  page: Page,
  browser: import("@playwright/test").Browser,
  partnerName = "Sienna",
) {
  const code = await createBooth(page, "Noah");
  const sienna = await newPerson(browser);
  await joinBooth(sienna.page, code, partnerName);
  await expect(page.getByTestId("room-status")).toHaveText(`${partnerName} is here!`);
  return sienna;
}

test("P10, P11: the lobby's list is evenly spaced; the gap under Ready matches; list and panel the same height, the panel wider (#30 P23); both start in the lobby, Ready together starts the Photobooth (#20 P1, P3; #30 P15)", async ({
  page,
  browser,
}) => {
  const sienna = await together(page, browser);
  // (#84 step 4: from lobby.spec's #20 P1, P3 and revamp's #30 P15.) You both start in the lobby, both on the
  // Photobooth; nothing is Coming soon (#83: Doodle live, not disabled).
  const lobbyHeading = (p: Page) => p.getByRole("heading", { name: "What shall we do?" });
  for (const p of [page, sienna.page]) await expect(lobbyHeading(p)).toBeVisible();
  await expect(page.getByTestId("pick-panel")).toContainText("You both picked");
  await expect(sienna.page.getByRole("radio", { name: /coming soon/ })).toHaveCount(0);
  await expect(sienna.page.getByRole("radio", { name: /^Doodle/ })).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await sienna.page.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByText("Sienna selected Photobooth")).toBeVisible();
  // (changed by #32 W, P12: 'Waiting for Sam', 'Alex selected Photobooth')
  await expect(sienna.page.getByRole("status", { name: "Ready" })).toHaveText("Waiting for Noah");
  await expect(page.getByRole("status", { name: "Ready" })).toHaveText(
    "Sienna selected Photobooth",
  );
  const items = page.getByRole("radiogroup").getByRole("radio");
  const n = await items.count();
  // Five since #65: Photobooth, Colour Match, Suit Yourself, Dialed In (the tests' preview switch, #63 P19), Doodle;
  // six since #73 (Stacked, live).
  expect(n).toBe(6);
  const shapes = await items.evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, shadow: getComputedStyle(e).boxShadow };
    }),
  );
  // No ring outside an item (it would eat into the gap): any ring is drawn inside (inset) or as an outline.
  for (const s of shapes)
    expect(s.shadow).not.toMatch(/(^|,\s*)(rgba?\([^)]*\)\s+)?0px 0px 0px [1-9]/);
  const visible = shapes
    .slice(1)
    .map((s, i) => s.top - (shapes[i]!.bottom + lip(shapes[i]!.shadow)));
  for (const g of visible) expect(Math.abs(g - visible[0]!)).toBeLessThanOrEqual(1);
  // Under Ready: the same 6 px as the lines above it.
  const ready = page.getByRole("button", { name: "Ready" });
  const r = (await ready.boundingBox())!;
  const readyLip = lip(await ready.evaluate((e) => getComputedStyle(e).boxShadow));
  const status = (await page.getByText("Sienna selected Photobooth").boundingBox())!;
  expect(Math.abs(status.y - (r.y + r.height + readyLip) - 6)).toBeLessThanOrEqual(1.5);
  const list = await box(page, page.getByTestId("pick-list"));
  const panel = await box(page, page.getByTestId("pick-panel"));
  expect(Math.abs(list.height - panel.height)).toBeLessThanOrEqual(1);
  // #30 P23 (#84 step 4: from round2's own test): the panel has more room than the list.
  expect(panel.width).toBeGreaterThan(list.width);
  // Both press Ready: you're both on the Photobooth's Layout, out of the lobby.
  await page.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) {
    await expect(p.getByRole("heading", { name: "Choose layout" })).toBeVisible();
    await expect(lobbyHeading(p)).toHaveCount(0);
  }
  await sienna.context.close();
});

test("P12, P15, P16: Layout while you differ, between two people", async ({ page, browser }) => {
  const sienna = await together(page, browser);
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByRole("heading", { name: "Choose layout" })).toBeVisible();
  await page.getByRole("radio", { name: /^Grid/ }).click();
  await expect(page.getByText("Sienna is looking at Classic")).toBeVisible();
  // P15: Select lines up with the panel's text.
  const select = (await page.getByRole("button", { name: "Select" }).boundingBox())!;
  const name = (await page
    .getByTestId("layout-panel")
    .getByText("Grid", { exact: true })
    .boundingBox())!;
  expect(Math.abs(select.x - name.x)).toBeLessThanOrEqual(1);
  await sienna.page.getByRole("button", { name: "Select" }).click();
  await expect(page.getByText("Sienna selected Classic")).toBeVisible();
  await page.getByRole("button", { name: "Select" }).click();
  for (const p of [page, sienna.page])
    await expect(p.getByText("You both need to pick the same one")).toBeVisible();
  await expect(page.getByRole("button", { name: "Select" })).toBeVisible(); // (both cleared)
  // The shortcut: Sienna clicks "Grid" in her line, then you both Select it: on to Get ready.
  await sienna.page.getByRole("button", { name: "Grid", exact: true }).click();
  await expect(page.getByText("You both need to pick the same one")).toBeHidden();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  await sienna.context.close();
});

const S = "Sienna-Marguerite";
test("@media P21–P25, P35, P36, P30: the shoot holds still; Pick's and Done's gaps; #30 P41: the cameras the same on Get ready and in the shoot (#84: folded in)", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  // (A long name: "Waiting for ..." wider than the button is what could push Swap sides about.)
  const sienna = await together(page, browser, S);
  for (const p of [page, sienna.page])
    await p.getByRole("button", { name: "Turn on camera" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("radio", { name: /^2 cut/ }).click();
  // #84: on both screens before either Selects (a Select names the layout its screen shows; seen on CI's camera lane).
  for (const p of [page, sienna.page]) await expect(p.getByText("You both picked")).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  const frame = page.getByTestId("photo-frame");
  const cams = await box(page, frame);
  // P24: the cameras a little smaller (608 px at 1280), the photo slots bigger (12 rem).
  expect(Math.abs(cams.width - 608)).toBeLessThanOrEqual(2);
  expect((await box(page, page.getByTestId("get-ready-photos"))).width).toBeGreaterThanOrEqual(190);
  // P36: the buttons 20 px under the cameras.
  const controls = await box(page, page.getByTestId("shoot-controls"));
  expect(Math.abs(controls.y - (cams.y + cams.height) - 20)).toBeLessThanOrEqual(2);
  // P25: smaller tags from the shoot on (30 px; 36 in the lobby).
  const tag = page.locator("[data-name-tag]").first();
  expect(Math.round((await tag.boundingBox())!.height)).toBe(30);

  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByRole("heading", { name: "Photo 1 of 4" })).toBeVisible();
  // #30 P41 (#84 list 2: was round3's own test): the cameras the same size and place on Get ready and in the shoot
  // (nothing jumps); the photos on their left; it all fits 1280 × 800.
  const shooting = await box(page, frame);
  expect(Math.abs(shooting.width - cams.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(shooting.x - cams.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(shooting.y - cams.y)).toBeLessThanOrEqual(1);
  const shootPhotos = await box(page, page.getByTestId("shoot-photos"));
  expect(shootPhotos.x + shootPhotos.width).toBeLessThanOrEqual(shooting.x + 1);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        document.documentElement.scrollHeight <= innerHeight + 1,
    ),
  ).toBe(true);
  const swap = page.getByRole("button", { name: "Swap sides" });
  const before = (await swap.boundingBox())!;
  // You press Snap first: "Waiting for Sienna" under it mustn't push Swap sides (from mutation testing).
  await page.getByRole("button", { name: "Snap" }).click();
  await expect(page.getByText(`Waiting for ${S}`)).toBeVisible();
  const waitingSwap = (await swap.boundingBox())!;
  expect(Math.abs(waitingSwap.x - before.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(waitingSwap.y - before.y)).toBeLessThanOrEqual(1);
  await sienna.page.getByRole("button", { name: "Snap" }).click();
  const bar = page.getByTestId("countdown-bar");
  await expect(bar).toBeVisible();
  // P21: nothing moves when you press Snap, nor during the countdown.
  const during = (await swap.boundingBox())!;
  expect(Math.abs(during.x - before.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(during.y - before.y)).toBeLessThanOrEqual(1);
  const camsDuring = await box(page, frame);
  expect(Math.abs(camsDuring.y - cams.y)).toBeLessThanOrEqual(1);
  // P23: the bar close under "1/4" (16 px, was ~37).
  const heading = (await page.getByRole("heading", { name: "Photo 1 of 4" }).boundingBox())!;
  const barBox = (await bar.boundingBox())!;
  expect(barBox.y - (heading.y + heading.height)).toBeLessThanOrEqual(20);
  // P22: one animation over the whole countdown (3 s), not one per second.
  expect(await bar.locator("> div").evaluate((e) => getComputedStyle(e).animationDuration)).toBe(
    "3s",
  );
  for (let n = 2; n <= 4; n++) {
    await expect(page.getByRole("heading", { name: `Photo ${n} of 4` })).toBeVisible({
      timeout: 15_000,
    });
    for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Snap" }).click();
  }
  await expect(page.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
    timeout: 30_000,
  });
  for (const photo of [1, 2])
    await page.getByRole("button", { name: new RegExp(`^Photo ${photo}\\b`) }).click();
  await expect(page.getByRole("list", { name: "Your photos" }).getByText("Sending…")).toHaveCount(
    0,
    {
      timeout: 20_000,
    },
  );
  await sienna.page.getByRole("button", { name: "Next" }).click({ timeout: 30_000 });
  await expect(page.getByText(`${S} is ready`)).toBeVisible();
  // P35: the photos → Next, and Next (past its edge) → its line, the same gap.
  // (From the photos themselves: the list has 6 px of padding round them.)
  const photoBoxes = await page
    .getByRole("list", { name: "Your photos" })
    .getByRole("button")
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom));
  const list = { y: 0, height: Math.max(...photoBoxes) };
  const next = page.getByRole("button", { name: "Next" });
  const nb = (await next.boundingBox())!;
  const nextLip = lip(await next.evaluate((e) => getComputedStyle(e).boxShadow));
  const line = (await page.getByText(`${S} is ready`).boundingBox())!;
  const above = nb.y - (list.y + list.height);
  const below = line.y - (nb.y + nb.height + nextLip);
  expect(Math.abs(above - below)).toBeLessThanOrEqual(2);
  await next.click();
  await expect(page.getByRole("heading", { name: "Style your card" })).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
  // P30: every gap under a button the same (12 px past its edge); before and after downloading.
  const download = page.getByRole("button", { name: "Download" });
  await expect(download).toBeEnabled({ timeout: 20_000 });
  const gapUnder = async (
    button: ReturnType<Page["getByRole"]>,
    below: ReturnType<Page["getByText"]>,
  ) => {
    const b = (await button.boundingBox())!;
    const l = lip(await button.evaluate((e) => getComputedStyle(e).boxShadow));
    return (await below.boundingBox())!.y - (b.y + b.height + l);
  };
  const reminder = page.getByText("Don't forget to download your card");
  expect(Math.abs((await gapUnder(download, reminder)) - 12)).toBeLessThanOrEqual(1.5);
  const saving = page.waitForEvent("download");
  await download.click();
  await saving;
  const lobby = page.getByRole("button", { name: "Lobby" });
  await expect(lobby).toBeVisible();
  const lb = (await lobby.boundingBox())!;
  const db = (await download.boundingBox())!;
  const dl = lip(await download.evaluate((e) => getComputedStyle(e).boxShadow));
  expect(Math.abs(lb.y - (db.y + db.height + dl) - 12)).toBeLessThanOrEqual(1.5);
  expect(Math.abs((await gapUnder(lobby, reminder)) - 12)).toBeLessThanOrEqual(1.5);
  await page.getByRole("button", { name: "Again" }).click();
  const waiting = page
    .getByTestId("done-actions")
    .locator("p[aria-hidden]", { hasText: `Waiting for ${S}` });
  expect(Math.abs((await gapUnder(lobby, waiting)) - 12)).toBeLessThanOrEqual(1.5);
  expect((await waiting.boundingBox())!.x).toBeCloseTo(lb.x, 0);
  await sienna.context.close();
});

/**
 * #84 (seen on CI's camera lane: the test above failed when a busy machine made the connection "okay"): on a phone,
 * the connection note that opens by itself on Get ready stays inside its tile. Sienna's browser is made to say her
 * partner's picture arrives small (180p), so the bars and their note always show.
 */
test("@media #84: on a phone (390 px), the connection note stays on its tile and the screen", async ({
  browser,
}) => {
  test.setTimeout(60_000); // (two cameras, the bars' 2 s, then the lobby, Ready and Select)
  const phone = { viewport: { width: 390, height: 844 } };
  const noah = await browser.newContext(phone);
  const page = await noah.newPage();
  const sienna = await browser.newContext(phone);
  await sienna.addInitScript(() => {
    const real = RTCPeerConnection.prototype.getStats;
    RTCPeerConnection.prototype.getStats = async function (
      this: RTCPeerConnection,
      ...args: unknown[]
    ) {
      const report = await (real as (...a: unknown[]) => Promise<RTCStatsReport>).apply(this, args);
      const small = new Map<string, unknown>();
      report.forEach((v: { type?: string; kind?: string }, k: string) =>
        small.set(
          k,
          v.type === "inbound-rtp" && v.kind === "video"
            ? { ...v, frameWidth: 320, frameHeight: 180 }
            : v,
        ),
      );
      return small as unknown as RTCStatsReport;
    } as typeof real;
  });
  const her = await sienna.newPage();
  const code = await createBooth(page, "Alexandra-Catherine Rose");
  await joinBooth(her, code, "Sienna-Marguerite Annabe");
  for (const p of [page, her]) await p.getByRole("button", { name: "Turn on camera" }).click();
  // Bars on her screen (her browser now says her partner's picture arrives small), then on to Get ready.
  await expect(her.getByRole("button", { name: /connection: weak$/ }).first()).toBeVisible({
    timeout: 15_000,
  });
  for (const p of [page, her]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, her]) await p.getByRole("button", { name: "Select" }).click();
  await expect(her.getByRole("heading", { name: "Get ready" })).toBeVisible();
  // The note opens by itself there, at the top of the tile (on both tiles if her browser can't yet tell whose
  // connection it is): each inside its tile, and the page never scrolls sideways.
  const notes = her.getByTestId("tile-top-note");
  await expect(notes.first()).toContainText("photos aren't affected");
  // (#84: read in one go. The bars are read again each second and a note can be redrawn between two reads: once the
  // second tile's note had no bubble yet when it was measured, seen on CI.)
  const fits = () =>
    her.evaluate(() =>
      [...document.querySelectorAll('[data-testid="tile-top-note"]')].map((el) => {
        const bubble = el.firstElementChild?.getBoundingClientRect();
        const t = el.parentElement!.getBoundingClientRect();
        return bubble ? bubble.left >= t.left && t.right >= bubble.right : "no bubble yet";
      }),
    );
  await expect.poll(async () => (await fits()).filter((f) => f !== true)).toEqual([]);
  expect(await her.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
    false,
  );
  await noah.close();
  await sienna.close();
});

test("@media review: on a phone (390 px), Get ready never scrolls sideways, even waiting for a 24-character name", async ({
  browser,
}) => {
  // (No permissions here: the media lane's browser already allows the fake camera; Firefox refuses "camera".)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const code = await createBooth(page, "Alexandra-Catherine Rose");
  const sienna = await newPerson(browser);
  await joinBooth(sienna.page, code, "Sienna-Marguerite Annabe");
  await expect(page.getByTestId("room-status")).toContainText("is here!");
  for (const p of [page, sienna.page])
    await p.getByRole("button", { name: "Turn on camera" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  const sideways = () =>
    page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(await sideways()).toBe(false);
  await page.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByText("Waiting for Sienna-Marguerite Annabe")).toBeVisible();
  expect(await sideways()).toBe(false);
  await sienna.context.close();
  await ctx.close();
});
