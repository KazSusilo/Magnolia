import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Fails the test if the current page has accessibility problems (WCAG 2.1 A/AA): low-contrast text,
 * unlabeled buttons or inputs, broken headings, missing language, and so on.
 * Call it on every new page or pop-up: `await expectAccessible(page)`.
 */
export async function expectAccessible(page: Page, { skip = [] as string[] } = {}) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .disableRules(skip)
    .analyze();

  const report = violations
    .map(
      (v) =>
        `- [${v.impact}] ${v.id}: ${v.help}\n    ${v.nodes.map((n) => n.target.join(" ")).join("\n    ")}`,
    )
    .join("\n");

  expect(violations, `Accessibility problems found:\n${report}`).toEqual([]);
}
