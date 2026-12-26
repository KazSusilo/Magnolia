import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, test } from "./fixtures";

/**
 * #38 P2, P6 in real browsers (written from docs/specs/38-call-quality.md before the code): a call on a fast
 * connection (this machine) steps up to 1080p by itself after ~6 s, and your partner's screen says so for 3 s.
 * Chrome only: it's the browser that reports how fast it can send (Firefox doesn't, so it stays at 720p).
 * Stepping down needs a slow network, which can't be made here: covered by the unit tests and by hand.
 * Sam runs in a second, separate browser: two people in ONE browser share one test camera, and Chrome keeps a
 * shared camera at one size (it never switches to 1080p), which real couples, each with their own camera, don't.
 */
async function expectPlaying(page: Page, testId: string) {
  await page.waitForFunction(
    (id) => {
      const v = document.querySelector<HTMLVideoElement>(`[data-testid="${id}"]`);
      return !!v && v.readyState >= 2 && v.videoWidth > 0 && !v.paused;
    },
    testId,
    { timeout: 20_000 },
  );
}

/** The short side of the partner's picture as it arrives. */
const partnerShort = (page: Page) =>
  page.evaluate(() => {
    const v = document.querySelector<HTMLVideoElement>('[data-testid="partner-video"]');
    return v ? Math.min(v.videoWidth, v.videoHeight) : 0;
  });

test.describe("#38 call quality", { tag: "@media" }, () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "Only Chrome says how fast it can send");
    test.setTimeout(90_000);
  });

  test("P2, P6: a fast call steps up to 1080p; the other screen shows '1080p' for about 3 s", async ({
    page,
    playwright,
  }) => {
    const use = test.info().project.use;
    const other = await playwright.chromium.launch(use.launchOptions);
    const context = await other.newContext({
      baseURL: use.baseURL,
      permissions: ["camera", "microphone"],
    });
    // #84 (it missed 1080p once on CI, a busy machine): what Sam's browser said while sending, read where the app
    // reads it, kept with the test's results; only watched, nothing changed.
    await context.addInitScript(() => {
      const w = window as unknown as { __sent: unknown[] };
      w.__sent = [];
      const real = RTCPeerConnection.prototype.getStats;
      RTCPeerConnection.prototype.getStats = async function (
        this: RTCPeerConnection,
        ...args: unknown[]
      ) {
        const report = await (real as (...a: unknown[]) => Promise<RTCStatsReport>).apply(
          this,
          args,
        );
        const row: Record<string, unknown> = { at: Math.round(performance.now()) };
        report.forEach((r: Record<string, unknown>) => {
          if (r.type === "candidate-pair" && r.availableOutgoingBitrate)
            row.bps = r.availableOutgoingBitrate;
          if (r.type === "outbound-rtp" && r.kind === "video")
            Object.assign(row, {
              h: r.frameHeight,
              fps: r.framesPerSecond,
              why: r.qualityLimitationReason,
            });
        });
        if ("bps" in row && w.__sent.length < 400) w.__sent.push(row);
        return report;
      } as typeof real;
    });
    const sam = { context, page: await context.newPage() };
    const sent = async () =>
      test.info().attach("what Sam's browser said it could send", {
        body: JSON.stringify(
          await sam.page.evaluate(() => (window as unknown as { __sent: unknown[] }).__sent),
        ),
        contentType: "application/json",
      });
    const code = await createBooth(page, "Alex");
    await joinBooth(sam.page, code, "Sam");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");

    // The first picture: 720p, and no label for it.
    expect(await partnerShort(page)).toBeLessThanOrEqual(720);
    await expect(page.getByTestId("size-label")).toHaveCount(0);

    // Within ~20 s (6 s settle + Chrome's estimate climbing): Sam's picture arrives at 1080p, labelled.
    const label = page.getByTestId("size-label");
    try {
      await expect(label).toHaveText("1080p", { timeout: 45_000 });
    } finally {
      await sent();
    }
    expect(await partnerShort(page)).toBe(1080);
    // Looks like the local time pill: dark glass, white text, top left of Sam's video.
    const look = await label.evaluate((el) => {
      const s = getComputedStyle(el);
      const tile = el.closest('[data-testid="partner-tile"]')!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return {
        color: s.color,
        bg: s.backgroundColor,
        left: box.left - tile.left,
        top: box.top - tile.top,
      };
    });
    expect(look.color).toBe("rgb(255, 255, 255)");
    expect(look.bg).toMatch(/rgba\(0, 0, 0, 0\.6\)|oklab\(0 0 0 \/ 0\.6\)/);
    expect(look.left).toBeLessThan(20);
    expect(look.top).toBeLessThan(20);
    // Then gone (3 s, read once a second).
    await expect(label).toHaveCount(0, { timeout: 6_000 });
    await other.close();
  });
});

test.describe("#38 P12: sharp from the start", { tag: "@media" }, () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium" && browserName !== "firefox", "Needs a test camera");
    test.setTimeout(60_000);
  });

  test("a new call's picture arrives at full size (720p) within 3 s, not tiny first", async ({
    page,
    browser,
    browserName,
  }) => {
    const code = await createBooth(page, "Alex");
    const context = await browser.newContext();
    const samPage = await context.newPage();
    await joinBooth(samPage, code, "Sam");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    await samPage.getByRole("button", { name: "Turn on camera" }).click();
    await expectPlaying(page, "partner-video");
    console.log(`${browserName}: first picture ${await partnerShort(page)}p`);
    await expect.poll(() => partnerShort(page), { timeout: 3_000 }).toBeGreaterThanOrEqual(720);
    await context.close();
  });
});
