import { LIMITS } from "@magnolia/shared";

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

/**
 * What an IP's rate limits are counted against. IPv4: the address. IPv6: its /64 prefix, because one home
 * or phone is usually given a whole /64 (billions of addresses) and could otherwise rotate through them.
 */
export function ipBucket(ip: string): string {
  if (!ip.includes(":")) return ip;
  const hextets = expandIpv6(ip);
  if (!hextets) return ip;
  // IPv4-mapped IPv6 (::ffff:1.2.3.4) is really an IPv4 address.
  if (hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff) {
    const [a = 0, b = 0] = hextets.slice(6);
    return `${a >> 8}.${a & 0xff}.${b >> 8}.${b & 0xff}`;
  }
  return `${hextets
    .slice(0, 4)
    .map((h) => h.toString(16))
    .join(":")}::/64`;
}

/** Where a network's counters are kept: its own bucket, and for IPv6 its wider groups too (#40 P4). */
export interface NetworkBucket {
  /** What the counter is keyed by (hashed before use): an IPv4 address or an IPv6 prefix like "2001:db8::/48". */
  bucket: string;
  /** How many times the household limits apply at this level. */
  scale: number;
  scope: "network" | "floor" | "building";
}

/**
 * IPv4 (or anything that isn't plain IPv6): one bucket. IPv6: its household (/64, the limits as they are), its floor
 * (/56: 4×) and its building (/48: 20×), so rotating through a /48's 65,536 households doesn't give 65,536 budgets.
 */
export function networkBuckets(ip: string): NetworkBucket[] {
  const household = ipBucket(ip);
  if (!household.endsWith("::/64")) return [{ bucket: household, scale: 1, scope: "network" }];
  const h = expandIpv6(ip)!;
  const hex = (n: number) => n.toString(16);
  return [
    { bucket: household, scale: 1, scope: "network" },
    {
      bucket: `${hex(h[0]!)}:${hex(h[1]!)}:${hex(h[2]!)}:${hex(h[3]! & 0xff00)}::/56`,
      scale: LIMITS.ipv6FloorScale,
      scope: "floor",
    },
    {
      bucket: `${hex(h[0]!)}:${hex(h[1]!)}:${hex(h[2]!)}::/48`,
      scale: LIMITS.ipv6BuildingScale,
      scope: "building",
    },
  ];
}

/** Parses an IPv6 address (incl. "::" shorthand and an embedded IPv4 tail) into 8 numbers, or null. */
function expandIpv6(ip: string): number[] | null {
  let address = ip.split("%")[0]!.toLowerCase(); // drop a zone index like "%eth0"
  const v4 = address.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number];
    if ([a, b, c, d].some((n) => n > 255)) return null;
    address =
      address.slice(0, v4.index) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part ? part.split(":") : []);
  const head = parse(halves[0]!);
  const tail = halves.length === 2 ? parse(halves[1]!) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  const numbers = all.map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : Number.NaN));
  return numbers.some(Number.isNaN) ? null : numbers;
}

/** The Limiter's name for an identity: "<kind>:<salted hash>" (never the raw IP or device ID). */
export async function limiterName(env: Env, kind: IdentityKind, value: string): Promise<string> {
  const key = kind === "ip" ? ipBucket(value) : value;
  return `${kind}:${await hashIdentity(env.IP_HASH_SALT, kind, key)}`;
}

export async function limiterFor(env: Env, kind: IdentityKind, value: string) {
  return env.LIMITER.get(env.LIMITER.idFromName(await limiterName(env, kind, value)));
}

/** The Limiter for one network bucket (already grouped: see `networkBuckets`). */
export async function limiterForBucket(env: Env, bucket: string) {
  const name = `ip:${await hashIdentity(env.IP_HASH_SALT, "ip", bucket)}`;
  return env.LIMITER.get(env.LIMITER.idFromName(name));
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * What a caller's per-network limits are counted against: normally their IP.
 *
 * Local automated tests only: every test browser connects from 127.0.0.1, so one run would trip the
 * per-network limits meant for real networks. `LOCAL_DEV_IP_LIMITS_PER_DEVICE="true"` makes each device
 * count as its own network. It's off unless set, and ignored unless the server itself is being reached at
 * a loopback address (production is never served from 127.0.0.1/localhost), so it can't loosen production.
 */
export function networkKey(request: Request, env: Env, deviceId: string): string {
  const ip = clientIp(request);
  return localTesting(request, env) ? `${ip}#${deviceId}` : ip;
}

/** Local automated tests on this machine (see networkKey): never true on the real site. */
export function localTesting(request: Request, env: Env): boolean {
  const host = new URL(request.url).hostname;
  return env.LOCAL_DEV_IP_LIMITS_PER_DEVICE === "true" && LOOPBACK_HOSTS.has(host);
}
