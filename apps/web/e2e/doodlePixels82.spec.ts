import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #82 Doodle part 2 in real browsers (docs/specs/82-doodle-pixels.md, #80 P15–P20): the paint bucket, the colour
 * picker, select and pictures in, between two people on real servers. What one makes must look the same, pixel for
 * pixel, on the other's screen; and a picture travels only between the two browsers, never through a server.
 * Chrome only on CI (@game, #75's lanes).
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));

const sheet = (p: Page) => p.getByLabel("The page you both draw on");

/** Alex makes a room, Sam joins in a browser of their own, both pick Doodle and press Ready: the page. */
async function inDoodle(page: Page, browser: Browser) {
  const code = await createBooth(page, "Alex");
  const own = await browser.browserType().launch();
  const context = await own.newContext({ viewport: { width: 1280, height: 800 } });
  context.on("close", () => void own.close());
  await silence(context);
  const sam = await context.newPage();
  await joinBooth(sam, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  for (const p of [page, sam]) await p.getByRole("radio", { name: /^Doodle/ }).click();
  // #84: Ready only once each screen shows Doodle picked (a Ready names the pick you saw; one for the old pick is rightly
  // not counted, so the room waited for Sam: seen in Firefox, 1 in 10).
  for (const p of [page, sam])
    await expect(p.getByRole("radio", { name: /^Doodle/ })).toBeChecked();
  for (const p of [page, sam]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  for (const p of [page, sam])
    await expect(
      p.getByTestId("doodle"),
      "Doodle's drawing connection never connected",
    ).toHaveAttribute("data-e2e-link", "connected", { timeout: 20_000 });
  return sam;
}

/** A point on the page (fractions of it) on the screen. */
async function onPage(p: Page, fx: number, fy: number) {
  const box = await sheet(p).boundingBox();
  if (!box) throw new Error("no page");
  return [box.x + box.width * fx, box.y + box.height * fy] as const;
}

/** Draws a stroke from (x0, y0) to (x1, y1), fractions of the page. */
async function stroke(p: Page, x0: number, y0: number, x1: number, y1: number) {
  await p.bringToFront();
  await p.mouse.move(...(await onPage(p, x0, y0)));
  await p.mouse.down();
  for (let k = 1; k <= 12; k++)
    await p.mouse.move(...(await onPage(p, x0 + ((x1 - x0) * k) / 12, y0 + ((y1 - y0) * k) / 12)));
  await p.mouse.up();
}

/** A click on the page at (fx, fy). */
async function tap(p: Page, fx: number, fy: number) {
  await p.bringToFront();
  await p.mouse.click(...(await onPage(p, fx, fy)));
}

/**
 * The page as each screen shows it, in a 64 × 48 grid: how many of each cell's pixels aren't the white paper, and a
 * checksum of their colours. Two screens showing the same pixels have the same grid.
 */
async function grid(p: Page): Promise<string> {
  await p.bringToFront();
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return p.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("canvas[data-page]")!;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    const cw = c.width / 64;
    const ch = c.height / 48;
    const n = new Array<number>(64 * 48).fill(0);
    const sum = new Array<number>(64 * 48).fill(0);
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (d[i] === 255 && d[i + 1] === 255 && d[i + 2] === 255) continue;
        const k = Math.floor(y / ch) * 64 + Math.floor(x / cw);
        n[k]!++;
        sum[k] = (sum[k]! * 31 + d[i]! * 7 + d[i + 1]! * 3 + d[i + 2]!) % 1_000_003;
      }
    return n.map((v, i) => `${v}:${sum[i]}`).join(",");
  });
}

/** How many pixels in a part of the page (fractions) are drawn on (not white), and how many are white. */
async function region(p: Page, x0: number, y0: number, x1: number, y1: number) {
  await p.bringToFront();
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return p.evaluate(
    ([x0, y0, x1, y1]) => {
      const c = document.querySelector<HTMLCanvasElement>("canvas[data-page]")!;
      const X = Math.floor(x0! * c.width);
      const Y = Math.floor(y0! * c.height);
      const w = Math.floor(x1! * c.width) - X;
      const h = Math.floor(y1! * c.height) - Y;
      const d = c.getContext("2d")!.getImageData(X, Y, w, h).data;
      let inked = 0;
      let white = 0;
      for (let i = 0; i < d.length; i += 4) {
        // (Nearly the paper: lighter than any fill or line here; a halo would be these.)
        if (d[i]! > 235 && d[i + 1]! > 235 && d[i + 2]! > 235) white++;
        else inked++;
      }
      return { inked, white };
    },
    [x0, y0, x1, y1],
  );
}

/** Your brush's colour, from its button ("Brush (#RRGGBB, size N)"). */
async function brushHex(p: Page) {
  const label = await p.getByRole("button", { name: /^Brush \(/ }).getAttribute("aria-label");
  return /#[0-9A-F]{6}/i.exec(label ?? "")![0].toUpperCase();
}

/** Both screens settle on the same pixels. */
async function same(a: Page, b: Page) {
  await expect
    .poll(async () => (await grid(a)) === (await grid(b)), {
      message: "the two screens don't show the same pixels",
      timeout: 20_000,
    })
    .toBe(true);
}

/** A PNG made in the page: a w × h picture, red on its left half and blue on its right. */
async function pngBytes(p: Page, w: number, h: number): Promise<Buffer> {
  const bytes = await p.evaluate(
    async ([w, h]) => {
      const c = document.createElement("canvas");
      c.width = w!;
      c.height = h!;
      const g = c.getContext("2d")!;
      g.fillStyle = "#cc0033";
      g.fillRect(0, 0, w!, h!);
      g.fillStyle = "#0033cc";
      g.fillRect(Math.ceil(w! / 2), 0, w!, h!);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    [w, h],
  );
  return Buffer.from(bytes);
}

test.describe("#82 Doodle, the pixel tools and pictures", { tag: ["@draw", "@game"] }, () => {
  test("P15: a fill inside a closed shape is the same on both screens, with no halo by the lines", async ({
    page,
    browser,
  }) => {
    const sam = await inDoodle(page, browser);
    // A closed square in Alex's colour (its strokes' round ends close the corners).
    await stroke(page, 0.3, 0.3, 0.7, 0.3);
    await stroke(page, 0.7, 0.3, 0.7, 0.7);
    await stroke(page, 0.7, 0.7, 0.3, 0.7);
    await stroke(page, 0.3, 0.7, 0.3, 0.3);
    await same(page, sam);
    await page.keyboard.press("g");
    await tap(page, 0.5, 0.5);
    // Filled right up to the lines: nothing light left inside, on either screen.
    for (const p of [page, sam])
      await expect
        .poll(async () => (await region(p, 0.3, 0.3, 0.7, 0.7)).white, { timeout: 20_000 })
        .toBe(0);
    // Outside the square, nothing changed.
    expect((await region(sam, 0.05, 0.05, 0.25, 0.25)).inked).toBe(0);
    await same(page, sam);
    await sam.context().close();
  });

  test("P16: the colour picker takes the colour of your partner's line", async ({
    page,
    browser,
  }) => {
    const sam = await inDoodle(page, browser);
    const samHex = await brushHex(sam);
    await stroke(sam, 0.2, 0.5, 0.8, 0.5);
    await same(page, sam);
    await page.bringToFront();
    await page.keyboard.press("i");
    await expect(page.getByText("Click the page to take a colour")).toBeVisible();
    await tap(page, 0.5, 0.5);
    await expect(page.getByText(`Picked ${samHex}`, { exact: true })).toBeVisible();
    expect(await brushHex(page)).toBe(samHex);
    await expect(page.getByRole("button", { name: /^Brush \(/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await sam.context().close();
  });

  test("P18: a selection moved and placed is the same on both screens, its old place empty", async ({
    page,
    browser,
  }) => {
    const sam = await inDoodle(page, browser);
    await stroke(sam, 0.2, 0.2, 0.4, 0.2);
    await same(page, sam);
    await page.bringToFront();
    await page.keyboard.press("s");
    // The box round Sam's line…
    await page.mouse.move(...(await onPage(page, 0.15, 0.12)));
    await page.mouse.down();
    await page.mouse.move(...(await onPage(page, 0.45, 0.28)), { steps: 6 });
    await page.mouse.up();
    await expect(page.locator("[data-placed]")).toBeVisible();
    // …dragged down by half the page, then placed with Enter.
    await page.mouse.move(...(await onPage(page, 0.3, 0.2)));
    await page.mouse.down();
    await page.mouse.move(...(await onPage(page, 0.3, 0.7)), { steps: 8 });
    await page.mouse.up();
    // (Lifted: its pixels show where it's being dragged.)
    await expect(page.getByAltText("What you selected")).toBeVisible();
    await page.keyboard.press("Enter");
    // (Placed: it stays selected round the placed pixels, the owner after trying part 2.)
    await expect(page.getByAltText("What you selected")).toHaveCount(0);
    for (const p of [page, sam]) {
      await expect
        .poll(async () => (await region(p, 0.15, 0.12, 0.45, 0.28)).inked, { timeout: 20_000 })
        .toBe(0);
      // Exactly half a page down: the line from 0.2 to 0.4 across, nothing beside it.
      // (Its picture opens on each screen after the cut: waited for.)
      await expect
        .poll(async () => (await region(p, 0.2, 0.66, 0.4, 0.74)).inked, { timeout: 20_000 })
        .toBeGreaterThan(1000);
      expect((await region(p, 0, 0.6, 0.18, 0.8)).inked).toBe(0);
      expect((await region(p, 0.42, 0.6, 1, 0.8)).inked).toBe(0);
    }
    await same(page, sam);
    await sam.context().close();
  });

  test("P19, P20: pictures by Add picture, paste and drop arrive on the other screen, never through a server", async ({
    page,
    browser,
  }) => {
    const sam = await inDoodle(page, browser);
    const png = await pngBytes(page, 400, 300);
    // P20: from here on, nothing Alex's browser sends to a server may carry a picture: no request or web socket
    // message bigger than a few KB, and none with a PNG's or JPEG's first bytes.
    const big: string[] = [];
    const looksLikePicture = (b: Buffer | string) => {
      const buf = typeof b === "string" ? Buffer.from(b) : b;
      return (
        buf.length > 8 * 1024 ||
        buf.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ||
        buf.includes(Buffer.from([0xff, 0xd8, 0xff]))
      );
    };
    page.on("request", (r) => {
      const body = r.postDataBuffer();
      if (body && looksLikePicture(body)) big.push(`${r.method()} ${r.url()} ${body.length}`);
    });
    page.on("websocket", (ws) =>
      ws.on("framesent", (f) => {
        if (looksLikePicture(f.payload)) big.push(`ws ${ws.url()}`);
      }),
    );

    // Add picture: the file chooser.
    await page.bringToFront();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add picture" }).click();
    await (await chooser).setFiles({ name: "red-blue.png", mimeType: "image/png", buffer: png });
    await expect(page.getByAltText("The picture you're adding")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-placed]")).toHaveCount(0);
    // In the middle, 44 % of the page wide: on Sam's screen too.
    await expect
      .poll(async () => (await region(sam, 0.3, 0.3, 0.7, 0.7)).inked, { timeout: 20_000 })
      .toBeGreaterThan(100_000);
    await same(page, sam);

    // Paste (Ctrl/Cmd+V of an image), then placed with a click outside it.
    await page.bringToFront();
    await page.evaluate(async (bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "pasted.png", { type: "image/png" }));
      // (Firefox leaves a made-up ClipboardEvent's clipboardData empty: the paste's data put on it directly.)
      const e = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "clipboardData", { value: dt });
      window.dispatchEvent(e);
    }, Array.from(png));
    await expect(page.getByAltText("The picture you're adding")).toBeVisible();
    // (Dragged to the top left, out of the first one's way, then a tap outside it places it.)
    await page.mouse.move(...(await onPage(page, 0.5, 0.5)));
    await page.mouse.down();
    await page.mouse.move(...(await onPage(page, 0.2, 0.15)), { steps: 8 });
    await page.mouse.up();
    await tap(page, 0.95, 0.95);
    await expect(page.locator("[data-placed]")).toHaveCount(0);
    await expect
      .poll(async () => (await region(sam, 0.0, 0.0, 0.3, 0.25)).inked, { timeout: 20_000 })
      .toBeGreaterThan(20_000);
    await same(page, sam);

    // Dropped on the page: "Drop to add the picture" while it's over the page.
    await page.evaluate(async (bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "dropped.png", { type: "image/png" }));
      const box = document.querySelector("[data-page-box]")!;
      box.dispatchEvent(
        new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
    }, Array.from(png));
    await expect(page.getByText("Drop to add the picture")).toBeVisible();
    await page.evaluate(async (bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "dropped.png", { type: "image/png" }));
      const box = document.querySelector("[data-page-box]")!;
      box.dispatchEvent(
        new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }),
      );
    }, Array.from(png));
    await expect(page.getByText("Drop to add the picture")).toHaveCount(0);
    await expect(page.getByAltText("The picture you're adding")).toBeVisible();
    await page.mouse.move(...(await onPage(page, 0.5, 0.5)));
    await page.mouse.down();
    await page.mouse.move(...(await onPage(page, 0.8, 0.85)), { steps: 8 });
    await page.mouse.up();
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await region(sam, 0.7, 0.75, 1, 1)).inked, { timeout: 20_000 })
      .toBeGreaterThan(20_000);
    await same(page, sam);

    expect(big, "a picture went through a server").toEqual([]);
    await sam.context().close();
  });
});

/** A Select box dragged from (x0, y0) to (x1, y1), fractions of the page. */
async function selectBox(p: Page, x0: number, y0: number, x1: number, y1: number) {
  await p.bringToFront();
  await p.keyboard.press("s");
  await p.mouse.move(...(await onPage(p, x0, y0)));
  await p.mouse.down();
  await p.mouse.move(...(await onPage(p, x1, y1)), { steps: 6 });
  await p.mouse.up();
  await expect(p.locator("[data-placed]")).toBeVisible();
}

test.describe(
  "#82 Doodle, your selection (the owner, after trying part 2)",
  { tag: ["@draw", "@game"] },
  () => {
    test("a brush line clipped to a box is clipped the same on both screens; the bucket fills only inside and it stays selected", async ({
      page,
      browser,
    }) => {
      const sam = await inDoodle(page, browser);
      // (Something drawn in the box, so it can be selected.)
      await stroke(page, 0.45, 0.35, 0.55, 0.35);
      await same(page, sam);
      await selectBox(page, 0.4, 0.3, 0.6, 0.7);
      await page.keyboard.press("b");
      await expect(page.locator("[data-placed]")).toBeVisible();
      // Right across the page: only its part inside the box shows, on both screens.
      await stroke(page, 0.1, 0.5, 0.9, 0.5);
      for (const p of [page, sam]) {
        await expect
          .poll(async () => (await region(p, 0.42, 0.47, 0.58, 0.53)).inked, { timeout: 20_000 })
          .toBeGreaterThan(500);
        expect((await region(p, 0.05, 0.45, 0.38, 0.55)).inked).toBe(0);
        expect((await region(p, 0.62, 0.45, 0.95, 0.55)).inked).toBe(0);
      }
      await same(page, sam);
      // The bucket under the line: only inside the box (up to the line), and the box is still selected.
      await page.keyboard.press("g");
      await tap(page, 0.5, 0.62);
      for (const p of [page, sam])
        await expect
          .poll(async () => (await region(p, 0.41, 0.56, 0.59, 0.69)).white, { timeout: 20_000 })
          .toBe(0);
      expect((await region(sam, 0.05, 0.56, 0.38, 0.69)).inked).toBe(0);
      await expect(page.locator("[data-placed]")).toBeVisible();
      await same(page, sam);
      await sam.context().close();
    });

    test("the wand inside a box picks only the line's part inside it; Delete cuts just that, the same on both", async ({
      page,
      browser,
    }) => {
      const sam = await inDoodle(page, browser);
      await stroke(page, 0.1, 0.5, 0.9, 0.5);
      await same(page, sam);
      await selectBox(page, 0.4, 0.4, 0.6, 0.6);
      await page.keyboard.press("w");
      await tap(page, 0.5, 0.5);
      await page.keyboard.press("Delete");
      for (const p of [page, sam])
        await expect
          .poll(async () => (await region(p, 0.42, 0.46, 0.58, 0.54)).inked, { timeout: 20_000 })
          .toBe(0);
      expect((await region(sam, 0.12, 0.47, 0.36, 0.53)).inked).toBeGreaterThan(500);
      expect((await region(sam, 0.64, 0.47, 0.88, 0.53)).inked).toBeGreaterThan(500);
      await same(page, sam);
      await sam.context().close();
    });

    test("switching tools keeps it; Esc and Ctrl+D clear it; with Select a drag inside moves it and one outside makes a new one", async ({
      page,
      browser,
    }) => {
      const sam = await inDoodle(page, browser);
      await stroke(page, 0.2, 0.2, 0.3, 0.2);
      await stroke(page, 0.7, 0.7, 0.8, 0.7);
      await same(page, sam);
      await selectBox(page, 0.15, 0.15, 0.35, 0.25);
      for (const k of ["b", "e", "g", "i", "w", "s"]) {
        await page.keyboard.press(k);
        await expect(page.locator("[data-placed]")).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-placed]")).toHaveCount(0);
      await selectBox(page, 0.15, 0.15, 0.35, 0.25);
      await page.keyboard.press("Control+d");
      await expect(page.locator("[data-placed]")).toHaveCount(0);
      // A drag inside moves it (half a page down), placed with Enter, the same on both screens.
      await selectBox(page, 0.15, 0.15, 0.35, 0.25);
      await page.mouse.move(...(await onPage(page, 0.25, 0.2)));
      await page.mouse.down();
      await page.mouse.move(...(await onPage(page, 0.25, 0.45)), { steps: 8 });
      await page.mouse.up();
      await expect(page.getByAltText("What you selected")).toBeVisible();
      await page.keyboard.press("Enter");
      for (const p of [page, sam]) {
        await expect
          .poll(async () => (await region(p, 0.15, 0.15, 0.35, 0.25)).inked, { timeout: 20_000 })
          .toBe(0);
        await expect
          .poll(async () => (await region(p, 0.15, 0.4, 0.35, 0.5)).inked, { timeout: 20_000 })
          .toBeGreaterThan(500);
      }
      await same(page, sam);
      // A drag outside makes a new one, round the other line.
      const was = await page.locator("[data-placed]").boundingBox();
      await page.mouse.move(...(await onPage(page, 0.65, 0.65)));
      await page.mouse.down();
      await page.mouse.move(...(await onPage(page, 0.85, 0.75)), { steps: 6 });
      await page.mouse.up();
      const now = await page.locator("[data-placed]").boundingBox();
      const [ex] = await onPage(page, 0.65, 0.65);
      expect(Math.abs(now!.x - ex)).toBeLessThan(4);
      expect(now!.x).not.toBeCloseTo(was!.x, 0);
      await sam.context().close();
    });

    test("a click off the page with the wand clears your selection; nothing changes on your partner's screen (the owner, after trying part 2)", async ({
      page,
      browser,
    }) => {
      const sam = await inDoodle(page, browser);
      await stroke(page, 0.1, 0.5, 0.9, 0.5);
      await same(page, sam);
      await page.keyboard.press("w");
      await tap(page, 0.5, 0.5);
      await expect(page.locator("[data-placed]")).toBeVisible();
      // (The grey just off the page's left edge.)
      const box = (await page.locator("[data-page-box]").boundingBox())!;
      await page.mouse.click(box.x - 4, box.y + box.height / 2);
      await expect(page.locator("[data-placed]")).toHaveCount(0);
      await expect(sam.locator("[data-placed]")).toHaveCount(0);
      // (Nothing sent: the line is whole and the two pages are the same.)
      expect((await region(sam, 0.12, 0.47, 0.88, 0.53)).inked).toBeGreaterThan(2000);
      await same(page, sam);
      await sam.context().close();
    });
  },
);

// --- #91 (docs/specs/91-doodle-wand-outline.md): no outline left after a magic-wand delete and a fill ---

/** The page as the screen shows it: how many pixels aren't exactly `hex` (fully opaque, as the paper makes them). */
async function notExactly(p: Page, hex: string) {
  await p.bringToFront();
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return p.evaluate((hex) => {
    const c = document.querySelector<HTMLCanvasElement>("canvas[data-page]")!;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] !== r || d[i + 1] !== g || d[i + 2] !== b) n++;
    return n;
  }, hex);
}

test.describe("#91 Doodle, the magic wand and the bucket", { tag: ["@draw", "@game"] }, () => {
  test("P1, P2: draw, select it all with the wand, Delete, fill: the page is exactly the fill colour, no outline", async ({
    page,
    browser,
  }) => {
    const sam = await inDoodle(page, browser);
    // Red, Thin: the line the browsers leave dust of (measured: full red at opacity 1 or 2 of 255).
    await page.getByRole("button", { name: /^Brush \(/ }).click();
    await page.getByRole("button", { name: "Red", exact: true }).click();
    await page
      .getByRole("group", { name: "Brush sizes" })
      .getByRole("button", { name: /Thin/ })
      .click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("group", { name: "Brush sizes" })).toHaveCount(0);
    // A slanted, closed shape and a line across it: one drawing, joined.
    await stroke(page, 0.45, 0.2, 0.9, 0.35);
    await stroke(page, 0.9, 0.35, 0.75, 0.85);
    await stroke(page, 0.75, 0.85, 0.4, 0.6);
    await stroke(page, 0.4, 0.6, 0.45, 0.2);
    await stroke(page, 0.45, 0.2, 0.75, 0.85);
    const fill = (await brushHex(page)).toLowerCase();
    await expect.poll(() => notExactly(sam, "#ffffff"), { timeout: 20_000 }).toBeGreaterThan(1000);
    // The wand on the line, Delete, and Esc (so the bucket isn't kept inside the selection).
    await page.keyboard.press("w");
    await tap(page, 0.6, 0.525); // (the middle of the line across)
    await page.keyboard.press("Delete");
    await page.keyboard.press("Escape");
    for (const p of [page, sam])
      await expect.poll(() => notExactly(p, "#ffffff"), { timeout: 20_000 }).toBe(0);
    // The bucket on the blank page: every pixel the fill's colour, on both screens.
    await page.keyboard.press("g");
    await tap(page, 0.1, 0.1);
    for (const p of [page, sam])
      await expect.poll(() => notExactly(p, fill), { timeout: 20_000 }).toBe(0);
    await sam.context().close();
  });
});
