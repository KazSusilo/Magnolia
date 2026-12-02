# Testing

How Magnolia is tested, when to add tests, and how we decide a change is tested enough.
(How to _run_ the tests is in the [README](../README.md#testing).)

## When tests run

| When                  | Who / what                                 | What runs                                                                                        |
| --------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| While building        | Developer                                  | Tests for the code being changed, re-run as you go                                               |
| Before pushing        | Developer                                  | `pnpm check` (format, lint, types, all unit/integration tests with coverage) and `pnpm test:e2e` |
| Every PR push         | GitHub Actions                             | The same, on a clean machine, in 4 browsers, plus CodeQL                                         |
| Every merge to `main` | GitHub Actions                             | The same again, plus CodeQL on `main`                                                            |
| Ongoing               | Dependabot, CodeQL weekly, secret scanning | Vulnerable dependencies, new security rules, leaked keys                                         |
| Before merging        | A human                                    | Using the running app: does it look and feel right?                                              |

## Kinds of tests

| Kind              | Tool                                         | Checks                                       | Lives in                             |
| ----------------- | -------------------------------------------- | -------------------------------------------- | ------------------------------------ |
| **Unit**          | Vitest                                       | One function on its own                      | `*.test.ts` next to the code         |
| **Component**     | Vitest + Testing Library (jsdom)             | One piece of UI and how it behaves           | `*.test.tsx` next to the component   |
| **Integration**   | Vitest in the real Workers runtime           | The realtime server and its Durable Objects  | `apps/realtime/test/`                |
| **End-to-end**    | Playwright (Chrome, Firefox, Safari, iPhone) | Real browsers clicking through the app       | `apps/web/e2e/`                      |
| **Accessibility** | axe (inside Playwright)                      | Contrast, labels, keyboard use (WCAG 2.1 AA) | `apps/web/e2e/accessibility.spec.ts` |
| **Static**        | TypeScript, ESLint, CodeQL                   | Type errors, code smells, security patterns  | runs on every check                  |

## When to write a test

1. **New behavior someone relies on → a test that fails if it breaks.** Use the lowest level that can prove it:
   logic → unit; one screen's behavior → component; a journey across pages or the server → e2e / integration.
2. **Every bug → first a test that reproduces it, then the fix.**
3. **Every rule or security boundary → test both sides and the attack.** E.g. the 30th room is allowed, the 31st
   is blocked, and a forged request is rejected.
4. **Every user journey → one e2e happy path plus its main failure paths.**
5. **New page or pop-up → add it to `accessibility.spec.ts`.**
6. **Don't test:** styling details (humans review those), third-party libraries, things TypeScript already guarantees.

## Is it tested enough? (every PR)

A PR is tested enough when **all** of these are true:

1. Every acceptance criterion in the PR description has a test next to it (the table in the PR template).
2. Coverage didn't drop below the minimums, and any untested lines are deliberate (CI's coverage summary).
3. Risky code (input, server, limits, secrets) has "should be blocked" and abuse tests.
4. E2E passes in all four browsers.
5. The accessibility scan passes for any new or changed page.
6. A human has used the change in the running app.

Coverage minimums live in each package's `vitest.config.ts`. Raise them when coverage improves; never lower
them to make a PR pass without saying why in the PR.

## Known gaps and when they get covered

| Gap                                        | Covered by                               | When                      |
| ------------------------------------------ | ---------------------------------------- | ------------------------- |
| Two people in a room at once               | Two browser contexts in one e2e test     | Joining PR                |
| Real camera / video                        | Browsers' fake camera in e2e             | Video PR                  |
| Layouts changing by accident               | Screenshot comparison tests              | Once the booth UI settles |
| Real iPhones, mobile data, strict networks | Manual release checklist on real devices | Before v1.0               |
| Many users at once                         | Load test against the realtime server    | Before v1.0               |
| Attacks on the live site                   | OWASP ZAP scan + manual attack pass      | Deploy PR                 |
| Bugs nobody thought of                     | Error monitoring in production           | At launch                 |
