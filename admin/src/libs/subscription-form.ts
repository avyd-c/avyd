import {
  createUpdateSubscriptionSchema,
  subscriptionDurationOptions,
  type AdminSubscription,
  type UpdateSubscriptionInput,
  type UpdateSubscriptionValues,
} from "@/schemas/subscription";
import { isEditableSubscriptionStatus } from "./page-state";

/**
 * Pure row <-> form mapping for the subscription edit panel. No store, no HTTP:
 * everything here is covered by `subscription-form.spec.ts`.
 */

/** ISO instant -> Date for the shamsi DatePicker; empty/invalid -> undefined. */
export function toDate(value: unknown): Date | undefined {
  if (!value || typeof value !== "string") return undefined;
  const day = new Date(value);
  return Number.isNaN(day.getTime()) ? undefined : day;
}

/**
 * DatePicker day -> ISO at local NOON. Noon keeps the calendar day stable in
 * every timezone the panel is opened from, while the backend still receives a
 * full instant (same rule as the coupon/user date fields).
 */
export function toNoonISO(day: Date): string {
  const atNoon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
  return atNoon.toISOString();
}

/**
 * Row -> edit-form defaults. `status` is only prefilled when the update DTO can
 * carry it: an `expired`/`cancelled` row keeps its status out of the body until
 * the admin picks a new one. Null optionals render as empty fields.
 */
export function subscriptionToFormValues(
  row: AdminSubscription,
): UpdateSubscriptionInput {
  return {
    id: row.id,
    status: isEditableSubscriptionStatus(row.status) ? row.status : undefined,
    planId: row.plan?.id ?? "",
    durationInMonths: row.durationInMonths ?? undefined,
    pricePaid: row.pricePaid ?? undefined,
    startDate: row.startDate ?? "",
    endDate: row.endDate ?? "",
  };
}

/**
 * Form values -> exact `AdminUpdateSubscriptionDto` body. Empty optionals are
 * dropped (`undefined` means "untouched" to the backend), numbers are already
 * coerced by the schema and dates are ISO strings from the DatePicker. The final
 * parse pins the body to the DTO and strips anything else, so an unknown key can
 * never reach the `forbidNonWhitelisted` pipe.
 */
export function buildSubscriptionUpdatePayload(
  values: UpdateSubscriptionValues,
): UpdateSubscriptionValues {
  const payload: UpdateSubscriptionValues = { id: values.id };
  if (values.status !== undefined) payload.status = values.status;
  if (values.planId) payload.planId = values.planId;
  if (values.durationInMonths !== undefined) {
    payload.durationInMonths = values.durationInMonths;
  }
  if (values.pricePaid !== undefined) payload.pricePaid = values.pricePaid;
  if (values.startDate) payload.startDate = values.startDate;
  if (values.endDate) payload.endDate = values.endDate;
  return createUpdateSubscriptionSchema(
    subscriptionDurationOptions(values.durationInMonths),
  ).parse(payload);
}

/**
 * Merge the server's updated row over the cached one. A message-only response
 * (no data) keeps the row exactly as it was — never an optimistic overwrite.
 */
export function mergeSubscriptionRow(
  row: AdminSubscription,
  updated: Partial<AdminSubscription> | null | undefined,
): AdminSubscription {
  if (!updated || typeof updated !== "object") return row;
  return { ...row, ...updated };
}
