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

## Once

1. **Log in from the terminal** (opens your browser; the callback is on your own machine only):
   `pnpm --filter @magnolia/realtime exec wrangler login`
2. **The bot check (Turnstile):** Cloudflare dashboard → Turnstile → Add widget. Hostnames (exact, no wildcards,
   up to 10): `magnolia.<account>.workers.dev` and `magnolia-staging.<account>.workers.dev`. Mode: Managed. Note the
   **site key** (public) and keep the **secret key** for step 3.
3. **The realtime server's secrets** (each command asks you to type the value; nothing is shown or saved here):
   - `openssl rand -hex 32 | pnpm --filter @magnolia/realtime exec wrangler secret put IP_HASH_SALT`
     (a random salt; nobody, not even you, needs to see it)
   - `pnpm --filter @magnolia/realtime exec wrangler secret put TURNSTILE_SECRET_KEY` (the widget's secret key)
   - `pnpm --filter @magnolia/realtime exec wrangler secret put ALLOWED_ORIGINS`
     (type `https://magnolia.<account>.workers.dev`)

   The server refuses to run on a real address with a short salt or Cloudflare's test keys (#40 P6).

## Each deploy

4. **The realtime server:** `pnpm --filter @magnolia/realtime exec wrangler deploy`. Check
   `https://magnolia-realtime.<account>.workers.dev/health` says `{"ok":true}`.
   - If Cloudflare refuses the `ratelimits` setting on the free plan, remove that block from
     `apps/realtime/wrangler.jsonc` (and from `env.staging`) and deploy again: the #40 limits still hold; write it
     down in the #44 spec's Changes.
5. **The website:** build with its two settings, then deploy the files:

   ```bash
   cd apps/web
   NEXT_PUBLIC_REALTIME_URL=https://magnolia-realtime.<account>.workers.dev \
   NEXT_PUBLIC_TURNSTILE_SITE_KEY=<the widget's site key> \
   pnpm exec next build
   pnpm exec wrangler deploy
   ```

   The build stops with a clear message if either setting is missing or a test value (#44 P8).

## The brake (once, after the first deploy)

6. **A read-only analytics key:** dashboard → My Profile → API Tokens → Create Token → Custom token: permission
   **Account → Account Analytics → Read**, for your account only. Copy it once.
7. **Check the brake's query against your account:** `node apps/realtime/scripts/check-analytics.mjs` (it asks for
   the account ID and the key, hidden). Every line should be ✓; if not, fix the field names in
   `apps/realtime/src/brake.ts` first (the docs don't list them all).
8. **Switch it on:** `wrangler secret put CF_ACCOUNT_ID` and `wrangler secret put CF_ANALYTICS_TOKEN` (as in step 3).

## After each deploy: check

- On two phones (an iPhone and an Android) and a computer: create a booth, join with the code, a whole shoot, Pick
  (drag a photo already on the card, in Safari too: #42 P5), Style, Done, download.
- The server's logs (dashboard → Workers → `magnolia-realtime` → Logs): the `room-ended` lines arrive, with no IP,
  device ID, code or name in them; note what a date really costs (awake seconds, writes) in the #40 spec.
- The website's headers: `curl -sI https://magnolia.<account>.workers.dev/room/ABCDEF` shows the security policy.

## Staging (trying a branch on real phones before merging)

The same steps with `--env staging` (its own server, its own data):
`wrangler secret put … --env staging` (step 3, with `ALLOWED_ORIGINS` =
`https://magnolia-staging.<account>.workers.dev`), `wrangler deploy --env staging` for the server, and for the
website build with `NEXT_PUBLIC_REALTIME_URL=https://magnolia-realtime-staging.<account>.workers.dev`, then
`wrangler deploy --env staging`.

## If something goes wrong

- **Roll back** either part to its previous version: `pnpm exec wrangler rollback` (in that part's folder).
- **Over a free daily limit:** the server answers errors until 00:00 UTC, then works again by itself; there's
  never a bill. The brake (step 8) stops new booths at 90% so dates in progress carry on.

## Later: a domain

1. Buy the domain and add it to Cloudflare (free DNS).
2. Website: dashboard → Workers → `magnolia` → Domains → add `example.com`. Server: add `realtime.example.com` to
   `magnolia-realtime`.
3. Update the settings: `ALLOWED_ORIGINS` (`https://example.com`), the website's build setting
   `NEXT_PUBLIC_REALTIME_URL` (`https://realtime.example.com`), and the Turnstile widget's hostnames.
4. Add Cloudflare's firewall rate-limit rule for the server's address (stops floods before they count as
   requests), and set `workers_dev: false` for the server.
