import type { Browser, Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * MOCKUP SCREENSHOTS (exp/room-time-warning-mockups, never merged): the room-time warning's options (A notice, B pill,
 * C toast) and the end screen, in the real lobby, mid-game in Stacked, and in Doodle; light and dark; 1280 × 800 and a
 * phone. Two people, the fake camera, silent. Not a test: skipped unless asked. Chrome only.
 *   SCREENSHOTS=<folder> pnpm exec playwright test mockups-room-time --project=chromium
 */
const dir = process.env.SCREENSHOTS;
test.skip(!dir, "Only runs when SCREENSHOTS=<folder> is set");
test.setTimeout(300_000);

const SIZES = {
  laptop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
} as const;
const THEMES = ["light", "dark"] as const;
type Size = keyof typeof SIZES;
type Theme = (typeof THEMES)[number];
const OPTIONS = ["A", "B", "B1"] as const;

async function open(browser: Browser, size: Size, theme: Theme) {
  const context = await browser.newContext({
    viewport: SIZES[size],
    deviceScaleFactor: size === "phone" ? 2 : 1,
    ...(size === "phone" ? { hasTouch: true, isMobile: true } : {}),
    colorScheme: theme,
    permissions: ["camera", "microphone"],
  });
  await silence(context);
  return { context, page: await context.newPage() };
}

async function setMock(p: Page, v: string) {
  await p.evaluate((v) => {
    if (v) localStorage.setItem("magnolia:mock:roomtime", v);
    else localStorage.removeItem("magnolia:mock:roomtime");
    window.dispatchEvent(new StorageEvent("storage"));
  }, v);
  await p.waitForTimeout(500);
}

async function together(browser: Browser, size: Size, theme: Theme) {
  const a = await open(browser, size, theme);
  const s = await open(browser, size, theme);
  const code = await createBooth(a.page, "Alex");
  await joinBooth(s.page, code, "Sam");
  await expect(a.page.getByTestId("room-status")).toHaveText("Sam is here!");
  for (const p of [a.page, s.page]) await p.getByRole("button", { name: "Turn on camera" }).click();
  return { a, s };
}

async function bothPick(pages: Page[], name: RegExp) {
  for (const p of pages) await p.getByRole("radio", { name }).click();
  for (const p of pages) await expect(p.getByRole("radio", { name })).toBeChecked();
  for (const p of pages) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
}

const shot = (p: Page, name: string) => p.screenshot({ path: `${dir}/${name}.png` });

for (const theme of THEMES)
  for (const size of Object.keys(SIZES) as Size[]) {
    test(`lobby ${size} ${theme}`, async ({ browser }) => {
      const { a, s } = await together(browser, size, theme);
      await a.page.waitForTimeout(2500);
      await shot(a.page, `lobby-none-${size}-${theme}`);
      for (const o of OPTIONS) {
        await setMock(a.page, o);
        await shot(a.page, `lobby-${o}-${size}-${theme}`);
      }
      await setMock(a.page, "end");
      await shot(a.page, `end-${size}-${theme}`);
      await a.context.close();
      await s.context.close();
    });

    test(`stacked ${size} ${theme}`, async ({ browser }) => {
      const { a, s } = await together(browser, size, theme);
      const both = [a.page, s.page];
      await bothPick(both, /^Stacked/);
      for (const p of both)
        await expect(p.getByRole("group", { name: "Difficulty" })).toBeVisible({ timeout: 10_000 });
      for (const p of both) {
        const b = p
          .getByRole("group", { name: "Difficulty" })
          .getByRole("button", { name: "Easy", exact: true });
        await b.click();
        await expect(b).toHaveAttribute("aria-pressed", "true");
      }
      for (const p of both) {
        await expect(p.getByText("Pick the same difficulty to start")).toHaveCount(0);
        await p.getByRole("button", { name: "Ready" }).click();
      }
      // Mid-round: counting the pile (it waits for you), after a guess or two.
      await expect(a.page.getByTestId("cc-window").getByText("How many cubes?")).toBeVisible({
        timeout: 20_000,
      });
      for (let k = 0; k < 7; k++) await a.page.keyboard.press("j");
      await a.page.waitForTimeout(600);
      await shot(a.page, `stacked-none-${size}-${theme}`);
      for (const o of OPTIONS) {
        await setMock(a.page, o);
        await shot(a.page, `stacked-${o}-${size}-${theme}`);
      }
      await a.context.close();
      await s.context.close();
    });

    test(`doodle ${size} ${theme}`, async ({ browser }) => {
      const { a, s } = await together(browser, size, theme);
      await bothPick([a.page, s.page], /^Doodle/);
      for (const p of [a.page, s.page])
        await expect(p.getByTestId("doodle")).toHaveAttribute("data-e2e-link", "connected", {
          timeout: 20_000,
        });
      const box = (await a.page.getByLabel("The page you both draw on").boundingBox())!;
      await a.page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.5);
      await a.page.mouse.down();
      for (let i = 1; i <= 14; i++)
        await a.page.mouse.move(
          box.x + box.width * (0.25 + i * 0.035),
          box.y + box.height * (0.5 + Math.sin(i / 2) * 0.15),
          { steps: 3 },
        );
      await a.page.mouse.up();
      await a.page.waitForTimeout(1500);
      await shot(a.page, `doodle-none-${size}-${theme}`);
      for (const o of OPTIONS) {
        await setMock(a.page, o);
        await shot(a.page, `doodle-${o}-${size}-${theme}`);
      }
      await a.context.close();
      await s.context.close();
    });
  }

/** Each transition (a–e), held at its moments: start, mid, splash or land, end. Laptop, light, the lobby. */
const FRAMES: Array<[string, string, number[]]> = [
  ["a", "drip", [120, 420, 850, 1150]],
  ["b", "goo", [200, 480, 760, 1150]],
  ["c", "ripple", [180, 450, 720, 1100]],
  ["d", "slide", [90, 220, 600]],
  ["e", "bubble", [160, 520, 860, 1150]],
];
test("transitions laptop light", async ({ browser }) => {
  const { a, s } = await together(browser, "laptop", "light");
  await a.page.waitForTimeout(1500);
  for (const [letter, id, times] of FRAMES)
    for (const [i, ms] of times.entries()) {
      await setMock(a.page, "");
      await setMock(a.page, `M:${id}:${ms}`);
      await shot(a.page, `anim-${letter}-${i + 1}`);
    }
  await a.context.close();
  await s.context.close();
});

/** The mockup controls (bottom left): the warning (note → timer, live), replay, the last minute (red), the end page. */
for (const [size, theme] of [
  ["laptop", "light"],
  ["phone", "dark"],
] as const)
  test(`panel ${size} ${theme}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { a, s } = await together(browser, size, theme);
    await a.page.waitForTimeout(1500);
    await shot(a.page, `panel-collapsed-${size}-${theme}`);
    await a.page.getByRole("button", { name: "Mockup controls" }).click();
    await a.page.getByRole("button", { name: "5-min warning (note → timer)" }).click();
    await a.page.waitForTimeout(800);
    await shot(a.page, `panel-note-${size}-${theme}`);
    // A live frame, part way through (the default, Drip: 6 s + about 700 ms).
    await a.page.waitForTimeout(5_900);
    await shot(a.page, `panel-live-morph-${size}-${theme}`);
    await expect(a.page.getByTestId("room-time-note")).toHaveCount(0, { timeout: 5_000 });
    await a.page.waitForTimeout(800);
    await shot(a.page, `panel-timer-${size}-${theme}`);
    await a.page.getByRole("radio", { name: "Bubble" }).click();
    await a.page.getByRole("button", { name: "Replay animation" }).click();
    await expect(a.page.getByTestId("room-time-note")).toHaveCount(1);
    await expect(a.page.getByTestId("room-time-note")).toHaveCount(0, { timeout: 5_000 });
    await a.page.getByRole("button", { name: "Jump to last minute (red)" }).click();
    await expect(a.page.getByTestId("room-time").first()).toHaveAttribute("data-last", "", {
      timeout: 10_000,
    });
    await a.page.waitForTimeout(300);
    await shot(a.page, `panel-last-${size}-${theme}`);
    await a.page.getByRole("button", { name: "End screen" }).click();
    await a.page.waitForTimeout(500);
    await shot(a.page, `panel-end-${size}-${theme}`);
    await a.page.getByRole("button", { name: "Hide all" }).click();
    await expect(a.page.getByTestId("room-status")).toBeVisible();
    await a.context.close();
    await s.context.close();
  });
