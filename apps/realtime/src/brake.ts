import { LIMITS } from "@magnolia/shared";
import { logLimit } from "./log";

/**
 * The brake (#40 P5): once Cloudflare's own figures for today reach 90% of any free allowance, no new rooms or code
 * checks until 00:00 UTC, while dates in progress carry on.
 *
 * Each copy of the server keeps the figures in memory and reads them at most every 5 minutes (one shared object,
 * asked on every check, would itself stay awake all day). Without the read-only analytics token (your laptop,
 * tests) it's off. If the figures can't be read, it stays as it was: it never brakes on its own.
 */
export const ANALYTICS_URL = "https://api.cloudflare.com/client/v4/graphql";
const DAY_MS = 24 * 60 * 60 * 1000;

interface Usage {
  workerRequests: number;
  objectRequests: number;
  gbSeconds: number;
  rowsWritten: number;
}

let state: { day: string; on: boolean; readAt: number } | null = null;

/** Milliseconds until the brake lifts (00:00 UTC), or 0 when it's off. */
export async function brakeFor(env: Env, now = Date.now()): Promise<number> {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return 0;
  const day = new Date(now).toISOString().slice(0, 10);
  // A new day: new allowances, so off until the new figures say otherwise.
  if (!state || state.day !== day) state = { day, on: false, readAt: Number.NEGATIVE_INFINITY };
  const current = state;
  if (now - current.readAt >= LIMITS.brakeReadEveryMs || now < current.readAt) {
    current.readAt = now; // (set first, so requests arriving meanwhile don't all read)
    const usage = await readUsage(env, day);
    if (usage) current.on = usedShare(usage) >= LIMITS.brakeAt;
  }
  if (!current.on) return 0;
  logLimit("brakeAt", "global");
  return Date.parse(`${day}T00:00:00Z`) + DAY_MS - now;
}

/** The largest share of any of today's free allowances used so far. */
function usedShare(u: Usage): number {
  return Math.max(
    u.workerRequests / LIMITS.freeRequestsPerDay,
    u.objectRequests / LIMITS.freeRequestsPerDay,
    u.gbSeconds / LIMITS.freeGbSecondsPerDay,
    u.rowsWritten / LIMITS.freeRowsWrittenPerDay,
  );
}

type Rows = Array<{ sum?: Record<string, number> }>;

/**
 * Today's figures from Cloudflare's GraphQL analytics, or null if they can't be read. The dataset and field names
 * are checked against the real account at the deploy (#42): Cloudflare's docs don't list them all.
 */
async function readUsage(env: Env, day: string): Promise<Usage | null> {
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  const range = `{ datetime_geq: "${day}T00:00:00Z", datetime_lt: "${next}T00:00:00Z" }`;
  const query = `{ viewer { accounts(filter: { accountTag: ${JSON.stringify(env.CF_ACCOUNT_ID)} }) {
    workers: workersInvocationsAdaptive(limit: 10000, filter: ${range}) { sum { requests } }
    objects: durableObjectsInvocationsAdaptiveGroups(limit: 10000, filter: ${range}) { sum { requests } }
    periodic: durableObjectsPeriodicGroups(limit: 10000, filter: ${range}) { sum { activeTime rowsWritten } }
  } } }`;
  try {
    const res = await fetch(ANALYTICS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      data?: { viewer?: { accounts?: Array<Record<string, Rows | undefined>> } };
    };
    const account = body.data?.viewer?.accounts?.[0];
    if (!account) return null;
    const total = (rows: Rows | undefined, field: string) =>
      Array.isArray(rows) ? rows.reduce((n, r) => n + (Number(r.sum?.[field]) || 0), 0) : 0;
    // Active time is in microseconds; each object has 128 MB, so 1 s awake = 0.125 GB-s.
    return {
      workerRequests: total(account.workers, "requests"),
      objectRequests: total(account.objects, "requests"),
      gbSeconds: (total(account.periodic, "activeTime") / 1e6) * 0.125,
      rowsWritten: total(account.periodic, "rowsWritten"),
    };
  } catch {
    return null;
  }
}
