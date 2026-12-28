import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createBooth,
  expect,
  FAST_CLOCK,
  joinBooth,
  newPerson,
  test,
  startPhotobooth,
} from "./fixtures";

/** #30 P33: each of you picks a layout; it's the card's once you've both picked it (so both click it). */
async function bothChoose(name: RegExp, ...people: import("@playwright/test").Page[]) {
  for (const p of people) await p.getByRole("radio", { name }).click();
  for (const p of people)
    await expect(p.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
  // #84: and each screen has the other's pick too, before anyone Selects (a Select names the layout its screen shows).
  for (const p of people) await expect(p.getByText("You both picked")).toBeVisible();
}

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

/** Runs a shoot now (the default), or when it's this booth's turn (P12's booths shoot one at a time). */
type ShootTurn = (shoot: () => Promise<void>) => Promise<void>;

/**
 * #85 P16: booths that shoot one at a time, each starting once the one before is on Pick. On the fast clock a
 * shoot's photos come every 0.75 s, so three at once on one CI machine (each photo two frame grabs and JPEGs per
 * screen, yours at 1080p, then sent across) kept a screen busy past a photo's moment: a photo more than 1 s late
 * (real time) isn't taken, and showed as lost on Pick.
 */
function oneShootAtATime(): ShootTurn {
  let last: Promise<void> = Promise.resolve();
  return (shoot) => {
    const mine = last.then(shoot);
    last = mine.catch(() => {}); // (a failed shoot fails its own booth's test, not the next booth's turn)
    return mine;
  };
}

/** Two people through a shoot (a Polaroid, or `layout` with `picks`) and Pick to Style. */
async function toStyle(
  page: Page,
  browser: Browser,
  layout = /^Polaroid/,
  picks = [2],
  shootTurn: ShootTurn = (shoot) => shoot(),
) {
  const code = await createBooth(page, "Alex");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await startPhotobooth(page, sam.page);
  await sam.page.getByRole("button", { name: "Turn on camera" }).click();
  await bothChoose(layout, page, sam.page); // (changed by #30 P33: both pick it)
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
  await page.getByRole("button", { name: "1 by 1" }).click(); // automatic, 3 s (of game time: #85 P16)
  await expect(sam.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await shootTurn(async () => {
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
        timeout: 20_000,
      });
    }
  });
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
  // (#30 P18: a 4 cut is a strip, every other layout a card.)
  const thing = String(layout).includes("Classic") ? "strip" : "card";
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: `Style your ${thing}` })).toBeVisible();
  }
  const onStyle = await page.getByRole("region", { name: "Booth" }).boundingBox();
  const card = await page.getByTestId("style-card").boundingBox();
  return { sam, onPick, onStyle, card };
}

/** …then Sam chooses Gradient, and both press Select (Done until #32 P29). */
async function toDone(page: Page, browser: Browser) {
  const { sam } = await toStyle(page, browser);

  // Style: Sam chooses Gradient; Alex sees it as Sam's pick and goes to it (changed by #30 P38: each picks, in tabs;
  // by #32 P27, P29: the tab is Special, the button Select, "Sam is looking at Gradient" with Gradient the shortcut).
  const styles = (p: Page) => p.getByRole("radiogroup", { name: "Styles" });
  await sam.page.getByRole("tab", { name: /^Special/ }).click();
  await styles(sam.page).getByRole("radio", { name: "Gradient" }).click();
  await page.getByRole("tab", { name: /^Special/ }).click();
  await expect(styles(page).getByRole("radio", { name: "Gradient, Sam's pick" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Done" })).toHaveCount(0);
  await expect(page.getByText("Sam is looking at Gradient")).toBeVisible();
  await page.getByRole("button", { name: "Gradient", exact: true }).click();
  for (const p of [page, sam.page]) {
    await expect(styles(p).getByRole("radio", { name: "Gradient" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  }
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
  }
  return sam;
}

/** A line on the Done screen as shown (#32 P30: each is also in the read-aloud status, so text alone finds two). */
const shownLine = (p: Page, text: string) =>
  p.getByTestId("done-actions").locator("p[aria-hidden]", { hasText: text });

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
  // #85 P16: the rooms these tests make run on the fast clock, the shoot's countdowns included (a Polaroid's three
  // 3 s photos take 2.5 s, not 10; a strip's or the Grid's six 4.75 s, not 19). Every check is the same: none of
  // them is about how long the shoot takes. The two #27 tests make their own browsers and stay at real speed (said
  // in each).
  test.use({ fastClock: true });

  test("P3–P10: a Polaroid in Gradient; each downloads the same 2086 × 1371 JPEG (#27); both Again (changed by #30 P19: Go again is now Again, with the hint Download before you leave; by #32 P37: a shorter band, by #32 P30: the hint's new wording)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const sam = await toDone(page, browser);
    // Each downloads their own copy: the same date (the host's) in both names, a real JPEG at the card's size.
    const alex = await download(page);
    const sams = await download(sam.page);
    expect(alex.size).toEqual({ width: 2086, height: 1371 });
    expect(alex.name).toMatch(/^magnolia-polaroid-\d{4}-\d{2}-\d{2}\.jpg$/);
    expect(sams).toEqual(alex);

    // Again (there once you've downloaded, with the hint under it), both: a new photobooth, the Polaroid still chosen.
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("button", { name: "Lobby", exact: true })).toBeVisible();
      await expect(
        p.getByText("Don't forget to download your card", { exact: true }),
      ).toBeVisible();
    }
    for (const p of [page, sam.page])
      await p.getByRole("button", { name: "Again", exact: true }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Choose layout" })).toBeVisible();
      await expect(p.getByRole("radio", { name: /Polaroid/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    }
    await sam.context.close();
  });

  test("#25 P1–P4: Lobby, both of you: one waits (Sam sees why), then you're both in the lobby with your names (changed by #30 P19: Back to lobby is now Lobby; by #32 W: 'Waiting for Sam', each line shown once and read aloud once)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const sam = await toDone(page, browser);
    for (const p of [page, sam.page]) await download(p);
    await page.getByRole("button", { name: "Lobby", exact: true }).click();
    await expect(shownLine(page, "Waiting for Sam")).toBeVisible();
    await expect(shownLine(sam.page, "Alex wants to go back to the lobby")).toBeVisible();
    await expect(sam.page.getByRole("status", { name: "Ready" })).toHaveText(
      "Alex wants to go back to the lobby",
    );
    // (Still on the Done screen until Sam agrees.)
    await expect(sam.page.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
    await sam.page.getByRole("button", { name: "Lobby", exact: true }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "What shall we do?" })).toBeVisible();
      await expect(p.getByTestId("room-status")).toHaveText(/is here!/);
    }
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await expect(sam.page.getByTestId("room-status")).toHaveText("Alex is here!");
    await sam.context.close();
  });

  test("#27 P1, P2: the camera is 1080p only on the Shoot step; what Sam receives stays at most 720p (changed by #38: Alex on a phone)", async ({
    browser,
    playwright,
  }) => {
    test.setTimeout(120_000);
    // (#85 P16: at real speed. Its own browsers (a phone's for Alex, a Chrome each) don't ask for the fast clock:
    // what it checks is the camera stepping between 720p and 1080p, which takes the camera's real time around a
    // real shoot.)
    // (Changed by #38: a fast laptop call now steps up to 1080p by itself, Shoot or not (#38 P2), and its camera
    // goes to 1080p with it. On a phone the call always stays at 720p (#38 P5), so #27's promises still hold there:
    // Alex is on a phone.)
    const alexContext = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
    const page = await alexContext.newPage();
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
    await bothChoose(/Polaroid/, page, sam.page); // (changed by #30 P33: both pick it)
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

  test("#27 P8: measurably sharper: a 1080p test pattern keeps its 1-dot stripes on the card; at 720p (the old way) they blur (changed by #32 P37: the Polaroid is 2086 × 1371)", async ({
    playwright,
  }) => {
    test.setTimeout(240_000);
    // (#85 P16: at real speed. Its own browsers don't ask for the fast clock: it waits for each camera to step up
    // to 1080p and settle, real time a faster shoot wouldn't give it, and its photos must be taken at that size.)
    // The scene: vertical stripes exactly 1 dot wide at 1080p (black, white, black…). Two cameras of it, as video
    // files Chrome plays as its camera (made here, a few MB, not kept in the repo): a 1080p one, and a 720p one
    // (the same scene shrunk to 1280 × 720, each dot the average of what it covers, as a 720p camera sees it).
    // (In a fresh folder only this run can use, removed at the end: CodeQL js/insecure-temporary-file.)
    const dir = await mkdtemp(join(tmpdir(), "magnolia-e2e-"));
    const scene = (x: number) => (x % 2 ? 235 : 16);
    async function camera(name: string, w: number, h: number) {
      const y = Buffer.alloc(w * h);
      const k = 1920 / w; // (how many dots of the scene each camera dot covers)
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let from = x * k; from < (x + 1) * k - 1e-9;) {
          const to = Math.min((x + 1) * k, Math.floor(from) + 1);
          sum += scene(Math.floor(from)) * (to - from);
          from = to;
        }
        const v = Math.round(sum / k);
        for (let row = 0; row < h; row++) y[row * w + x] = v;
      }
      const frame = Buffer.concat([
        Buffer.from("FRAME\n"),
        y,
        Buffer.alloc((w / 2) * (h / 2) * 2, 128),
      ]);
      const file = join(dir, name);
      await writeFile(
        file,
        Buffer.concat([
          Buffer.from(`YUV4MPEG2 W${w} H${h} F30:1 Ip A1:1 C420jpeg\n`),
          frame,
          frame,
        ]),
      );
      return file;
    }
    const cam1080 = await camera("stripes-1080p.y4m", 1920, 1080);
    const cam720 = await camera("stripes-720p.y4m", 1280, 720);
    const use = test.info().project.use;
    const launch = (file: string) =>
      playwright.chromium.launch({
        ...use.launchOptions,
        args: [...(use.launchOptions?.args ?? []), `--use-file-for-fake-video-capture=${file}`],
      });
    const person = async (browser: Awaited<ReturnType<typeof launch>>) => {
      const context = await browser.newContext({
        baseURL: use.baseURL,
        permissions: ["camera", "microphone"],
      });
      return { context, page: await context.newPage() };
    };

    /** A Polaroid shot together, downloaded by Alex: how much detail Alex's half keeps (0–255). */
    async function detail(alex: Page, sam: Page) {
      const code = await createBooth(alex, "Alex");
      await alex.getByRole("button", { name: "Turn on camera" }).click();
      await joinBooth(sam, code, "Sam");
      await startPhotobooth(alex, sam);
      await sam.getByRole("button", { name: "Turn on camera" }).click();
      await bothChoose(/Polaroid/, alex, sam); // (changed by #30 P33: both pick it)
      for (const p of [alex, sam]) await p.getByRole("button", { name: "Select" }).click();
      await alex.waitForTimeout(2_000); // (the camera settles at its Shoot-step size)
      await alex.getByRole("button", { name: "1 by 1" }).click(); // automatic, 3 s
      await expect(sam.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      for (const p of [alex, sam]) await p.getByRole("button", { name: "Ready" }).click();
      await expect(alex.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
        timeout: 20_000,
      });
      await alex.getByRole("button", { name: /^Photo 1\b/ }).click();
      for (const p of [alex, sam])
        await p.getByRole("button", { name: "Next" }).click({ timeout: 20_000 });
      for (const p of [alex, sam]) await p.getByRole("button", { name: "Select" }).click(); // (Done until #32 P29)
      await expect(alex.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
      const saving = alex.waitForEvent("download");
      await alex.getByRole("button", { name: "Download" }).click();
      const bytes = await readFile((await (await saving).path())!);
      expect(jpegSize(bytes)).toEqual({ width: 2086, height: 1371 }); // (changed by #32 P37: a shorter band)
      // The middle of Alex's half (the left one; the photo's space is 1920 × 1080 at 83, 83): the average
      // difference between each dot and the one to its right. Crisp 1-dot stripes: large; blurred: near 0.
      return alex.evaluate(async (b64) => {
        const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], {
          type: "image/jpeg",
        });
        const img = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(img.width, img.height);
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        const box = { x: 283, y: 323, w: 560, h: 600 };
        const { data } = ctx.getImageData(box.x, box.y, box.w, box.h);
        const lum = (i: number) => 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
        let sum = 0;
        let n = 0;
        for (let row = 0; row < box.h; row++) {
          for (let x = 0; x < box.w - 1; x++) {
            const i = (row * box.w + x) * 4;
            sum += Math.abs(lum(i) - lum(i + 4));
            n++;
          }
        }
        return sum / n;
      }, bytes.toString("base64"));
    }

    // Each person in a browser (a camera) of their own: first 720p cameras (the old quality), then 1080p ones.
    async function round(file: string) {
      const browsers = [await launch(file), await launch(file)];
      try {
        return await detail((await person(browsers[0]!)).page, (await person(browsers[1]!)).page);
      } finally {
        for (const b of browsers) await b.close();
      }
    }
    const at720 = await round(cam720);
    const at1080 = await round(cam1080);
    await rm(dir, { recursive: true, force: true });
    console.log(`#27 P8 detail: 720p ${at720.toFixed(1)}, 1080p ${at1080.toFixed(1)} (of 255)`);
    // Dot for dot keeps nearly every stripe (a resample, even by 1%, blurs them); and far more than at 720p.
    expect(at1080).toBeGreaterThanOrEqual(200);
    expect(at1080).toBeGreaterThanOrEqual(4 * at720);
  });

  test("P11: Sam leaves on the Done screen; Alex keeps the card and can still download it (changed by #32 P37: the Polaroid's shorter band)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const sam = await toDone(page, browser);
    await sam.context.close();
    await expect(shownLine(page, "Sam left. You can still download your card.")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
    expect((await download(page)).size).toEqual({ width: 2086, height: 1371 });
    // (Again appears once you've downloaded, but waits for Sam to come back.)
    await expect(page.getByRole("button", { name: "Again", exact: true })).toBeDisabled();
  });

  test("P12: the cameras are the same size on Pick and Style for a 4 cut, a Polaroid and the Grid; the strip tall, the Grid's card at most half the width (changed by #30 P18: a 4 cut says Style your strip; by #30 P39: the cameras stacked on the left, in the same place on Pick and Style)", async ({
    page,
    browser,
    fastClock,
  }) => {
    test.setTimeout(200_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    // (#85 P16: the other two booths' hosts ask for the fast clock too, as this test's own page does.)
    const host = async () => {
      const context = await browser.newContext();
      if (fastClock)
        await context.addInitScript((speed) => {
          (window as { __MAGNOLIA_FAST_CLOCK__?: number }).__MAGNOLIA_FAST_CLOCK__ = speed;
        }, FAST_CLOCK);
      return context;
    };
    const other = await host();
    const page2 = await other.newPage();
    await page2.setViewportSize({ width: 1280, height: 800 });
    const third = await host();
    const page3 = await third.newPage();
    await page3.setViewportSize({ width: 1280, height: 800 });
    // (#34: three separate booths, side by side rather than one after another: the same checks, a third of the wait;
    // #85 P16: their shoots one at a time, so no screen is too busy at a photo's moment on the fast clock)
    const turn = oneShootAtATime();
    const [strip, polaroid, grid] = await Promise.all([
      toStyle(page, browser, /^Classic/, [2, 5, 1, 4], turn),
      toStyle(page2, browser, /^Polaroid/, [2], turn),
      toStyle(page3, browser, /^Grid/, [2, 5, 1, 4], turn),
    ]);
    for (const b of [strip, polaroid, grid]) await b.sam.context.close();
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
      expect(box!.width).toBeGreaterThan(240); // (a real size, not collapsed; changed by #30 P39: a 17rem column of two stacked cameras)
      expect(Math.abs(box!.width - strip.onPick!.width)).toBeLessThan(2);
      expect(Math.abs(box!.height - strip.onPick!.height)).toBeLessThan(2);
      // (#30 P39: and in the same place: nothing moves between Pick and Style, whatever the layout)
      expect(Math.abs(box!.x - strip.onPick!.x)).toBeLessThan(2);
      expect(Math.abs(box!.y - strip.onPick!.y)).toBeLessThan(2);
    }
    await other.close();
    await third.close();
  });

  test("(review) on a phone, the style previews are a real size (not shrunk to nothing) (changed by #30 P18: a 4 cut says Style your strip; by #30 P38: small round swatches in two tabs, none cut off; by #32 P27, P28: the Special tab, rounded squares)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const { sam } = await toStyle(page, browser, /^Classic/, [2, 5, 1, 4]);
    const radios = page.getByRole("radiogroup", { name: "Styles" }).getByRole("radio");
    const check = async (count: number) => {
      await expect(radios).toHaveCount(count);
      for (let n = 0; n < count; n++) {
        const option = (await radios.nth(n).boundingBox())!;
        const swatch = (await radios.nth(n).locator("span[aria-hidden]").first().boundingBox())!;
        // A real size…
        expect(swatch.height).toBeGreaterThanOrEqual(20);
        expect(swatch.width).toBeGreaterThanOrEqual(20);
        // …and whole: inside its option, and the option on the screen.
        expect(swatch.x).toBeGreaterThanOrEqual(option.x - 0.5);
        expect(swatch.y).toBeGreaterThanOrEqual(option.y - 0.5);
        expect(swatch.x + swatch.width).toBeLessThanOrEqual(option.x + option.width + 0.5);
        expect(swatch.y + swatch.height).toBeLessThanOrEqual(option.y + option.height + 0.5);
        expect(option.x).toBeGreaterThanOrEqual(0);
        expect(option.x + option.width).toBeLessThanOrEqual(390);
      }
    };
    await check(7); // Classic: every plain colour
    await page.getByRole("tab", { name: /^Special/ }).click();
    await check(1); // Special: the gradient
    await sam.context.close();
  });
});
