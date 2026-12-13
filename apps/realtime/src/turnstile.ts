/** Cloudflare Turnstile: server-side check that a real person (not a script) pressed "Create". */
export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Where to send the check. Automated tests point it at a local stand-in (TURNSTILE_VERIFY_URL), so they never wait
 * on Cloudflare over the internet; that's only accepted for this machine (http://127.0.0.1), so no setting can
 * send a real site's checks anywhere else (#17). Anything else is Cloudflare's own address.
 */
export function siteverifyUrl(override: string | undefined, localTesting: boolean): string {
  // Only with the local-testing switch on (LOCAL_DEV_IP_LIMITS_PER_DEVICE): production never sets it.
  if (!override || !localTesting) return SITEVERIFY_URL;
  try {
    const url = new URL(override);
    return url.protocol === "http:" && url.hostname === "127.0.0.1" ? url.href : SITEVERIFY_URL;
  } catch {
    return SITEVERIFY_URL;
  }
}

/** Fails closed: any error, timeout or unexpected response counts as "not verified". */
export async function verifyTurnstile(
  secret: string,
  token: string,
  ip: string,
  url: string = SITEVERIFY_URL,
  /**
   * #44 P6 (as Cloudflare recommends): the pass must have been solved on one of our own sites, and, when the
   * widget says what it was for, for this action ("create" or "join").
   */
  expect?: { hostnames: string[]; action: string },
): Promise<boolean> {
  if (!token) return false;
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (ip !== "unknown") body.append("remoteip", ip);
  try {
    const res = await fetch(url, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: unknown; hostname?: unknown; action?: unknown };
    if (data.success !== true) return false;
    if (!expect) return true;
    if (typeof data.hostname !== "string" || !expect.hostnames.includes(data.hostname))
      return false;
    return data.action === undefined || data.action === "" || data.action === expect.action;
  } catch {
    return false;
  }
}
