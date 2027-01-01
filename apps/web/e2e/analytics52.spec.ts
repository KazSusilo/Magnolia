import { createBooth, expect, joinBooth, newPerson, startPhotobooth, test } from "./fixtures";

/**
 * #52: the stats in two real browsers (docs/specs/52-analytics.md). The test website sends them to the local
 * stand-in (e2e/fake-turnstile-server.mjs), never to PostHog; this reads back what it was sent.
 */
type Page = import("@playwright/test").Page;
type Event = { event: string; properties?: Record<string, unknown> };
const STATS = "http://127.0.0.1:3199/posthog-events";

async function eventsFor(page: Page, booth: string): Promise<Event[]> {
  const all = (await (await page.request.get(STATS)).json()) as Event[];
  return all.filter((e) => e.properties?.booth === booth);
}
/** Everything this browser keeps, as text (to check that no event carries any of it). */
async function kept(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const s of [localStorage, sessionStorage]) {
      for (let i = 0; i < s.length; i++) out.push(s.getItem(s.key(i)!) ?? "");
    }
    return out;
  });
}

test.describe("#52 P7: the privacy page", () => {
  test(
    "linked from the home page; the four lines; nothing else to click but home",
    // #85 P14: Chrome only, the server's decision (why nothing a browser does differently is lost: spec 85 P14).
    { tag: "@chrome" },
    async ({ page }) => {
      await page.goto("/");
      await page.getByRole("link", { name: "Privacy" }).click();
      await expect(page).toHaveURL(/\/privacy\/?$/);
      await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
      await expect(page.getByRole("listitem")).toHaveCount(4);
      await expect(page.getByText("Nothing is stored on your device to track you.")).toBeVisible();
    },
  );
});

test.describe("@media #52: a whole date", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Needs a fake camera: Chrome");

  test("P2, P3, P4, P5, P6: the date's events arrive, linked by the booth ID; none holds the code, a name, a key or a device ID; nothing kept for the stats", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const code = await createBooth(page, "Persephone");
    await page.getByRole("button", { name: "Turn on camera" }).click();
    const sam = await newPerson(browser);
    await joinBooth(sam.page, code, "Theodora");
    await startPhotobooth(page, sam.page);
    await sam.page.getByRole("button", { name: "Turn on camera" }).click();
    for (const p of [page, sam.page]) await p.getByRole("radio", { name: /^Polaroid/ }).click();
    // #84: Select only once the room has both picks (a Select for the layout your screen still showed, 4-cut, is
    // rightly not counted: CI's "Waiting for Theodora").
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("radio", { name: /^Polaroid/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await expect(p.getByText("You both picked")).toBeVisible();
    }
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    await page.getByRole("button", { name: "1 by 1" }).click();
    // #84: …and Ready only once both screens show it switched to Timed (a Ready names the shoot's settings it saw;
    // one for the old ones is rightly not counted: CI's "Pick your photos" never came).
    for (const p of [page, sam.page])
      await expect(p.getByRole("button", { name: "1 by 1" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    for (const p of [page, sam.page])
      await p.getByRole("button", { name: "Ready", exact: true }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Pick your photos" })).toBeVisible({
        timeout: 20_000,
      });
    }
    await page.getByRole("button", { name: /^Photo 2\b/ }).click();
    for (const p of [page, sam.page]) {
      await p.getByRole("button", { name: "Next" }).click({ timeout: 20_000 });
    }
    for (const p of [page, sam.page]) await p.getByRole("button", { name: "Select" }).click();
    for (const p of [page, sam.page]) {
      await expect(p.getByRole("heading", { name: "Your card is ready" })).toBeVisible();
    }
    const saving = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).click();
    await saving;
    // P6: at the very bottom of the Done column.
    await page.getByRole("button", { name: "It was good" }).click();
    await expect(page.getByText("Thanks! 💛")).toBeVisible();

    // The booth's ID, from the stats themselves (P5: 16 random characters).
    let booth = "";
    await expect(async () => {
      const all = (await (await page.request.get(STATS)).json()) as Event[];
      // (This test's own 👍: other tests make booths at the same time.)
      const mine = all.filter((e) => e.event === "date_feedback" && e.properties?.thumb === "up");
      booth = String(mine.at(-1)?.properties?.booth ?? "");
      expect(booth).toMatch(/^[a-z0-9]{16}$/);
      const names = (await eventsFor(page, booth)).map((e) => e.event);
      const counts = JSON.stringify(
        all.reduce<Record<string, number>>((c, e) => ((c[e.event] = (c[e.event] ?? 0) + 1), c), {}),
      );
      for (const want of [
        "booth_created",
        "partner_joined",
        "video_connected",
        "activity_started",
        "activity_finished",
        "photobooth_done",
        "keepsake_saved",
        "date_feedback",
      ]) {
        expect(names, `all events so far: ${counts}`).toContain(want);
      }
    }).toPass({ timeout: 20_000 });

    // Leaving: the date's length and the call's quality, with the booth (review); each once a booth.
    await page.goto("/");
    await expect(async () => {
      const names = (await eventsFor(page, booth)).map((e) => e.event);
      expect(names).toContain("date_ended");
      expect(names).toContain("call_quality");
    }).toPass({ timeout: 20_000 });
    const mine = await eventsFor(page, booth);
    for (const once of ["booth_created", "partner_joined", "date_feedback"]) {
      expect(
        mine.filter((e) => e.event === once),
        once,
      ).toHaveLength(1);
    }

    const all = (await (await page.request.get(STATS)).json()) as Event[];
    const text = JSON.stringify(all);
    const secrets = [
      code,
      code.replace("-", ""),
      "Persephone",
      "Theodora",
      ...(await kept(page)).filter((v) => v.length >= 8),
      ...(await kept(sam.page)).filter((v) => v.length >= 8),
    ];
    for (const s of secrets)
      expect(text, `an event contains "${s.slice(0, 12)}…"`).not.toContain(s);
    expect(text).not.toContain("/room/");
    // P2: no cookies, and nothing new kept in the browser: every key is one of Magnolia's own ("magnolia:…", for
    // the booth to work: your name, device ID, seat keys); none from the stats (review: not just PostHog's names).
    for (const p of [page, sam.page]) {
      expect(await p.context().cookies()).toEqual([]);
      const keys = await p.evaluate(() => [
        ...Object.keys(localStorage),
        ...Object.keys(sessionStorage),
      ]);
      expect(keys.filter((k) => !k.startsWith("magnolia:"))).toEqual([]);
    }
    await sam.context.close();
  });
});
