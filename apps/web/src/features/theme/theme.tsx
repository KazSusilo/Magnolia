"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Dark mode (#30 P5): the first visit follows the device; the ☾/☀ switch wins and is remembered on this browser.
 * The theme is set by a tiny script in the page's <head>, before it paints, so there's no flash of the wrong one.
 */
export const THEME_KEY = "magnolia:theme";
export type Theme = "light" | "dark";

/** A remembered choice, only ever exactly "light" or "dark" (anything else is ignored). */
export function readTheme(raw: string | null): Theme | null {
  return raw === "light" || raw === "dark" ? raw : null;
}

/**
 * Runs before the page paints (inline in <head>): your choice, else the device's. It only reads THEME_KEY and only
 * accepts "light" or "dark". (When a Content-Security-Policy is added, this script's hash must be allowed.) The key
 * is written out plainly, not built from a value (#32 P32: code scanning flags script text built from values);
 * a test checks it's THEME_KEY.
 */
export const themeScript = `(function(){try{var t=localStorage.getItem("magnolia:theme");var d=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`;

function isDark(): boolean {
  return document.documentElement.classList.contains("dark");
}

/** The ☾/☀ button: flips the theme and remembers it. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    // (Read once on mount: the script above already set the class before the page painted.)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDark(isDark());
  }, []);
  const flip = () => {
    const next = !isDark();
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      // (Private mode: it still switches, just isn't remembered.)
    }
    setDark(next);
  };
  return (
    <button
      type="button"
      aria-label={dark ? "Light mode" : "Dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
      onClick={flip}
      className={`press grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground outline-none hover:brightness-95 dark:hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring ${className}`}
    >
      {/* The icon follows the page (CSS), so it is right before React loads too. */}
      <Sun aria-hidden className="hidden size-4 dark:block" />
      <Moon aria-hidden className="size-4 dark:hidden" />
    </button>
  );
}
