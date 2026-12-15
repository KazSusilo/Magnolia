import { POSTHOG_HOST, statsHost as statsHostFor } from "./analytics";

/**
 * The security headers Cloudflare sends with every page of the static site (#44 P3), as the `_headers` file.
 *
 * Static pages can't carry a per-visit "nonce" (that needs a server per visit), so the scripts rule is the standard
 * static-site one: our own files plus Next.js's inline start-up scripts ('unsafe-inline'), and Cloudflare's bot
 * check. Everything else is as tight as the site allows: our realtime server only, no framing, no referrer (the room
 * code is in the address), the camera and mic only on our own pages.
 */
export function securityHeaders({
  realtimeUrl,
  turnstileScriptUrl,
  statsHost,
}: {
  /** The realtime server, e.g. https://magnolia-realtime.<account>.workers.dev. */
  realtimeUrl: string;
  /** Where the bot check's script comes from (Cloudflare's; a local stand-in in the browser tests). */
  turnstileScriptUrl: string;
  /** #52: the browser tests' local stand-in for PostHog (http://127.0.0.1 only); the real site uses PostHog's US one. */
  statsHost?: string;
}): string {
  const server = new URL(realtimeUrl);
  const socket = `${server.protocol === "https:" ? "wss:" : "ws:"}//${server.host}`;
  // Cloudflare's bot check always; the browser tests' local stand-in too, when that's where the script comes from.
  const own = new URL(turnstileScriptUrl).origin;
  const turnstile = [...new Set(["https://challenges.cloudflare.com", own])].join(" ");
  // #52: the stats go to PostHog's US address (sent from the browser; its library is bundled, so no scripts from it).
  const stats = [...new Set([POSTHOG_HOST, ...(statsHost ? [statsHostFor(statsHost)] : [])])].join(
    " ",
  );
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' ${turnstile}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src 'self' ${server.origin} ${socket} ${stats}`,
    `frame-src ${turnstile}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  return [
    "/*",
    `  Content-Security-Policy: ${csp}`,
    // (Other sites learn only our site's address, never the page path with the room code; "no-referrer" might
    // stop Cloudflare's bot check knowing which site it's on: review.)
    "  Referrer-Policy: strict-origin",
    "  Permissions-Policy: camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), display-capture=()",
    "  X-Content-Type-Options: nosniff",
    "  X-Frame-Options: DENY",
    "",
  ].join("\n");
}
