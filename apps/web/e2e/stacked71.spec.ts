import type { Browser, Page } from "@playwright/test";
import { expectAccessible } from "./a11y";
import {
  createBooth,
  expect,
  joinBooth,
  laptopSize,
  partnerContext,
  settled,
  test,
  windowSize,
} from "./fixtures";
import { silence } from "./silentAudio";

/**
 * #71 Stacked part 2 in real browsers (tests written from docs/specs/68-stacked.md P10-P14 before the code): two
 * people, real servers, the room's own piles from its fixed set, real play from the lobby to who won. (Switched on for
 * these tests by the preview switch until part 3 made it live, #73.)
 *
 * #75 P1: the one @smoke test (start, a round to its reveal, who won) runs in every browser; the rest (@game) in Chrome
 * only. The whole game and the 3-2-1's timing are at real speed; the others on the test-only fast clock (#75 P3).
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

// Silent: nothing reaches your speakers or headphones (see silentAudio.ts).
test.beforeEach(async ({ context }) => silence(context));

type Size = { width: number; height: number };

async function together(page: Page, browser: Browser, size: Size, samSize: Size = size) {
  await windowSize(page, size);
  const code = await createBooth(page, "Alex");
  const context = await partnerContext(browser, samSize);
  await silence(context);
  const sam = { context, page: await context.newPage() };
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}

/** Both pick Stacked in the lobby and press Ready: its settings screen. */
async function inStacked(
  page: Page,
  browser: Browser,
  size: Size = { width: 1280, height: 800 },
  samSize: Size = size,
) {
  const t = await together(page, browser, size, samSize);
  const pick = (p: Page) => p.getByRole("radio", { name: /^Stacked/ });
  for (const p of [page, t.sam.page]) await pick(p).click();
  // (#75 P9: Ready once the room has your pick, so it's a Ready for Stacked, not for what was picked before.)
  for (const p of [page, t.sam.page]) await expect(pick(p)).toBeChecked();
  for (const p of [page, t.sam.page]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  // #75 P9: the settings screen itself (its settings), not the lobby's Stacked card: a Ready that didn't count fails
  // here in seconds.
  for (const p of [page, t.sam.page])
    await expect(p.getByRole("group", { name: "Difficulty" })).toBeVisible({ timeout: 10_000 });
  return t;
}

/** Both pick `level` and press Ready. */
async function start(pages: Page[], level = "Easy") {
  for (const p of pages) {
    const b = p
      .getByRole("group", { name: "Difficulty" })
      .getByRole("button", { name: level, exact: true });
    await b.click(); // (#84 P2: no 300 ms wait first: a change inside the room's gap is sent again after it)
    await expect(b).toHaveAttribute("aria-pressed", "true");
  }
  for (const p of pages) {
    await expect(p.getByText("Pick the same difficulty to start")).toHaveCount(0);
    await p.getByRole("button", { name: "Ready" }).click();
  }
}

/**
 * Fits without scrolling (P10: at 1280 × 800 and 1200 × 800), once the screen has slid in (0.42 s, `cc-enter`: #84,
 * waited for by its animation finishing, not a fixed 500 ms; the reveal's pops after it take 3 s, longer than the
 * reveal on the fast clock). On a phone (the iPhone lane's smoke test, #84 P10) the page may scroll down, as every
 * page does there, but never sideways.
 */
async function fits(p: Page, settle: false | string[] = ["cc-enter"]) {
  if (settle) await settled(p, settle);
  return p.evaluate(() =>
    window.innerWidth >= 1000
      ? document.documentElement.scrollHeight <= window.innerHeight + 1
      : document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
}
const counting = (p: Page) => p.getByTestId("cc-window").getByText("How many cubes?");

/** Counts up `n` with J and locks in with Space, once the pile is gone. */
async function count(p: Page, n: number) {
  await expect(counting(p)).toBeVisible({ timeout: 15_000 });
  for (let k = 0; k < n; k++) await p.keyboard.press("j");
  await expect(p.getByTestId("count")).toContainText(String(n));
  await p.keyboard.press(" ");
}

/**
 * Starts watching for `text` on screen, from inside the page, checked on every change (on the fast clock the 3-2-1 is
 * gone in under a second, too quick for a check from outside the page to be sure of seeing it). Returns the wait for
 * it to have been seen.
 */
async function watchFor(p: Page, text: string): Promise<() => Promise<unknown>> {
  await p.evaluate((text) => {
    const w = window as { __seen85?: boolean };
    w.__seen85 = false;
    const seen = () =>
      [...document.querySelectorAll("span")].some(
        (e) => e.textContent?.trim() === text && e.checkVisibility(),
      );
    const watch = new MutationObserver(() => {
      if (!seen()) return;
      watch.disconnect();
      w.__seen85 = true;
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  }, text);
  return () =>
    p.waitForFunction(() => (window as { __seen85?: boolean }).__seen85 === true, undefined, {
      timeout: 10_000,
    });
}

/**
 * Plays an Easy game (`rounds` of it: all `length` by default), checking each moment on both screens, and that each
 * fits. `fast` (#75 P3, on the fast clock): the 3-2-1 and the pile pass in a moment, so only the moments that wait for
 * you (counting, the reveal, who won) are checked; the real-speed game checks every one. `length` (#85 P15): the
 * game's rounds, 10, or 2 in a test room that asked for the short game.
 */
async function wholeGame(page: Page, sam: Page, rounds = 10, fast = false, length = 10) {
  const both = [page, sam];
  await start(both);
  for (let round = 1; round <= rounds; round++) {
    if (!fast) {
      // The 3-2-1: "Round 3 of 10" on both screens at once.
      await Promise.all(
        both.map(async (p) => {
          await expect(p.getByText(`Round ${round} of ${length}`)).toBeVisible({ timeout: 10_000 });
          await expect(p.getByText("Get ready to count")).toBeVisible();
          expect(await fits(p, false)).toBe(true);
        }),
      );
      // The pile, on both screens.
      await Promise.all(
        both.map(async (p) => {
          await expect(p.getByTestId("cc-showing")).toBeVisible({ timeout: 5_000 });
          expect(await fits(p, false)).toBe(true);
        }),
      );
    }
    // Alex locks in first; Sam sees it on Alex's camera, never Alex's number.
    await count(page, round % 3);
    await expect(sam.getByText("Alex locked in")).toBeVisible();
    await expect(sam.getByTestId("cc-camera-partner").getByTestId("locked-chip")).toBeVisible();
    // (#85 P15: never Alex's number: the chip says only "Locked in", and Sam's own count is still 0.)
    await expect(sam.getByTestId("cc-camera-partner").getByTestId("locked-chip")).toHaveText(
      "Locked in",
    );
    await expect(sam.getByTestId("count")).toHaveText(/^\D*0\D*$/);
    await expect(page.getByTestId("cc-camera-you").getByTestId("locked-chip")).toBeVisible();
    await expect(page.getByTestId("cc-window").getByText("Waiting for Sam…")).toBeVisible();
    for (const p of both) expect(await fits(p, false)).toBe(true);
    await count(sam, round);
    // The reveal: the same pile and sums on both screens. (Read first: on the fast clock the last round's reveal is
    // 6.5 s / 4 (and was / 8), gone before both screens' fit checks are done; seen on CI's Safari.)
    for (const p of both) await expect(p.getByTestId("tally")).toHaveCount(2, { timeout: 5_000 });
    expect(await page.getByTestId("cubes").innerText()).toBe(
      await sam.getByTestId("cubes").innerText(),
    );
    if (!(fast && round === length)) for (const p of both) expect(await fits(p)).toBe(true);
    if (round === length) break;
    // Next: Alex with Space (after the reveal's first 0.6 s), Sam with the button.
    await page.waitForTimeout(700);
    await page.keyboard.press(" ");
    await expect(page.getByRole("button", { name: "Not yet" })).toBeVisible();
    // (#85 P15: on the fast clock, the next round's "Round 2 of 2" is watched for from inside each page.)
    const next = fast
      ? await Promise.all(both.map((p) => watchFor(p, `Round ${round + 1} of ${length}`)))
      : [];
    await sam.getByRole("button", { name: /^Next/ }).click();
    for (const seen of next) await seen();
  }
  if (rounds < length) {
    // (Part of a game: the next round's 3-2-1 on both screens.)
    for (const p of both)
      await expect(
        p.getByText(fast ? "How many cubes?" : `Round ${rounds + 1} of ${length}`),
      ).toBeVisible({ timeout: 10_000 });
    return;
  }
  // (On the fast clock the last reveal's 6.5 s pass in under a second: who won is what's checked.)
  if (!fast)
    for (const p of both) await expect(p.getByText("That was the last round")).toBeVisible();
  // Who won, by itself after 6.5 s.
  for (const p of both) {
    await expect(p.getByRole("heading", { name: /win!|wins!|Draw/ })).toBeVisible({
      timeout: 10_000,
    });
    await expect(p.getByTestId("round-tile")).toHaveCount(length);
    expect(await fits(p, ["cc-enter", "cc-rise"])).toBe(true); // (and its round tiles risen, ~1 s)
  }
  // The same result on both screens, each from their own side.
  const alexSaw = await page.getByRole("heading", { name: /win!|wins!|Draw/ }).innerText();
  const samSaw = await sam.getByRole("heading", { name: /win!|wins!|Draw/ }).innerText();
  expect({ "You win!": "Alex wins!", "Sam wins!": "You win!", Draw: "Draw" }[alexSaw.trim()]).toBe(
    samSaw.trim(),
  );
}

test.describe("#71 Stacked, the screens", { tag: "@stacked" }, () => {
  test.describe.configure({ timeout: 240_000 });

  test(
    "P10, P12: the settings, agreeing and differing, with real names; fits 1280 × 800",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inStacked(page, browser);
      for (const p of [page, sam.page]) {
        await expect(p.getByText("Don't forget the cubes hiding underneath")).toBeVisible();
        await expect(p.getByText("Careful not to blink")).toBeVisible();
        expect(await fits(p)).toBe(true);
      }
      await expectAccessible(page);
      await page
        .getByRole("group", { name: "Difficulty" })
        .getByRole("button", { name: "Hard", exact: true })
        .click();
      await expect(sam.page.getByRole("button", { name: "Alex wants Hard" })).toBeVisible();
      await expect(sam.page.getByText("Pick the same difficulty to start")).toBeVisible();
      await expect(sam.page.getByRole("button", { name: "Ready" })).toBeDisabled();
      expect(await fits(sam.page)).toBe(true);
      await sam.page.getByRole("button", { name: "Alex wants Hard" }).click();
      await expect(sam.page.getByText("Good luck, you'll need it")).toBeVisible();
      await expect(sam.page.getByRole("button", { name: "Ready" })).toBeEnabled();
      await sam.context.close();
    },
  );

  // (A whole game is 10 real rounds, about 2 minutes: played once, in Chrome, with Alex at 1280 × 800 and Sam at
  // 1200 × 800 so both sizes are checked at every moment. #75: Stacked's one whole game at real speed (Decision 4);
  // the other browsers play the smoke test's game on the fast clock.)
  test(
    "P10-P14: a whole game on both screens, 3-2-1 to who won, fitting 1280 × 800 and 1200 × 800 at every moment; Again",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inStacked(
        page,
        browser,
        { width: 1280, height: 800 },
        { width: 1200, height: 800 },
      );
      await wholeGame(page, sam.page);
      await settled(page); // (#84: who won faded fully in; was a fixed 800 ms)
      // (Known gap, as Dialed In's who won: the small coloured numbers are the mockup's colours.)
      await expectAccessible(page, { skip: ["color-contrast"] });
      for (const p of [page, sam.page]) await p.getByRole("button", { name: "Again" }).click();
      for (const p of [page, sam.page]) {
        await expect(p.getByRole("heading", { name: "Stacked" })).toBeVisible();
        await expect(
          p
            .getByRole("group", { name: "Difficulty" })
            .getByRole("button", { name: "Easy", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
      }
      await sam.context.close();
    },
  );

  test(
    "#73 (the owner): after Ready and after Next, the 3 of the 3-2-1 is on screen about a second and a half (it slides in, then a whole second)",
    { tag: "@game" },
    async ({ page, browser }) => {
      // (Timed frame by frame in Chrome only, at real speed (#75 P5), as the other real-speed checks: on CI's busy
      // machines the iPhone's frames came up to 0.4 s late either way (1.0 to 1.9 s). The room's start times are tested
      // exactly in apps/realtime/test/stacked68. #84 P9: a @game test runs in Chrome only, so the "only in Chrome" branch
      // that was here never had anything to skip: gone.)
      const { sam } = await inStacked(page, browser);
      // Watch the 3-2-1 on Alex's screen, every frame: each number in turn, and how long the 3 was there.
      const watch = () =>
        page.evaluate(() => {
          const w = window as unknown as { threeFor?: number; seen?: string[] };
          w.seen = [];
          delete w.threeFor;
          let from: number | null = null;
          const look = () => {
            const n = document.querySelector("[data-testid='get-ready']")?.textContent;
            if (n && w.seen!.at(-1) !== n) w.seen!.push(n);
            if (n === "3" && from === null) from = performance.now();
            if (n === "2" && from !== null && w.threeFor === undefined)
              w.threeFor = performance.now() - from;
            if (w.seen!.includes("1") && !n) return;
            requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        });
      const watched = async () => {
        await page.waitForFunction(
          () => {
            const w = window as unknown as { seen?: string[] };
            return w.seen!.includes("1");
          },
          undefined,
          { timeout: 15_000 },
        );
        return page.evaluate(() => {
          const w = window as unknown as { threeFor: number; seen: string[] };
          return { threeFor: w.threeFor, seen: w.seen };
        });
      };
      // The first round: 0.5 s after both Ready + 1 s = 1.5 s (it was 1 s, the 3 still sliding in).
      await watch();
      await start([page, sam.page]);
      const first = await watched();
      expect(first.seen.slice(0, 3)).toEqual(["3", "2", "1"]);
      expect(first.threeFor).toBeGreaterThan(1350);
      expect(first.threeFor).toBeLessThan(1700);
      await count(page, 1);
      await count(sam.page, 2);
      await expect(page.getByTestId("tally")).toHaveCount(2, { timeout: 5_000 });
      await watch();
      await page.getByRole("button", { name: /^Next/ }).click();
      await sam.page.getByRole("button", { name: /^Next/ }).click();
      const afterNext = await watched();
      expect(afterNext.seen.slice(0, 3)).toEqual(["3", "2", "1"]);
      // 0.72 s - 0.32 s + 1 s = 1.4 s (it was 0.68 s, the reveal still sliding away as the 3-2-1 began).
      expect(afterNext.threeFor).toBeGreaterThan(1250);
      expect(afterNext.threeFor).toBeLessThan(1600);
      await sam.context.close();
    },
  );
  // (#84 step 4: one round then Next is the whole game's first round above, the same code.)
});

test.describe("#71 Stacked, on the fast clock (#75 P3)", { tag: "@stacked" }, () => {
  // (#85 P15: the smoke is a 2-round game now, ~12 s; the reload test ~6 s.)
  test.describe.configure({ timeout: 60_000 });
  test.use({ fastClock: true });

  test(
    "#75 P1: smoke: two people start it, play a round to its reveal, and reach who won, on both screens",
    { tag: "@smoke" },
    async ({ page, browser }) => {
      // #85 P15: Alex's room asks for the test-only 2-round game (honoured only on the fast clock's test servers).
      await page.context().addInitScript(() => {
        (window as { __MAGNOLIA_STACKED_ROUNDS__?: number }).__MAGNOLIA_STACKED_ROUNDS__ = 2;
      });
      const { sam } = await inStacked(page, browser);
      await wholeGame(page, sam.page, 2, true, 2);
      await sam.context.close();
    },
  );

  test(
    "P9 on screen: a reload mid-count comes back to the same round, and the game goes on",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inStacked(page, browser);
      await start([page, sam.page]);
      await expect(counting(page)).toBeVisible({ timeout: 15_000 });
      await page.reload();
      await count(page, 2);
      await count(sam.page, 3);
      for (const p of [page, sam.page]) await expect(p.getByTestId("tally")).toHaveCount(2);
      await sam.context.close();
    },
  );
});
