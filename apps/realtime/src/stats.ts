/**
 * #52 P5, P9: the booth's random ID, and the server's private summary when a booth ends (docs/specs/52-analytics.md).
 * The summary goes to a second PostHog project whose key is a server secret, so nobody else can send to it: its booth
 * and partner counts are real. Nothing in it names a code, a person, an address or a device.
 */

/** PostHog's address for one event (the project is in PostHog's US region). */
export const POSTHOG_CAPTURE_URL = "https://us.i.posthog.com/i/v0/e/";

const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // 32: no 0/o, 1/l
/** P5: 16 random characters (80 bits), made when the booth is created; nothing to do with its code. */
export function newBoothId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let id = "";
  for (const b of bytes) id += ALPHABET[b & 31];
  return id;
}

export interface BoothEnded {
  open_min: number;
  awake_s: number;
  messages: number;
  reconnects: number;
  ended_by: "empty" | "8-hours" | "busy";
  partner_came: boolean;
}

/**
 * P9: sends `booth_ended`. Without the key (not set up), nothing. Never throws: a booth ends the same either way.
 */
export async function sendBoothEnded(
  key: string | undefined,
  booth: string,
  props: Partial<BoothEnded>,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!key) return;
  try {
    await fetcher(POSTHOG_CAPTURE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify({
        api_key: key,
        event: "booth_ended",
        distinct_id: booth,
        properties: { booth, ...props, $process_person_profile: false },
      }),
    });
  } catch {
    // Not critical: the summary line is in Cloudflare's logs too.
  }
}
