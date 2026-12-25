/**
 * The pure state machine behind `/subscription/callback` (the Zibal return
 * URL). No React, no store, no axios: the page reads the query string, this
 * module decides what the user sees.
 *
 * THE ONE RULE: the page must never render an empty card. Every combination of
 * inputs lands on exactly one of four views:
 *   pending → we are (about to be) verifying with the server
 *   success → the verify thunk returned a result
 *   failed  → the gateway said `success=0`, or verify rejected
 *   invalid → there is no usable `trackId`, so nothing can be verified
 *
 * `trackId` is validated before it is sent anywhere (trimmed, non-empty,
 * numeric, bounded) and `success` is only recognised as `1` / `0`; anything
 * else is treated as absent instead of being trusted. The raw `status` and
 * `orderId` query parameters are forwarded to the backend verbatim (trimmed)
 * but never drive the view. A date is only printed when it parses —
 * `new Date("garbage").toLocaleDateString()` would otherwise put
 * «Invalid Date» in front of the user.
 */

/** `success` values the payment gateway sends back. */
export type CallbackSuccess = "1" | "0";

/** The query parameters the gateway appends to the callback URL. */
export interface CallbackParams {
  trackId: string | null;
  success: CallbackSuccess | null;
  status: string | null;
  orderId: string | null;
}

/** Only the verified fields the callback renders. `VerifyPaymentResult` fits. */
export interface CallbackVerifyResult {
  refId: string | number;
  endDate: string;
}

/** Everything the page knows when it renders. */
export interface CallbackInput {
  trackId: string | null | undefined;
  success: string | null | undefined;
  /** Raw gateway `status` (e.g. `2`), forwarded to the backend; never drives the view. */
  status: string | null | undefined;
  /** The verify thunk is in flight. */
  pending: boolean;
  /** The page has dispatched verify at least once. */
  attempted: boolean;
  /** The query string has been read (client-side, after mount). */
  paramsReady: boolean;
  verifyResult: CallbackVerifyResult | null;
  error: string | null;
}

export type CallbackView =
  | { kind: "pending" }
  | {
      kind: "success";
      refId: string | null;
      endDateLabel: string | null;
    }
  | { kind: "failed"; message: string; canRetry: boolean }
  | { kind: "invalid"; message: string };

export const FAILED_MESSAGE = "پرداخت ناموفق بود.";
export const UNCONFIRMED_MESSAGE =
  "نتیجه پرداخت مشخص نشد. اگر مبلغی از حساب شما کسر شده، دوباره تلاش کنید.";
export const INVALID_LINK_MESSAGE =
  "اطلاعات پرداخت در این صفحه دیده نشد. اگر مبلغی از حساب شما کسر شده، وضعیت اشتراک را از صفحه اشتراک بررسی کنید.";

/** Zibal trackIds are numeric strings; anything else is not one. */
const TRACK_ID_PATTERN = /^\d+$/;
/** Defensive bound: a trackId is a short token, not a document. */
const TRACK_ID_MAX_LENGTH = 32;
/** Defensive bound for the echoed `orderId` parameter. */
const ORDER_ID_MAX_LENGTH = 128;
/** Zibal `status` codes are short signed integers (e.g. `-1`, `2`). */
const STATUS_PATTERN = /^-?\d+$/;
/** Same bound the backend DTOs enforce; anything longer is dropped, not sent. */
const STATUS_MAX_LENGTH = 8;

/**
 * A usable `trackId`, or null. Trims the query-string whitespace, rejects an
 * empty value, an over-long one and anything that is not numeric, so a
 * mangled/hand-typed link can never reach `POST /subscription/verify`.
 */
export function normalizeTrackId(
  raw: string | null | undefined
): string | null {
  const value = raw?.trim() ?? "";
  if (!value || value.length > TRACK_ID_MAX_LENGTH) return null;
  return TRACK_ID_PATTERN.test(value) ? value : null;
}

/**
 * `1` / `0`, or null for a missing/unknown success value. An unknown success
 * is never treated as success or failure by itself.
 */
export function normalizeCallbackSuccess(
  raw: string | null | undefined
): CallbackSuccess | null {
  const value = raw?.trim() ?? "";
  return value === "1" || value === "0" ? value : null;
}

/**
 * A forwardable `status`, or null. The backend DTOs accept only a short
 * signed integer under the strict pipe, so a mangled/over-long value is
 * dropped here instead of failing the whole verify with a 400 that no
 * retry could ever clear.
 */
export function normalizeStatus(
  raw: string | null | undefined
): string | null {
  const value = raw?.trim() ?? "";
  if (!value || value.length > STATUS_MAX_LENGTH) return null;
  return STATUS_PATTERN.test(value) ? value : null;
}

/** A trimmed parameter, or null when missing/blank (or over `maxLength`). */
function normalizeTrimmedParam(
  raw: string | null | undefined,
  maxLength?: number
): string | null {
  const value = raw?.trim() ?? "";
  if (!value) return null;
  if (maxLength !== undefined && value.length > maxLength) return null;
  return value;
}

/** Read and validate the callback parameters from a query string. */
export function parseCallbackParams(search: string): CallbackParams {
  const params = new URLSearchParams(search);
  return {
    trackId: normalizeTrackId(params.get("trackId")),
    success: normalizeCallbackSuccess(params.get("success")),
    status: normalizeStatus(params.get("status")),
    orderId: normalizeTrimmedParam(params.get("orderId"), ORDER_ID_MAX_LENGTH),
  };
}

/**
 * A Persian date for a server ISO string, or null when the value is missing or
 * unparseable. The null is the whole point: the page only prints the line when
 * this returns a string, so «Invalid Date» can never reach the user.
 */
export function formatCallbackDate(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("fa-IR");
}

/** A non-empty tracking code, or null. `0` and the empty string print nothing. */
export function formatRefId(
  refId: string | number | null | undefined
): string | null {
  if (refId === null || refId === undefined) return null;
  const value = String(refId).trim();
  return value === "" ? null : value;
}

/**
 * The single decision the callback page renders from. Order matters:
 *   1. reading the query string → pending (never a one-frame «invalid» flash)
 *   2. a verify result wins over everything → success
 *   3. no usable trackId → failed for an explicit `success=0`, else invalid
 *   4. verify in flight → pending
 *   5. a rejected verify → failed with the server message, retryable
 *   6. gateway `success=0` without a server error yet → failed
 *   7. trackId but no attempt yet → pending (the effect is about to dispatch)
 *   8. attempted and still no outcome → failed, retryable
 */
export function callbackView(input: CallbackInput): CallbackView {
  if (!input.paramsReady) return { kind: "pending" };

  if (input.verifyResult) {
    return {
      kind: "success",
      refId: formatRefId(input.verifyResult.refId),
      endDateLabel: formatCallbackDate(input.verifyResult.endDate),
    };
  }

  const trackId = normalizeTrackId(input.trackId);
  const success = normalizeCallbackSuccess(input.success);

  if (!trackId) {
    return success === "0"
      ? { kind: "failed", message: FAILED_MESSAGE, canRetry: false }
      : { kind: "invalid", message: INVALID_LINK_MESSAGE };
  }

  if (input.pending) return { kind: "pending" };

  const error = input.error?.trim() || null;
  if (error) return { kind: "failed", message: error, canRetry: true };

  if (success === "0") {
    return { kind: "failed", message: FAILED_MESSAGE, canRetry: false };
  }

  if (!input.attempted) return { kind: "pending" };

  return { kind: "failed", message: UNCONFIRMED_MESSAGE, canRetry: true };
}
