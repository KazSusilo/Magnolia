import type { Page } from "@playwright/test";
import { createBooth, expect, joinBooth, laptopSize, newPerson, test } from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #82 P19, P20 in a real browser: our own re-saving (picture.ts's preparePicture, reached through the tests' build
 * only, e2e.ts) on a real JPEG made in the page, with an EXIF block spliced in that holds a GPS section and the text
 * "SECRET-LOCATION". What comes out must be a JPEG a partner accepts, with none of it left; and a photo stored on its
 * side (EXIF orientation 6) comes out upright. Chrome only on CI (@game, #75's lanes).
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

test.beforeEach(async ({ context }) => silence(context));

/** Two people in Doodle (its screen, and so its code, loaded only on its step). */
async function inDoodle(page: Page, browser: import("@playwright/test").Browser) {
  const code = await createBooth(page, "Alex");
  const sam = await newPerson(browser);
  await silence(sam.context);
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  for (const p of [page, sam.page]) await p.getByRole("radio", { name: /^Doodle/ }).click();
  // #84: Ready only once each screen shows Doodle picked (a Ready names the pick you saw; one for the old pick is rightly
  // not counted, so the room waited for Sam: seen in Firefox, 1 in 10).
  for (const p of [page, sam.page])
    await expect(p.getByRole("radio", { name: /^Doodle/ })).toBeChecked();
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  await expect(page.getByLabel("The page you both draw on")).toBeVisible();
  await page.waitForFunction(() => "__doodlePictureE2E" in window);
  return sam;
}

type Result = {
  inputHadSecrets: boolean;
  out: { type: string; w: number; h: number; size: number } | null;
  sniffed: { type: string; w: number; h: number } | null;
  wire: boolean;
  hasExif: boolean;
  hasSecret: boolean;
};

/** In the page: a w × h JPEG from a canvas, EXIF (orientation, GPS, the secret) spliced after its SOI, re-saved. */
function resaveInPage(page: Page, w: number, h: number, orientation: number): Promise<Result> {
  return page.evaluate(
    async ({ w, h, orientation }) => {
      type Api = {
        preparePicture(
          f: Blob,
        ): Promise<{ bytes: Uint8Array; type: string; w: number; h: number } | null>;
        isWirePicture(b: Uint8Array): boolean;
        sniffPicture(b: Uint8Array): { type: string; w: number; h: number } | null;
      };
      const api = (window as unknown as { __doodlePictureE2E: Api }).__doodlePictureE2E;
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#c03";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#03c";
      ctx.fillRect(Math.ceil(w / 2), 0, w, h);
      const made = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.95));
      const jpeg = new Uint8Array(await made.arrayBuffer());

      // EXIF, big-endian: IFD0 {Orientation, ImageDescription → "SECRET-LOCATION", GPSInfo → GPS IFD {LatitudeRef N}}.
      const secret = [..."SECRET-LOCATION\0"].map((ch) => ch.charCodeAt(0));
      const tiff: number[] = [];
      const u16 = (n: number) => tiff.push((n >> 8) & 0xff, n & 0xff);
      const u32 = (n: number) =>
        tiff.push((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
      const ifd0 = 8;
      const ifd0Size = 2 + 3 * 12 + 4;
      const gpsAt = ifd0 + ifd0Size;
      const gpsSize = 2 + 12 + 4;
      const secretAt = gpsAt + gpsSize;
      tiff.push(0x4d, 0x4d, 0x00, 0x2a);
      u32(ifd0);
      u16(3);
      u16(0x010e); // ImageDescription, ASCII
      u16(2);
      u32(secret.length);
      u32(secretAt);
      u16(0x0112); // Orientation, SHORT
      u16(3);
      u32(1);
      u16(orientation);
      u16(0);
      u16(0x8825); // GPSInfo, LONG
      u16(4);
      u32(1);
      u32(gpsAt);
      u32(0);
      u16(1);
      u16(0x0001); // GPSLatitudeRef, ASCII "N"
      u16(2);
      u32(2);
      tiff.push(0x4e, 0, 0, 0);
      u32(0);
      tiff.push(...secret);
      const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]; // "Exif\0\0"
      const app1 = [
        0xff,
        0xe1,
        ((payload.length + 2) >> 8) & 0xff,
        (payload.length + 2) & 0xff,
        ...payload,
      ];
      const input = new Uint8Array(jpeg.length + app1.length);
      input.set(jpeg.subarray(0, 2));
      input.set(app1, 2);
      input.set(jpeg.subarray(2), 2 + app1.length);

      const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
      const gpsTag = (b: Uint8Array) => b.some((v, i) => v === 0x88 && b[i + 1] === 0x25);
      const out = await api.preparePicture(new Blob([input], { type: "image/jpeg" }));
      const bytes = out?.bytes ?? new Uint8Array();
      return {
        inputHadSecrets:
          latin1(input).includes("SECRET-LOCATION") &&
          latin1(input).includes("Exif") &&
          gpsTag(input),
        out: out && { type: out.type, w: out.w, h: out.h, size: bytes.byteLength },
        sniffed: api.sniffPicture(bytes),
        wire: api.isWirePicture(bytes),
        hasExif: latin1(bytes).includes("Exif"),
        hasSecret: latin1(bytes).includes("SECRET-LOCATION"),
      };
    },
    { w, h, orientation },
  );
}

test.describe("#82 P19, P20: a picture re-saved in a real browser", { tag: "@draw" }, () => {
  test(
    "P20: a photo's hidden data (EXIF, its GPS place) never comes out; a JPEG a partner accepts does",
    { tag: "@game" },
    async ({ page, browser }) => {
      const sam = await inDoodle(page, browser);
      const r = await resaveInPage(page, 64, 48, 1);
      expect(r.inputHadSecrets).toBe(true);
      expect(r.out).toMatchObject({ type: "image/jpeg", w: 64, h: 48 });
      expect(r.sniffed).toEqual({ type: "jpeg", w: 64, h: 48 });
      expect(r.wire).toBe(true);
      expect(r.hasExif).toBe(false);
      expect(r.hasSecret).toBe(false);
      await sam.context.close();
    },
  );

  test(
    "P19: a photo stored on its side (orientation 6) comes out upright: 2 × 1 becomes 1 × 2",
    { tag: "@game" },
    async ({ page, browser }) => {
      const sam = await inDoodle(page, browser);
      const r = await resaveInPage(page, 2, 1, 6);
      expect(r.inputHadSecrets).toBe(true);
      expect(r.out).toMatchObject({ type: "image/jpeg", w: 1, h: 2 });
      expect(r.wire).toBe(true);
      expect(r.hasExif).toBe(false);
      await sam.context.close();
    },
  );
});
