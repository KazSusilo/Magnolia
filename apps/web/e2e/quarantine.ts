/**
 * #84 P4: the quarantine, an escape hatch for a flaky browser test that can't be fixed at its cause right away.
 *
 * A test listed here doesn't run in the required browser jobs (it shows there as skipped, with its issue); CI runs it
 * in a separate job that isn't required, five times over with no retries, so how flaky it is keeps being measured.
 * `src/quarantine84.test.ts` (in `pnpm check`) fails every PR once an entry is past its expiry, if an expiry is more
 * than 7 days after the day it was added, if a date is in the future or malformed, if the issue isn't one of this
 * repo's, or if the test named isn't one Playwright lists. When to use it, and why never for longer: docs/TESTING.md
 * ("The quarantine").
 *
 * Empty unless a test is in it, and empty when a PR that fixes it merges.
 */
export interface Quarantined {
  /** The test, as Playwright names it: its file and titles, joined by " › " (e.g. "rooms.spec.ts › P1–P3: … › …"). */
  test: string;
  /** The issue tracking its fix: https://github.com/KazSusilo/Magnolia/issues/<n>. */
  issue: string;
  /** The day it was put here (YYYY-MM-DD, UTC). */
  added: string;
  /** The last day it may stay (YYYY-MM-DD, UTC): at most 7 days after `added`. */
  expires: string;
}

export const QUARANTINE: Quarantined[] = [];

/** At most this many days between being added and expiring. */
export const MAX_DAYS = 7;
const ISSUE = /^https:\/\/github\.com\/KazSusilo\/Magnolia\/issues\/[1-9]\d*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A test's id, as in `test` above, from Playwright's title path (file first). */
export function testId(titlePath: readonly string[]): string {
  return titlePath.join(" › ");
}

/** The entry for this test, if it's quarantined. */
export function quarantined(
  titlePath: readonly string[],
  list: readonly Quarantined[] = QUARANTINE,
): Quarantined | undefined {
  const id = testId(titlePath);
  return list.find((q) => q.test === id);
}

const dayNumber = (d: string) => {
  if (!DAY.test(d)) return NaN;
  const ms = Date.parse(`${d}T00:00:00Z`);
  // (A real calendar day: 2026-02-30 parses to another day.)
  return new Date(ms).toISOString().slice(0, 10) === d ? ms / 86_400_000 : NaN;
};

/** What's wrong with the list on `today` (YYYY-MM-DD, UTC), given every test id Playwright lists. Empty: nothing. */
export function quarantineProblems(
  list: readonly Quarantined[],
  today: string,
  known: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  const now = dayNumber(today);
  const seen = new Set<string>();
  for (const q of list) {
    const where = `"${q.test}"`;
    const added = dayNumber(q.added);
    const expires = dayNumber(q.expires);
    if (Number.isNaN(added)) problems.push(`${where}: added "${q.added}" isn't a day (YYYY-MM-DD)`);
    if (Number.isNaN(expires))
      problems.push(`${where}: expires "${q.expires}" isn't a day (YYYY-MM-DD)`);
    if (!ISSUE.test(q.issue))
      problems.push(`${where}: "${q.issue}" isn't one of this repo's issues`);
    if (!known.has(q.test)) problems.push(`${where}: no such test (renamed or gone?)`);
    if (seen.has(q.test)) problems.push(`${where}: listed twice`);
    seen.add(q.test);
    if (!Number.isNaN(added) && added > now) problems.push(`${where}: added in the future`);
    if (!Number.isNaN(added) && !Number.isNaN(expires)) {
      if (expires < added) problems.push(`${where}: expires before it was added`);
      if (expires - added > MAX_DAYS)
        problems.push(
          `${where}: expires ${expires - added} days after it was added (at most ${MAX_DAYS})`,
        );
    }
    if (!Number.isNaN(expires) && now > expires)
      problems.push(`${where}: expired on ${q.expires}: fix it, or take it out (see ${q.issue})`);
  }
  return problems;
}
