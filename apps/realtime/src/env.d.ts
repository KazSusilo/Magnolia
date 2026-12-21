// Bindings and settings available to the Worker (must match wrangler.jsonc / .dev.vars / deploy secrets).
declare namespace Cloudflare {
  interface Env {
    ROOMS: DurableObjectNamespace<import("./room").Room>;
    LIMITER: DurableObjectNamespace<import("./limiter").Limiter>;
    /** Comma-separated website origins allowed to call the API, e.g. "https://magnolia.example". */
    ALLOWED_ORIGINS: string;
    /** Secret salt for hashing IPs and device IDs. Required: the API refuses requests without it. */
    IP_HASH_SALT: string;
    /** Cloudflare Turnstile secret key. Required: room creation is refused without it. */
    TURNSTILE_SECRET_KEY: string;
    /** Tests only: a local stand-in for Turnstile's check (only http://127.0.0.1 is accepted; see turnstile.ts). */
    TURNSTILE_VERIFY_URL?: string;
    /** Local automated tests only (see networkKey): "true" counts each device as its own network. */
    LOCAL_DEV_IP_LIMITS_PER_DEVICE?: string;
    /** #40 P5, set at the deploy: a read-only Cloudflare analytics token and the account ID. Without them, no brake. */
    CF_ANALYTICS_TOKEN?: string;
    /** #44 P5: Cloudflare's per-address flood limit (60 a minute, #48 P3); absent if the plan doesn't offer it. */
    FLOOD?: RateLimit;
    /** #44 review: the same per IPv6 /48 (300 a minute), so rotating /64s doesn't get around it. */
    FLOOD_WIDE?: RateLimit;
    /** #48 P1: failed bot checks per network (10 a minute) and per IPv6 /48 (200), in Cloudflare's memory. */
    BOT_FAILS?: RateLimit;
    BOT_FAILS_WIDE?: RateLimit;
    /** #48 P2: code checks and pass-less connections per network (30 a minute) and per IPv6 /48 (600). */
    CHECKS?: RateLimit;
    CHECKS_WIDE?: RateLimit;
    /** #48 P4: rejoins per device per booth (20 a minute). */
    REJOINS?: RateLimit;
    CF_ACCOUNT_ID?: string;
    /** #52 P9, set at the deploy (a secret): the private stats project's key. Without it, no booth_ended. */
    POSTHOG_SERVER_KEY?: string;
    /**
     * #57: activities switched on early to try them locally (e.g. "colour-match"). Only in the git-ignored .dev.vars
     * and the automated tests' servers; never set in production.
     */
    PREVIEW_ACTIVITIES?: string;
    /**
     * #75 P4: the browser tests' fast game clock. Set ("true") only by playwright.config.ts's `wrangler dev` line, and
     * honoured only at a loopback address (see clock.ts); never in wrangler.jsonc or a deploy.
     */
    E2E_FAST_CLOCK?: string;
  }
  interface Exports {
    default: Fetcher;
  }
}

type Env = Cloudflare.Env;
