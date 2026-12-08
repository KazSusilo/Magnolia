import { readFile } from "node:fs/promises";
import { createBooth, expect, joinBooth, newPerson, test, startPhotobooth } from "./fixtures";

/**
 * #19: Style and Download in two real browsers (docs/specs/19-style.md): choose the frame together, both press
 * Done, then each downloads the card, drawn in the browser. Chrome only for now (Safari has no fake camera).
 */

/** A JPEG's size, read from its header (the first SOF marker). */
function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1]!;
    const length = bytes.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

type Page = import("@playwright/test").Page;
type Browser = import("@playwright/test").Browser;

/** Two people through a shoot (a Polaroid, or `layout` with `picks`) and Pick to Style. */
async function toStyle(page: Page, browser: Browser, layout = /Polaroid/, picks = [2]) {
  const code = await createBooth(page, "Alex");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  const sam = await newPerson(browser);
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
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
      timeout: 20_000,
    });
  }
  // (The cameras' size on Pick, for P12.)
  const onPick = await page.getByRole("region", { name: "Booth" }).boundingBox();
  for (const [n, photo] of picks.entries()) {
    await page.getByRole("button", { name: new RegExp(`^Photo ${photo}\\b`) }).click();
    await expect(page.getByRole("button", { name: `Slot ${n + 1}: photo ${photo}` })).toBeVisible();
  }
  // Next waits for the photos at full quality, so both have them when Style opens.
  for (const p of [page, sam.page]) {
    await p.getByRole("button", { name: "Next" }).click({ timeout: 20_000 });
  }
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Style your card" })).toBeVisible();
  }
  const onStyle = await page.getByRole("region", { name: "Booth" }).boundingBox();
  const card = await page.getByTestId("style-card").boundingBox();
  return { sam, onPick, onStyle, card };
}

/** …then Sam chooses Gradient, and both press Done. */
async function toDone(page: Page, browser: Browser) {
  const { sam } = await toStyle(page, browser);

  // Style: Sam chooses Gradient; Alex sees it.
  const styles = (p: Page) => p.getByRole("group", { name: "Styles" });
  await styles(sam.page).getByRole("button", { name: "Gradient" }).click();
  await expect(styles(page).getByRole("button", { name: "Gradient" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Done" }).click();
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
  }
  return sam;
}

/** Downloads the card on `p`: its file name, and its size from the JPEG's header. */
async function download(p: Page) {
  const saving = p.waitForEvent("download");
  await p.getByRole("button", { name: "Download" }).click();
  const file = await saving;
  const bytes = await readFile((await file.path())!);
  expect(bytes.length).toBeGreaterThan(20_000);
  return { name: file.suggestedFilename(), size: jpegSize(bytes) };
}

test.describe("@media style", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Needs a fake camera: Chrome");

  test("P3–P10: a Polaroid in Gradient; each downloads the same 2086 × 1434 JPEG (#27); both Go again", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const sam = await toDone(page, browser);
    // Each downloads their own copy: the same date (the host's) in both names, a real JPEG at the card's size.
    const alex = await download(page);
    const sams = await download(sam.page);
    expect(alex.size).toEqual({ width: 2086, height: 1434 });
    expect(alex.name).toMatch(/^magnolia-polaroid-\d{4}-\d{2}-\d{2}\.jpg$/);
    expect(sams).toEqual(alex);

    // Go again (there once you've downloaded), both: a new photobooth, the Polaroid still chosen.
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Go again" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Choose layout" })).toBeVisible();
      await expect(p.getByRole("radio", { name: /Polaroid/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    }
    await sam.context.close();
  });

  test("#25 P1–P4: Back to lobby, both of you: one waits (Sam sees why), then you're both in the lobby with your names", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const sam = await toDone(page, browser);
    for (const p of [page, sam.page]) await download(p);
    await page.getByRole("button", { name: "Back to lobby" }).click();
    await expect(page.getByText("Waiting for Sam…")).toBeVisible();
    await expect(sam.page.getByText("Alex wants to go back to the lobby")).toBeVisible();
    // (Still on the Done screen until Sam agrees.)
    await expect(sam.page.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
    await sam.page.getByRole("button", { name: "Back to lobby" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "What shall we do?" })).toBeVisible();
      await expect(p.getByTestId("room-status")).toHaveText(/is here!/);
    }
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await sam.context.close();
  });

  test("#27 P1, P2: the camera is 1080p only on the Shoot step; what Sam receives stays at most 720p", async ({
    page,
    playwright,
  }) => {
    test.setTimeout(120_000);
    // Sam in a browser of their own: two pages of one browser share its one camera, and a shared camera can't
    // change size for one of them (found while building #27; as on one laptop with two windows). Real couples each
    // have their own camera.
    const use = test.info().project.use;
    const samBrowser = await playwright.chromium.launch(use.launchOptions);
    const samContext = await samBrowser.newContext({
      baseURL: use.baseURL,
      permissions: ["camera", "microphone"],
    });
    const sam = { context: samContext, page: await samContext.newPage() };
    /** The size of a video on the page (your own camera, or what arrives from your partner). */
    const size = (p: Page, id: "self-video" | "partner-video") =>
      p.evaluate((testId) => {
        const v = document.querySelector<HTMLVideoElement>(`[data-testid="${testId}"]`);
        return v ? `${v.videoWidth}x${v.videoHeight}` : "none";
      }, id);
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    await joinBooth(sam.page, code, "Sam");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    // Layout: 720p.
    await expect.poll(() => size(page, "self-video"), { timeout: 15_000 }).toBe("1280x720");
    await page.getByRole("radio", { name: /Polaroid/ }).click();
    await expect(sam.page.getByRole("radio", { name: /Polaroid/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    // The Shoot step (Get ready): 1080p, and what Sam receives is still at most 720 tall.
    await expect.poll(() => size(page, "self-video"), { timeout: 15_000 }).toBe("1920x1080");
    await page.waitForTimeout(3_000); // (the call settles at its new size)
    const received = await size(sam.page, "partner-video");
    expect(Number(received.split("x")[1])).toBeLessThanOrEqual(720);
    expect(Number(received.split("x")[1])).toBeGreaterThan(0);
    // The shoot, then Pick: back to 720p.
    await page.getByRole("button", { name: "1 by 1" }).click(); // automatic, 3 s
    await expect(sam.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    await expect(page.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
      timeout: 20_000,
    });
    await expect.poll(() => size(page, "self-video"), { timeout: 15_000 }).toBe("1280x720");
    await samBrowser.close();
  });

  test("P11: Sam leaves on the Done screen; Alex keeps the card and can still download it", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const sam = await toDone(page, browser);
    await sam.context.close();
    await expect(page.getByText("Sam left. You can still download your card.")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
    expect((await download(page)).size).toEqual({ width: 2086, height: 1434 });
    // (Go again appears once you've downloaded, but waits for Sam to come back.)
    await expect(page.getByRole("button", { name: "Go again" })).toBeDisabled();
  });

  test("P12: the cameras are the same size on Pick and Style for a 4 cut, a Polaroid and the Grid; the strip tall, the Grid's card at most half the width", async ({
    page,
    browser,
  }) => {
    test.setTimeout(200_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    const strip = await toStyle(page, browser, /4 cut/, [2, 5, 1, 4]);
    await strip.sam.context.close();
    const other = await browser.newContext();
    const page2 = await other.newPage();
    await page2.setViewportSize({ width: 1280, height: 800 });
    const polaroid = await toStyle(page2, browser);
    await polaroid.sam.context.close();
    const third = await browser.newContext();
    const page3 = await third.newPage();
    await page3.setViewportSize({ width: 1280, height: 800 });
    const grid = await toStyle(page3, browser, /Grid/, [2, 5, 1, 4]);
    await grid.sam.context.close();
    // The strip uses the screen's height (#18's size: about 600 px at 1280 × 800); the Grid at most half the width.
    expect(strip.card!.height).toBeGreaterThan(580);
    expect(grid.card!.width).toBeLessThan(1280 * 0.5);
    for (const box of [
      strip.onPick,
      strip.onStyle,
      polaroid.onPick,
      polaroid.onStyle,
      grid.onPick,
      grid.onStyle,
    ]) {
      expect(box!.width).toBeGreaterThan(300); // (a real size, not collapsed)
      expect(Math.abs(box!.width - strip.onPick!.width)).toBeLessThan(2);
      expect(Math.abs(box!.height - strip.onPick!.height)).toBeLessThan(2);
    }
    await other.close();
    await third.close();
  });

  test("(review) on a phone, the style previews are a real size (not shrunk to nothing)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const { sam } = await toStyle(page, browser, /4 cut/, [2, 5, 1, 4]);
    const previews = page.getByTestId("style-preview");
    await expect(previews).toHaveCount(8);
    for (const n of [0, 7]) {
      const box = await previews.nth(n).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(40);
      expect(box!.width).toBeGreaterThanOrEqual(15);
    }
    await sam.context.close();
  });
});
