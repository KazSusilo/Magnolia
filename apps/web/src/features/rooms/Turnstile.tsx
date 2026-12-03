"use client";

import { useEffect, useRef } from "react";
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
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error()));
    script.onerror = () => {
      scriptPromise = null; // allow a retry later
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

export function Turnstile({ onToken, resetSignal = 0, action }: Props) {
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
          callback: (token: string) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(null),
          "error-callback": () => onTokenRef.current(null),
        });
        widget.current = { api, id };
      })
      .catch(() => onTokenRef.current(null));
    return () => {
      cancelled = true;
      if (widget.current) widget.current.api.remove(widget.current.id);
      widget.current = null;
    };
  }, [action]);

  useEffect(() => {
    if (resetSignal > 0 && widget.current) {
      onTokenRef.current(null);
      widget.current.api.reset(widget.current.id);
    }
  }, [resetSignal]);

  return <div ref={ref} className="min-h-[65px]" data-testid="turnstile" />;
}
