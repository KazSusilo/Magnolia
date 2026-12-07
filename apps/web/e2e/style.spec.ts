import { readFile } from "node:fs/promises";
import { createBooth, expect, joinBooth, newPerson, test } from "./fixtures";

/**
 * #19: Style and Download in two real browsers (docs/specs/19-style.md): choose the frame together, both press
 * Done, then each downloads the card, drawn in the browser. Chrome only for now (Safari has no fake camera).
 */

/** A JPEG's size, read from its header (the first SOF marker). */
function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1]!;
    const length = bytes.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

test.describe("@media style", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Needs a fake camera: Chrome");

  test("P3–P9: a Polaroid; Sam chooses Ours, both Done; each downloads the same card as a 2400 × 1650 JPEG", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const code = await createBooth(page, "Alex");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Sam");
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    await page.getByRole("radio", { name: /Polaroid/ }).click();
    await expect(sam.page.getByRole("radio", { name: /Polaroid/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    await page.getByRole("button", { name: "1 by 1" }).click(); // automatic, 3 s
    await expect(sam.page.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Ready" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
        timeout: 20_000,
      });
    }
    await page.getByRole("button", { name: /^Photo 2\b/ }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("button", { name: "Slot 1: photo 2" })).toBeVisible();
    }
    // Next waits for the photos at full quality, so both have them when Style opens.
    for (const p of [page, sam.page]) {
      await p.getByRole("button", { name: "Next" }).click({ timeout: 20_000 });
    }

    // Style: Sam chooses Ours; Alex sees it.
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Style your card" })).toBeVisible();
    }
    const frames = (p: typeof page) => p.getByRole("group", { name: "Frames" });
    await frames(sam.page).getByRole("button", { name: "Ours" }).click();
    await expect(frames(page).getByRole("button", { name: "Ours" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Done" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
    }

    // Each downloads their own copy: the same date (the host's) in both names, a real JPEG at the card's size.
    const names: string[] = [];
    for (const p of [page, sam.page]) {
      const saving = p.waitForEvent("download");
      await p.getByRole("button", { name: "Download" }).click();
      const file = await saving;
      names.push(file.suggestedFilename());
      const bytes = await readFile((await file.path())!);
      expect(jpegSize(bytes)).toEqual({ width: 2400, height: 1650 });
      expect(bytes.length).toBeGreaterThan(20_000);
    }
    expect(names[0]).toMatch(/^magnolia-polaroid-\d{4}-\d{2}-\d{2}\.jpg$/);
    expect(names[1]).toBe(names[0]);
    await sam.context.close();
  });
});
