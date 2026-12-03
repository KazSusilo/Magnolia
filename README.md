# Magnolia

A platform for long-distance couples to do things together live, starting with a virtual photobooth.

> **Status:** project skeleton. The photobooth is the first feature being built.

## Stack

| Part                              | Tech                                                                                  | Hosted on                      |
| --------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------ |
| Website (`apps/web`)              | Next.js, React, TypeScript, Tailwind CSS                                              | Vercel                         |
| Realtime server (`apps/realtime`) | Cloudflare Worker + Durable Objects (one per room), WebSockets                        | Cloudflare                     |
| Shared code (`packages/shared`)   | Room codes, message schemas (Zod), abuse limits                                       | Used by both apps              |
| Video / audio                     | WebRTC, peer-to-peer between the two browsers (Cloudflare TURN as the fallback relay) | Doesn't go through our servers |

The realtime server only introduces the two browsers to each other and keeps shared state in sync (who's in the room, countdowns, and so on). Video, audio and photos go directly between the browsers.

## Docs

| Doc                                  | What's in it                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| [`docs/DESIGN.md`](docs/DESIGN.md)   | Architecture, MVP scope, hosting/costs, and every decision with the alternatives |
| [`docs/DEVLOG.md`](docs/DEVLOG.md)   | Everything we've done, step by step, with how to show each step on camera        |
| [`docs/TESTING.md`](docs/TESTING.md) | When to write tests and when a change counts as tested enough                    |
| [`SECURITY.md`](SECURITY.md)         | Threat model, protections, how to report a vulnerability                         |
| [`docs/progress/`](docs/progress/)   | Screenshots of every PR                                                          |

## Project layout

```
apps/
  web/              Next.js website
    src/app/        Pages (App Router)
    src/components/ UI components (+ *.test.tsx next to them)
    e2e/            Playwright end-to-end tests
  realtime/         Cloudflare Worker
    src/index.ts    HTTP routes
    src/room.ts     Room Durable Object (one per room code)
    test/           Integration tests (run in the real Workers runtime)
packages/
  shared/           Code used by both apps
    src/limits.ts   All abuse guardrail numbers in one place
```

## First-time setup

1. Install **Node.js 24** ([nodejs.org](https://nodejs.org), or `nvm install` in this folder).
2. Enable pnpm (it ships with Node; this is one-time):
   ```bash
   corepack enable
   ```
3. Install dependencies:
   ```bash
   pnpm install
   ```
4. Install the browsers used by end-to-end tests (one-time, ~300 MB):
   ```bash
   pnpm --filter @magnolia/web exec playwright install chromium firefox webkit
   ```
5. Create the realtime server's local settings (one-time):

   ```bash
   cp apps/realtime/.dev.vars.example apps/realtime/.dev.vars
   ```

   This file is git-ignored. It holds the allowed website origins, a local hash salt, and Cloudflare's
   official **always-pass Turnstile test key**. Without it the server refuses every request (it fails closed
   rather than running unprotected).

   The website needs no setup locally: it defaults to the local realtime server and Cloudflare's always-pass
   Turnstile **site** key. To override, copy `apps/web/.env.example` to `apps/web/.env.local`. A production
   build has no defaults: both values must be set when building, or booths show "not set up".

## Running the app locally

```bash
pnpm dev
```

This starts both apps:

- Website: http://127.0.0.1:3000
- Realtime server: http://127.0.0.1:8787 (check it at http://127.0.0.1:8787/health)

Both only listen on your own machine (`127.0.0.1`), so nobody else on your network can reach them.

## Testing

### Automated tests (run on every push and pull request)

GitHub Actions runs all of these automatically (see `.github/workflows/ci.yml`). You'll see a ✅ or ❌ on each commit and PR, and a **coverage table** on each PR's checks summary page. To run them yourself:

| Command              | What it runs                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm test`          | Unit + component tests (Vitest) and realtime-server integration tests (Workers runtime)         |
| `pnpm test:coverage` | The same, plus a coverage report. Fails if coverage drops below the minimums                    |
| `pnpm test:e2e`      | End-to-end + accessibility tests in Chrome, Firefox, Safari (WebKit) and an iPhone-sized Safari |
| `pnpm lint`          | Code-quality rules (ESLint)                                                                     |
| `pnpm typecheck`     | TypeScript type errors                                                                          |
| `pnpm format`        | Auto-formats all files (Prettier). `pnpm format:check` only checks                              |
| `pnpm check`         | Everything above except e2e (with coverage), the quickest way to check before you push          |

Handy extras:

- `pnpm test:e2e --project=webkit`: run the browser tests in just one browser (`chromium`, `firefox`, `webkit`, `iphone`).
- `pnpm --filter @magnolia/web test:e2e:ui`: opens Playwright's visual runner so you can watch each step.
- `pnpm --filter @magnolia/shared exec vitest`: re-runs one package's tests as you save (watch mode).
- After `pnpm test:coverage`, open `apps/web/coverage/index.html` (or any package's) to see exactly which lines aren't tested.

**When to add tests and how we decide something is tested enough:** see [docs/TESTING.md](docs/TESTING.md).

### Manual testing

1. Run `pnpm dev`.
2. Open http://127.0.0.1:3000 in a **normal** window and an **incognito** window (or two different browsers). Each acts as one person.
3. Create a booth in one window and join it from the other with the code (or open the link).
4. Try leaving, reloading, closing a tab and using **Rejoin**, and (as the host) **Refresh room**.

`pnpm test:e2e` starts its own copies of both servers on other ports (3100 and 8788), so it works whether or
not `pnpm dev` is running.

**Testing on a phone:** your phone can't reach `127.0.0.1` on your computer, and browsers only allow camera access over HTTPS. When you need this, ask for a temporary tunnel link. It makes your dev server reachable from the internet while it's running, so only start it when you're testing and stop it afterwards.

## Abuse guardrails

All limits live in [`packages/shared/src/limits.ts`](packages/shared/src/limits.ts). They're layered: a
Turnstile bot check on creating rooms; limits a normal person might see counted **per device** (an anonymous
random ID in the browser), so people sharing a network don't affect each other; and a generous hidden
**per-IP backstop** (IPv6 grouped by /64). Details and reasoning: [`docs/DESIGN.md`](docs/DESIGN.md) §8.

### Realtime server API

| Endpoint                  | Purpose                                                                                                                                                                       | Protections                                                                                                                                                        |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health`             | Liveness                                                                                                                                                                      | none (cheap, reveals nothing)                                                                                                                                      |
| `POST /rooms`             | Create a room → `{ code, seatKey }` (the host's seat key; keep it in this browser only)                                                                                       | Origin check · Turnstile · 30/device/day · 2,000/IP/day                                                                                                            |
| `POST /rooms/:code/check` | Can I join? → `open` / not found (attempts left) / full / blocked                                                                                                             | Origin check · 5 wrong codes per device then a 15-min block · per IP per 10 min: up to 50 free, 50–200 need a Turnstile check (`challenge-required`), 200+ blocked |
| `GET /rooms/:code/ws`     | Join (WebSocket). Send `hello` first (name + seat key if you have one); a key returns you to your seat, no key gives you an empty seat and a new key; host can `refresh-room` | A successful check gives a 2-minute join pass; without one, same as check · 30 connections/IP/min · max 2 people · 20 msgs/s (burst 50) · 16 KB messages           |

## Security

See [`SECURITY.md`](SECURITY.md) for the threat model, which protections are in place, when to revisit it, and how to report a vulnerability. Automated checks:

- **CodeQL** scans the code on every PR and weekly (results: Security → Code scanning).
- **Dependabot** opens PRs for vulnerable or outdated dependencies.
- **Secret scanning + push protection** blocks pushes that contain API keys or passwords.

Every PR uses a template with a security checklist (`.github/pull_request_template.md`).

## Git workflow

- **`main`** is what's live. Never commit unfinished work straight to it.
- **Every change gets its own branch and pull request (PR):**
  ```bash
  git checkout main && git pull         # start from the latest main
  git checkout -b feat/photobooth-lobby # new branch for the change
  # ...make changes...
  git add -A
  git commit -m "feat: add photobooth lobby"
  git push -u origin feat/photobooth-lobby
  ```
  Then open the PR on GitHub, wait for CI to pass, review the changes, and click **Merge**.
- **Commit messages** follow [Conventional Commits](https://www.conventionalcommits.org): `feat: ...` (new feature), `fix: ...` (bug fix), `chore: ...` / `docs: ...` / `test: ...` / `refactor: ...` (everything else). Version numbers are calculated from these.
- Useful commands: `git status` (what changed), `git log --oneline` (history), `git diff` (see exact changes), `git switch main` (go back to main).

## Versions and releases

Versions follow [Semantic Versioning](https://semver.org) (`MAJOR.MINOR.PATCH`) and are handled by [release-please](https://github.com/googleapis/release-please):

1. Each time something merges into `main`, release-please updates an open PR called **"chore: release x.y.z"**. It contains the next version number and a `CHANGELOG.md` entry built from the commit messages.
2. When you want to cut a release, merge that PR. It tags the commit (e.g. `v0.2.0`) and publishes a GitHub Release.

While we're pre-1.0, `feat:` bumps `0.1.0 → 0.2.0` and `fix:` bumps `0.2.0 → 0.2.1`. **v1.0.0** marks the MVP.

> One-time GitHub setting release-please needs: **Settings → Actions → General → Workflow permissions →** select "Read and write permissions" and tick "Allow GitHub Actions to create and approve pull requests".
