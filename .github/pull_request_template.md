## What

<!-- What does this PR do, and why? -->

## Acceptance criteria → tests

<!-- Every behavior this PR promises, and the test that proves it. A row without a test needs a reason. -->

| Behavior | Test |
| -------- | ---- |
|          |      |

## How it was tested

See [docs/TESTING.md](../docs/TESTING.md) for when a change counts as tested enough.

- [ ] `pnpm check` passes (format, lint, typecheck, unit/integration tests, coverage minimums)
- [ ] `pnpm test:e2e` passes (Chrome, Firefox, Safari, iPhone)
- [ ] New or changed pages are in `accessibility.spec.ts`
- [ ] Checked on desktop and phone (if it changes the UI)
- [ ] Repo-wide security alerts: CodeQL \_\_ · Dependabot \_\_ · secret scanning \_\_ · `pnpm audit` clean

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
