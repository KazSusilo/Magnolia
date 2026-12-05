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
  const url = env.NEXT_PUBLIC_TURNSTILE_SCRIPT_URL;
  if (url && !url.startsWith(`${CLOUDFLARE_TURNSTILE}?`) && url !== CLOUDFLARE_TURNSTILE) {
    throw new Error(
      `NEXT_PUBLIC_TURNSTILE_SCRIPT_URL is set to ${url}: that's for the browser tests only. ` +
        "Remove it from this deploy's settings (the real site loads Cloudflare's script).",
    );
  }
}
