import {
  updateCouponSchema,
  type Coupon,
  type CreateCouponValues,
  type UpdateCouponValues,
} from "@/schemas/coupon";
import { planKeySchema, type PlanKey } from "@/schemas/plan";

/** Persian label of every plan key. Order matches the backend PLAN_KEYS. */
const PLAN_LABELS: Record<PlanKey, string> = {
  free: "رایگان",
  plus: "پلاس",
  pro: "پرو",
};

/** Options of the `applicablePlans` MultiSelectInput. */
export const PLAN_OPTIONS: { value: PlanKey; label: string }[] = [
  { value: "free", label: PLAN_LABELS.free },
  { value: "plus", label: PLAN_LABELS.plus },
  { value: "pro", label: PLAN_LABELS.pro },
];

/**
 * Keep only real plan keys, deduplicated, in input order. Server rows and form
 * values both pass through here so an unknown key can never reach the backend
 * (its DTO validates each item against PLAN_KEYS).
 */
export function parseApplicablePlans(value: unknown): PlanKey[] {
  if (!Array.isArray(value)) return [];
  const plans: PlanKey[] = [];
  for (const item of value) {
    const parsed = planKeySchema.safeParse(item);
    if (parsed.success && !plans.includes(parsed.data)) plans.push(parsed.data);
  }
  return plans;
}

/**
 * List-cell text. No targeting is a real state («همه پلن‌ها»), never a blank
 * cell: an empty array means the coupon applies to every plan.
 */
export function applicablePlansLabel(
  plans: readonly string[] | null | undefined,
): string {
  const parsed = parseApplicablePlans(plans);
  if (parsed.length === 0) return "همه پلن‌ها";
  return parsed.map((key) => PLAN_LABELS[key]).join("، ");
}

/** Coupon row -> edit-form defaults. `usedCount` is not a form field. */
export function couponToFormValues(coupon: Coupon): CreateCouponValues {
  return {
    code: coupon.code,
    type: coupon.type,
    value: coupon.value,
    // null and undefined both render as an empty field; the form's optional
    // types are undefined-based.
    maxUses: coupon.maxUses ?? undefined,
    expiresAt: coupon.expiresAt ?? undefined,
    applicablePlans: parseApplicablePlans(coupon.applicablePlans),
    applicableToOrders: coupon.applicableToOrders ?? false,
    isActive: coupon.isActive,
  };
}

/**
 * Edit-form values -> exact UpdateDiscountDto body. An emptied optional field
 * becomes `null` (the backend reads it as "clear it"); `usedCount` is never
 * copied into the body, so an edit cannot reset the usage counter.
 */
export function buildCouponUpdatePayload(
  id: string,
  values: CreateCouponValues,
): UpdateCouponValues {
  return {
    id,
    code: values.code.trim(),
    type: values.type,
    value: values.value,
    maxUses: values.maxUses ?? null,
    expiresAt: values.expiresAt ?? null,
    applicablePlans: parseApplicablePlans(values.applicablePlans),
    applicableToOrders: values.applicableToOrders ?? false,
    isActive: values.isActive ?? true,
  };
}

/**
 * Drop `undefined` fields so the request body carries only what changed.
 * `null` is kept on purpose: it is how maxUses/expiresAt are cleared. The
 * final parse pins the body to UpdateDiscountDto and strips anything else
 * (notably `usedCount`), so an edit can never reset the usage counter.
 */
export function toUpdatePayload(
  values: UpdateCouponValues,
): UpdateCouponValues {
  const payload: UpdateCouponValues = { id: values.id };
  if (values.code !== undefined) payload.code = values.code.trim();
  if (values.type !== undefined) payload.type = values.type;
  if (values.value !== undefined) payload.value = values.value;
  if (values.maxUses !== undefined) payload.maxUses = values.maxUses;
  if (values.expiresAt !== undefined) payload.expiresAt = values.expiresAt;
  if (values.applicablePlans !== undefined) {
    payload.applicablePlans = parseApplicablePlans(values.applicablePlans);
  }
  if (values.applicableToOrders !== undefined) {
    payload.applicableToOrders = values.applicableToOrders;
  }
  if (values.isActive !== undefined) payload.isActive = values.isActive;
  return updateCouponSchema.parse(payload);
}
