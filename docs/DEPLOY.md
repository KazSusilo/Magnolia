# Deploying Magnolia

Both parts run on Cloudflare's free plan, with no card: the **website** (static files, `apps/web`) and the
**realtime server** (a Worker with Durable Objects, `apps/realtime`). No domain yet, so both use free `workers.dev`
addresses. Secrets are typed into Cloudflare's tools by you, never pasted into chat or committed.

| Part            | Address                                           | Settings it needs                                                                           |
| --------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Website         | `https://magnolia.<account>.workers.dev`          | at build time: the server's address, the bot check's site key                               |
| Realtime server | `https://magnolia-realtime.<account>.workers.dev` | secrets: the salt, the bot check's secret, the website's address, (later) the analytics key |

`<account>` is your account's workers.dev name, chosen once (Cloudflare dashboard → Workers & Pages → your
subdomain).

## The dashboard way (used for the first deploy, 2026-12-13)

Everything is done in Cloudflare's dashboard; Cloudflare builds and deploys each part from GitHub by itself on every
merge to `main` ("Workers Builds": free, 3,000 build minutes a month).

1. **Your workers.dev name:** Workers & Pages → Subdomain → set it (it's in every address; changing it later means
   updating the three settings that hold the addresses).
2. **The bot check:** Turnstile → Add widget → name `Magnolia`, hostnames `magnolia.<account>.workers.dev` and
   `magnolia-staging.<account>.workers.dev`, mode Managed → note the site key (public); keep the secret key.
3. **The server:** Workers & Pages → Create → Import a repository → this repo (GitHub access: only this repository):

   | Field             | Value                                                                   |
   | ----------------- | ----------------------------------------------------------------------- |
   | Project name      | `magnolia-realtime` (must match `apps/realtime/wrangler.jsonc`)         |
   | Build command     | `cd ../.. && pnpm install --frozen-lockfile`                            |
   | Deploy command    | `pnpm exec wrangler deploy`                                             |
   | Preview builds    | off (Durable Objects can't have preview addresses; staging is separate) |
   | Cloudflare Access | off (the server is public and protects itself)                          |
   | Path              | `apps/realtime`                                                         |
   | Variables (plain) | `PNPM_VERSION=10.34.9`, `NODE_VERSION=24`, `SKIP_DEPENDENCY_INSTALL=1`  |

   Check `https://magnolia-realtime.<account>.workers.dev/health` says `{"ok":true}`.

4. **Its secrets:** magnolia-realtime → Settings → Variables and Secrets → Add, Production, **Secret on** for each:
   `IP_HASH_SALT` (paste from `openssl rand -hex 32 | pbcopy` in your own Terminal; no new line), `TURNSTILE_SECRET_KEY`,
   `ALLOWED_ORIGINS` (`https://magnolia.<account>.workers.dev`, no trailing `/`).
5. **The website:** Create → Import a repository → this repo:

   | Field                         | Value                                                                                                                                                                                                                        |
   | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Project name                  | `magnolia` (must match `apps/web/wrangler.jsonc`)                                                                                                                                                                            |
   | Build command                 | `cd ../.. && pnpm install --frozen-lockfile && pnpm --filter @magnolia/web exec next build`                                                                                                                                  |
   | Deploy command                | `pnpm exec wrangler deploy`                                                                                                                                                                                                  |
   | Preview builds / Access       | off / off                                                                                                                                                                                                                    |
   | Path                          | `apps/web`                                                                                                                                                                                                                   |
   | Variables (plain: all public) | `PNPM_VERSION=10.34.9`, `NODE_VERSION=24`, `SKIP_DEPENDENCY_INSTALL=1`, `NEXT_PUBLIC_REALTIME_URL=https://magnolia-realtime.<account>.workers.dev`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY=<site key>`, `NEXT_TELEMETRY_DISABLED=1` |

   This is the step that makes Magnolia public.

6. **The brake:** My Profile → API Tokens → Create Token → one permission, **Account Analytics: Read**, no expiry, no
   IP filter. Check it with `node apps/realtime/scripts/check-analytics.mjs`, then add `CF_ACCOUNT_ID` and
   `CF_ANALYTICS_TOKEN` to magnolia-realtime as Secrets.
7. **Test** a whole date on two phones before sharing the link (see "After each deploy: check" below).

Measured on the first deploy: the free plan accepts the flood limits (`ratelimits`); the brake's query works with
the account's analytics.

## The terminal way

All commands run from the repo's top folder.

## Once

1. **Log in from the terminal** (opens your browser; the callback is on your own machine only):
   `pnpm --filter @magnolia/realtime exec wrangler login`
2. **The bot check (Turnstile):** Cloudflare dashboard → Turnstile → Add widget. Hostnames (exact, no wildcards,
   up to 10): `magnolia.<account>.workers.dev` and `magnolia-staging.<account>.workers.dev`. Mode: Managed. Note the
   **site key** (public) and keep the **secret key** for step 4.
3. **The realtime server, first deploy:** `pnpm --filter @magnolia/realtime exec wrangler deploy`. It refuses
   every request ("not configured") until step 4: it fails closed.
   - If Cloudflare refuses the `ratelimits` setting on the free plan, remove those blocks from
     `apps/realtime/wrangler.jsonc` (both, and in `env.staging`) and deploy again: the #40 limits still hold; write
     it down in the #44 spec's Changes.
4. **Its secrets** (each command asks you to type the value; nothing is shown or saved here):
   - `openssl rand -hex 32 | pnpm --filter @magnolia/realtime exec wrangler secret put IP_HASH_SALT`
     (a random salt; nobody, not even you, needs to see it)
   - `pnpm --filter @magnolia/realtime exec wrangler secret put TURNSTILE_SECRET_KEY` (the widget's secret key)
   - `pnpm --filter @magnolia/realtime exec wrangler secret put ALLOWED_ORIGINS`
     (type `https://magnolia.<account>.workers.dev`)

   Check `https://magnolia-realtime.<account>.workers.dev/health` says `{"ok":true}`. The server refuses to run on a
   real address with a short salt or Cloudflare's test keys (#40 P6).

## Each deploy

5. **The realtime server:** `pnpm --filter @magnolia/realtime exec wrangler deploy`.
6. **The website:** build with its two settings (and never with `MAGNOLIA_E2E` set: that's the browser tests'
   switch, and it turns the build's checks off), check the security headers name the right server, then deploy:

   ```bash
   env -u MAGNOLIA_E2E \
     NEXT_PUBLIC_REALTIME_URL=https://magnolia-realtime.<account>.workers.dev \
     NEXT_PUBLIC_TURNSTILE_SITE_KEY=<the widget's site key> \
     pnpm --filter @magnolia/web exec next build
   grep connect-src apps/web/out/_headers   # must show the https:// and wss:// address above
   pnpm --filter @magnolia/web exec wrangler deploy
   ```

   The build stops with a clear message if either setting is missing or a test value (#44 P8).

## The brake (once, after the first deploy)

7. **A read-only analytics key:** dashboard → My Profile → API Tokens → Create Token → Custom token: permission
   **Account → Account Analytics → Read**, for your account only. Copy it once.
8. **Check the brake's query against your account:** `node apps/realtime/scripts/check-analytics.mjs` (it asks for
   the account ID and the key, hidden). Every line should be ✓; if not, fix the field names in
   `apps/realtime/src/brake.ts` first (the docs don't list them all).
9. **Switch it on:** `pnpm --filter @magnolia/realtime exec wrangler secret put CF_ACCOUNT_ID`, then the same for
   `CF_ANALYTICS_TOKEN` (as in step 4).

## After each deploy: check

- On two phones (an iPhone and an Android) and a computer: create a booth, join with the code, a whole shoot, Pick
  (drag a photo already on the card, in Safari too: #42 P5), Style, Done, download.
- The server's logs (dashboard → Workers → `magnolia-realtime` → Logs): the `room-ended` lines arrive, with no IP,
  device ID, code or name in them; note what a date really costs (awake seconds, writes) in the #40 spec.
- The website's headers: `curl -sI https://magnolia.<account>.workers.dev/room/ABCDEF` shows the security policy.
- The real bot check, on the real site, for both actions: create a booth, and join one with its code (the tests use
  a stand-in, so this is the only place the real one is tried).

## Staging (trying a branch on real phones before merging)

The same steps with `--env staging` (its own server, its own data):
`wrangler secret put … --env staging` (step 4, with `ALLOWED_ORIGINS` =
`https://magnolia-staging.<account>.workers.dev`), `wrangler deploy --env staging` for the server, and for the
website build with `NEXT_PUBLIC_REALTIME_URL=https://magnolia-realtime-staging.<account>.workers.dev`, then
`wrangler deploy --env staging`.

## If something goes wrong

- **Roll back** either part to its previous version: `pnpm exec wrangler rollback` (in that part's folder).
- **Over a free daily limit:** the server answers errors until 00:00 UTC, then works again by itself; there's
  never a bill. The brake (step 9) stops new booths at 90% so dates in progress carry on.
- **A flood:** the per-address limit refuses it cheaply, but refused requests still count toward the 100,000 a day;
  only a domain with Cloudflare's firewall rule (below) stops them before they count.

## The stats (PostHog), once (#52)

Optional: without these the site works the same and sends no stats.

1. Sign up at PostHog (free, no card; if it ever asks for one, stop) (the project is in the **US** region: `us.posthog.com`; Magnolia sends to `us.i.posthog.com`).
2. One project, **Magnolia**, for both the website and the server (the free plan has one).
3. In its settings: turn on **Discard client IP data**, turn off **GeoIP** (location lookup), and turn
   off session replay, surveys and autocapture (the site turns them off too).
4. The website's project key (`phc_…`, public): magnolia (the website) → Settings → Build → Variables (plain, like
   `NEXT_PUBLIC_REALTIME_URL`) → `NEXT_PUBLIC_POSTHOG_KEY`. Redeploy the website.
5. The same key for the server: magnolia-realtime → Settings → Variables and Secrets (not the build variables) →
   Add, **Secret on**, named exactly `POSTHOG_SERVER_KEY`. Check the new version is the active one in Deployments.
6. Check: open the site, then PostHog → Activity: a `page_viewed` with `page: home`, and no address or IP on it.
   End a test booth (leave it empty for more than 5 minutes): one `booth_ended`.
7. A dashboard for the weekly look: dates started vs finished, video connected vs failed, 👍 vs 👎, problems shown.

## Later: a domain

1. Buy the domain and add it to Cloudflare (free DNS).
2. Website: dashboard → Workers → `magnolia` → Domains → add `example.com`. Server: add `realtime.example.com` to
   `magnolia-realtime`.
3. Update the settings: `ALLOWED_ORIGINS` (`https://example.com`), the website's build setting
   `NEXT_PUBLIC_REALTIME_URL` (`https://realtime.example.com`), and the Turnstile widget's hostnames.
4. Add Cloudflare's firewall rate-limit rule for the server's address (stops floods before they count as
   requests), and set `workers_dev: false` for the server.
