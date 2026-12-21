import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Fails the test if the current page has accessibility problems (WCAG 2.1 A/AA): low-contrast text,
 * unlabeled buttons or inputs, broken headings, missing language, and so on.
 * Call it on every new page or pop-up: `await expectAccessible(page)`.
 */
export async function expectAccessible(
  page: Page,
  { skip = [] as string[], still }: { skip?: string[]; still?: string } = {},
) {
  // #75 P8: something fading in and out (e.g. Suit Yourself's turn banner, `still: ".cs-banner"`) is held at the
  // middle of its animation, fully shown, while it's checked: its real colours, never a blend with what's behind.
  // (Nothing to hold, the thing gone or done, fails: a check that checked nothing mustn't pass.)
  if (still) {
    const held = await page.evaluate((selector) => {
      let n = 0;
      for (const el of document.querySelectorAll(selector))
        for (const a of el.getAnimations()) {
          const t = a.effect?.getComputedTiming();
          a.pause();
          if (typeof t?.duration === "number") a.currentTime = t.duration / 2;
          n++;
        }
      return n;
    }, still);
    expect(held, `nothing animating matches ${still} to hold while it's checked`).toBeGreaterThan(
      0,
    );
  }
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .disableRules(skip)
    .analyze();
  if (still)
    await page.evaluate((selector) => {
      for (const el of document.querySelectorAll(selector))
        for (const a of el.getAnimations()) a.play();
    }, still);

  const report = violations
    .map(
      (v) =>
        `- [${v.impact}] ${v.id}: ${v.help}\n    ${v.nodes.map((n) => n.target.join(" ")).join("\n    ")}`,
    )
    .join("\n");

  expect(violations, `Accessibility problems found:\n${report}`).toEqual([]);
}
