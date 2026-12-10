/**
 * Your local time (#30 P11): off until you turn it on (#32 P7) with "Show my local time" in your tag menu; your
 * choice is remembered on this browser. Only your UTC offset in minutes is shared (from the browser's own clock: no
 * permission, no location).
 */
const KEY = "magnolia:show-time";

export function showTimeRemembered(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

export function rememberShowTime(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // (Private mode: it still works for this visit.)
  }
}

/** Minutes ahead of UTC (UTC+9 is 540), as the room accepts them (−720…+840); null if outside that. */
export function deviceOffset(now = new Date()): number | null {
  const offset = -now.getTimezoneOffset();
  return Number.isInteger(offset) && offset >= -720 && offset <= 840 ? offset : null;
}

/** What the hello says: your offset, or null if you've switched it off. */
export function myOffset(): number | null {
  return showTimeRemembered() ? deviceOffset() : null;
}
