import {
  getApiMessage,
  getPlanLimitRequiredPlan,
  type PlanKey,
} from "@/libs/api-errors";

/**
 * View state of the customer-debts list.
 *
 * `GET /order/debt` is plan-gated and a plan-ceiling rejection arrives as a
 * 403 `subscription.plan_limit_exceeded` envelope. Its `message` is already
 * translated by the server, and the slice only keeps the thunk's
 * `SerializedError` whose message is the literal status word "Rejected" — so
 * neither is ever rendered. A plan limit is detected only through the
 * envelope's `requiredPlan` (`getPlanLimitRequiredPlan`), and every other
 * failure is reduced to a Persian message here.
 */
export type DebtsView =
  | { status: "loading" }
  | { status: "ready" }
  | { status: "plan-limit"; requiredPlan: PlanKey | null }
  | { status: "error"; message: string };

export const DEBTS_ERROR_FALLBACK = "دریافت بدهی‌ها انجام نشد";

const PERSIAN = /[\u0600-\u06FF]/;

/**
 * A displayable Persian message. The server envelope message wins when it is
 * Persian; Latin-only defaults ("Rejected", "Network Error", …) are never
 * shown. A transport failure reaches the page as `handleError`'s Persian
 * fallback string (`error.response?.data ?? "خطای ناشناخته رخ داد."`), so
 * there is no separate network branch here.
 */
export function debtsErrorMessage(err: unknown): string {
  const message = getApiMessage(err, DEBTS_ERROR_FALLBACK);
  return PERSIAN.test(message) ? message : DEBTS_ERROR_FALLBACK;
}

/** Map a settled `getDebts` thunk to the debts view state. */
export function classifyDebtsResult(
  outcome: { ok: true } | { ok: false; error: unknown },
): Exclude<DebtsView, { status: "loading" }> {
  if (outcome.ok) return { status: "ready" };
  const requiredPlan = getPlanLimitRequiredPlan(outcome.error);
  if (requiredPlan !== undefined) {
    return { status: "plan-limit", requiredPlan };
  }
  return { status: "error", message: debtsErrorMessage(outcome.error) };
}

/**
 * Initial view before the first request settles. Rows already in the slice
 * stay visible instead of being hidden behind a loading state.
 */
export function initialDebtsView(hasRows: boolean): DebtsView {
  return hasRows ? { status: "ready" } : { status: "loading" };
}

/**
 * View after a failed reload. With rows already on screen the list stays
 * visible (the failure is only toasted); with an empty list the failure
 * replaces the list.
 */
export function debtsFailureView(err: unknown, hasRows: boolean): DebtsView {
  if (hasRows) return { status: "ready" };
  return classifyDebtsResult({ ok: false, error: err });
}
