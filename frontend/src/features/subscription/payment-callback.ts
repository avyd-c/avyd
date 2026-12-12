/**
 * The pure state machine behind `/subscription/callback` (the Zarinpal return
 * URL). No React, no store, no axios: the page reads the query string, this
 * module decides what the user sees.
 *
 * THE ONE RULE: the page must never render an empty card. Every combination of
 * inputs lands on exactly one of four views:
 *   pending → we are (about to be) verifying with the server
 *   success → the verify thunk returned a result
 *   failed  → the gateway said NOK, or verify rejected
 *   invalid → there is no usable `Authority`, so nothing can be verified
 *
 * `Authority` is validated before it is sent anywhere (trimmed, non-empty,
 * URL-safe, bounded) and `Status` is only recognised as `OK` / `NOK`; anything
 * else is treated as absent instead of being trusted. A date is only printed
 * when it parses — `new Date("garbage").toLocaleDateString()` would otherwise
 * put «Invalid Date» in front of the user.
 */

/** `Status` values the payment gateway sends back. */
export type CallbackStatus = "OK" | "NOK";

/** The two query parameters the gateway appends to the callback URL. */
export interface CallbackParams {
  authority: string | null;
  status: CallbackStatus | null;
}

/** Only the verified fields the callback renders. `VerifyPaymentResult` fits. */
export interface CallbackVerifyResult {
  refId: string | number;
  endDate: string;
}

/** Everything the page knows when it renders. */
export interface CallbackInput {
  authority: string | null | undefined;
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

/** Zarinpal authorities are URL-safe tokens; anything else is not one. */
const AUTHORITY_PATTERN = /^[A-Za-z0-9._~-]+$/;
/** Defensive bound: an authority is a short token, not a document. */
const AUTHORITY_MAX_LENGTH = 128;

/**
 * A usable `Authority`, or null. Trims the query-string whitespace, rejects an
 * empty value, an over-long one and anything that is not a URL-safe token, so
 * a mangled/hand-typed link can never reach `POST /subscription/verify`.
 */
export function normalizeAuthority(
  raw: string | null | undefined
): string | null {
  const value = raw?.trim() ?? "";
  if (!value || value.length > AUTHORITY_MAX_LENGTH) return null;
  return AUTHORITY_PATTERN.test(value) ? value : null;
}

/**
 * `OK` / `NOK` (case-insensitive), or null for a missing/unknown status. An
 * unknown status is never treated as success or failure by itself.
 */
export function normalizeCallbackStatus(
  raw: string | null | undefined
): CallbackStatus | null {
  const value = raw?.trim().toUpperCase() ?? "";
  return value === "OK" || value === "NOK" ? value : null;
}

/** Read and validate the two callback parameters from a query string. */
export function parseCallbackParams(search: string): CallbackParams {
  const params = new URLSearchParams(search);
  return {
    authority: normalizeAuthority(params.get("Authority")),
    status: normalizeCallbackStatus(params.get("Status")),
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
 *   3. no usable authority → failed for an explicit NOK, else invalid
 *   4. verify in flight → pending
 *   5. a rejected verify → failed with the server message, retryable
 *   6. gateway NOK without a server error yet → failed
 *   7. authority but no attempt yet → pending (the effect is about to dispatch)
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

  const authority = normalizeAuthority(input.authority);
  const status = normalizeCallbackStatus(input.status);

  if (!authority) {
    return status === "NOK"
      ? { kind: "failed", message: FAILED_MESSAGE, canRetry: false }
      : { kind: "invalid", message: INVALID_LINK_MESSAGE };
  }

  if (input.pending) return { kind: "pending" };

  const error = input.error?.trim() || null;
  if (error) return { kind: "failed", message: error, canRetry: true };

  if (status === "NOK") {
    return { kind: "failed", message: FAILED_MESSAGE, canRetry: false };
  }

  if (!input.attempted) return { kind: "pending" };

  return { kind: "failed", message: UNCONFIRMED_MESSAGE, canRetry: true };
}
