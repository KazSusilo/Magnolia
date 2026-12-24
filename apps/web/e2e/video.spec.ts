import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, newPerson, test, leaveBooth } from "./fixtures";

/**
 * Real video calls between two browsers. Chrome and Firefox have fake cameras for tests; Playwright's Safari
 * doesn't, so Safari/iPhone run only the camera-problem tests (with a pretend camera) and get hand-tested.
 */
const realCamera = (browserName: string) => browserName === "chromium" || browserName === "firefox";

/** Waits until a tile's <video> is really showing moving pictures. */
async function expectPlaying(page: Page, testId: string) {
  try {
    await page.waitForFunction(
      (id) => {
        const v = document.querySelector<HTMLVideoElement>(`[data-testid="${id}"]`);
        return !!v && v.readyState >= 2 && v.videoWidth > 0 && !v.paused;
      },
      testId,
      { timeout: 20_000 },
    );
  } catch (e) {
    // #84: say which part never came (video.spec:462 on Safari timed out with nothing to go on).
    const seen = await page
      .evaluate((id) => {
        const v = document.querySelector<HTMLVideoElement>(`[data-testid="${id}"]`);
        const track = (v?.srcObject as MediaStream | null)?.getVideoTracks()[0];
        return v
          ? `readyState ${v.readyState}, videoWidth ${v.videoWidth}, paused ${v.paused}, track ${track?.readyState ?? "none"}${track?.muted ? " (muted)" : ""}`
          : "no video element";
      }, testId)
      .catch(() => "the page is gone");
    throw new Error(`${testId} never played: ${seen}`, { cause: e });
  }
}

async function turnOnCamera(page: Page) {
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await expectPlaying(page, "self-video");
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

  test("no camera (or it's busy) but a working mic: you're told why and stay out until it works (the booth is about video)", async ({
    page,
    browser,
  }) => {
    await cameraFails(page, "NotFoundError");
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(sam.page);
    await page.getByRole("button", { name: "Turn on camera" }).click();
    await expect(page.getByTestId("self-tile").getByRole("alert")).toContainText(
      "couldn't find a camera",
    );
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.getByTestId("mic-toggle")).toHaveCount(0); // not in the call
    await expect(sam.page.getByTestId("partner-tile")).not.toHaveAttribute("data-speaking", "true");
    await sam.context.close();
  });

  test("Turn on camera asks for the camera only, never the mic (unless the mic is already allowed for the site)", async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Chrome lets a test allow the camera alone");
    const context = await browser.newContext({ permissions: ["camera"] }); // the mic not allowed
    const page = await context.newPage();
    await page.addInitScript(() => {
      const w = window as unknown as { __asked: MediaStreamConstraints[] };
      w.__asked = [];
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (c) => {
        w.__asked.push(c ?? {});
        return original(c);
      };
    });
    await createBooth(page, "Alex");
    await turnOnCamera(page);
    const asked = await page.evaluate(
      () => (window as unknown as { __asked: MediaStreamConstraints[] }).__asked,
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]!.audio).toBe(false);
    await expect(page.getByTestId("mic-toggle")).toHaveCount(0);
    await context.close();
  });

  test("camera allowed but mic blocked: you're in with video, no mic controls; your partner sees you, with no mic icon (changed by #30 P9: your tag's name also says muted, so the icon is matched exactly)", async ({
    page,
    browser,
  }) => {
    await page.addInitScript(() => {
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => {
        if (c?.audio) throw new DOMException("pretend: mic blocked", "NotAllowedError");
        return original(c);
      };
    });
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await expect(page.getByTestId("self-tile").getByRole("alert")).toHaveCount(0);
    await expect(page.getByTestId("mic-toggle")).toHaveCount(0);
    await expect(page.getByTestId("self-tile").getByLabel("muted", { exact: true })).toHaveCount(0);
    await turnOnCamera(sam.page);
    await expectPlaying(sam.page, "partner-video");
    await expect(
      sam.page.getByTestId("partner-tile").getByLabel("muted", { exact: true }),
    ).toHaveCount(0);
    // Sam has a mic, muted: Alex sees it on Sam's tile (changed by #36 P7: Sam's own tile no longer shows it).
    await expect(
      sam.page.getByTestId("self-tile").getByLabel("muted", { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByTestId("partner-tile").getByLabel("muted", { exact: true })).toHaveCount(
      1,
    );
    await sam.context.close();
  });

  test("your own tile glows when your mic picks you up, only when unmuted (so you know your mic works)", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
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
    const blue = "rgb(47, 98, 214)"; // (changed by #36 P3: a deeper blue, #2f62d6)
    const shadow = (p: Page, id: string) =>
      p.getByTestId(id).evaluate((el) => getComputedStyle(el).boxShadow);
    /** Waits until the tile is glowing, in exactly this colour. */
    const glowsIn = (p: Page, id: string, color: string) =>
      expect.poll(() => shadow(p, id), { timeout: 15_000, intervals: [100] }).toContain(color);
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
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
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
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

  test("like a real photobooth: host on the left, guest on the right, everyone mirrored, on BOTH screens (so the photo strip is exactly what each of you saw)", async ({
    page,
    browser,
  }) => {
    // Both screens show the same picture: the same person on each side, every video mirrored like a mirror.
    // A heart works the way it does in a real booth: the host holds their half on their right, the guest on
    // their left, and it meets in the middle on both screens.
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(page, "partner-video");
    await expectPlaying(sam.page, "partner-video");
    const screenOf = (p: Page) =>
      p.evaluate(() => {
        const mirrored = (video: Element) => {
          let sign = 1;
          for (let n: Element | null = video; n; n = n.parentElement) {
            const s = getComputedStyle(n);
            if (s.transform !== "none") sign *= Math.sign(new DOMMatrix(s.transform).a);
            if (s.scale !== "none") sign *= Math.sign(parseFloat(s.scale.split(" ")[0]!));
          }
          return sign < 0;
        };
        const tiles = [...document.querySelectorAll<HTMLElement>("[data-role]")].sort(
          (x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left,
        );
        return tiles.map((t) => ({
          who: t.dataset.role,
          mirrored: mirrored(t.querySelector("video")!),
        }));
      });
    const expected = [
      { who: "host", mirrored: true },
      { who: "guest", mirrored: true },
    ];
    expect(await screenOf(page)).toEqual(expected); // Alex (the host)
    expect(await screenOf(sam.page)).toEqual(expected); // Sam (the guest): the very same picture
    await sam.context.close();
  });

  test("only one camera on: nobody connects; each is told what to do (changed by #30 P8b: camera off is a named picture with a Camera off badge)", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await expect(sam.page.getByTestId("partner-tile")).toContainText(
      "Turn on your camera to see Alex",
    );
    const samsOff = page
      .getByTestId("partner-tile")
      .getByRole("img", { name: "Sam's camera is off" });
    await expect(samsOff).toBeVisible();
    await expect(samsOff).toContainText("Camera off");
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
    await expect(sam.page.getByTestId("partner-tile")).toContainText("Turn on your camera to see");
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

  test("the mic starts muted; unmuting and turning the camera off show up for the partner (changed by #30 P8b: camera off is a named picture)", async ({
    page,
    browser,
  }) => {
    const { sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(sam.page, "partner-video");
    const alexOnSamsScreen = sam.page.getByTestId("partner-tile");
    await expect(alexOnSamsScreen.getByLabel("muted", { exact: true })).toBeVisible();

    await page.getByTestId("mic-toggle").click();
    await expect(page.getByTestId("mic-toggle")).toHaveAttribute("aria-pressed", "true");
    await expect(alexOnSamsScreen.getByLabel("muted", { exact: true })).toHaveCount(0);

    await page.getByTestId("camera-toggle").click();
    const alexOff = alexOnSamsScreen.getByRole("img", { name: "Alex's camera is off" });
    await expect(alexOff).toBeVisible();
    await expect(alexOff).toContainText("Camera off");
    await page.getByTestId("camera-toggle").click();
    await expect(alexOff).toHaveCount(0);
    await expect(alexOnSamsScreen).not.toContainText("Camera off");
    await expectPlaying(sam.page, "partner-video");
    await sam.context.close();
  });

  test("the partner leaves and comes back: video comes back too (changed by #30 sketch 3: the empty seat is a dashed Waiting for your partner… box)", async ({
    page,
    browser,
  }) => {
    const { code, sam } = await twoPeopleInABooth(page, browser);
    await turnOnCamera(page);
    await turnOnCamera(sam.page);
    await expectPlaying(page, "partner-video");

    await leaveBooth(sam.page);
    await expect(sam.page).toHaveURL(/\/$/); // (changed by #58 P14: Leave goes home);
    // The tag says "Waiting…" and the box "Waiting for your partner…" (and no video).
    await expect(page.getByTestId("partner-tile")).toHaveText("Waiting for your partner…Waiting…");
    await expect(page.getByTestId("partner-video")).toHaveCount(0);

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
        const paint = () => {
          ctx.fillStyle = `hsl(${Date.now() % 360} 80% 60%)`;
          ctx.fillRect(0, 0, 320, 240);
        };
        // #84: a first frame before the stream exists (a real camera's first frame is never blank; WebKit's stream
        // from a canvas that hadn't been drawn yet sometimes never started playing: video.spec:462 on CI).
        paint();
        setInterval(paint, 50);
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
    await page.getByRole("button", { name: "Turn on camera" }).click();
    await expectPlaying(page, "self-video");
    await leaveBooth(page);
    await expect(page).toHaveURL(/\/$/); // (changed by #58 P14: Leave goes home);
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
