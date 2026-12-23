import { isWirePicture, sniffPicture } from "@magnolia/shared";
import { DEFAULT_ICE_SERVERS } from "@/features/call/peer";
import { preparePicture } from "./picture";

/**
 * #80, test-only: two build-time settings of the browser tests' preview build (playwright.config.ts), nothing else.
 *
 * - `NEXT_PUBLIC_E2E_STUN_URL`: Doodle's STUN server becomes the tests' local stand-in (e2e/fake-stun-server.mjs, on
 *   127.0.0.1), so two test browsers on one machine connect without the internet. Desktop WebKit hides a page's own
 *   network addresses without camera access, so through Cloudflare's STUN it depended on the CI machine's network.
 * - `NEXT_PUBLIC_E2E_SIGNALS=1`: the page carries the connection's state (`data-e2e-link`) and keeps a short log of
 *   it (`window.__doodleE2E`), so a failed connection reads "never connected", not "0 pixels inked".
 *
 * Fail-closed: anything but a stun: address on 127.0.0.1, or exactly "1", is ignored. A real build refuses both
 * (buildChecks.ts), so in production they're empty and this does nothing. (Read when called, not at import, so the
 * unit tests can set them; Next inlines the values either way.)
 */
const LOCAL_STUN = /^stun:127\.0\.0\.1:(\d{4,5})$/;

export function testStunUrl(
  raw: string | undefined = process.env.NEXT_PUBLIC_E2E_STUN_URL,
): string | null {
  const m = raw ? LOCAL_STUN.exec(raw) : null;
  const port = m ? Number(m[1]) : 0;
  return port >= 1024 && port <= 65535 ? raw! : null;
}

export function e2eSignals(raw: string | undefined = process.env.NEXT_PUBLIC_E2E_SIGNALS): boolean {
  return raw === "1";
}

/** Cloudflare's STUN (as the call), or only the tests' stand-in in their own build. */
export function doodleIceServers(stun: string | null = testStunUrl()): RTCIceServer[] {
  return stun ? [{ urls: stun }] : DEFAULT_ICE_SERVERS;
}

export type E2EEvent = Record<string, string | number | boolean | null>;
const MAX_EVENTS = 200;

/** The tests' log of the connection (only with the signal on; the last 200). */
export function recordE2E(event: E2EEvent): void {
  if (!e2eSignals() || typeof window === "undefined") return;
  const w = window as { __doodleE2E?: E2EEvent[] };
  const log = (w.__doodleE2E ??= []);
  log.push({ at: Math.round(performance.now()), ...event });
  if (log.length > MAX_EVENTS) log.splice(0, log.length - MAX_EVENTS);
}

/** A candidate line's kind, never its address: its type, protocol, and whether its address is hidden (.local). */
export function candidateKind(line: string): E2EEvent {
  const f = line.replace(/^candidate:/, "").split(" ");
  const typ = f[f.indexOf("typ") + 1] ?? "?";
  const address = f[4] ?? "";
  return {
    type: f.includes("typ") ? typ : "?",
    protocol: (f[2] ?? "?").toLowerCase(),
    hidden: address.endsWith(".local"),
    loopback: address === "127.0.0.1" || address === "::1",
  };
}

/**
 * #82 P19: our real re-saving, reachable from the page only in the tests' build (the signal on), so the browser tests
 * (e2e/doodlePicture82.spec.ts) run it on a real picture with real hidden data in it. Never in a real build.
 */
export function exposePictureE2E(): void {
  if (!e2eSignals() || typeof window === "undefined") return;
  (window as { __doodlePictureE2E?: unknown }).__doodlePictureE2E = {
    preparePicture,
    isWirePicture,
    sniffPicture,
  };
}
exposePictureE2E();
