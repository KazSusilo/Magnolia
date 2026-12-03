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
  }
  interface Exports {
    default: Fetcher;
  }
}

type Env = Cloudflare.Env;
