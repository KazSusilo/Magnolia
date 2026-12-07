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

type Page = import("@playwright/test").Page;
type Browser = import("@playwright/test").Browser;

/** Two people through a Polaroid shoot and Pick to Style; Sam chooses Gradient; both Done. */
async function toDone(page: Page, browser: Browser) {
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

  // Style: Sam chooses Gradient; Alex sees it.
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Style your card" })).toBeVisible();
  }
  const styles = (p: Page) => p.getByRole("group", { name: "Styles" });
  await styles(sam.page).getByRole("button", { name: "Gradient" }).click();
  await expect(styles(page).getByRole("button", { name: "Gradient" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const p of [page, sam.page]) await p.getByRole("button", { name: "Done" }).click();
  for (const p of [page, sam.page]) {
    await expect(p.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
  }
  return sam;
}

/** Downloads the card on `p`: its file name, and its size from the JPEG's header. */
async function download(p: Page) {
  const saving = p.waitForEvent("download");
  await p.getByRole("button", { name: "Download" }).click();
  const file = await saving;
  const bytes = await readFile((await file.path())!);
  expect(bytes.length).toBeGreaterThan(20_000);
  return { name: file.suggestedFilename(), size: jpegSize(bytes) };
}

test.describe("@media style", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Needs a fake camera: Chrome");

  test("P3–P10: a Polaroid in Gradient; each downloads the same 2400 × 1650 JPEG; both Go again", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const sam = await toDone(page, browser);
    // Each downloads their own copy: the same date (the host's) in both names, a real JPEG at the card's size.
    const alex = await download(page);
    const sams = await download(sam.page);
    expect(alex.size).toEqual({ width: 2400, height: 1650 });
    expect(alex.name).toMatch(/^magnolia-polaroid-\d{4}-\d{2}-\d{2}\.jpg$/);
    expect(sams).toEqual(alex);

    // Go again, both: a new photobooth, the Polaroid still chosen.
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Go again" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Choose layout" })).toBeVisible();
      await expect(p.getByRole("radio", { name: /Polaroid/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    }
    await sam.context.close();
  });

  test("P11: Sam leaves on the Done screen; Alex keeps the card and can still download it", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const sam = await toDone(page, browser);
    await sam.context.close();
    await expect(page.getByText("Sam left. You can still download your card.")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Go again" })).toBeDisabled();
    expect((await download(page)).size).toEqual({ width: 2400, height: 1650 });
  });
});
