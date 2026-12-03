/**
 * An anonymous, random ID for this browser, used only to count limits (rooms created, wrong codes) per
 * device instead of per network. It contains nothing about the person and is generated in the browser.
 */
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function isValidDeviceId(id: unknown): id is string {
  return typeof id === "string" && DEVICE_ID_PATTERN.test(id);
}

/** A new random device ID (128 bits, URL-safe). */
export function generateDeviceId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}
