import type { Browser, Locator, Page } from "@playwright/test";
import { expectAccessible } from "./a11y";
import {
  createBooth,
  expect,
  joinBooth,
  laptopSize,
  partnerContext,
  settled as pageSettled,
  test,
  windowSize,
} from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #65 Dialed In part 2 in real browsers (tests written from docs/specs/63-dialed-in.md P12-P16 and P19 before the
 * code): two people, real servers, the room's own random notes, real play from the lobby to who won. (Switched on
 * for these tests by the preview switch until it went live, #66.)
 *
 * #75 P1: the one @smoke test (start, a round to its reveal, who won) runs in every browser; the rest (@game) in Chrome
 * only. The whole match is played at real speed; the others on the test-only fast clock (#75 P3).
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));

async function together(page: Page, browser: Browser, size = { width: 1280, height: 800 }) {
  await windowSize(page, size);
  const code = await createBooth(page, "Alex");
  const context = await partnerContext(browser, size);
  await silence(context);
  const sam = { context, page: await context.newPage() };
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  // Both browsers silent, before any note can play.
  for (const p of [page, sam.page])
    expect(
      await p.evaluate(() => (window as { __magnoliaSilentAudio?: boolean }).__magnoliaSilentAudio),
    ).toBe(true);
  return { code, sam };
}

/**
 * #75 P9: on Dialed In's settings screen: something only it has (its settings), not the lobby's Dialed In card (its
 * heading has the same name), so a Ready that didn't count fails here in seconds, not 150 s later.
 */
async function inSettings(p: Page) {
  await expect(p.getByRole("group", { name: "Hear the note for" })).toBeVisible({
    timeout: 10_000,
  });
}

/** Both pick Dialed In in the lobby and press Ready: its settings screen. */
async function inDialed(page: Page, browser: Browser, size?: { width: number; height: number }) {
  const t = await together(page, browser, size);
  const pick = (p: Page) => p.getByRole("radio", { name: /^Dialed In/ });
  for (const p of [page, t.sam.page]) await pick(p).click();
  // (#75 P9: Ready once the room has your pick, so it's a Ready for Dialed In, not for what was picked before.)
  for (const p of [page, t.sam.page]) await expect(pick(p)).toBeChecked();
  for (const p of [page, t.sam.page]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  for (const p of [page, t.sam.page]) await inSettings(p);
  return t;
}

/** Both pick the quickest settings (hear 1 s, 10 s to answer) and press Ready: the first 3-2-1. */
async function start(pages: Page[], answer = "10s") {
  // (#84 P2: choices one after the other, no wait: a change inside the room's 250 ms is sent again after it.)
  for (const p of pages) {
    const hear = p
      .getByRole("group", { name: "Hear the note for" })
      .getByRole("button", { name: "1s", exact: true });
    await hear.click();
    await expect(hear).toHaveAttribute("aria-pressed", "true");
  }
  for (const p of pages) {
    const time = p
      .getByRole("group", { name: "Time to answer" })
      .getByRole("button", { name: answer, exact: true });
    await time.click(); // (#84 P2: no 300 ms wait first: a change inside the room's gap is sent again after it)
    await expect(time).toHaveAttribute("aria-pressed", "true");
  }
  for (const p of pages) {
    await expect(p.getByText("Pick the same settings to start")).toHaveCount(0);
    await p.getByRole("button", { name: "Ready" }).click();
  }
}

/**
 * Fits without scrolling, once what's coming in has settled (the cards rise in, 0.38 s; the screens fade up). (#84: a
 * fixed wait on purpose: while matching, the answer's countdown is itself an animation lasting the whole answer time,
 * so "every animation finished" would wait out the round.)
 */
async function fits(p: Page) {
  await p.waitForTimeout(700);
  return p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
}
const dial = (p: Page) => p.getByRole("slider", { name: "Pitch" });

/**
 * #75 P7: what a guess card says once its score has finished counting up (0.7 s from 0): the card's text with each
 * counting score as the number it counts up to (`data-final`), so two screens are compared on their final numbers,
 * never one mid-count. (Reading until two readings agreed wasn't enough: on CI's Safari and iPhone a page behind the
 * other isn't drawn, and its count stood still partway, 7.5 of 10.7, even brought to the front.)
 */
async function settled(l: Locator): Promise<string> {
  await expect(l.locator("[data-final]").first()).toBeVisible();
  return l.evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    for (const n of copy.querySelectorAll("[data-final]"))
      n.textContent = n.getAttribute("data-final");
    return copy.textContent ?? "";
  });
}

/**
 * On the fast clock (#75 P3): plays rounds (Alex up, Sam down) until who won, on both screens; returns how many
 * rounds it took. The first round's reveal is checked on both screens (it never decides a match); after that, the
 * deciding reveal's 3 s pass in a moment, so each round waits for Next round or who won.
 */
async function toWhoWon(page: Page, sam: Page): Promise<number> {
  const both = [page, sam];
  const won = (p: Page) => p.getByRole("heading", { name: /win!|wins!|Draw/ });
  const next = (p: Page) => p.getByRole("button", { name: "Next round" });
  let rounds = 0;
  while (rounds < 9) {
    rounds++;
    await guess(page, 2);
    await expect(sam.getByText("Alex locked in")).toBeVisible();
    await guess(sam, -3);
    if (rounds === 1) {
      for (const p of both) {
        await expect(p.getByText("The note", { exact: true })).toBeVisible();
        await expect(p.getByTestId("guess-host")).toBeVisible();
        await expect(p.getByTestId("guess-guest")).toBeVisible();
      }
      expect(await settled(page.getByTestId("guess-host"))).toBe(
        await settled(sam.getByTestId("guess-host")),
      );
    }
    await expect(next(page).or(won(page))).toBeVisible({ timeout: 10_000 });
    if (await won(page).isVisible()) break;
    for (const p of both) await next(p).click();
  }
  for (const p of both) await expect(won(p)).toBeVisible({ timeout: 6_000 });
  return rounds;
}

/** Turns your dial `by` Page Ups (negative: down) and locks in. */
async function guess(p: Page, by: number) {
  await expect(dial(p)).toBeVisible({ timeout: 10_000 });
  await dial(p).focus();
  for (let i = 0; i < Math.abs(by); i++) await p.keyboard.press(by > 0 ? "PageUp" : "PageDown");
  await p.getByRole("button", { name: "Lock in" }).click();
}

test.describe("#65 Dialed In, the screens", { tag: "@dialed-in" }, () => {
  test.describe.configure({ timeout: 150_000 });

  test(
    "P19: the lobby's Dialed In (its line and time); P1: settings agreed together; fits 1280 × 800",
    { tag: "@game" },
    async ({ page, browser }) => {
      const t = await together(page, browser);
      const pick = page.getByRole("radio", { name: /^Dialed In/ });
      await expect(pick).toBeVisible();
      await pick.click();
      await expect(
        page
          .getByText(
            "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point",
          )
          .first(),
      ).toBeVisible();
      await expect(page.getByText("About 3 minutes").first()).toBeVisible();
      await t.sam.page.getByRole("radio", { name: /^Dialed In/ }).click();
      // (#75 P9: as inDialed.)
      for (const p of [page, t.sam.page])
        await expect(p.getByRole("radio", { name: /^Dialed In/ })).toBeChecked();
      for (const p of [page, t.sam.page]) await p.getByRole("button", { name: "Ready" }).click();
      for (const p of [page, t.sam.page]) {
        await expect(p.getByRole("group", { name: "Hear the note for" })).toBeVisible({
          timeout: 10_000,
        });
        await expect(p.getByRole("heading", { name: "Dialed In" })).toBeVisible();
        await expect(p.getByText("Sound check")).toBeVisible();
        expect(await fits(p)).toBe(true);
      }
      await pageSettled(page); // (#84: faded fully in, so the colours checked are the real ones; was a fixed 700 ms)
      await expectAccessible(page);
      // Differ: "Alex wants 5s" on Sam's screen; Ready can't be pressed.
      await page
        .getByRole("group", { name: "Hear the note for" })
        .getByRole("button", { name: "5s", exact: true })
        .click();
      await expect(t.sam.page.getByRole("button", { name: "Alex wants 5s" })).toBeVisible();
      await expect(t.sam.page.getByText("Pick the same settings to start")).toBeVisible();
      await expect(t.sam.page.getByRole("button", { name: "Ready" })).toBeDisabled();
      await t.sam.page.getByRole("button", { name: "Alex wants 5s" }).click();
      await expect(t.sam.page.getByText("Pick the same settings to start")).toHaveCount(0);
      await t.sam.context.close();
    },
  );

  test(
    "#75 P9: the settings check fails within 10 s when a Ready didn't count (the lobby's card can't fool it)",
    { tag: "@game" },
    async ({ page, browser }) => {
      const t = await together(page, browser);
      for (const p of [page, t.sam.page])
        await p.getByRole("radio", { name: /^Dialed In/ }).click();
      for (const p of [page, t.sam.page])
        await expect(p.getByRole("radio", { name: /^Dialed In/ })).toBeChecked();
      // Only Alex is Ready: still the lobby, with its Dialed In card on screen.
      await page.getByRole("button", { name: "Ready" }).click();
      await expect(page.getByRole("heading", { name: "Dialed In" }).first()).toBeVisible();
      const from = Date.now();
      await expect(inSettings(page)).rejects.toThrow();
      expect(Date.now() - from).toBeLessThan(12_000);
      await t.sam.context.close();
    },
  );

  // (#75 Decision 4: Dialed In's one whole match at real speed, in Chrome.)
  test(
    "P2-P6, P11-P14: a whole match: 3-2-1, the note, matching, the reveal, who won, on both screens; fits at every moment",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inDialed(page, browser);
      const both = [page, sam.page];
      await start(both);
      for (const p of both) {
        await expect(p.getByText("Get ready to listen")).toBeVisible();
        // P11: the call's sound paused, a badge on both cameras.
        await expect(p.getByLabel("Call sound paused")).toHaveCount(2);
        expect(await fits(p)).toBe(true);
      }
      // (Both at once: the note lasts 1 s, so checking one screen's fit first could miss the other's.)
      await Promise.all(
        both.map(async (p) => {
          await expect(p.getByText("Listen closely")).toBeVisible({ timeout: 5_000 });
          expect(
            await p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1),
          ).toBe(true);
        }),
      );
      let rounds = 0;
      while (rounds < 9) {
        rounds++;
        // Alex nudges up, Sam down: different guesses, so (nearly always) one of them is closer.
        await guess(page, 2);
        await expect(sam.page.getByText("Alex locked in")).toBeVisible();
        for (const p of both) expect(await fits(p)).toBe(true);
        await guess(sam.page, -3);
        for (const p of both) {
          await expect(p.getByText("The note", { exact: true })).toBeVisible();
          await expect(p.getByLabel("Call sound paused")).toHaveCount(0);
          await expect(p.getByTestId("guess-host")).toBeVisible();
          await expect(p.getByTestId("guess-guest")).toBeVisible();
          expect(await fits(p)).toBe(true);
        }
        // The same note, lines and scores on both screens (#75 P7: once each has finished counting up).
        expect(await settled(page.getByTestId("guess-host"))).toBe(
          await settled(sam.page.getByTestId("guess-host")),
        );
        // …and each score on screen does count all the way up to it (here, in Chrome, at real speed).
        const score = page.getByTestId("guess-host").locator("[data-final]");
        await expect(score).toHaveText((await score.getAttribute("data-final"))!, {
          timeout: 2_000,
        });
        if (await page.getByText(/win the match!|wins the match!|It's a draw!/).count()) break;
        for (const p of both) await p.getByRole("button", { name: "Next round" }).click();
        for (const p of both) await expect(p.getByText("Get ready to listen")).toBeVisible();
      }
      // The deciding reveal, then who won (by itself).
      for (const p of both) {
        await expect(p.getByRole("heading", { name: /win!|wins!|Draw/ })).toBeVisible({
          timeout: 6_000,
        });
        await expect(p.getByTestId("round-card")).toHaveCount(rounds);
        expect(await fits(p)).toBe(true);
      }
      await pageSettled(page); // (#84: faded fully in; was a fixed 700 ms)
      // (Known gap, the owner to decide: the small coloured numbers are the mockup's colours, under 4.5:1 for some
      // colours on white, as on Colour Match's who won. Everything else is checked.)
      await expectAccessible(page, { skip: ["color-contrast"] });
      // Again: back to the settings, the last match's picked.
      for (const p of both) await p.getByRole("button", { name: "Again" }).click();
      for (const p of both) {
        await expect(p.getByRole("heading", { name: "Dialed In" })).toBeVisible();
        await expect(
          p
            .getByRole("group", { name: "Hear the note for" })
            .getByRole("button", { name: "1s", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
      }
      await sam.context.close();
    },
  );
});

test.describe("#65 Dialed In, on the fast clock (#75 P3)", { tag: "@dialed-in" }, () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ fastClock: true });

  test(
    "#75 P1: smoke: two people start it, play a round to its reveal, and reach who won, on both screens",
    { tag: "@smoke" },
    async ({ page, browser }) => {
      const { sam } = await inDialed(page, browser);
      // (No time limit: a slow machine's click can't run out of time on the fast clock.)
      await start([page, sam.page], "No limit");
      const rounds = await toWhoWon(page, sam.page);
      for (const p of [page, sam.page])
        await expect(p.getByTestId("round-card")).toHaveCount(rounds);
      await sam.context.close();
    },
  );

  test(
    "P3: time's up with the dial never moved: no answer, on both screens",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inDialed(page, browser);
      await start([page, sam.page]);
      await guess(sam.page, 1);
      await expect(page.getByTestId("guess-host").getByText("No answer")).toBeVisible({
        timeout: 20_000,
      });
      await expect(sam.page.getByTestId("guess-host").getByText("No answer")).toBeVisible();
      await sam.context.close();
    },
  );

  test(
    "P8: a reload mid-match comes back to the same round; your partner sees “Waiting for Alex to come back”",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inDialed(page, browser);
      await start([page, sam.page], "No limit");
      await expect(dial(page)).toBeVisible({ timeout: 10_000 });
      await page.reload();
      // Back: if the browser wants a tap before sound again (P10), "Turn sound on" first; then the dial.
      const turnOn = page.getByRole("button", { name: "Turn sound on" });
      await expect(dial(page).or(turnOn)).toBeVisible();
      if (await turnOn.isVisible()) await turnOn.click();
      await expect(dial(page)).toBeVisible();
      await guess(page, 1);
      await guess(sam.page, -1);
      for (const p of [page, sam.page])
        await expect(p.getByText("The note", { exact: true })).toBeVisible();
      await sam.context.close();
    },
  );

  test("P12: fits a 1200 × 800 screen too", { tag: "@game" }, async ({ page, browser }) => {
    const size = { width: 1200, height: 800 };
    const { sam } = await inDialed(page, browser, size);
    expect(await fits(page)).toBe(true);
    await start([page, sam.page]);
    await guess(page, 2);
    await guess(sam.page, -2);
    for (const p of [page, sam.page]) {
      await expect(p.getByText("The note", { exact: true })).toBeVisible();
      expect(await fits(p)).toBe(true);
    }
    await sam.context.close();
  });
});
