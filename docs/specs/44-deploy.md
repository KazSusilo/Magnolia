# 44: Going live (hardening, part 3 of 3)

**Status:** Implemented in #44 (the deploy itself follows the guide) · **PR:** #44 · **Tag:** `progress/44-deploy`

## Goal

Put Magnolia on the internet for real couples, free and with no card, on free addresses (no domain yet), set up so
that nothing anyone does can bill us or trap the site, and so the #40 log lines land somewhere we can read them.
This PR makes the code and settings ready and adds a step-by-step guide; the deploy itself happens together
after it merges (the user clicks, I guide; secrets typed by the user, never in chat).

## Where things live

| Part                              | Host (free)                                                                                                   | Address                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Website (`apps/web`)              | Cloudflare, a Worker that only serves static files ("static assets": "free and unlimited", Cloudflare's docs) | `magnolia.<account>.workers.dev`          |
| Realtime server (`apps/realtime`) | Cloudflare Workers + Durable Objects (as now)                                                                 | `magnolia-realtime.<account>.workers.dev` |

Chosen over Vercel by the user (2026-12-12): Vercel's free plan pauses the whole site when an allowance runs out
(1M requests a month) and it stays paused for up to 30 days; Cloudflare's static files have no request limit, and
the server's daily limits reset at 00:00 UTC by themselves. Moving hosts later is a few hours (a static site is a
folder of files).

## Promises

**The website is static (P1–P3)**

- **P1. No server work per visit.** The website is built once into plain files (`next build` with static
  export): every page is the same for everyone, and everything live (rooms, video, photos) runs in the browser and
  on the realtime server, as now. The room page (`/room/CODE`) is one static page that reads the code from the
  address in the browser; a lowercase or dashed code is tidied in the browser (as the server did); a malformed
  one shows "That code doesn't look right". Old links (`/photobooth/CODE`) still go to `/room/CODE`.
  - Test: the production build succeeds as a static export with no server routes; the room page works from a
    plain file server in the browser tests.
- **P2. A stranger can't use up the website.** Visits are static files on Cloudflare (no monthly request limit),
  so reloading in a loop costs us nothing.
- **P3. Security headers on every page** (a `_headers` file): a content security policy allowing only our own
  scripts and styles, Cloudflare's bot check (`challenges.cloudflare.com`) and our realtime server
  (`https://` and `wss://`); no framing (`frame-ancestors 'none'`); `Referrer-Policy: strict-origin` (other sites learn only our
  site's address, never the path with the room code); `Permissions-Policy` allowing the camera and mic only on
  our own pages; `X-Content-Type-Options: nosniff`. (A per-visit "nonce" policy would need a server per visit;
  static pages use the standard static-site policy instead.)

**The realtime server (P4–P7)**

- **P4. No extra addresses, no addresses in logs.** The server keeps its `workers.dev` address (we have no domain)
  but has no per-version preview addresses. Cloudflare's Workers Logs keep our own log lines (#40: limits, room
  summaries) but not its per-request lines, which record the full address (with the device ID): free plan, 0.5 GB
  a day, 7 days.
- **P5. A flood is refused before it reaches anything that costs.** A built-in per-address limiter (Cloudflare's
  Rate Limiting, in memory at each location, no storage writes, no counter objects woken): more than **300
  requests a minute** from one address get "Too many requests" at once. (Cloudflare's firewall rule would stop
  them before they count as requests at all, but needs a domain: with one, later.) If the free plan turns out not
  to allow it, the guide says so and it's left out (the #40 limits still hold).
- **P6. The bot check is checked properly.** The server also checks that a passed bot check was solved on our own
  website (its hostname is one of the allowed sites) and for the right thing ("create" or "join", the widget's actions), as Cloudflare
  recommends.
- **P7. The brake reads the real figures.** At the deploy, a small script asks Cloudflare's analytics which fields
  exist (they aren't all in the docs) and the brake's query is checked against them; the brake is then switched
  on with the read-only key.

**Safe settings (P8–P9)**

- **P8. A real deploy can't carry test values.** A production website build stops with a clear message if the bot
  check's site key is Cloudflare's public test key, or the realtime server's address isn't `https://`. (The server
  already refuses test secrets off your own machine: #40 P6.)
- **P9. Previews before merging.** A second copy of both parts ("staging", its own addresses and its own data) so
  a branch can be tried on real phones before it's merged; same bot-check widget (its hostname added), same
  limits.

**The guide and the real world (P10–P11)**

- **P10. `docs/DEPLOY.md`:** every step in order, for this deploy and the next one: the Cloudflare login, the bot
  check widget, the read-only analytics key, each secret (typed by you into `wrangler secret put` or the
  dashboard), deploying both parts, the checks after, and how to move to a domain later (and add the firewall
  rule). No secrets in the repo or in chat.
- **P11. Checked on real devices after the deploy:** a date on two phones (iPhone and Android) and a computer;
  Safari's card drag (#42); what a real date costs (awake time, writes, from the #40 summary lines); the brake's
  figures; the log lines arriving with nothing personal in them.

**Housekeeping**

- **P12.** GitHub: `main` protected (done 2026-12-12: changes only through PRs with the 10 checks green; no
  force-push or deletion); Actions get read-only access by default (`permissions`), checkouts don't keep
  credentials; `.claude/settings.local.json` ignored by git; the UI kit's command-line tool (`shadcn`) moves to
  development-only dependencies.

## Not in scope

A custom domain and Cloudflare's firewall rule (later, the guide says how); PostHog (its own PR after the deploy);
the partner-browser protections (#42's P8–P12).

## Decisions

| Question                       | Answer (and who decided)                                                                                                                                                                                                                                                |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain                         | None yet: free addresses (the user, 2026-12-12)                                                                                                                                                                                                                         |
| Website host                   | Cloudflare (the user, 2026-12-12)                                                                                                                                                                                                                                       |
| Pages or a static-files Worker | A static-files Worker, `magnolia.<account>.workers.dev`: Cloudflare's recommendation for new projects (Pages is being folded into Workers), its static requests "free and unlimited" in writing (the user, 2026-12-12; Pages' `magnolia.pages.dev` was the alternative) |
| Per-address flood limit        | 300 new requests a minute per address: a person makes 2–10, a busy campus shares one address (#40 allows it 30 connections a minute), a script makes thousands (proposed, approved with the spec)                                                                       |
| Protect `main`                 | Yes (the user, 2026-12-12; done)                                                                                                                                                                                                                                        |

## Cost and abuse (the 5 questions)

- **Cost:** never a bill (no card anywhere). The website can't be used up (static files); the server's daily
  limits fail closed until 00:00 UTC, with the #40 limits and brake, plus P5 in front. Workers Logs past 0.5 GB a
  day just stop until 00:00 UTC.
- **Finding things:** room codes are in addresses: never sent to other sites (P3), never in Cloudflare's
  per-request logs (P4).
- **Bothering the partner:** unchanged.
- **Growth:** at 10× the dates the website is unaffected; the server's daily allowances are the limit (the #40
  summaries will show how close; the brake protects dates in progress).
- **Many at once:** P5 is per location and approximate (Cloudflare's own words); the #40 counters stay exact.

## Test plan

| Promise | Tests                                                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| P1      | web: the static export builds (CI); e2e against the exported files: a room by link, a lowercase link, a bad code, an old link |
| P3      | e2e: the headers on every page; the camera still works; Turnstile still loads                                                 |
| P4      | realtime: config checks (no preview URLs, invocation logs off)                                                                |
| P5      | realtime: the 301st request in a minute from one address is refused before any counter object                                 |
| P6      | realtime: a bot check solved elsewhere, or for the other action, is refused                                                   |
| P7      | the deploy script (run with the key at the deploy)                                                                            |
| P8      | web: the build guard refuses the test key and an `http://` server address in production                                       |
| P9–P11  | the guide; checked at the deploy                                                                                              |
| P12     | CI still green; settings checked                                                                                              |

## Changes

- 2026-12-12, after the independent review (each with a failing test first): on your own machine with Cloudflare's
  test keys, the "solved on our site" check is skipped (Cloudflare names a placeholder site then, which would have
  broken `pnpm dev`); `Referrer-Policy: strict-origin` instead of `no-referrer` (the bot check may need to know
  which site it's on; still never the room code); a second flood limit per IPv6 /48 (3,000 a minute), so rotating
  /64s doesn't get around it; room links with extra parts are tidied; the guide deploys the server before its
  secrets, never builds with the tests' switch, and checks the generated headers. Said out loud: refused requests
  still count toward the 100,000 a day (only a domain's firewall rule stops them first).
- 2026-12-13, the deploy (from the dashboard, Workers Builds): the free plan accepted the `ratelimits` flood limits;
  the brake's query worked against the real account (the check script's field listing was wrong and is removed);
  a whole date worked on two phones.
