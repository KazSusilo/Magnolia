/** Cloudflare's own Turnstile script (the only address the real site may load the human check from). */
const CLOUDFLARE_TURNSTILE = "https://challenges.cloudflare.com/turnstile/v0/api.js";

/**
 * Settings a production build must refuse (#16). `NEXT_PUBLIC_TURNSTILE_SCRIPT_URL` exists only for the browser
 * tests (a local stand-in); if a real deploy copied it by mistake, the site would load a script from elsewhere.
 * So a production build fails, loudly, unless it's the tests' own build (`MAGNOLIA_E2E=1`) or the address is
 * Cloudflare's own. Development (`pnpm dev`) isn't checked.
 */
export function checkBuildEnv(
  env: Record<string, string | undefined>,
  productionBuild: boolean,
): void {
  if (!productionBuild || env.MAGNOLIA_E2E === "1") return;
  // #44 P8: a real deploy needs its real settings: the realtime server on https, a real bot-check site key.
  const server = env.NEXT_PUBLIC_REALTIME_URL;
  if (!server || !/^https:\/\/[^/]+/.test(server)) {
    throw new Error(
      `NEXT_PUBLIC_REALTIME_URL must be the realtime server's https:// address (it's ${server ? `"${server}"` : "not set"}). ` +
        "Set it in this deploy's settings (see docs/DEPLOY.md).",
    );
  }
  const siteKey = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!siteKey || /^[0-9]x0{20}[A-Z]{2}$/.test(siteKey)) {
    throw new Error(
      `NEXT_PUBLIC_TURNSTILE_SITE_KEY must be the real bot-check site key (it's ${siteKey ? "Cloudflare's public test key" : "not set"}). ` +
        "Create a Turnstile widget and set its site key (see docs/DEPLOY.md).",
    );
  }
  // #52: the stats go to PostHog's US address only; another address is for the browser tests' stand-in.
  const stats = env.NEXT_PUBLIC_POSTHOG_HOST;
  if (stats && stats !== "https://us.i.posthog.com") {
    throw new Error(
      `NEXT_PUBLIC_POSTHOG_HOST is set to ${stats}: that's for the browser tests only. Remove it from this deploy's settings.`,
    );
  }
  // #75 P4: the fast game clock is for the browser tests' own build only: a real build never follows one.
  if (env.NEXT_PUBLIC_FAST_CLOCK) {
    throw new Error(
      `NEXT_PUBLIC_FAST_CLOCK is set: that's for the browser tests only (their fast game clock). ` +
        "Remove it from this deploy's settings.",
    );
  }
  // #80: Doodle's test STUN stand-in and its connection signal are for the browser tests' own build only.
  for (const name of ["NEXT_PUBLIC_E2E_STUN_URL", "NEXT_PUBLIC_E2E_SIGNALS"]) {
    if (env[name] !== undefined && env[name] !== "") {
      throw new Error(
        `${name} is set: that's for the browser tests only (Doodle's local STUN stand-in and connection signal). ` +
          "Remove it from this deploy's settings.",
      );
    }
  }
  const url = env.NEXT_PUBLIC_TURNSTILE_SCRIPT_URL;
  if (url && !url.startsWith(`${CLOUDFLARE_TURNSTILE}?`) && url !== CLOUDFLARE_TURNSTILE) {
    throw new Error(
      `NEXT_PUBLIC_TURNSTILE_SCRIPT_URL is set to ${url}: that's for the browser tests only. ` +
        "Remove it from this deploy's settings (the real site loads Cloudflare's script).",
    );
  }
}
