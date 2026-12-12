import { getApiMessage } from "@/libs/api-errors";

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
