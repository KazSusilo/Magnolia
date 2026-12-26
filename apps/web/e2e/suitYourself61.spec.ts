import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expectAccessible } from "./a11y";
import {
  createBooth,
  expect,
  joinBooth,
  laptopSize,
  partnerContext,
  test,
  windowSize,
} from "./fixtures";

/**
 * #61 Suit Yourself part 2 in real browsers (tests written from docs/specs/59-suit-yourself.md P12–P16 before the
 * code): two people, real servers, the room's own shuffled deck. (Switched on for these tests by the preview switch,
 * as Colour Match was before it went live.) Only the who-won check rewrites what one browser is told (the room's
 * deck is random, so a finished game can't be played to on purpose); everything else is real play.
 *
 * #75 P1: the one @smoke test (start, a turn, who won) runs in every browser; the rest (@game) in Chrome only. The
 * opening and a turn are played at real speed (a whole game can't be played to on purpose); the others on the
 * test-only fast clock (#75 P3).
 */
test.use(laptopSize); // #84 P10: 1280 × 800 (on the iPhone lane, only the smoke and @phone tests, at its size)

async function together(page: Page, browser: Browser, size = { width: 1280, height: 800 }) {
  await windowSize(page, size);
  const code = await createBooth(page, "Alex");
  const context = await partnerContext(browser, size);
  const sam = { context, page: await context.newPage() };
  await joinBooth(sam.page, code, "Sam");
  await expect(page.getByTestId("room-status")).toHaveText("Sam is here!");
  return { code, sam };
}

/** Both pick Suit Yourself in the lobby and press Ready: the opening (a fresh deck) starts. */
async function inSuit(page: Page, browser: Browser, size?: { width: number; height: number }) {
  const t = await together(page, browser, size);
  const pick = (p: Page) => p.getByRole("radio", { name: /^Suit Yourself/ });
  for (const p of [page, t.sam.page]) await pick(p).click();
  // (#75 P9: Ready once the room has your pick, so it's a Ready for Suit Yourself, not for what was picked before.)
  for (const p of [page, t.sam.page]) await expect(pick(p)).toBeChecked();
  for (const p of [page, t.sam.page]) {
    await expect(p.getByRole("button", { name: "Ready" })).toBeEnabled();
    await p.getByRole("button", { name: "Ready" }).click();
  }
  // #75 P9: the game's own table (it has no settings screen): a Ready that didn't count fails here in seconds.
  for (const p of [page, t.sam.page]) await expect(bar(p)).toBeVisible({ timeout: 10_000 });
  return t;
}

/** P9, P14: who won's “How was your date?”, Lobby lilac and Again yellow. */
async function whoWon(p: Page) {
  await expect(p.getByText("How was your date?")).toBeVisible();
  await expect(p.getByRole("button", { name: "Lobby" })).toHaveAttribute("data-look", "lilac");
  await expect(p.getByRole("button", { name: "Again" })).toHaveAttribute("data-look", "yellow");
}
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
const bar = (p: Page) => p.getByTestId("sy-bar");
const myTurn = (p: Page) => bar(p).getByText("Your turn");

/** Waits for the first turn (after the opening); returns [whose turn it is, the other]. */
async function firstTurn(page: Page, sam: Page): Promise<[Page, Page]> {
  await expect(async () => {
    const a = await myTurn(page).count();
    const b = await myTurn(sam).count();
    expect(a + b).toBe(1);
  }).toPass({ timeout: 15_000 });
  return (await myTurn(page).count()) ? [page, sam] : [sam, page];
}

/** The choices that can be pressed now (the trial's). */
const choices = (p: Page) => p.getByTestId("sy-choices").getByRole("button");
const placeCards = (p: Page) => p.getByRole("list", { name: "The run" }).getByRole("img");
const usedTop = (p: Page) => p.getByTestId("sy-used").getByRole("img");
const labels = (l: ReturnType<Page["getByRole"]>) =>
  l.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));

/**
 * (Only for who won: what a browser is told says the game's over, Alex the winner, once `over()` says so. The room's
 * deck is random, so a finished game can't be played to on purpose.)
 */
async function overOnceAsked(target: Page | BrowserContext, over: () => boolean) {
  await target.routeWebSocket(/\/rooms\/.*\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      // (Only the room's JSON messages: its keep-alive "pong" is passed on as it is.)
      if (!over() || typeof m !== "string" || !m.startsWith("{")) return ws.send(m);
      const msg = JSON.parse(m) as {
        booth?: { suitYourself?: Record<string, unknown> | null };
      };
      const g = msg.booth?.suitYourself;
      if (g)
        msg.booth!.suitYourself = {
          ...g,
          outcome: "host",
          timer: null,
          run: ["Qh", "6c", "9d", "3s"],
        };
      ws.send(JSON.stringify(msg));
    });
  });
}

test.describe("#61 Suit Yourself, the screens", { tag: "@suit-yourself" }, () => {
  // (A game takes time: the 5.5 s opening, then each pick's animation.)
  test.describe.configure({ timeout: 120_000 });
  // (#75 Decision 4: Suit Yourself's real-speed play, in Chrome: its opening and a turn.)
  test(
    "P12–P15: the opening, then one person's turn; their pick's card shows on both screens; fits 1280 × 800",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inSuit(page, browser);
      for (const p of [page, sam.page]) {
        await expect(p.getByText("A fresh deck")).toBeVisible();
        await expect(bar(p).getByText("New game")).toBeVisible();
        expect(await fits(p)).toBe(true);
      }
      const [me, them] = await firstTurn(page, sam.page);
      // (#75 P8: the turn banner, fading in and out over 1.7 s, is checked fully shown: its real colours. First,
      // while it's still there.)
      await expectAccessible(me, { still: ".cs-banner" });
      const theirName = me === page ? "Alex" : "Sam";
      await expect(me.getByText("Red or black?")).toBeVisible();
      await expect(them.getByText(`${theirName} is choosing…`)).toBeVisible();
      await expect(bar(them).getByText(`${theirName}'s turn`)).toBeVisible();
      await expect(me.getByTestId("sy-camera-you")).toHaveAttribute("data-turn", "true");
      await expect(them.getByTestId("sy-camera-partner")).toHaveAttribute("data-turn", "true");
      await expect(me.getByTestId("sy-timer")).toBeVisible();
      for (const p of [me, them]) expect(await fits(p)).toBe(true);

      await me.getByRole("button", { name: /Red$/ }).click();
      // Their screen: the pick as the gold ring, then the card.
      await expect(them.getByRole("button", { name: /Red$/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      // Right: the card in place 1; wrong: on top of the used pile. The same card on both screens.
      await expect(async () => {
        const [mine, theirs] = [await labels(placeCards(me)), await labels(placeCards(them))];
        const [mineUsed, theirsUsed] = [await labels(usedTop(me)), await labels(usedTop(them))];
        expect(mine.length + mineUsed.length).toBeGreaterThan(0);
        expect(mine).not.toContain("A card, face down");
        expect(mine).toEqual(theirs);
        expect(mineUsed).toEqual(theirsUsed);
      }).toPass({ timeout: 8_000 });
      for (const p of [me, them]) expect(await fits(p)).toBe(true);
      await sam.context.close();
    },
  );

  // (#75 review: these two at real speed: on the fast clock a turn is 7.5 s, so a time-out could hand over the turn
  // or change the table while they wait, and they'd no longer be testing a miss or a reload.)
  test(
    "P13: a miss hands over: the banner and the bar change on both screens; the other person picks next",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inSuit(page, browser);
      let [me, them] = await firstTurn(page, sam.page);
      // Keep picking the first choice until the turn passes (a miss), at most 20 picks.
      let handedOver = false;
      for (let i = 0; i < 20 && !handedOver; i++) {
        await expect(choices(me).first()).toBeEnabled({ timeout: 10_000 });
        await choices(me).first().click();
        handedOver = await myTurn(them)
          .waitFor({ timeout: 6_000 })
          .then(() => true)
          .catch(() => false);
        // (A finished run gives the other a rebuttal: also a hand-over.)
      }
      expect(handedOver).toBe(true);
      await expect(them.locator(".cs-banner")).toHaveText(/Your (turn|rebuttal)/);
      await expect(bar(me).getByText(`${them === page ? "Alex" : "Sam"}'s turn`)).toBeVisible();
      await expect(them.getByTestId("sy-camera-you")).toHaveAttribute("data-turn", "true");
      [me, them] = [them, me];
      await expect(choices(me).first()).toBeEnabled({ timeout: 10_000 });
      await expect(choices(them).first()).toBeDisabled();
      await sam.context.close();
    },
  );

  test(
    "P8: a reload mid-game shows the table as it was (the run, the used pile, whose turn); no opening again",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inSuit(page, browser);
      const [me] = await firstTurn(page, sam.page);
      await choices(me).first().click();
      await page.waitForTimeout(4_000);
      const before = {
        run: await labels(placeCards(page)),
        used: await labels(usedTop(page)),
        bar: await bar(page).textContent(),
        left: await page.getByTestId("sy-deck").textContent(),
      };
      await page.reload();
      await expect(bar(page)).toBeVisible();
      await expect(page.getByText("A fresh deck")).toHaveCount(0);
      expect(await labels(placeCards(page))).toEqual(before.run);
      expect(await labels(usedTop(page))).toEqual(before.used);
      await expect(bar(page)).toHaveText(before.bar!);
      await expect(page.getByTestId("sy-deck")).toHaveText(before.left!);
      await sam.context.close();
    },
  );
});

test.describe("#61 Suit Yourself, on the fast clock (#75 P3)", { tag: "@suit-yourself" }, () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ fastClock: true });

  test(
    "#75 P1: smoke: two people start it, play a turn (its card on both screens), and reach who won, on both screens; P9, P14: who won fits 1280 × 800 with “How was your date?”; Lobby and Again (#84: folded in)",
    { tag: "@smoke" },
    async ({ page, browser }) => {
      let over = false;
      await overOnceAsked(page, () => over);
      const { sam } = await inSuit(page, browser);
      await overOnceAsked(sam.context, () => over);
      const [me] = await firstTurn(page, sam.page);
      await choices(me).first().click();
      // The card on both screens: in the run (right) or on the used pile (wrong), the same on both.
      await expect(async () => {
        const [mine, theirs] = [await labels(placeCards(page)), await labels(placeCards(sam.page))];
        const [mineUsed, theirsUsed] = [
          await labels(usedTop(page)),
          await labels(usedTop(sam.page)),
        ];
        expect(mine.length + mineUsed.length).toBeGreaterThan(0);
        expect(mine).toEqual(theirs);
        expect(mineUsed).toEqual(theirsUsed);
      }).toPass({ timeout: 8_000 });
      over = true;
      for (const p of [page, sam.page]) await p.reload();
      await expect(page.getByRole("heading", { name: "You win!" })).toBeVisible({
        timeout: 15_000,
      });
      await expect(sam.page.getByRole("heading", { name: "Alex wins!" })).toBeVisible({
        timeout: 15_000,
      });
      await whoWon(page);
      // (P9: fits 1280 × 800; on the iPhone lane this test is at the phone's size, where who won may scroll.)
      if (test.info().project.name !== "iphone") expect(await fits(page)).toBe(true);
      await sam.context.close();
    },
  );

  test(
    "P8: your partner away: the clock stands still",
    { tag: "@game" },
    async ({ page, browser }) => {
      const { sam } = await inSuit(page, browser);
      await firstTurn(page, sam.page);
      await sam.context.close();
      await expect(page.getByText(/Sam left/)).toBeVisible({ timeout: 15_000 });
      const label = await page.getByTestId("sy-timer").getAttribute("aria-label");
      await page.waitForTimeout(2_500);
      await expect(page.getByTestId("sy-timer")).toHaveAttribute("aria-label", label!);
    },
  );

  test(
    "P12: fits a 1200 × 800 screen too; P9, P14: who won fits it with “How was your date?”; Lobby and Again (#84: folded in)",
    { tag: "@game" },
    async ({ page, browser }) => {
      const size = { width: 1200, height: 800 };
      // (What Alex's browser is told says the game's over, Alex the winner, once asked: after the pick below.)
      let over = false;
      await overOnceAsked(page, () => over);
      const { sam } = await inSuit(page, browser, size);
      // (#84: on the fast clock "A fresh deck" is up for only about 0.75 s, less than a busy machine's gap between
      // steps (seen on CI), so it isn't waited for: the table fits from the start, through the opening if still on;
      // the opening itself is checked at real speed, above.)
      expect(await fits(page)).toBe(true);
      const [me, them] = await firstTurn(page, sam.page);
      for (const p of [me, them]) expect(await fits(p)).toBe(true);
      await choices(me).first().click();
      await me.waitForTimeout(1_000);
      for (const p of [me, them]) expect(await fits(p)).toBe(true);
      over = true;
      await page.reload();
      await expect(page.getByRole("heading", { name: "You win!" })).toBeVisible({
        timeout: 15_000,
      });
      await whoWon(page);
      expect(await fits(page)).toBe(true);
      await sam.context.close();
    },
  );

  for (const size of [
    { width: 900, height: 900 },
    { width: 390, height: 844 },
  ])
    test(
      `P12: narrower screens (${size.width} wide): the two cameras side by side, small, above the table`,
      { tag: "@game" },
      async ({ page, browser }) => {
        const { sam } = await inSuit(page, browser, size);
        // (#84: not "A fresh deck", up for only about 0.75 s on the fast clock: the cameras, there all game.)
        for (const id of ["sy-camera-you", "sy-camera-partner"])
          await expect(page.getByTestId(id)).toBeVisible();
        const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
        const you = await box("sy-camera-you");
        const partner = await box("sy-camera-partner");
        const table = (await page.getByRole("region", { name: "Suit Yourself" }).boundingBox())!;
        // Side by side on one row…
        expect(Math.abs(you.y - partner.y)).toBeLessThan(2);
        expect(you.x + you.width).toBeLessThanOrEqual(partner.x);
        // …small (no more than about a third of the screen's height each)…
        expect(you.height).toBeLessThanOrEqual(size.height / 3);
        expect(partner.height).toBeLessThanOrEqual(size.height / 3);
        // …with the table under them.
        expect(table.y).toBeGreaterThanOrEqual(you.y + you.height);
        await sam.context.close();
      },
    );

  // (#84 list 2: who won at 1280 × 800 is checked in the smoke above, and at 1200 × 800 in P12's 1200 test.)
});
