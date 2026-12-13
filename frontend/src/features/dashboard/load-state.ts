import {
  getApiMessage,
  isBareEnvelope,
  isPlanLimitError,
} from "@/libs/api-errors";

/**
 * One render decision for every dashboard fetch surface.
 *
 * Issue #100: a failed fetch used to render as the empty state because pages
 * either ignored the slice `error` or let `items.length === 0` win. The rule
 * here is the single source of truth:
 *
 * - rows on screen + a failed refresh → `stale` (keep the rows, warn)
 * - rows on screen → `ready`
 * - no rows and a request in flight → `loading`
 * - no rows and a failure → `error` (never the empty copy)
 * - settled with no rows → `empty`
 */
export type LoadState = "loading" | "empty" | "error" | "ready" | "stale";

export function classifyLoad({
  pending,
  error,
  count,
}: {
  pending: boolean;
  error: unknown;
  count: number;
}): LoadState {
  if (count > 0) return error ? "stale" : "ready";
  if (pending) return "loading";
  if (error) return "error";
  return "empty";
}

/** Persian fallback when the failure carries no displayable message. */
export const LOAD_ERROR_FALLBACK = "دریافت اطلاعات انجام نشد";

const PERSIAN = /[\u0600-\u06FF]/;

/**
 * A displayable Persian error message. The server envelope message wins when
 * it is Persian; Latin-only defaults ("Rejected", "Network Error", …) are
 * never shown, because a thunk's `SerializedError.message` is the literal
 * status word, not something an owner should read.
 */
export function loadErrorMessage(
  err: unknown,
  fallback = LOAD_ERROR_FALLBACK
): string {
  const message = getApiMessage(err, fallback);
  return PERSIAN.test(message) ? message : fallback;
}

/** Copy for the stale warning shown while the last good data stays visible. */
export const STALE_NOTICE = "بروزرسانی انجام نشد؛ اطلاعات قبلی نمایش داده می‌شود.";

/** Persian fallback when a 403 carries no displayable server message. */
export const PERMISSION_DENIED_FALLBACK =
  "شما مجوز لازم برای انجام این عملیات را ندارید.";

/**
 * The HTTP status behind a failed request, whichever shape it arrived in:
 * an axios error (bare envelope under `response.data`) or the envelope a
 * thunk rejected with (`handleError`).
 */
function responseStatus(err: unknown): number | undefined {
  if (isBareEnvelope(err)) return err.statusCode;
  if (typeof err !== "object" || err === null || !("response" in err)) {
    return undefined;
  }
  const response = (
    err as { response?: { status?: unknown; data?: unknown } }
  ).response;
  if (!response) return undefined;
  if (typeof response.status === "number") return response.status;
  if (typeof response.data === "object" && response.data !== null) {
    const statusCode = (response.data as { statusCode?: unknown }).statusCode;
    if (typeof statusCode === "number") return statusCode;
  }
  return undefined;
}

/**
 * Whether the failure is an authorization refusal (403) that a retry can
 * never fix. A plan-ceiling 403 is excluded on purpose: it is an upgrade
 * prompt (`requiredPlan`), not a missing permission.
 *
 * Every other 403 renders as a permission denial, not only a
 * `CapabilitiesGuard` refusal: a register the employee is not assigned to, an
 * exhausted AI quota or an owner-only route answer 403 too. Their server
 * message is shown verbatim, but the envelope has no machine-readable reason
 * (it only carries `requiredPlan` for plan limits), so the client cannot tell
 * them apart; a `reason` field would be a backend envelope change, tracked as
 * a follow-up. Never match on the translated message.
 */
export function isPermissionDenied(err: unknown): boolean {
  if (err === null || err === undefined) return false;
  if (isPlanLimitError(err)) return false;
  return responseStatus(err) === 403;
}

/**
 * The permission-denied copy: the server's Persian message when it has one
 * (the backend sends `employee.capability_denied` in the request language),
 * the shared fallback otherwise.
 */
export function permissionDeniedMessage(err: unknown): string {
  return loadErrorMessage(err, PERMISSION_DENIED_FALLBACK);
}
