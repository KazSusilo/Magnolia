import { cleanDisplayName } from "@magnolia/shared";
import { useSyncExternalStore } from "react";

export { MAX_NAME_LENGTH, cleanDisplayName } from "@magnolia/shared";

/**
 * The person's display name, remembered in this browser only (localStorage) so the name field is
 * pre-filled next time. During a session it's sent to the room so your partner can see it; the room
 * doesn't keep it after you leave.
 */
export const DISPLAY_NAME_KEY = "magnolia:displayName";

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
