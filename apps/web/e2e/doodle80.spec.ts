import type { Browser, Page } from "@playwright/test";
import { expectAccessible } from "./a11y";
import {
  createBooth,
  expect,
  joinBooth,
  laptopSize,
  partnerContext,
  settled,
  test,
  windowSize,
} from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #80 Doodle part 1 in real browsers (tests written from docs/specs/80-doodle.md before the parts were joined up):
 * two people, real servers, no camera (D2), from the lobby to a shared page. (#83: Doodle is live, so these run on
 * the normal copy of the site; until then, on a preview copy with Doodle switched on.)
 *
 * #75's lanes: the one @smoke test (two people draw) runs in every browser; the rest (@game) in Chrome only.
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));

type Size = { width: number; height: number };
const LAPTOP = { width: 1280, height: 800 };

/** Alex makes a room, Sam joins in their own browser, both pick Doodle and press Ready: the page (P1). */
async function inDoodle(
  page: Page,
  browser: Browser,
  size: Size = LAPTOP,
  samSize: Size = size,
  watch: (p: Page) => void = () => {},
) {
  watch(page);
  await windowSize(page, size);
  const code = await createBooth(page, "Alex");
  // Sam in a browser of their own (its own process, as on another computer): in Safari, a page behind another in the
  // same browser is paused, and Doodle's messages with it.
  const own = await browser.browserType().launch();
  const context = await partnerContext(own, samSize);
  context.on("close", () => void own.close());
  await silence(context);
  const sam = await context.newPage();
  watch(sam);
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
  for (const p of [page, sam]) await expect(sheet(p)).toBeVisible();
  // The drawing connection itself, first (the build's test-only signal, e2e.ts): a failure says so, not "0 inked".
  // Absent (a build without the signal) fails too.
  let links: Record<string, LinkSummary> = {};
  try {
    for (const p of [page, sam])
      await expect(
        p.getByTestId("doodle"),
        "Doodle's drawing connection never connected",
      ).toHaveAttribute("data-e2e-link", "connected", { timeout: 20_000 });
  } finally {
    links = await noteLink({ Alex: page, Sam: sam });
  }
  return { code, sam, links };
}

type LinkSummary = {
  browser: string | undefined;
  local: Record<string, number>;
  remote: Record<string, number>;
  states: string[];
  pair: string[];
};

/**
 * What each browser's connection went through (e2e.ts's log: the candidates' kinds, never their addresses, the
 * states, the pair it used), in the test's report: how a connection that never came up can be told apart.
 */
async function noteLink(pages: Record<string, Page>) {
  const out: Record<string, LinkSummary> = {};
  for (const [who, p] of Object.entries(pages)) {
    const log = await p
      .evaluate(
        () => (window as { __doodleE2E?: Array<Record<string, unknown>> }).__doodleE2E ?? null,
      )
      .catch(() => null);
    const kinds = (side: string) => {
      const n: Record<string, number> = {};
      for (const e of log ?? [])
        if (e.kind === side) {
          const k = `${e.type}/${e.protocol}${e.hidden ? "/hidden" : ""}${e.loopback ? "/loopback" : ""}`;
          n[k] = (n[k] ?? 0) + 1;
        }
      return n;
    };
    const summary: LinkSummary = {
      browser: p.context().browser()?.browserType().name(),
      local: kinds("local"),
      remote: kinds("remote"),
      states: (log ?? []).filter((e) => e.kind === "state").map((e) => `${e.state}/${e.ice}`),
      pair: (log ?? []).filter((e) => e.kind === "pair").map((e) => `${e.local}-${e.remote}`),
    };
    test
      .info()
      .annotations.push({ type: `doodle-link ${who}`, description: JSON.stringify(summary) });
    out[who] = summary;
  }
  return out;
}

/** How many pairs the page's log has (e2e.ts). */
const logged = (p: Page, kind: string) =>
  p.evaluate(
    (kind) =>
      ((window as { __doodleE2E?: Array<Record<string, unknown>> }).__doodleE2E ?? []).filter(
        (e) => e.kind === kind,
      ).length,
    kind,
  );
const pairsLogged = (p: Page) => logged(p, "pair");

const sheet = (p: Page) => p.getByLabel("The page you both draw on");

/** Draws a stroke across the page, from (x0, y0) to (x1, y1) as fractions of it. */
async function stroke(p: Page, x0 = 0.3, y0 = 0.4, x1 = 0.7, y1 = 0.6) {
  // (Safari doesn't draw a page behind another: each screen to the front first, as #75's tests do.)
  await p.bringToFront();
  const box = await sheet(p).boundingBox();
  if (!box) throw new Error("no page");
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  await p.mouse.move(...at(x0, y0));
  await p.mouse.down();
  for (let k = 1; k <= 12; k++)
    await p.mouse.move(...at(x0 + ((x1 - x0) * k) / 12, y0 + ((y1 - y0) * k) / 12));
  await p.mouse.up();
}

/** How many of the page's pixels are drawn on (not the white paper), read off the canvas you see. */
async function inked(p: Page) {
  await p.bringToFront();
  // (A frame for it to draw, now that it's in front.)
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  return p.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("canvas[data-page]");
    const g = c?.getContext("2d");
    if (!c || !g) return -1;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (765 - d[i]! - d[i + 1]! - d[i + 2]! > 60) n++;
    return n;
  });
}

/** Fits without scrolling (P2), once what's coming in has settled (#84: its animations finished, not a fixed 500 ms). */
async function fits(p: Page) {
  await settled(p);
  return p.evaluate(
    () =>
      document.documentElement.scrollHeight <= window.innerHeight + 1 &&
      document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
}

/** The saved picture's bytes (P13). */
async function save(p: Page) {
  const download = p.waitForEvent("download");
  await p.getByRole("button", { name: "Save as picture" }).click();
  const file = await download;
  const path = await file.path();
  const { readFile } = await import("node:fs/promises");
  return { name: file.suggestedFilename(), bytes: await readFile(path) };
}

test.describe("#80 Doodle, drawing together", { tag: "@draw" }, () => {
  test(
    "P1, P11: two people draw together with no camera: a blank page, then each one's stroke on both screens",
    { tag: "@smoke" },
    async ({ page, browser }) => {
      const { sam } = await inDoodle(page, browser);
      // (The pair it used is logged after "connected", once the browser's stats come back: waited for, not read once.)
      const pages = { Alex: page, Sam: sam };
      for (const [who, p] of Object.entries(pages))
        await expect
          .poll(() => pairsLogged(p), { message: `${who}: no pair recorded`, timeout: 10_000 })
          .toBeGreaterThan(0);
      // #84: the candidates are read only once each browser has finished finding them (on loopback WebKit can connect
      // before the stand-in's answer arrives, so a list read at "connected" was sometimes missing it).
      for (const [who, p] of Object.entries(pages))
        await expect
          .poll(() => logged(p, "gathered"), {
            message: `${who}: never finished finding candidates`,
            timeout: 10_000,
          })
          .toBeGreaterThan(0);
      const links = await noteLink(pages);
      // P1: a blank page on both.
      expect(await inked(page)).toBe(0);
      expect(await inked(sam)).toBe(0);
      // Connected without the internet, each browser the way it's meant to (from each page's own log, e2e.ts):
      // no address from an outside STUN server, ever (the test build's is the stand-in on 127.0.0.1, the only one
      // that reports 127.0.0.1); WebKit, which hides its own addresses without a camera, through the stand-in;
      // Chrome and Firefox from their own address (they skip a loopback STUN server, and don't need one).
      for (const [who, l] of Object.entries(links)) {
        const srflx = Object.keys(l.local).filter((k) => k.startsWith("srflx/"));
        expect(
          srflx.filter((k) => !k.endsWith("/loopback")),
          `${who}: an address from outside`,
        ).toEqual([]);
        expect(l.pair.length, `${who}: no pair recorded`).toBeGreaterThan(0);
        if (l.browser === "webkit") {
          // #84: the pair it used has an address from the stand-in at one end (WebKit's own addresses are hidden, so
          // it can't connect without one). Not "each page has its own": WebKit stops looking for addresses once it's
          // connected, and on one machine the first page's stand-in address can connect them both before the second
          // page's answer arrives (CI, 1 in 10: Sam had none, and connected through Alex's).
          for (const pair of l.pair)
            expect(pair, `${who}: WebKit didn't go through the local STUN stand-in`).toMatch(
              /(^|-)srflx(-|$)/,
            );
          expect(
            Object.keys(l.remote).filter((k) => k.startsWith("srflx/") && !k.endsWith("/loopback")),
            `${who}: the other page had an address from outside`,
          ).toEqual([]);
        } else
          for (const pair of l.pair)
            expect(pair, `${who}: not from its own address`).toMatch(/^host-/);
      }
      // ...and at least one WebKit page had the stand-in's address (the one the pair used).
      const webkit = Object.values(links).filter((l) => l.browser === "webkit");
      if (webkit.length)
        expect(
          webkit.some((l) => Object.keys(l.local).includes("srflx/udp/loopback")),
          "no WebKit page had an address from the stand-in",
        ).toBe(true);
      // P11: no camera asked for, and the drawing gets through.
      await stroke(page);
      await expect.poll(() => inked(sam), { timeout: 20_000 }).toBeGreaterThan(100);
      await stroke(sam, 0.3, 0.7, 0.7, 0.8);
      await expect
        .poll(() => inked(page), { timeout: 20_000 })
        .toBeGreaterThan(await inked(sam).then((n) => n / 2));
      await sam.context().close();
    },
  );

  test(
    "P2: Doodle fits without scrolling at 1280 × 800, 1200 × 800 and on a 390 × 844 phone",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inDoodle(page, browser, LAPTOP, { width: 390, height: 844 });
      expect(await fits(page)).toBe(true);
      expect(await fits(sam)).toBe(true);
      // The top bar where the mockup has it, 12 px from the top, on a laptop and a phone (the fidelity review).
      for (const p of [page, sam])
        expect((await p.locator("header").first().boundingBox())!.y).toBeCloseTo(12, 0);
      await page.setViewportSize({ width: 1200, height: 800 });
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await sam.context().close();
    },
  );

  test(
    "P8, P7, P13: an undo shows on both; both saves are the same 1600 × 1200 PNG",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inDoodle(page, browser);
      await stroke(page);
      await stroke(sam, 0.2, 0.2, 0.8, 0.3);
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBeGreaterThan(200);
      await expect.poll(async () => (await inked(sam)) === (await inked(page))).toBe(true);
      const both = await inked(page);
      // P8: Alex's Undo takes Alex's stroke off both screens (Sam's stays).
      await page.getByRole("button", { name: "Undo" }).click();
      await expect.poll(() => inked(page)).toBeLessThan(both);
      await expect.poll(async () => (await inked(sam)) === (await inked(page))).toBe(true);
      expect(await inked(sam)).toBeGreaterThan(0);
      // P7, P13: the same picture on both, 1600 × 1200.
      const a = await save(page);
      // #84: the notice right after Alex's save (it fades; read after Sam's slower save in Firefox, it was gone).
      await expect(page.getByText("Saved as a picture (1600×1200)")).toBeVisible();
      const s = await save(sam);
      expect(a.name).toMatch(/^magnolia-doodle-\d{4}-\d{2}-\d{2}\.png$/);
      expect(a.bytes.subarray(1, 4).toString()).toBe("PNG");
      expect([a.bytes.readUInt32BE(16), a.bytes.readUInt32BE(20)]).toEqual([1600, 1200]);
      expect(Buffer.compare(a.bytes, s.bytes)).toBe(0);
      await sam.context().close();
    },
  );

  test(
    "P10: a reload mid-drawing gets the page back (the host's and the guest's); drawing never talks to the room",
    { tag: "@game" },
    async ({ page, browser }) => {
      // Everything both send to the room, from the start.
      const sent: string[] = [];
      const watch = (p: Page) =>
        p.on("websocket", (ws) => ws.on("framesent", (f) => sent.push(String(f.payload))));
      const { sam } = await inDoodle(page, browser, LAPTOP, LAPTOP, watch);
      await expect.poll(() => sam.getByText(/connecting/i).count()).toBe(0);
      await page.waitForTimeout(1000);
      const before = sent.length;
      await stroke(page);
      await stroke(sam, 0.2, 0.2, 0.8, 0.3);
      await expect
        .poll(async () => (await inked(sam)) === (await inked(page)) && (await inked(page)) > 200, {
          timeout: 20_000,
        })
        .toBe(true);
      // Drawing never touches the room (only its keep-alive pings, if one falls due).
      expect(sent.slice(before).filter((f) => f !== "ping")).toEqual([]);
      const drawn = await inked(page);
      // The guest reloads: the page comes back.
      await sam.reload();
      await expect(sheet(sam)).toBeVisible();
      await expect.poll(() => inked(sam), { timeout: 20_000 }).toBe(drawn);
      // The host reloads: the page comes back too (the host waits for the guest's copy, P10).
      await page.reload();
      await expect(sheet(page)).toBeVisible();
      await expect.poll(() => inked(page), { timeout: 20_000 }).toBe(drawn);
      // Both still draw together after.
      await stroke(page, 0.1, 0.9, 0.9, 0.9);
      await expect.poll(() => inked(sam), { timeout: 20_000 }).toBeGreaterThan(drawn);
      await sam.context().close();
    },
  );

  test(
    "P4, P5: Recent is 9 slots from the start, the presets' size and width; the eraser has its own size and pop-over",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inDoodle(page, browser);
      const brush = page.getByRole("button", { name: /^Brush \(/ });
      const eraser = page.getByRole("button", { name: /^Eraser/ });
      const slots = page.getByRole("group", { name: "Recent colours" }).locator(":scope > *");
      // P4: the brush is picked; a tap opens its pop-over, and Recent shows 9 empty slots before any line.
      await brush.click();
      await expect(slots).toHaveCount(9);
      await expect(page.locator("[data-recent-empty]")).toHaveCount(9);
      // One row as wide as the 9 boxes above, each slot a box's size.
      const row = (await page.getByRole("group", { name: "Recent colours" }).boundingBox())!;
      const boxes = (await page
        .getByRole("group", { name: "Colours", exact: true })
        .boundingBox())!;
      expect(Math.abs(row.width - boxes.width)).toBeLessThanOrEqual(1);
      const ink = (await page.getByRole("button", { name: "Ink", exact: true }).boundingBox())!;
      const tops = new Set<number>();
      for (const slot of await slots.all()) {
        const b = (await slot.boundingBox())!;
        expect(Math.abs(b.width - ink.width)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(b.height - ink.height)).toBeLessThanOrEqual(0.5);
        tops.add(Math.round(b.y));
      }
      expect(tops.size).toBe(1);
      // An empty slot: a faint dashed outline, the text colour at 25 % (light and dark).
      const outline = () =>
        page
          .locator("[data-recent-empty]")
          .first()
          .evaluate((el) => {
            const cs = getComputedStyle(el);
            const fg = getComputedStyle(document.documentElement).getPropertyValue("--foreground");
            // (Each painted over white, whatever notation the browser gives the colour in.)
            const c = document.createElement("canvas").getContext("2d")!;
            const over = (css: string, alpha: number) => {
              c.globalAlpha = 1;
              c.fillStyle = "#fff";
              c.fillRect(0, 0, 1, 1);
              c.globalAlpha = alpha;
              c.fillStyle = css;
              c.fillRect(0, 0, 1, 1);
              return Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3));
            };
            return {
              style: cs.borderTopStyle,
              border: over(cs.borderTopColor, 1),
              quarter: over(fg, 0.25),
            };
          });
      const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) <= 3);
      const light = await outline();
      expect(light.style).toBe("dashed");
      expect(near(light.border, light.quarter), JSON.stringify(light)).toBe(true);
      await page.evaluate(() => document.documentElement.classList.add("dark"));
      const dark = await outline();
      expect(near(dark.border, dark.quarter), JSON.stringify(dark)).toBe(true);
      expect(near(dark.border, light.border)).toBe(false);
      await page.evaluate(() => document.documentElement.classList.remove("dark"));
      // A line in a colour that isn't a preset fills the first slot.
      await page.getByRole("textbox", { name: "Hex code" }).fill("#123456");
      // (On the page's right: the pop-over covers part of its left.)
      await stroke(page, 0.7, 0.2, 0.95, 0.3);
      await expect(slots.first()).toHaveAccessibleName("Recent colour #123456");
      await expect(page.locator("[data-recent-empty]")).toHaveCount(8);

      // P5: the eraser. The first tap picks it (and closes the brush's pop-over); the next opens its sizes.
      await eraser.click();
      await expect(eraser).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("group", { name: "Colours", exact: true })).toHaveCount(0);
      await expect(page.getByRole("group", { name: "Eraser sizes" })).toHaveCount(0);
      await eraser.click();
      const sizes = page.getByRole("group", { name: "Eraser sizes" });
      await expect(sizes).toBeVisible();
      await expect(sizes.getByRole("button", { name: /Medium/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.getByRole("slider", { name: /^Eraser size/ })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Hex code" })).toHaveCount(0);
      await sizes.getByRole("button", { name: /Thick/ }).click();
      await expect(eraser).toHaveAccessibleName("Eraser (size 48)");
      await expect(brush).toHaveAccessibleName("Brush (#123456, size 18)");
      await expect(eraser.locator("[data-eraser-badge]")).toBeVisible();
      // A click outside closes it; [ with the eraser picked changes only its size; the brush keeps its own.
      await page.mouse.click(5, 790);
      await expect(sizes).toHaveCount(0);
      await page.keyboard.press("[");
      await expect(eraser).toHaveAccessibleName("Eraser (size 18)");
      await page.keyboard.press("b");
      await expect(brush).toHaveAccessibleName("Brush (#123456, size 18)");
      await page.keyboard.press("]");
      await expect(brush).toHaveAccessibleName("Brush (#123456, size 48)");
      await page.keyboard.press("e");
      await expect(eraser).toHaveAccessibleName("Eraser (size 18)");
      await sam.context().close();
    },
  );
});
