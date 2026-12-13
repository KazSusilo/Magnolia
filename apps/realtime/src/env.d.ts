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
    /** #44 P5: Cloudflare's per-address flood limit (300 a minute); absent if the plan doesn't offer it. */
    FLOOD?: RateLimit;
    /** #44 review: the same per IPv6 /48 (3,000 a minute), so rotating /64s doesn't get around it. */
    FLOOD_WIDE?: RateLimit;
    CF_ACCOUNT_ID?: string;
  }
  interface Exports {
    default: Fetcher;
  }
}

type Env = Cloudflare.Env;
