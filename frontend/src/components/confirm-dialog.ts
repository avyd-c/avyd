/**
 * Pure presentation rules for `ConfirmDialog`, kept out of the component so
 * vitest can lock them without a DOM (frontend tests are pure helpers only).
 */

export type ConfirmTone = "destructive" | "default";

/** Confirm label while the confirmed action is in flight. */
export const PENDING_CONFIRM_TEXT = "در حال انجام...";

export function confirmLabel(confirmText: string, pending: boolean): string {
  return pending ? PENDING_CONFIRM_TEXT : confirmText;
}

/**
 * Solid confirm-button colours. Red is reserved for destructive actions
 * (delete / irreversible); normal confirmations keep the Ember brand tone.
 */
export function confirmToneClasses(tone: ConfirmTone): string {
  return tone === "destructive"
    ? "bg-red-600 hover:bg-red-700 text-white"
    : "bg-ember-500 hover:bg-ember-600 text-white";
}
