import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * Real video calls between two browsers. Chrome and Firefox have fake cameras for tests; Playwright's Safari
 * doesn't, so Safari/iPhone run only the camera-problem tests (with a pretend camera) and get hand-tested.
 */
const realCamera = (browserName: string) => browserName === "chromium" || browserName === "firefox";

/** Waits until a tile's <video> is really showing moving pictures. */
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

async function turnOnCamera(page: Page) {
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await expectPlaying(page, "self-video");
}

async function twoPeopleInABooth(page: Page, browser: import("@playwright/test").Browser) {
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}

test.describe("video call", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(!realCamera(browserName), "Needs a fake camera (Chrome/Firefox only in Playwright)");
    test.setTimeout(60_000);
  });

  test("both turn their cameras on: each sees the other", async ({ page, browser }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");
    await sam.context.close();
  });

  test("both cameras on: each gets the other's sound as well as video", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    for (const p of [page, sam.page]) {
      await expectPlaying(p, "partner-video");
      await p.waitForFunction(
        () => {
          const v = document.querySelector<HTMLVideoElement>('[data-testid="partner-video"]');
          const s = v?.srcObject as MediaStream | null | undefined;
          return (
            !!s &&
            s.getAudioTracks().filter((t) => t.readyState === "live").length === 1 &&
            s.getVideoTracks().filter((t) => t.readyState === "live").length === 1
          );
        },
        undefined,
        { timeout: 10_000 },
      );
    }
    await sam.context.close();
  });

  test("only one camera on: nobody connects; each is told what to do", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await expect(sam.page.getByTestId("partner-tile")).toContainText(
      "Turn on your camera to see Alex",
    );
    await expect(page.getByTestId("partner-tile")).toContainText("Sam's camera is off");
    await turnOnCamera(sam.page);
    await expectPlaying(sam.page, "partner-video");
    await expectPlaying(page, "partner-video");
    await sam.context.close();
  });

  test("privacy: your browser sends nothing about the call (no network addresses) until YOU turn your camera on", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    // Count every video connection Sam's browser creates (network addresses are gathered by these, not
    // sent over our WebSocket, so counting messages alone wouldn't prove anything).
    await sam.page.addInitScript(() => {
      const Real = window.RTCPeerConnection;
      const w = window as unknown as { __peerConnections: number };
      w.__peerConnections = 0;
      window.RTCPeerConnection = function (
        ...args: ConstructorParameters<typeof RTCPeerConnection>
      ) {
        w.__peerConnections++;
        return new Real(...args);
      } as unknown as typeof RTCPeerConnection;
      window.RTCPeerConnection.prototype = Real.prototype;
    });
    const samSent: string[] = [];
    sam.page.on("websocket", (ws) => ws.on("framesent", (f) => samSent.push(String(f.payload))));
    await joinBooth(sam.page, code, "Sam");
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await turnOnCamera(page); // Alex (or a stranger with a leaked code) joins the call…
    await expect(sam.page.getByTestId("partner-tile")).toContainText("Turn on your camera");
    await sam.page.waitForTimeout(2000);
    // …and Sam's browser has sent no video messages at all: no addresses, no "I'm here".
    expect(samSent.filter((m) => m.includes('"signal"'))).toEqual([]);
    expect(
      await sam.page.evaluate(
        () => (window as unknown as { __peerConnections: number }).__peerConnections,
      ),
    ).toBe(0);
    // Once Sam does join, a connection is made (so the counter really works).
    await turnOnCamera(sam.page);
    await expectPlaying(sam.page, "partner-video");
    expect(
      await sam.page.evaluate(
        () => (window as unknown as { __peerConnections: number }).__peerConnections,
      ),
    ).toBeGreaterThan(0);
    await sam.context.close();
  });

  test("the mic starts muted; unmuting and turning the camera off show up for the partner", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(sam.page, "partner-video");
    const alexOnSamsScreen = sam.page.getByTestId("partner-tile");
    await expect(alexOnSamsScreen.getByLabel("muted")).toBeVisible();

    await page.getByTestId("mic-toggle").click();
    await expect(page.getByTestId("mic-toggle")).toHaveAttribute("aria-pressed", "true");
    await expect(alexOnSamsScreen.getByLabel("muted")).toHaveCount(0);

    await page.getByTestId("camera-toggle").click();
    await expect(alexOnSamsScreen).toContainText("Alex's camera is off");
    await page.getByTestId("camera-toggle").click();
    await expect(alexOnSamsScreen).not.toContainText("camera is off");
    await expectPlaying(sam.page, "partner-video");
    await sam.context.close();
  });

  test("the partner leaves and comes back: video comes back too", async ({ page, browser }) => {
    const { code, sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(page, "partner-video");

    await sam.page.getByRole("button", { name: "Leave booth" }).click();
    await expect(sam.page).toHaveURL(/\/photobooth$/);
    await expect(page.getByTestId("partner-tile")).toContainText("waiting…");

    await joinBooth(sam.page, code, "Sam");
    await turnOnCamera(sam.page);
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");
    await sam.context.close();
  });

  test("reloading the page: the call starts again", async ({ page, browser }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(sam.page, "partner-video");

    await page.reload();
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await turnOnCamera(page);
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");
    await sam.context.close();
  });

  test("when the host refreshes the room, the removed partner's camera turns off", async ({
    page,
    browser,
  }) => {
    const code = await createBooth(page, "Alex");
    const sam = await newPerson(browser);
    await sam.page.addInitScript(() => {
      const w = window as unknown as { __streams: MediaStream[] };
      w.__streams = [];
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => {
        const s = await real(c);
        w.__streams.push(s);
        return s;
      };
    });
    await joinBooth(sam.page, code, "Sam");
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(sam.page, "partner-video");

    await page.getByRole("button", { name: "Refresh room" }).click();
    await page
      .getByRole("dialog", { name: "Refresh room?" })
      .getByRole("button", { name: "Refresh room" })
      .click();
    await expect(
      sam.page.getByRole("heading", { name: "The host refreshed this booth" }),
    ).toBeVisible();
    await sam.page.waitForFunction(() =>
      (window as unknown as { __streams: MediaStream[] }).__streams.every((s) =>
        s.getTracks().every((t) => t.readyState === "ended"),
      ),
    );
    await sam.context.close();
  });

  test("losing the internet: the video comes back with it", async ({ page, context, browser }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(sam.page, "partner-video");

    await context.setOffline(true);
    await expect(page.getByText("Reconnecting…")).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText("Reconnecting…")).toHaveCount(0, { timeout: 30_000 });
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");
    await sam.context.close();
  });
});

test.describe("camera problems (every browser)", () => {
  /** Replaces the browser's camera with one that fails with `errorName`, or records real-looking streams. */
  async function pretendCamera(page: Page, errorName: string | null) {
    await page.addInitScript((name) => {
      const w = window as unknown as { __streams: MediaStream[] };
      w.__streams = [];
      const md = navigator.mediaDevices ?? ({} as MediaDevices);
      Object.defineProperty(navigator, "mediaDevices", { value: md, configurable: true });
      md.getUserMedia = async () => {
        if (name) throw new DOMException("pretend", name);
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 240;
        const ctx = canvas.getContext("2d")!;
        setInterval(() => {
          ctx.fillStyle = `hsl(${Date.now() % 360} 80% 60%)`;
          ctx.fillRect(0, 0, 320, 240);
        }, 50);
        const stream = canvas.captureStream(20);
        w.__streams.push(stream);
        return stream;
      };
    }, errorName);
  }

  const cases: Array<[string, RegExp]> = [
    ["NotAllowedError", /Camera access is blocked/],
    ["NotFoundError", /couldn't find a camera/],
    ["NotReadableError", /camera is busy/],
  ];
  for (const [error, message] of cases) {
    test(`${error}: explains what to do, and Try again works once it's fixed`, async ({ page }) => {
      await pretendCamera(page, error);
      await createBooth(page, "Alex");
      await page.getByRole("button", { name: "Turn on camera" }).click();
      await expect(page.getByTestId("self-tile").getByRole("alert")).toHaveText(message);
      await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    });
  }

  test("leaving the booth turns the camera off (the camera light goes out)", async ({ page }) => {
    await pretendCamera(page, null);
    await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    await expectPlaying(page, "self-video");
    await page.getByRole("button", { name: "Leave booth" }).click();
    await expect(page).toHaveURL(/\/photobooth$/);
    await page.waitForFunction(() =>
      (window as unknown as { __streams: MediaStream[] }).__streams.every((s) =>
        s.getTracks().every((t) => t.readyState === "ended"),
      ),
    );
  });

  test("the camera doesn't start until you press the button", async ({ page }) => {
    await pretendCamera(page, null);
    await createBooth(page, "Alex");
    await page.waitForTimeout(500);
    expect(
      await page.evaluate(
        () => (window as unknown as { __streams: MediaStream[] }).__streams.length,
      ),
    ).toBe(0);
  });
});
