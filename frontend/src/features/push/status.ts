import type { PushIntent } from "./intent";

/**
 * Pure mapping between what the browser reports and what the owner sees.
 *
 * `denied` is "off", never an error: the browser owns that decision and only
 * its own settings can undo it, so no API call is made and no error toast is
 * shown. The same mapping drives the orders badge and the notifications page.
 */

export type PushPermission = "unsupported" | "default" | "granted" | "denied";

export type PushUiState = "unsupported" | "off" | "on";

export function permissionToUiState(
  permission: PushPermission,
  subscribed: boolean
): PushUiState {
  if (permission === "unsupported") return "unsupported";
  if (permission !== "granted") return "off";
  return subscribed ? "on" : "off";
}

/** The browser will not ask again: only its own settings can unblock push. */
export function isPushPermissionBlocked(permission: PushPermission): boolean {
  return permission === "denied";
}

export interface PushSyncInput {
  /** Empty when push is not configured server-side. */
  vapidKey: string;
  intent: PushIntent;
  permission: PushPermission;
  /** The slice already holds the server id for this device's subscription. */
  hasSubscriptionId: boolean;
}

/**
 * Whether the registrar may re-register the browser's existing subscription on
 * load. An explicit "disabled" wins over a still-granted permission: the owner
 * turned push off and only an explicit enable may turn it back on. A known id
 * skips the call entirely: the POST is an upsert, and an in-flight one must
 * never race a confirmed disable.
 */
export function shouldSyncPush(input: PushSyncInput): boolean {
  if (input.hasSubscriptionId) return false;
  return (
    input.vapidKey.trim().length > 0 &&
    input.intent !== "disabled" &&
    input.permission === "granted"
  );
}

/**
 * The server answered 404 for a subscription id it no longer has (already
 * deactivated or removed). The goal of a DELETE is met either way, so callers
 * treat it as off instead of a permanent, unretryable error.
 */
export function isSubscriptionGoneError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  return (err as { statusCode?: unknown }).statusCode === 404;
}

/** The browser's current permission; "unsupported" without the Notification API. */
export function readPushPermission(): PushPermission {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  // Read through `window` so the check and the read agree (they are the same
  // binding in a browser, and it keeps the helper testable without a DOM).
  return window.Notification.permission;
}
