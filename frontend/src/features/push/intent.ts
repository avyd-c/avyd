/**
 * The owner's explicit push choice for this browser.
 *
 * Kept in `localStorage` rather than Redux: it describes the device, not the
 * session, and it must outlive a logout so a reload never re-subscribes a
 * device the owner turned off. Only the explicit "disabled" value disables
 * push: a missing, older or corrupt entry keeps the previous behaviour
 * (enabled), so an upgrade never silently stops notifications.
 */

export const PUSH_INTENT_STORAGE_KEY = "avyd:push-intent";

export type PushIntent = "enabled" | "disabled";

/** Anything but an explicit "disabled" reads as enabled. */
export function parsePushIntent(raw: string | null | undefined): PushIntent {
  return raw === "disabled" ? "disabled" : "enabled";
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The stored choice; enabled on the server or when storage is blocked. */
export function readPushIntent(): PushIntent {
  try {
    return parsePushIntent(storage()?.getItem(PUSH_INTENT_STORAGE_KEY));
  } catch {
    return "enabled";
  }
}

/** Persist the choice; blocked storage only loses it for the next reload. */
export function writePushIntent(intent: PushIntent): void {
  try {
    storage()?.setItem(PUSH_INTENT_STORAGE_KEY, intent);
  } catch {
    // Private mode / full storage: this visit still honours the in-memory value.
  }
}
