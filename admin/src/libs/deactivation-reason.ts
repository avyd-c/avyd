/**
 * Reason rules for deactivating a tenant (issue #218). Shared by the users
 * list dialog and the edit-user form so both enforce the same wire contract:
 * required only on active -> inactive, trimmed, at most 500 characters.
 *
 * Pure by design: admin tests are vitest on helpers only, with no DOM.
 */

export const DEACTIVATION_REASON_MAX_LENGTH = 500;

export const DEACTIVATION_REASON_REQUIRED_MESSAGE =
  "برای غیرفعال‌سازی حساب، وارد کردن دلیل الزامی است.";

export const DEACTIVATION_REASON_TOO_LONG_MESSAGE =
  "دلیل غیرفعال‌سازی نباید بیشتر از ۵۰۰ کاراکتر باشد.";

/** The exact string sent on the wire: surrounding whitespace removed. */
export function normalizeDeactivationReason(
  value: string | null | undefined,
): string {
  return (value ?? "").trim();
}

/** Persian field error for a reason value, or `null` when it is valid. */
export function deactivationReasonError(
  value: string | null | undefined,
): string | null {
  const reason = normalizeDeactivationReason(value);
  if (reason.length === 0) return DEACTIVATION_REASON_REQUIRED_MESSAGE;
  if (reason.length > DEACTIVATION_REASON_MAX_LENGTH)
    return DEACTIVATION_REASON_TOO_LONG_MESSAGE;
  return null;
}

/**
 * Whether the deactivation can be confirmed: a valid reason and no request in
 * flight. Kept pure so the dialog's disabled state is testable without a DOM.
 */
export function canConfirmDeactivation(
  value: string | null | undefined,
  submitting = false,
): boolean {
  return !submitting && deactivationReasonError(value) === null;
}

/**
 * The `reason` to include in the edit-user payload: only when an active user
 * is being deactivated. Every other transition omits the field entirely, so
 * the backend never receives a reason without a deactivation (or an empty
 * `reason=` on a normal profile save).
 */
export function reasonForActiveChange(
  wasActive: boolean,
  nextActive: boolean,
  reason: string | null | undefined,
): string | undefined {
  if (!wasActive || nextActive) return undefined;
  const normalized = normalizeDeactivationReason(reason);
  return normalized.length > 0 ? normalized : undefined;
}
