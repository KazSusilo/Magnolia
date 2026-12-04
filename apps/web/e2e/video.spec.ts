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

async function joinCall(page: Page) {
  await page.getByRole("button", { name: "Join call" }).click();
  await expectPlaying(page, "self-video");
}

async function joinWithSoundOnly(page: Page) {
  await page.getByRole("button", { name: "Join with sound only" }).click();
  await expect(page.getByTestId("mic-toggle")).toBeVisible();
}

async function unmute(page: Page) {
  await page.getByRole("button", { name: "Unmute" }).click();
}

/**
 * Waits until real sound from the partner is arriving: their tile glows while sound comes through (measured from
 * the audio itself, like Discord's speaking ring). The "stops when they mute" test keeps this honest.
 */
async function expectHearing(page: Page) {
  await expect(page.getByTestId("partner-tile")).toHaveAttribute("data-speaking", "true", {
    timeout: 20_000,
  });
}

/** Checks `testId`'s tile never glows during `ms` (sampled every 100 ms). */
async function staysQuiet(page: Page, testId: string, ms = 2000) {
  for (let t = 0; t < ms; t += 100) {
    expect(await page.getByTestId(testId).getAttribute("data-speaking")).toBe("false");
    await page.waitForTimeout(100);
  }
}

/** Records what the page asks the browser for (camera, mic), without changing anything. */
async function recordMediaRequests(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __asked: MediaStreamConstraints[] };
    w.__asked = [];
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => {
      w.__asked.push(c ?? {});
      return original(c);
    };
  });
}

async function twoPeopleInABooth(page: Page, browser: import("@playwright/test").Browser) {
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}

test.describe("video call", { tag: "@media" }, () => {
  test.beforeEach(({ browserName }) => {
    test.skip(!realCamera(browserName), "Needs a fake camera (Chrome/Firefox only in Playwright)");
    test.setTimeout(60_000);
  });

  test("both turn their cameras on: each sees the other", async ({ page, browser }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinCall(page);
    await joinCall(sam.page);
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");
    await sam.context.close();
  });

  test("both cameras on: each gets the other's sound as well as video", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinCall(page);
    await joinCall(sam.page);
    await unmute(page);
    await unmute(sam.page);
    for (const p of [page, sam.page]) {
      await expectPlaying(p, "partner-video");
      await expectHearing(p);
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

  test("sound only: join with just your mic (no camera asked for); your partner hears you, and you still see them", async ({
    page,
    browser,
  }) => {
    await recordMediaRequests(page);
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinWithSoundOnly(page);
    await unmute(page);
    await joinCall(sam.page);
    await expect(sam.page.getByTestId("partner-tile")).toContainText("Alex's camera is off");
    await expectHearing(sam.page);
    await expectPlaying(page, "partner-video");
    const asked = await page.evaluate(
      () => (window as unknown as { __asked: MediaStreamConstraints[] }).__asked,
    );
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((c) => !c.video)).toBe(true);
    await sam.context.close();
  });

  test("both with sound only: you hear each other", async ({ page, browser }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinWithSoundOnly(page);
    await joinWithSoundOnly(sam.page);
    await unmute(page);
    await unmute(sam.page);
    await expectHearing(page);
    await expectHearing(sam.page);
    await sam.context.close();
  });

  for (const who of ["host", "guest"] as const) {
    test(`joined with sound only, then turned the camera on (${who}): the partner starts seeing you`, async ({
      page,
      browser,
    }) => {
      const { sam } = await twoPeopleInABooth(page, browser);
      const [late, other] = who === "host" ? [page, sam.page] : [sam.page, page];
      await joinWithSoundOnly(late);
      await joinCall(other);
      await expect(other.getByTestId("partner-tile")).toContainText("camera is off");
      await late.getByRole("button", { name: "Turn camera on" }).click();
      await expectPlaying(late, "self-video");
      await expectPlaying(other, "partner-video");
      await expect(other.getByTestId("partner-tile")).not.toContainText("camera is off");
      await sam.context.close();
    });
  }

  /** A browser whose camera fails with `errorName` while the mic works normally. */
  async function cameraFails(page: Page, errorName: string) {
    await page.addInitScript((name) => {
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => {
        if (c?.video) throw new DOMException("pretend", name);
        return original(c);
      };
    }, errorName);
  }

  test("no camera found, but the mic works: you join with sound only automatically, and are told why", async ({
    page,
    browser,
  }) => {
    await cameraFails(page, "NotFoundError");
    const { sam } = await twoPeopleInABooth(page, browser);
    await page.getByRole("button", { name: "Join call" }).click();
    await expect(page.getByTestId("self-tile").getByRole("alert")).toContainText(
      "couldn't find a camera",
    );
    await expect(page.getByTestId("self-tile")).toContainText("sound only");
    await unmute(page);
    await joinCall(sam.page);
    await expectHearing(sam.page);
    await sam.context.close();
  });

  test("camera blocked: you're told, and can choose Join with sound only (no surprise second prompt)", async ({
    page,
    browser,
  }) => {
    await cameraFails(page, "NotAllowedError");
    const { sam } = await twoPeopleInABooth(page, browser);
    await page.getByRole("button", { name: "Join call" }).click();
    await expect(page.getByTestId("self-tile").getByRole("alert")).toContainText(
      "Camera access is blocked",
    );
    await joinWithSoundOnly(page);
    await unmute(page);
    await joinCall(sam.page);
    await expectHearing(sam.page);
    await sam.context.close();
  });

  test("your own tile glows when your mic picks you up, only when unmuted (so you know your mic works)", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinCall(page);
    await page.waitForTimeout(500);
    await staysQuiet(page, "self-tile"); // muted to start
    await unmute(page);
    await expect(page.getByTestId("self-tile")).toHaveAttribute("data-speaking", "true", {
      timeout: 10_000,
    });
    await sam.context.close();
  });

  test("each person glows in their own colour: the host's pink, the guest's blue, on both screens", async ({
    page,
    browser,
  }) => {
    const pink = "rgb(232, 87, 156)";
    const blue = "rgb(74, 134, 232)";
    const shadow = (p: Page, id: string) =>
      p.getByTestId(id).evaluate((el) => getComputedStyle(el).boxShadow);
    /** Waits until the tile is glowing, in exactly this colour. */
    const glowsIn = (p: Page, id: string, color: string) =>
      expect.poll(() => shadow(p, id), { timeout: 15_000, intervals: [100] }).toContain(color);
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinCall(page);
    await joinCall(sam.page);
    await unmute(page);
    await unmute(sam.page);
    await glowsIn(page, "self-tile", pink); // Alex (host) sees their own glow in pink...
    await glowsIn(sam.page, "partner-tile", pink); // ...and so does Sam
    await glowsIn(sam.page, "self-tile", blue);
    await glowsIn(page, "partner-tile", blue);
    // Never the other person's colour.
    expect(await shadow(page, "self-tile")).not.toContain(blue);
    expect(await shadow(sam.page, "self-tile")).not.toContain(pink);
    await sam.context.close();
  });

  test("your partner's tile glows while sound from them arrives, and stops when they mute", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinCall(page);
    await joinCall(sam.page);
    await expectPlaying(sam.page, "partner-video");
    await staysQuiet(sam.page, "partner-tile"); // Alex is muted: nothing to hear
    await unmute(page);
    await expectHearing(sam.page);
    await page.getByRole("button", { name: "Mute" }).click();
    await expect(sam.page.getByTestId("partner-tile")).toHaveAttribute("data-speaking", "false", {
      timeout: 5_000,
    });
    await staysQuiet(sam.page, "partner-tile");
    await sam.context.close();
  });

  test("you see yourself exactly as your partner sees you: no flipping on either screen", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinCall(page);
    await joinCall(sam.page);
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");
    const flips = (p: Page) =>
      p.evaluate(() =>
        ["self-video", "partner-video"].map((id) => {
          const el = document.querySelector(`[data-testid="${id}"]`)!;
          // Any flip shows up as a transform, a scale or a rotation on the video or a parent.
          const styles: string[] = [];
          for (let n: Element | null = el; n; n = n.parentElement) {
            const s = getComputedStyle(n);
            styles.push(`${s.transform}|${s.scale}|${s.rotate}`);
          }
          return styles.every((s) => s === "none|none|none");
        }),
      );
    expect(await flips(page)).toEqual([true, true]);
    expect(await flips(sam.page)).toEqual([true, true]);
    await sam.context.close();
  });

  test("only one camera on: nobody connects; each is told what to do", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinCall(page);
    await expect(sam.page.getByTestId("partner-tile")).toContainText(
      "Join the call to see and hear Alex",
    );
    await expect(page.getByTestId("partner-tile")).toContainText("Sam's camera is off");
    await joinCall(sam.page);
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
    await joinCall(page); // Alex (or a stranger with a leaked code) joins the call…
    await expect(sam.page.getByTestId("partner-tile")).toContainText(
      "Join the call to see and hear",
    );
    await sam.page.waitForTimeout(2000);
    // …and Sam's browser has sent no video messages at all: no addresses, no "I'm here".
    expect(samSent.filter((m) => m.includes('"signal"'))).toEqual([]);
    expect(
      await sam.page.evaluate(
        () => (window as unknown as { __peerConnections: number }).__peerConnections,
      ),
    ).toBe(0);
    // Once Sam does join, a connection is made (so the counter really works).
    await joinCall(sam.page);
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
    await joinCall(page);
    await joinCall(sam.page);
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
    await joinCall(page);
    await joinCall(sam.page);
    await expectPlaying(page, "partner-video");

    await sam.page.getByRole("button", { name: "Leave booth" }).click();
    await expect(sam.page).toHaveURL(/\/photobooth$/);
    await expect(page.getByTestId("partner-tile")).toContainText("waiting…");

    await joinBooth(sam.page, code, "Sam");
    await joinCall(sam.page);
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");
    await sam.context.close();
  });

  test("reloading the page: the call starts again", async ({ page, browser }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await joinCall(page);
    await joinCall(sam.page);
    await expectPlaying(sam.page, "partner-video");

    await page.reload();
    await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
    await joinCall(page);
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
    await joinCall(page);
    await joinCall(sam.page);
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
    await joinCall(page);
    await joinCall(sam.page);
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
      const w = window as unknown as { __streams: MediaStream[]; __cameraError: string | null };
      w.__streams = [];
      w.__cameraError = name;
      const md = navigator.mediaDevices ?? ({} as MediaDevices);
      Object.defineProperty(navigator, "mediaDevices", { value: md, configurable: true });
      md.getUserMedia = async () => {
        if (w.__cameraError) throw new DOMException("pretend", w.__cameraError);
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
      await page.getByRole("button", { name: "Join call" }).click();
      await expect(page.getByTestId("self-tile").getByRole("alert")).toHaveText(message);
      // Fix the camera, press Try again: it starts.
      await page.evaluate(() => {
        (window as unknown as { __cameraError: string | null }).__cameraError = null;
      });
      await page.getByRole("button", { name: "Try again" }).click();
      await expectPlaying(page, "self-video");
    });
  }

  test("leaving the booth turns the camera off (the camera light goes out)", async ({ page }) => {
    await pretendCamera(page, null);
    await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Join call" }).click();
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
