import type { Browser, Locator, Page } from "@playwright/test";
import {
  createBooth,
  expect,
  joinBooth,
  laptopSize,
  newPerson,
  startPhotobooth,
  still,
  test,
} from "./fixtures";

/** #36 polish round 5 in real browsers (written from docs/specs/36-polish-r5.md before the code). */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

const dark = (page: Page) =>
  page.addInitScript(() => localStorage.setItem("magnolia:theme", "dark"));
async function together(
  page: Page,
  browser: Browser,
  { inDark = false, watchSending = false } = {},
) {
  if (inDark) await dark(page);
  const code = await createBooth(page, "Noah");
  const sienna = await newPerson(browser);
  if (watchSending) await sienna.context.addInitScript(recordSending);
  await joinBooth(sienna.page, code, "Sienna");
  await expect(page.getByTestId("room-status")).toHaveText("Sienna is here!");
  return sienna;
}
/**
 * #84 (the owner, 2026-12-25): what a browser said about the call's video, each time the app reads its call
 * statistics (once a second): what it sends (`why`, Chrome's qualityLimitationReason; its size and frames a second)
 * and what it receives (size, frames a second, frames dropped). Only watched, nothing changed. Firefox doesn't give a
 * reason (always undefined there).
 */
function recordSending() {
  type Row = Record<string, unknown> & { at: number };
  const w = window as unknown as { __why: Row[] };
  w.__why = [];
  const real = RTCPeerConnection.prototype.getStats;
  RTCPeerConnection.prototype.getStats = async function (
    this: RTCPeerConnection,
    ...args: unknown[]
  ) {
    const report = await (real as (...a: unknown[]) => Promise<RTCStatsReport>).apply(this, args);
    const row: Row = { at: Date.now() };
    report.forEach((r: Record<string, unknown>) => {
      if (r.kind !== "video") return;
      if (r.type === "outbound-rtp")
        Object.assign(row, {
          why: r.qualityLimitationReason,
          h: r.frameHeight,
          fps: r.framesPerSecond,
        });
      if (r.type === "inbound-rtp")
        Object.assign(row, {
          inH: r.frameHeight,
          inFps: r.framesPerSecond,
          dropped: r.framesDropped,
        });
    });
    if (Object.keys(row).length > 1 && w.__why.length < 600) w.__why.push(row);
    return report;
  } as typeof real;
}
/** What `recordSending` kept on a page. */
const recorded = (p: Page) =>
  p.evaluate(() => (window as unknown as { __why?: unknown[] }).__why ?? []);
/**
 * Whether Sienna's browser said, in the last `ms`, that it couldn't keep up sending her picture: its own processor
 * held it back ("cpu"), or it sent under 20 frames a second (the bars' "good" needs 20). At full speed, neither.
 */
const senderStruggledWithin = (p: Page, ms: number) =>
  p.evaluate((ms) => {
    const w = window as unknown as { __why?: { at: number; why?: unknown; fps?: unknown }[] };
    const since = Date.now() - ms;
    return (w.__why ?? []).some(
      (r) => r.at >= since && (r.why === "cpu" || (typeof r.fps === "number" && r.fps < 20)),
    );
  }, ms);
const css = (l: Locator, prop: string) =>
  l.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
const mouse = (page: Page) => page.evaluate(() => matchMedia("(hover: hover)").matches);
async function whilePressed(page: Page, l: Locator, check: () => Promise<unknown>) {
  await l.hover();
  await page.mouse.down();
  try {
    await check();
  } finally {
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
}
const settles = <T>(read: () => Promise<T>) => expect.poll(read, { timeout: 2_000 });

test("P1: the resting halo is the same pastel ring in dark mode as in light; P8: Layout's previews stay white in dark mode", async ({
  page,
  browser,
}) => {
  const light = await together(page, browser);
  const lightHalo = await css(page.getByTestId("self-tile"), "box-shadow");
  await light.context.close();
  const other = await browser.newContext();
  const page2 = await other.newPage();
  await page2.setViewportSize({ width: 1280, height: 800 });
  const darkPartner = await together(page2, browser, { inDark: true });
  await expect(page2.locator("html")).toHaveClass(/dark/);
  expect(await css(page2.getByTestId("self-tile"), "box-shadow")).toBe(lightHalo);
  // P8 (#84 step 4: was its own test): Layout's previews stay white in dark mode (changed after trying it).
  for (const p of [page2, darkPartner.page]) await p.getByRole("button", { name: "Ready" }).click();
  await expect(page2.getByRole("heading", { name: "Choose layout" })).toBeVisible();
  const sketch = page2.locator("[data-layout-sketch]").first();
  expect(await css(sketch, "background-color")).toBe("rgb(255, 255, 255)");
  await darkPartner.context.close();
  await other.close();
});

test("P4, P5, P6: the pencil always shows; your tag lifts 2 px; a colour shrinks while pressed and tints on hover", async ({
  page,
  browser,
}) => {
  const sienna = await together(page, browser);
  const tag = page.getByRole("button", { name: /edit your name and colour/ });
  const pencil = tag.locator(".tag-pencil");
  await page.mouse.move(0, 0);
  // Without hovering: the pencil is there.
  await settles(() => css(pencil, "opacity")).toBe("1");
  expect(await css(pencil, "width")).toBe("14px");
  if (await mouse(page)) {
    await tag.hover();
    await settles(() => css(tag, "transform")).toBe("matrix(1, 0, 0, 1, 0, -2)");
  }
  await tag.click();
  const lime = page.getByRole("radio", { name: /Lime/ });
  await expect(lime).toBeVisible();
  await whilePressed(page, lime, () =>
    settles(() => css(lime, "transform")).toMatch(/^matrix\(0\.97, 0, 0, 0\.97/),
  );
  if (await mouse(page)) {
    await lime.hover();
    await settles(() => css(lime, "filter")).toBe("brightness(0.95)");
  }
  // The local time switch: its track shrinks while pressed and tints on hover (added after trying it).
  const track = page
    .getByRole("switch", { name: "Show my local time" })
    .locator("span[aria-hidden]");
  const toggle = page.getByRole("switch", { name: "Show my local time" });
  await whilePressed(page, toggle, () =>
    settles(() => css(track, "transform")).toMatch(/^matrix\(0\.9/),
  );
  if (await mouse(page)) {
    await toggle.hover();
    await settles(() => css(track, "filter")).toMatch(/^brightness\(0\.9/);
  }
  // Sienna's colour (Blue) is greyed and doesn't react.
  const blue = page.getByRole("radio", { name: /^Blue/ });
  await whilePressed(page, blue, () => settles(() => css(blue, "transform")).toBe("none"));
  if (await mouse(page)) {
    // #36 P4: no hover tint on it either (a free one tints: Lime above).
    await blue.hover();
    await still(blue); // (#84: any fade finished; was a fixed 300 ms)
    expect(await css(blue, "filter")).toBe("none");
  }
  await sienna.context.close();
});

test("@media P2, P4, P5, P10: the countdown's clean outline; the camera button; the bars settle", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.context().addInitScript(recordSending); // (Noah's side too, for the record kept below)
  const sienna = await together(page, browser, { watchSending: true });
  for (const p of [page, sienna.page])
    await p.getByRole("button", { name: "Turn on camera" }).click();
  // #36 P10: the signal bars show straight away at the start of the call (on either tile, by whose connection it
  // is), then settle: gone once the picture is good (green for 2 s first). First they must really appear, so the
  // "gone" below can't pass just because they never showed.
  const bars = page
    .locator("[data-testid=self-tile], [data-testid=partner-tile]")
    .getByRole("button", { name: /connection/ });
  await expect(bars.first()).toBeVisible({ timeout: 15_000 });
  // #84 (the owner, 2026-12-25, a known limitation in DESIGN): when Sienna's computer can't keep up, her browser sends
  // fewer frames or a smaller picture ("cpu"), and Noah's bars say "okay" (on his tile: she isn't held back for
  // bandwidth). Accepted, not a failure, but only when her browser said so in the last few seconds (the reason "cpu",
  // or under 20 frames a second); bars that stay while she sends at full speed still fail. (The 20 s is unchanged.)
  try {
    await expect(bars).toHaveCount(0, { timeout: 20_000 });
  } catch (e) {
    // (What both browsers said, kept with the results, so a failure says which picture and why.)
    for (const [who, p] of [
      ["Noah", page],
      ["Sienna", sienna.page],
    ] as const)
      await test.info().attach(`what ${who}'s browser said about the video`, {
        body: JSON.stringify(await recorded(p)),
        contentType: "application/json",
      });
    if (!(await senderStruggledWithin(sienna.page, 5_000))) throw e;
    test.info().annotations.push({
      type: "accepted",
      description:
        "the bars stayed while Sienna's browser couldn't keep up sending (cpu, or under 20 frames a second)",
    });
  }
  // The camera and mic buttons lift 2 px on hover and push back down while pressed.
  const cameraButton = page.getByTestId("tile-buttons").getByRole("button").last();
  const micButton = page.getByTestId("tile-buttons").getByTestId("mic-toggle");
  if (await mouse(page)) {
    await cameraButton.hover();
    await settles(() => css(cameraButton, "transform")).toBe("matrix(1, 0, 0, 1, 0, -2)");
    // (Released off the button: no click, the camera stays on.)
    await whilePressed(page, cameraButton, () =>
      settles(() => css(cameraButton, "transform")).toBe("none"),
    );
    // #36 P5: your mic button lifts the same 2 px as your tag and camera button (released off it: still muted).
    await micButton.hover();
    await settles(() => css(micButton, "transform")).toBe("matrix(1, 0, 0, 1, 0, -2)");
    await whilePressed(page, micButton, () =>
      settles(() => css(micButton, "transform")).toBe("none"),
    );
  }
  // The countdown.
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("radio", { name: /^2 cut/ }).click();
  // #84: on both screens before either Selects (a Select names the layout its screen shows).
  for (const p of [page, sienna.page]) await expect(p.getByText("You both picked")).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("heading", { name: "Get ready" })).toBeVisible();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Snap" }).click();
  const number = page.getByTestId("countdown");
  await expect(number).toBeVisible({ timeout: 5_000 });
  expect(await css(number, "filter")).toContain("url(");
  expect(await css(number, "-webkit-text-stroke-width")).toBe("0px");
  // #36 P2 (DESIGN: "Nunito with an SVG-filter outline, #countdown-outline"): that filter, in Nunito.
  expect(await css(number, "filter")).toContain("#countdown-outline");
  expect(await page.locator("filter#countdown-outline").count()).toBe(1);
  expect(await css(number, "font-family")).toMatch(/Nunito/);
  await sienna.context.close();
});

/** #36 P3: the eight colours, in order, from the spec. */
const COLOURS = [
  ["Blue", "#2f62d6"],
  ["Pink", "#e8579c"],
  ["Red", "#ef4444"],
  ["Green", "#16a34a"],
  ["Violet", "#a78bfa"],
  ["Baby Blue", "#7cc4f5"],
  ["Lime", "#a3e635"],
  ["Orange", "#f97316"],
] as const;
const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
/** A computed value once it has stopped changing (the halo fades over 150 ms). */
async function steady(read: () => Promise<string>) {
  let was = await read();
  for (;;) {
    await new Promise((r) => setTimeout(r, 250));
    const now = await read();
    if (now === was) return now;
    was = now;
  }
}

test("@media #36 P1, P3: every colour's halo (Green and Lime too): the same pastel ring in dark as in light; full colour while you talk", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const halo = (p: Page) => css(p.getByTestId("self-tile"), "box-shadow");
  /** Alone in a booth, camera on (muted): picks each colour and reads its resting halo. */
  async function restingHalos(p: Page) {
    await createBooth(p, "Noah");
    await p.getByRole("button", { name: "Turn on camera" }).click();
    await expect(p.getByTestId("mic-toggle")).toHaveAccessibleName("Unmute");
    await p.getByRole("button", { name: /edit your name and colour/ }).click();
    const out: string[] = [];
    for (const [name] of COLOURS) {
      const swatch = p.getByRole("radio", { name, exact: true });
      await swatch.click();
      await expect(swatch).toHaveAttribute("aria-checked", "true");
      await expect(p.getByTestId("self-tile")).toHaveAttribute("data-speaking", "false");
      out.push(await steady(() => halo(p)));
    }
    await p.keyboard.press("Escape");
    return out;
  }
  const light = await restingHalos(page);
  // Each colour its own ring (none left on the last one), and a pastel: never the full colour while quiet.
  expect(new Set(light).size).toBe(COLOURS.length);
  COLOURS.forEach(([, hex], i) => expect(light[i]).not.toContain(rgb(hex)));

  const other = await browser.newContext();
  await other.addInitScript(() => localStorage.setItem("magnolia:theme", "dark"));
  const darkPage = await other.newPage();
  await darkPage.setViewportSize({ width: 1280, height: 800 });
  const darkHalos = await restingHalos(darkPage);
  await expect(darkPage.locator("html")).toHaveClass(/dark/);
  COLOURS.forEach(([name], i) => expect(darkHalos[i], `${name} in dark mode`).toBe(light[i]));
  await other.close();

  // Talking: the full colour, whichever colour you have.
  await page.getByTestId("mic-toggle").click();
  await page.getByRole("button", { name: /edit your name and colour/ }).click();
  for (const [name, hex] of COLOURS) {
    const swatch = page.getByRole("radio", { name, exact: true });
    await swatch.click();
    await expect(swatch).toHaveAttribute("aria-checked", "true");
    await expect
      .poll(() => halo(page), {
        message: `${name} while talking`,
        timeout: 15_000,
        intervals: [100],
      })
      .toContain(rgb(hex));
  }
});

/** A colour like "rgb(23, 23, 23)" or "oklch(0.205 0 0)": is it dark? */
const isDark = (colour: string) => {
  const ok = /^oklch\(([\d.]+)/.exec(colour);
  if (ok) return Number(ok[1]) < 0.35;
  const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).map(Number);
  return r! < 80 && g! < 80 && b! < 80;
};

test("@media #36 P8: Pick's card preview is dark in dark mode (Layout's stay white)", async ({
  page,
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Needs a fake camera: Chrome (as pick.spec.ts)");
  test.setTimeout(90_000);
  await dark(page);
  const code = await createBooth(page, "Noah");
  await page.getByRole("button", { name: "Turn on camera" }).click();
  const sienna = await newPerson(browser);
  await sienna.context.addInitScript(() => localStorage.setItem("magnolia:theme", "dark"));
  await joinBooth(sienna.page, code, "Sienna");
  await startPhotobooth(page, sienna.page);
  await sienna.page.getByRole("button", { name: "Turn on camera" }).click();
  for (const p of [page, sienna.page]) await p.getByRole("radio", { name: /Polaroid/ }).click();
  for (const p of [page, sienna.page])
    await expect(p.getByRole("radio", { name: /Polaroid/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Select" }).click();
  await page.getByRole("button", { name: "1 by 1" }).click(); // (automatic, 3 s)
  await expect(sienna.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  for (const p of [page, sienna.page]) await p.getByRole("button", { name: "Ready" }).click();
  await expect(page.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator("html")).toHaveClass(/dark/);
  const card = await css(page.getByTestId("pick-card"), "background-color");
  expect(card).not.toBe("rgb(255, 255, 255)");
  expect(isDark(card), `Pick's card is ${card}`).toBe(true);
  await sienna.context.close();
});

test(
  "#84 P10: on a touchscreen a tap leaves no hover lift or tint behind (with a mouse, hovering lifts your tag and tints a colour)",
  // (The iPhone lane no longer runs this file's laptop-size tests, whose hover checks had this touch branch.)
  { tag: "@phone" },
  async ({ page }) => {
    // (#84 step 4: with a mouse this was P4, P5, P6's hover checks again, so it runs on a touchscreen only; it stays
    // listed in every browser, so the lane check still holds. The check below fails if the iPhone ever has a mouse.)
    const hasMouse = await mouse(page);
    expect(hasMouse).toBe(test.info().project.name !== "iphone");
    test.skip(hasMouse, "With a mouse: the hover checks in P4, P5, P6 above");
    await createBooth(page, "Noah");
    const touch = async (l: Locator) => {
      await l.tap();
      await still(l);
    };
    const tag = page.getByRole("button", { name: /edit your name and colour/ });
    await touch(tag);
    expect(await css(tag, "transform")).toBe("none");
    const lime = page.getByRole("radio", { name: /Lime/ });
    await expect(lime).toBeVisible();
    await touch(lime);
    expect(await css(lime, "filter")).toBe("none");
  },
);
