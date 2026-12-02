# Security

## Reporting a vulnerability

Please **don't open a public issue**. Report it privately through
[GitHub's private vulnerability reporting](https://github.com/KazSusilo/Magnolia/security/advisories/new)
(Security tab → "Report a vulnerability"). You'll get a reply as soon as possible.

Only the latest version (`main`) is supported.

## How Magnolia stays secure

Nobody can prove an app is 100% secure. Instead, we list what's at risk, defend each risk in proportion,
and test the defenses. This file is updated whenever a PR changes the picture (see "When to update this file").

### Current exposure (pre-launch)

- No accounts, no stored user data, no payments.
- Video, audio and photos go **directly between the two browsers** (WebRTC), not through our servers.
- The realtime server only introduces the two browsers to each other and keeps shared state (who's in the room, countdowns) in sync.
- Not deployed publicly yet. Dev servers listen on `127.0.0.1` only.

### Threat model

| What's at risk                | Example attack                                                         | Defense                                                                                                                                                             | Status                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Room privacy**              | Guessing a code to join a stranger's call                              | 6-character codes (~1 billion combinations), wrong-code lockout, max 2 people per room                                                                              | Codes ✅ · room cap ✅ · lockout ⏳ (rooms PR)                                             |
| **Free tier / cost**          | Scripts spamming rooms or connections, abusing the TURN relay          | Rate limits, Cloudflare Turnstile bot check, monthly TURN cutoff, short-lived TURN credentials only for room members                                                | Limits defined in `packages/shared/src/limits.ts` ✅ · enforcement ⏳ (rooms + deploy PRs) |
| **TURN secret key**           | Key leaking to the browser or the repo                                 | Key stays server-side, `.gitignore` for env files, secret scanning + push protection                                                                                | Scanning ✅ · key handling ⏳ (deploy PR)                                                  |
| **Users' browsers (XSS)**     | Injecting a script into the page                                       | React escapes text by default (no `dangerouslySetInnerHTML`), Content-Security-Policy and other security headers at deploy                                          | React ✅ · headers ⏳ (deploy PR)                                                          |
| **Messages between partners** | A modified client sending oversized or malformed messages/photos       | Every message validated with a Zod schema, 16 KB server message cap, 5 MB photo cap, photos only accepted during capture                                            | Server validation ✅ · photo checks ⏳ (capture PR)                                        |
| **Users' IP addresses**       | A direct WebRTC connection reveals each partner's IP to the other      | Acceptable between partners; documented in the privacy notice. Can force relay-only if ever needed                                                                  | Accepted risk, privacy note ⏳ (deploy PR)                                                 |
| **Dependencies**              | A package we use has a known vulnerability                             | Dependabot alerts + security update PRs, weekly grouped updates, `pnpm audit`, pnpm overrides to force patched transitive versions                                  | ✅                                                                                         |
| **Our own code**              | Common insecure patterns                                               | CodeQL (security-extended queries) on every PR and weekly                                                                                                           | ✅                                                                                         |
| **Leaked secrets**            | Accidentally committing an API key                                     | GitHub secret scanning + push protection                                                                                                                            | ✅                                                                                         |
| **Workflows (supply chain)**  | A workflow with too many permissions, or a hijacked third-party action | Read-only default token, per-workflow least-privilege permissions, third-party actions pinned to commit SHAs (Dependabot updates them), CodeQL scans workflow files | ✅                                                                                         |

### Layers

1. **Design**: the threat model above.
2. **Automated scanning**: Dependabot, CodeQL, secret scanning.
3. **Per-PR checklist**: the PR template flags security-relevant changes.
4. **Secure code + abuse tests**: rate limits and input validation, with tests that deliberately try to break them.
5. **Security review** of high-impact PRs before merging.
6. **Hardening at deploy**: HTTPS, security headers, Cloudflare firewall rules, usage alerts, an automated OWASP ZAP baseline scan.
7. **Pre-launch attack pass** before v1.0: try to join other rooms, flood the server, steal TURN credentials, check headers (Mozilla Observatory).

### When to update this file

**On any PR that touches:** user input · server endpoints / the realtime server · rooms, codes, or limits ·
secrets or API keys · camera, microphone, or photos · storing data · a new third-party service · deploy or hosting configuration.

**At these milestones, review the whole file:**

- Going on the public internet (first deploy)
- v1.0 launch
- Adding accounts or storing any user data
- Taking payments
