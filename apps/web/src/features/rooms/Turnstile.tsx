"use client";

import { useEffect, useRef, useState } from "react";
import { button } from "@/components/ui/styles";
import { config } from "@/lib/config";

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
  }
}

export const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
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
  "The human check couldn't load. If you use an ad or tracker blocker, allow challenges.cloudflare.com, then try again.";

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
    loadTurnstile()
      .then((api) => {
        if (cancelled || !ref.current) return;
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
        if (cancelled) return;
        setFailed(true);
        onTokenRef.current(null);
      });
    return () => {
      cancelled = true;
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
