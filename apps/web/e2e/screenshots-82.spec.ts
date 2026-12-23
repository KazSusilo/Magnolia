import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * Progress screenshots of #82 (Doodle part 2), on the website's preview copy (Doodle switched on): the bucket, the
 * colour picker, the wand, select (a box; turning it), a picture being placed and turned, and a file dragged over the
 * page; light and dark; 1280 × 800, 1200 × 800 and a phone (a touch screen: the small bar). The names follow the
 * mockup's screenshots, for the fidelity check. Not a test: skipped unless asked.
 *   SCREENSHOTS=<folder> pnpm exec playwright test screenshots-82 --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");
test.setTimeout(600_000);
test.use({ baseURL: "http://127.0.0.1:3102" });

const SIZES = {
  desk: { width: 1280, height: 800 },
  d1200: { width: 1200, height: 800 },
  phone: { width: 390, height: 844 },
} as const;
const THEMES = ["light", "dark"] as const;
type Size = keyof typeof SIZES;
type Theme = (typeof THEMES)[number];

async function open(browser: Browser, size: Size, theme: Theme) {
  const context = await browser.newContext({
    viewport: SIZES[size],
    colorScheme: theme,
    hasTouch: size === "phone",
    permissions: ["camera", "microphone"],
  });
  await silence(context);
  return { context, page: await context.newPage() };
}
const shot = async (p: Page, name: string) => {
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${dir}/${name}.png` });
};
const sheet = (p: Page) => p.getByLabel("The page you both draw on");
async function at(p: Page, fx: number, fy: number) {
  const box = (await sheet(p).boundingBox())!;
  return [box.x + box.width * fx, box.y + box.height * fy] as const;
}
async function line(p: Page, pts: [number, number][]) {
  await p.mouse.move(...(await at(p, ...pts[0]!)));
  await p.mouse.down();
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    for (let k = 1; k <= 8; k++)
      await p.mouse.move(
        ...(await at(p, a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8)),
      );
  }
  await p.mouse.up();
}
async function tap(p: Page, fx: number, fy: number) {
  await p.mouse.click(...(await at(p, fx, fy)));
}
/** Holds the turn handle and turns by `deg` (the angle chip shows while it's held). */
async function holdTurn(p: Page, name: string, deg: number) {
  const box = (await p.locator("[data-placed]").first().boundingBox())!;
  const h = (await p.getByRole("button", { name }).boundingBox())!;
  const c = [box.x + box.width / 2, box.y + box.height / 2] as const;
  const start = [h.x + h.width / 2, h.y + h.height / 2] as const;
  const r = Math.hypot(start[0] - c[0], start[1] - c[1]);
  await p.mouse.move(...start);
  await p.mouse.down();
  for (let k = 1; k <= 6; k++) {
    const a = (((deg * k) / 6) * Math.PI) / 180;
    await p.mouse.move(c[0] + r * Math.sin(a), c[1] - r * Math.cos(a));
  }
}
async function picturePng(p: Page) {
  const bytes = await p.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 360;
    const g = c.getContext("2d")!;
    const sky = g.createLinearGradient(0, 0, 0, 360);
    sky.addColorStop(0, "#8ec5ff");
    sky.addColorStop(1, "#fde7f1");
    g.fillStyle = sky;
    g.fillRect(0, 0, 480, 360);
    g.fillStyle = "#ffcf33";
    g.beginPath();
    g.arc(360, 110, 55, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2f9e5a";
    g.fillRect(0, 270, 480, 90);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  return Buffer.from(bytes);
}

for (const theme of THEMES)
  for (const size of Object.keys(SIZES) as Size[])
    test(`Doodle part 2, ${theme}, ${size}`, async ({ browser }) => {
      const alex = await open(browser, size, theme);
      const sam = await open(browser, "desk", theme);
      const code = await createBooth(alex.page, "Alex");
      await joinBooth(sam.page, code, "Sam");
      await expect(alex.page.getByTestId("room-status")).toHaveText("Sam is here!");
      for (const p of [alex.page, sam.page])
        await p.getByRole("radio", { name: /^Doodle/ }).click();
      for (const p of [alex.page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
      for (const p of [alex.page, sam.page])
        await expect(p.getByTestId("doodle")).toHaveAttribute("data-e2e-link", "connected", {
          timeout: 20_000,
        });
      const p = alex.page;
      // A house (Alex) and a sun (Sam).
      await line(p, [
        [0.3, 0.45],
        [0.5, 0.25],
        [0.7, 0.45],
      ]);
      await line(p, [
        [0.34, 0.42],
        [0.34, 0.8],
        [0.66, 0.8],
        [0.66, 0.42],
        [0.34, 0.42],
      ]);
      await line(sam.page, [
        [0.82, 0.12],
        [0.92, 0.12],
        [0.92, 0.26],
        [0.82, 0.26],
        [0.82, 0.12],
      ]);
      await p.waitForTimeout(800);

      // The bucket: the house filled in yellow.
      await p.getByRole("button", { name: /^Brush \(/ }).click();
      await p.getByRole("button", { name: "Yellow", exact: true }).click();
      await p.keyboard.press("Escape");
      await p.keyboard.press("g");
      await tap(p, 0.5, 0.6);
      await shot(p, `bucket-${size}-${theme}`);
      // The colour picker, picked up ("Click the page to take a colour"); then Sam's colour taken.
      await p.keyboard.press("i");
      await shot(p, `picker-${size}-${theme}`);
      await tap(p, 0.92, 0.2);
      await shot(p, `picked-${size}-${theme}`);
      // (Each shot after this one without the last toast.)
      await p.waitForTimeout(3200);
      // The wand: the roof, tinted.
      await p.keyboard.press("w");
      await tap(p, 0.4, 0.35);
      await shot(p, `wand-${size}-${theme}`);
      await p.keyboard.press("Escape");
      // Select: a box round the house; then turning it.
      await p.keyboard.press("s");
      await p.mouse.move(...(await at(p, 0.26, 0.2)));
      await p.mouse.down();
      await p.mouse.move(...(await at(p, 0.74, 0.85)), { steps: 6 });
      await p.mouse.up();
      await shot(p, `select-${size}-${theme}`);
      await holdTurn(p, "Turn the selection", 20);
      await shot(p, `select-turn-${size}-${theme}`);
      await p.mouse.up();
      await p.keyboard.press("Escape");
      // A picture: placed in the middle (the brush picked, as in the mockup's); then turning it.
      await p.keyboard.press("b");
      const chooser = p.waitForEvent("filechooser");
      await p.getByRole("button", { name: "Add picture" }).click();
      await (
        await chooser
      ).setFiles({
        name: "sky.png",
        mimeType: "image/png",
        buffer: await picturePng(p),
      });
      await expect(p.getByAltText("The picture you're adding")).toBeVisible();
      await p.mouse.move(2, 2);
      await shot(p, `picture-${size}-${theme}`);
      await holdTurn(p, "Turn the picture", 24);
      await shot(p, `picture-turn-${size}-${theme}`);
      await p.mouse.up();
      await p.keyboard.press("Escape");
      // A file dragged over the page.
      await p.evaluate(() => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(8)], "a.png", { type: "image/png" }));
        document
          .querySelector("[data-page-box]")!
          .dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true }));
      });
      await shot(p, `drop-${size}-${theme}`);
      await sam.context.close();
      await alex.context.close();
    });
