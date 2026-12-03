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

export const config = {
  realtimeUrl:
    process.env.NEXT_PUBLIC_REALTIME_URL || (isProduction ? "" : "http://127.0.0.1:8787"),
  turnstileSiteKey:
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || (isProduction ? "" : TURNSTILE_TEST_SITE_KEY),
};

export const isConfigured = () => Boolean(config.realtimeUrl && config.turnstileSiteKey);
