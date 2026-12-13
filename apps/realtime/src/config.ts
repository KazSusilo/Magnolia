/**
 * Is the server set up well enough to run here? (#40 P6.) Anywhere but your own machine, Cloudflare's public test
 * bot-check keys (which always pass) and a short or example salt (which make hashed IPs guessable) are refused, so a
 * copy-pasted development setting can't reach the real site. On 127.0.0.1 / localhost they're fine.
 */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
/** Cloudflare's documented Turnstile test secrets ("1x…AA" always passes, "2x…AA" always fails, "3x…AA" "spent"). */
const TEST_SECRET = /^[0-9]x0+AA$/;
const EXAMPLE_SALT = "local-dev-salt-not-secret";
export const MIN_SALT_LENGTH = 32;

/**
 * Your own machine with Cloudflare's public test keys (pnpm dev): Cloudflare then says a pass was solved on a
 * placeholder site, so the "solved on our site" check (#44 P6) is skipped; never on the real site.
 */
export function localTestKeys(env: Env, url: URL): boolean {
  return LOOPBACK_HOSTS.has(url.hostname) && TEST_SECRET.test(env.TURNSTILE_SECRET_KEY);
}

export function configured(env: Env, url: URL): boolean {
  if (!env.IP_HASH_SALT || !env.TURNSTILE_SECRET_KEY) return false;
  if (LOOPBACK_HOSTS.has(url.hostname)) return true;
  if (TEST_SECRET.test(env.TURNSTILE_SECRET_KEY)) return false;
  return env.IP_HASH_SALT.length >= MIN_SALT_LENGTH && env.IP_HASH_SALT !== EXAMPLE_SALT;
}
