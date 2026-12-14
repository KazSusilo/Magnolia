"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  cleanErrorMessage,
  inAppBrowser,
  pageName,
  referrerKind,
  startAnalytics,
  statsHost,
  track,
} from "@/lib/analytics";
import { stats } from "@/lib/config";

/** At most this many script errors per page load (an error in a loop). */
const MAX_ERRORS = 10;

type Load = Parameters<typeof startAnalytics>[0]["load"];

/**
 * #51: starts the stats (only with a project key: P1) and sends the site-wide events (P4): each page viewed, how
 * fast the page was, and errors nobody reports.
 */
export function SiteStats({
  statsKey = stats.key,
  load,
  referrer,
  speedAfterMs = 10_000,
}: {
  statsKey?: string;
  load?: Load;
  /** Tests only: instead of the browser's. */
  referrer?: string;
  /** When to measure the page's speed (its "jumping about" is counted until then). */
  speedAfterMs?: number;
}) {
  const pathname = usePathname();
  const first = useRef(true);

  // Started now (events queue), the library loaded once the page has: it never slows the page down.
  useEffect(() => {
    if (!statsKey) return;
    const when =
      document.readyState === "complete"
        ? undefined
        : new Promise((loaded) => window.addEventListener("load", loaded, { once: true }));
    startAnalytics({ key: statsKey, host: statsHost(stats.host), load, when });
  }, [statsKey, load]);

  // Each page viewed (also moving between pages inside the site).
  useEffect(() => {
    if (!statsKey) return;
    const params = new URLSearchParams(window.location.search);
    const isFirst = first.current;
    first.current = false;
    track("page_viewed", {
      page: pageName(window.location.pathname || pathname),
      ref: params.get("ref") ?? undefined,
      from: isFirst ? referrerKind(referrer ?? document.referrer) : "direct",
      in_app: inAppBrowser(navigator.userAgent),
    });
  }, [statsKey, pathname, referrer]);

  // Errors nobody reports.
  useEffect(() => {
    if (!statsKey) return;
    let errors = 0;
    const report = (error: unknown, message: string, file?: string) => {
      if (errors >= MAX_ERRORS) return;
      errors++;
      const name = error instanceof Error ? error.name : "Error";
      const where = scriptFile(file);
      track("script_error", {
        name,
        where: where || undefined,
        message: cleanErrorMessage(message),
      });
    };
    const onError = (e: ErrorEvent) =>
      report(e.error, e.error?.message ?? e.message ?? "", e.filename);
    const onRejection = (e: Event) => {
      const reason = (e as PromiseRejectionEvent).reason as unknown;
      report(reason, reason instanceof Error ? reason.message : String(reason ?? ""));
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [statsKey]);

  // How fast the page was (once a page load).
  useEffect(() => {
    if (!statsKey) return;
    let shift = 0;
    let observer: PerformanceObserver | null = null;
    try {
      observer = new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Array<
          PerformanceEntry & { value?: number; hadRecentInput?: boolean }
        >)
          if (!e.hadRecentInput) shift += e.value ?? 0;
      });
      observer.observe({ type: "layout-shift", buffered: true });
    } catch {
      observer = null; // (not every browser measures it)
    }
    let sent = false;
    const send = () => {
      if (sent) return;
      sent = true;
      observer?.disconnect();
      const nav = performance.getEntriesByType("navigation")[0] as
        (PerformanceEntry & { responseStart?: number; loadEventEnd?: number }) | undefined;
      if (!nav) return;
      track(
        "page_speed",
        {
          page: pageName(window.location.pathname),
          load_ms: nav.loadEventEnd ? Math.round(nav.loadEventEnd) : undefined,
          respond_ms: nav.responseStart !== undefined ? Math.round(nav.responseStart) : undefined,
          shift: Math.round(shift * 100) / 100,
        },
        { leaving: true },
      );
    };
    const timer = setTimeout(send, speedAfterMs);
    window.addEventListener("pagehide", send);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", send);
      observer?.disconnect();
    };
    // (Once a page load: the first page's speed.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statsKey]);

  return null;
}

/**
 * Where an error happened: one of our own script files by name; "page" for the page itself (an inline script's
 * "file" is the page's address, which on the room page holds the code: review); "other" for anything else.
 */
function scriptFile(file: string | undefined): string | undefined {
  if (!file) return undefined;
  try {
    const url = new URL(file);
    if (url.origin !== window.location.origin) return "other";
    if (!url.pathname.startsWith("/_next/")) return "page";
    const name = url.pathname.split("/").pop() ?? "";
    return /^[A-Za-z0-9._-]{1,60}\.js$/.test(name) ? name : "other";
  } catch {
    return "other";
  }
}
