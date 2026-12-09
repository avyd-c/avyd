import type { ApiFieldError, ApiResponse } from "@/types/api";

/**
 * Pure helpers for extracting server error information from an axios error.
 *
 * These have no DOM dependency and no side effects, so they are unit-testable
 * in Node with vitest (no jsdom).
 */

/** Type guard: is this an axios-like error whose response.data is our envelope? */
export function isApiEnvelopeError(
  err: unknown,
): err is { response: { data: ApiResponse } } {
  return (
    typeof err === "object" &&
    err !== null &&
    "response" in err &&
    typeof (err as { response?: unknown }).response === "object" &&
    (err as { response?: { data?: unknown } }).response !== null &&
    "data" in (err as { response?: { data?: unknown } }).response! &&
    typeof (
      (err as { response?: { data?: unknown } }).response!.data
    ) === "object"
  );
}

/**
 * Type guard: is this the envelope itself (a thunk rejection payload)?
 * Thunks reject with `error.response.data`, so forms see the envelope
 * directly, without the axios wrapper.
 */
export function isBareEnvelope(err: unknown): err is ApiResponse {
  return (
    typeof err === "object" &&
    err !== null &&
    !("response" in err) &&
    typeof (err as { message?: unknown }).message === "string"
  );
}

/** The envelope no matter which wrapper it arrived in, if any. */
function asEnvelope(err: unknown): ApiResponse | null {
  if (isApiEnvelopeError(err)) {
    const data = err.response.data;
    if (typeof data === "object" && data !== null) return data;
    return null;
  }
  if (isBareEnvelope(err)) return err;
  return null;
}

/**
 * Extract the server message from an error of any shape.
 *
 * Priority:
 * 1. `err.response.data.message` (axios error carrying our envelope)
 * 2. `err.message` (bare envelope rejection, or axios native)
 * 3. stringified `err` if it's a string
 * 4. `fallback`
 */
export function getApiMessage(
  err: unknown,
  fallback = "خطای ناشناخته رخ داد",
): string {
  const envelope = asEnvelope(err);
  if (envelope && envelope.message.trim()) return envelope.message;
  if (typeof err === "string" && err.trim()) return err;
  if (err && typeof err === "object") {
    const maybe = (err as { message?: unknown }).message;
    if (typeof maybe === "string" && maybe.trim()) return maybe;
  }
  return fallback;
}

/**
 * The backend i18n key for a plan-ceiling rejection. The wire carries the
 * translated message (fa/en via `Accept-Language`), so clients must NOT match
 * on `message` — detection is the sibling `requiredPlan` field the
 * `AllExceptionsFilter` adds beside the envelope (`PlanLimitExceededException`
 * → 403 `{..., requiredPlan: PlanKey | null}`).
 */
export const PLAN_LIMIT_EXCEEDED_KEY = "subscription.plan_limit_exceeded";

/** The three seeded plans, keyed as the server keys them. */
export type PlanKey = "free" | "plus" | "pro";

/**
 * The upgrade target when the server rejected a request for a plan ceiling.
 * `undefined` = not a plan-limit error; `null` = already on the top plan;
 * otherwise the cheapest plan that would allow the request.
 *
 * Reads both shapes thunks see: an axios error (`response.data`) and a bare
 * thunk rejection (`error.response.data`).
 */
export function getPlanLimitRequiredPlan(
  err: unknown,
): PlanKey | null | undefined {
  const envelope = asEnvelope(err);
  if (!envelope || !("requiredPlan" in envelope)) return undefined;
  const value = (envelope as { requiredPlan?: unknown }).requiredPlan;
  if (value === null) return null;
  if (value === "free" || value === "plus" || value === "pro") return value;
  return undefined;
}

/** Whether this error is a plan-ceiling rejection (any `requiredPlan`). */
export function isPlanLimitError(err: unknown): boolean {
  return getPlanLimitRequiredPlan(err) !== undefined;
}

/**
 * Extract the per-field errors array. Always returns an array (never undefined).
 */
export function getApiFieldErrors(err: unknown): ApiFieldError[] {
  const envelope = asEnvelope(err);
  if (envelope && Array.isArray(envelope.errors)) return envelope.errors;
  return [];
}

/**
 * Apply server field errors to a react-hook-form instance.
 *
 * Mapping:
 * - `field: "items.0.qty"` → `form.setError("items.0.qty", ...)`
 * - `field: "(body)"` → `form.setError("root", ...)`
 *
 * Returns the number of fields that were set, so the caller can show a summary
 * like "۳ فیلد نامعتبر" if desired.
 */
export function applyFieldErrors(
  err: unknown,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  form: any, // Use `any` to bypass react-hook-form's restrictive setError signature
): number {
  const errors = getApiFieldErrors(err);
  for (const e of errors) {
    const name = e.field === "(body)" ? "root" : e.field;
    form.setError(name, { type: "server", message: e.message });
  }
  return errors.length;
}
