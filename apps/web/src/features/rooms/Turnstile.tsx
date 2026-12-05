"use client";

import { useEffect, useRef, useState } from "react";
import { button } from "@/components/ui/styles";
import { config, TURNSTILE_SCRIPT_URL } from "@/lib/config";

/**
 * Cloudflare Turnstile: a privacy-friendly "are you a person?" check (usually invisible or one click).
 * Each token works once and expires after ~5 minutes; we ask for a new one after every use or expiry.
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
 */
interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    /** Test builds only: the one real-widget browser test asks for Cloudflare's own script (see scriptUrl). */
    __MAGNOLIA_REAL_TURNSTILE__?: boolean;
  }
}

export { TURNSTILE_SCRIPT_URL };

/** How long to wait for the script before saying it couldn't load (it may still arrive, and then it's used). */
export const TURNSTILE_LOAD_TIMEOUT_MS = 15_000;

let scriptPromise: Promise<TurnstileApi> | null = null;
/** Loads given up on: each retry asks for a fresh copy (a browser may otherwise reuse the stuck request). */
let retries = 0;

/** Gives up on a load that never finished (Try again starts a fresh one). */
export function forgetTurnstileLoad() {
  scriptPromise = null;
  retries++;
  document.head.querySelector("script[data-turnstile-loader]")?.remove();
}

function scriptUrl(): string {
  // The real site always uses Cloudflare's address. A test build points at a local stand-in, except for the one
  // test that checks the real widget (Cloudflare's widget won't start from any other address). The switch can
  // only ever choose Cloudflare's own address, so on the real site it changes nothing.
  const base = window.__MAGNOLIA_REAL_TURNSTILE__
    ? TURNSTILE_SCRIPT_URL
    : config.turnstileScriptUrl;
  if (retries === 0) return base;
  return `${base}${base.includes("?") ? "&" : "?"}retry=${retries}`;
}

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl();
    script.dataset.turnstileLoader = "";
    script.async = true;
    script.onload = () => {
      if (window.turnstile) return resolve(window.turnstile);
      scriptPromise = null;
      reject(new Error("Turnstile didn't start"));
    };
    script.onerror = () => {
      scriptPromise = null; // allow a retry later
      script.remove();
      reject(new Error("Turnstile failed to load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

interface Props {
  /** A token is ready (null when it expired or failed: ask the user to wait / retry). */
  onToken: (token: string | null) => void;
  /** Bump this to get a fresh token (tokens are single-use). */
  resetSignal?: number;
  /** Cloudflare's dashboard action label, e.g. "create" or "join". */
  action: string;
}

/** Shown when the human check can't load or run (often an ad blocker blocking challenges.cloudflare.com). */
export const TURNSTILE_FAILED_MESSAGE =
  "The human check couldn't load. Check your connection, and if you use an ad or tracker blocker, allow challenges.cloudflare.com. Then try again.";

export function Turnstile({ onToken, resetSignal = 0, action }: Props) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  });

  useEffect(() => {
    let cancelled = false;
    // A script that never arrives (no load, no error) would otherwise leave the button greyed out forever.
    const timer = setTimeout(() => {
      if (cancelled || widget.current) return;
      setFailed(true);
      onTokenRef.current(null);
    }, TURNSTILE_LOAD_TIMEOUT_MS);
    loadTurnstile()
      .then((api) => {
        clearTimeout(timer);
        if (cancelled || !ref.current) return;
        setFailed(false); // it arrived (maybe late): the check is back
        const id = api.render(ref.current, {
          sitekey: config.turnstileSiteKey,
          action,
          size: "flexible",
          theme: "light",
          callback: (token: string) => {
            setFailed(false);
            onTokenRef.current(token);
          },
          "expired-callback": () => onTokenRef.current(null),
          "error-callback": () => {
            setFailed(true);
            onTokenRef.current(null);
          },
        });
        widget.current = { api, id };
      })
      .catch(() => {
        clearTimeout(timer);
        if (cancelled) return;
        setFailed(true);
        onTokenRef.current(null);
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (widget.current) widget.current.api.remove(widget.current.id);
      widget.current = null;
    };
  }, [action, attempt]);

  useEffect(() => {
    if (resetSignal > 0 && widget.current) {
      onTokenRef.current(null);
      widget.current.api.reset(widget.current.id);
    }
  }, [resetSignal]);

  return (
    <div>
      <div ref={ref} className={failed ? "" : "min-h-[65px]"} data-testid="turnstile" />
      {failed && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm text-pink-ink">
          <p>{TURNSTILE_FAILED_MESSAGE}</p>
          <button
            type="button"
            className={button.secondary}
            onClick={() => {
              if (!window.turnstile) forgetTurnstileLoad(); // a stuck load: start a fresh one
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Try the check again
          </button>
        </div>
      )}
    </div>
  );
}
