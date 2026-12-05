## What

<!-- What does this PR do, and why? -->

**Spec:** `docs/specs/<PR#>-<name>.md` (agreed before the tests; promises P1, P2…)

## Acceptance criteria → tests

<!-- Every promise in the spec, and the test that proves it. A row without a test needs a reason. -->

| Behavior | Test |
| -------- | ---- |
|          |      |

## How it was tested

See [docs/TESTING.md](../docs/TESTING.md) for when a change counts as tested enough.

- [ ] `pnpm check` passes (format, lint, typecheck, unit/integration tests, coverage minimums)
- [ ] `pnpm test:e2e` passes (Chrome, Firefox, Safari, iPhone)
- [ ] New or changed pages are in `accessibility.spec.ts`
- [ ] Checked on desktop and phone (if it changes the UI)
- [ ] **5-question review** done (see [TESTING.md](../docs/TESTING.md#the-5-question-review-every-pr-that-touches-the-server-limits-or-rooms)): cost · finding things · bothering the partner · growth · many at once. Findings fixed or listed as accepted risks
- [ ] Risky code mutation-tested (deliberate bugs → a test fails)
- [ ] Repo-wide security alerts: CodeQL \_\_ · Dependabot \_\_ · secret scanning \_\_ · `pnpm audit` clean

## Ready to merge?

See [TESTING.md › Ready to merge?](../docs/TESTING.md#ready-to-merge): promises tested · tried it yourself · checks green · mutation-tested · reviews done · gaps written down · 0 alerts · docs updated.

## Docs

- [ ] Spec in [`docs/specs/`](../docs/specs/) matches what shipped (status, Changes log, test plan)
- [ ] [`docs/DEVLOG.md`](../docs/DEVLOG.md) entry added (what, why, visible?, how to show it on camera, story beat)
- [ ] Screenshots in `docs/progress/<PR#>-<name>/` (if it changes the UI)
- [ ] [`docs/DESIGN.md`](../docs/DESIGN.md) updated if an architecture or product decision changed

## Security impact: none / low / high

<!-- Pick one and say why in a sentence. -->

Does this PR touch any of these? If yes, it needs abuse tests, an update to SECURITY.md, and a security review before merging.

- [ ] User input (forms, room codes, messages)
- [ ] Server endpoints or the realtime server
- [ ] Rooms, codes, or rate limits
- [ ] Secrets or API keys
- [ ] Camera, microphone, or photos
- [ ] Storing data
- [ ] A new third-party service
- [ ] Deploy or hosting configuration
