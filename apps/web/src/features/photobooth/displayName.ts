import { useSyncExternalStore } from "react";

/**
 * The person's display name, remembered in this browser only (localStorage) so the name field is
 * pre-filled next time. Never sent to our servers; it's only shown to the partner during a session.
 */
export const DISPLAY_NAME_KEY = "magnolia:displayName";
export const MAX_NAME_LENGTH = 24;

/** Removes control characters, collapses whitespace, trims, and caps the length. */
export function cleanDisplayName(raw: string): string {
  const printable = Array.from(raw)
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code >= 0x20 && code !== 0x7f;
    })
    .join("");
  return Array.from(printable.replace(/\s+/g, " ").trim())
    .slice(0, MAX_NAME_LENGTH)
    .join("")
    .trim();
}

const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // Keep other tabs in sync too.
  const onStorage = (event: StorageEvent) => {
    if (event.key === DISPLAY_NAME_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function readStoredName(): string {
  try {
    return localStorage.getItem(DISPLAY_NAME_KEY) ?? "";
  } catch {
    return ""; // storage blocked (e.g. some private modes)
  }
}

/** Saves (or clears, if empty) the name and returns the cleaned value. */
export function saveDisplayName(raw: string): string {
  const name = cleanDisplayName(raw);
  try {
    if (name) localStorage.setItem(DISPLAY_NAME_KEY, name);
    else localStorage.removeItem(DISPLAY_NAME_KEY);
  } catch {
    // Storage unavailable: the name still works for this visit, it just won't be remembered.
  }
  listeners.forEach((notify) => notify());
  return name;
}

/** The remembered name ("" if none). Renders "" on the server, then the stored value in the browser. */
export function useDisplayName(): string {
  return useSyncExternalStore(subscribe, readStoredName, () => "");
}
