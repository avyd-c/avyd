import { z } from "zod";

// Wire type for GET /admin/subscriptions + DELETE /admin/subscription/:id.
// Mirrors the backend `UserSubscription` row as the admin reads it.

export type SubscriptionStatus =
  | "pending"
  | "completed"
  | "failed"
  | "expired"
  | "cancelled";

export interface AdminSubscription {
  id: string;
  user: {
    id: string | null;
    name: string | null;
    phonenumber: string | null;
    role: string | null;
  } | null;
  plan: {
    id: string | null;
    key: string | null;
    name: string | null;
    price: number | null;
  } | null;
  planKey: string | null;
  durationInMonths: number | null;
  pricePaid: number | null;
  originalAmount: number | null;
  discountAmount: number | null;
  discountCode: string | null;
  status: SubscriptionStatus | null;
  startDate: string | null;
  endDate: string | null;
  authority: string | null;
  refId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/**
 * The statuses `AdminUpdateSubscriptionDto` accepts. `expired`/`cancelled` are
 * terminal-only: they exist on rows but are not in the update vocabulary, so
 * they must never be put in a request body.
 */
export const editableSubscriptionStatusSchema = z.enum([
  "pending",
  "completed",
  "failed",
]);
export type EditableSubscriptionStatus = z.infer<
  typeof editableSubscriptionStatusSchema
>;

/**
 * The terms the backend catalogue sells, in months
 * (`SUBSCRIPTION_DURATION_MONTHS` on the backend). Mirrored here because the
 * admin plan API does not expose per-plan durations. A historical row may hold
 * a retired term (e.g. 3 months); it stays selectable so correcting a price or
 * date never forces a duration change.
 */
export const SUBSCRIPTION_DURATION_OPTIONS = [1, 6, 12] as const;

/** Catalogue terms plus the row's own term, ascending and deduplicated. */
export function subscriptionDurationOptions(
  current: number | null | undefined,
): number[] {
  const options: number[] = [...SUBSCRIPTION_DURATION_OPTIONS];
  if (current && current > 0 && !options.includes(current)) {
    options.push(current);
  }
  return options.sort((a, b) => a - b);
}

/** An emptied input is "absent", not an empty string the backend would store. */
function blankToUndefined(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

const isoDate = (label: string) =>
  z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), `${label} معتبر نیست`);

/**
 * Exactly the `AdminUpdateSubscriptionDto` fields, every one of them optional
 * except `id`: `undefined` means "untouched" on the backend and is dropped from
 * the body. The backend ValidationPipe runs `forbidNonWhitelisted`, so nothing
 * else may ever be added here. Numbers are coerced because the DTO uses
 * `@Type(() => Number)`; dates travel as ISO strings parsed by `@Type(() => Date)`.
 */
export const updateSubscriptionShape = z.object({
  id: z.uuid("شناسه اشتراک نامعتبر است"),
  status: editableSubscriptionStatusSchema.optional(),
  planId: z.preprocess(
    blankToUndefined,
    z.uuid("شناسه پلن نامعتبر است").optional(),
  ),
  durationInMonths: z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ error: "مدت باید عدد باشد" })
      .int("مدت باید عدد صحیح باشد")
      .min(1, "مدت باید حداقل ۱ ماه باشد")
      .optional(),
  ),
  pricePaid: z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ error: "مبلغ باید عدد باشد" })
      .int("مبلغ باید عدد صحیح باشد")
      .min(0, "مبلغ نمی‌تواند منفی باشد")
      .optional(),
  ),
  startDate: z.preprocess(blankToUndefined, isoDate("تاریخ شروع").optional()),
  endDate: z.preprocess(blankToUndefined, isoDate("تاریخ پایان").optional()),
});

export type UpdateSubscriptionValues = z.infer<typeof updateSubscriptionShape>;
export type UpdateSubscriptionInput = z.input<typeof updateSubscriptionShape>;

/**
 * Form schema: the DTO shape plus the two cross-field rules. `allowedDurations`
 * is the row-aware list from `subscriptionDurationOptions`; the date rule only
 * fires when both ends are present (a single date is a valid partial update).
 */
export function createUpdateSubscriptionSchema(
  allowedDurations: readonly number[] = SUBSCRIPTION_DURATION_OPTIONS,
) {
  return updateSubscriptionShape
    .refine(
      (values) =>
        values.durationInMonths === undefined ||
        allowedDurations.includes(values.durationInMonths),
      {
        message: "مدت باید یکی از دوره‌های تعریف‌شده باشد",
        path: ["durationInMonths"],
      },
    )
    .refine(
      (values) =>
        !values.startDate ||
        !values.endDate ||
        Date.parse(values.endDate) > Date.parse(values.startDate),
      {
        message: "تاریخ پایان باید بعد از تاریخ شروع باشد",
        path: ["endDate"],
      },
    );
}
