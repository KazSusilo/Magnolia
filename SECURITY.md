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
- The server is a public, anonymous API (no login by design). It's protected by an origin allow-list, a Turnstile bot
  check, layered rate limits, and it **fails closed** if any required setting is missing. Endpoints are listed in the README.
- The only personal data the server handles is the optional display name, held in memory for the duration of a
  session and shown to the partner. Rate limits store only salted SHA-256 hashes of IPs and device IDs.
- Not deployed publicly yet. Dev servers listen on `127.0.0.1` only. Local development uses Cloudflare's public
  always-pass Turnstile test key; production must use the real secret key.

### Threat model

| What's at risk                          | Example attack                                                         | Defense                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Status                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Room privacy**                        | Guessing a code to join a stranger's call                              | 6-character codes (~1 billion combinations); only server-created rooms can be joined; 5 wrong codes per device then a 15-min block (a correct code can't bypass it); per IP per 10 min: 50 free, then each check needs a Turnstile check up to 200, then blocked, counted atomically before the lookup so bursts can't exceed it; WebSocket joins need a one-time join pass from a check, so they can't be used to guess around the challenge; IPv6 grouped by /64; max 2 people, enforced inside the room (race-safe) | ✅ (rooms PR)                                                                        |
| **Free tier / cost**                    | Scripts spamming rooms or connections, abusing the TURN relay          | Turnstile bot check on create (fails closed); 30 rooms/device/day, 2,000/IP/day; 30 connections/IP/min; 20 msgs/s (burst 50), 16 KB messages; empty rooms close after 10 min, sessions after 8 h; monthly TURN cutoff, short-lived TURN credentials                                                                                                                                                                                                                                                                    | Server limits ✅ (rooms PR) · Turnstile widget ⏳ (website PR) · TURN ⏳ (deploy PR) |
| **Calling our server from other sites** | Another website using our API from its pages                           | Exact-match origin allow-list; requests without an Origin refused; CORS only for allowed origins. (Non-browser scripts can fake Origin, so the limits above still apply.)                                                                                                                                                                                                                                                                                                                                              | ✅ (rooms PR)                                                                        |
| **Visitor privacy**                     | Learning who uses Magnolia from stored data                            | IPs and device IDs hashed with a secret salt (and a kind prefix) before use as rate-limit keys; counters delete themselves after expiry; error responses are fixed text                                                                                                                                                                                                                                                                                                                                                | ✅ (rooms PR)                                                                        |
| **TURN secret key**                     | Key leaking to the browser or the repo                                 | Key stays server-side, `.gitignore` for env files, secret scanning + push protection                                                                                                                                                                                                                                                                                                                                                                                                                                   | Scanning ✅ · key handling ⏳ (deploy PR)                                            |
| **Users' browsers (XSS)**               | Injecting a script into the page                                       | React escapes text by default (no `dangerouslySetInnerHTML`), Content-Security-Policy and other security headers at deploy                                                                                                                                                                                                                                                                                                                                                                                             | React ✅ · headers ⏳ (deploy PR)                                                    |
| **Messages between partners**           | A modified client sending oversized or malformed messages/photos       | Every message validated with a Zod schema, 16 KB server message cap, 5 MB photo cap, photos only accepted during capture                                                                                                                                                                                                                                                                                                                                                                                               | Server validation ✅ · photo checks ⏳ (capture PR)                                  |
| **Users' IP addresses**                 | A direct WebRTC connection reveals each partner's IP to the other      | Acceptable between partners; documented in the privacy notice. Can force relay-only if ever needed                                                                                                                                                                                                                                                                                                                                                                                                                     | Accepted risk, privacy note ⏳ (deploy PR)                                           |
| **Dependencies**                        | A package we use has a known vulnerability                             | Dependabot alerts + security update PRs, weekly grouped updates, `pnpm audit`, pnpm overrides to force patched transitive versions                                                                                                                                                                                                                                                                                                                                                                                     | ✅                                                                                   |
| **Our own code**                        | Common insecure patterns                                               | CodeQL (security-extended queries) on every PR and weekly                                                                                                                                                                                                                                                                                                                                                                                                                                                              | ✅                                                                                   |
| **Leaked secrets**                      | Accidentally committing an API key                                     | GitHub secret scanning + push protection                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | ✅                                                                                   |
| **Workflows (supply chain)**            | A workflow with too many permissions, or a hijacked third-party action | Read-only default token, per-workflow least-privilege permissions, third-party actions pinned to commit SHAs (Dependabot updates them), CodeQL scans workflow files                                                                                                                                                                                                                                                                                                                                                    | ✅                                                                                   |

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
