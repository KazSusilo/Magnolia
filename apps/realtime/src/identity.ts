/**
 * Who is calling, for rate limits only. IPs and device IDs are hashed with a secret salt before use, so
 * nothing stored can be turned back into an address or ID.
 */
export type IdentityKind = "ip" | "device";

export async function hashIdentity(
  salt: string,
  kind: IdentityKind,
  value: string,
): Promise<string> {
  const data = new TextEncoder().encode(`${kind}\u0000${salt}\u0000${value}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The caller's IP, as set by Cloudflare's edge. Requests without it share one bucket. */
export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

export async function limiterFor(env: Env, kind: IdentityKind, value: string) {
  const hash = await hashIdentity(env.IP_HASH_SALT, kind, value);
  return env.LIMITER.get(env.LIMITER.idFromName(`${kind}:${hash}`));
}
