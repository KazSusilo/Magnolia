import { allowedSpeed, allowedStackedRounds, REAL_CLOCK, type GameClock } from "@magnolia/shared";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * #75 P4: the browser tests' fast clock, failing closed. A room made now runs its game clock at the speed asked for
 * only when BOTH hold: the server has the test-only setting `E2E_FAST_CLOCK` set to exactly "true" (only the browser
 * tests' own `wrangler dev` line in playwright.config.ts sets it; never wrangler.jsonc or a deploy), and the server is
 * being reached at a loopback address (the real site never is, as for LOCAL_DEV_IP_LIMITS_PER_DEVICE). Decided from
 * the server's own settings and address only, never from anything the caller says about itself; anything else is
 * real speed, with nothing said.
 *
 * #85 P15: a fast room may also ask for a short Stacked game (`askedRounds`, only 2): kept on the clock, so it's
 * honoured exactly when the fast clock is, and never on a real-speed room.
 */
export function clockFor(
  request: Request,
  env: Env,
  asked: unknown,
  now: number,
  askedRounds?: unknown,
): GameClock {
  if (env.E2E_FAST_CLOCK !== "true") return REAL_CLOCK;
  if (!LOOPBACK_HOSTS.has(new URL(request.url).hostname)) return REAL_CLOCK;
  const speed = allowedSpeed(asked);
  if (speed === 1) return REAL_CLOCK;
  const stackedRounds = allowedStackedRounds(askedRounds);
  return stackedRounds === undefined
    ? { speed, origin: now }
    : { speed, origin: now, stackedRounds };
}
