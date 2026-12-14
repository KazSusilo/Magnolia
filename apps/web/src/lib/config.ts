/**
 * Public settings for the browser, fixed when the site is built (`NEXT_PUBLIC_*` values are inlined).
 * Copy `apps/web/.env.example` to `.env.local` to override them locally.
 *
 * Local development falls back to the local realtime server and Cloudflare's public always-pass
 * Turnstile test key. A production build has no fallbacks: if a value is missing, creating and joining
 * booths shows "not set up" instead of quietly talking to the wrong server.
 */
const isProduction = process.env.NODE_ENV === "production";

/** Cloudflare's official Turnstile test site key (always passes). Never used in production builds. */
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";

/** Cloudflare's Turnstile script. The real site always loads it from here. */
export const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export const config = {
  realtimeUrl:
    process.env.NEXT_PUBLIC_REALTIME_URL || (isProduction ? "" : "http://127.0.0.1:8787"),
  turnstileSiteKey:
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || (isProduction ? "" : TURNSTILE_TEST_SITE_KEY),
  /**
   * Where the Turnstile script is loaded from. Only the browser tests change it (to a local stand-in, see
   * apps/web/e2e/fake-turnstile-server.mjs); a normal or production build never sets it.
   */
  turnstileScriptUrl: process.env.NEXT_PUBLIC_TURNSTILE_SCRIPT_URL || TURNSTILE_SCRIPT_URL,
};

/**
 * #52 P1: the stats' PostHog project key (public, like the Turnstile site key). Not set: no stats (your machine, the
 * unit tests). `NEXT_PUBLIC_POSTHOG_HOST` is for the browser tests only (their local stand-in on 127.0.0.1); any
 * other value is ignored, and a real build refuses it (buildChecks.ts).
 */
export const stats = {
  key: process.env.NEXT_PUBLIC_POSTHOG_KEY || "",
  host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "",
};

export const isConfigured = () => Boolean(config.realtimeUrl && config.turnstileSiteKey);
