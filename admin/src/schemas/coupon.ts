import { z } from "zod";
import { planKeySchema, type PlanKey } from "./plan";

export const couponTypeSchema = z.enum(["percent", "amount"]);
export type CouponType = z.infer<typeof couponTypeSchema>;

/** Wire row of `GET /admin/discounts` and the body of the admin discount routes. */
export interface Coupon {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  /** Empty = applies to every plan. Values are exactly the backend PLAN_KEYS. */
  applicablePlans: PlanKey[];
  /** When true, the code applies to order purchases (not subscriptions). */
  applicableToOrders: boolean;
  isActive: boolean;
}

/**
 * The editable fields shared by create and edit. Mirrors CreateDiscountDto:
 * `usedCount` is deliberately absent — the server owns it and an edit must
 * never reset it.
 */
const couponFields = {
  code: z
    .string()
    .trim()
    .min(1, "کد الزامی است")
    .max(40, "کد باید حداکثر ۴۰ کاراکتر باشد"),
  type: couponTypeSchema,
  value: z.coerce
    .number({ error: "مقدار باید عدد باشد" })
    .min(0, "مقدار نمی‌تواند منفی باشد"),
  // No `.catch(null)`: an invalid ceiling (0, 1.5, …) must surface its Persian
  // message instead of silently becoming "unlimited". An emptied number input
  // emits undefined, which `.optional()` accepts.
  maxUses: z.coerce
    .number()
    .int("سقف استفاده باید عدد صحیح باشد")
    .min(1, "سقف استفاده باید حداقل ۱ باشد")
    .optional()
    .nullable(),
  applicablePlans: z.array(planKeySchema).optional().default([]),
  applicableToOrders: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
};

export const createCouponSchema = z.object({
  ...couponFields,
  expiresAt: z
    .string()
    .optional()
    .nullable()
    .catch(null)
    .refine((v) => !v || new Date(v).getTime() > Date.now(), {
      message: "تاریخ انقضا نباید در گذشته باشد",
    }),
});

export type CreateCouponValues = z.infer<typeof createCouponSchema>;
export type CreateCouponInput = z.input<typeof createCouponSchema>;

/**
 * Edit mode: same fields without the "not in the past" rule, because an
 * already-expired coupon is still editable (fix a typo, extend the date) and
 * the backend accepts any ISO date on update.
 */
export const editCouponSchema = z.object({
  ...couponFields,
  expiresAt: z.string().optional().nullable().catch(null),
});

/**
 * Exact UpdateDiscountDto body plus `id`. Every editable field is optional,
 * mirroring the backend DTO, so the isActive toggle can send `{ id, isActive }`.
 * `usedCount` is not in the DTO and must never be added here: the global
 * ValidationPipe forbids unknown fields (400) and an edit must not reset it.
 */
export const updateCouponSchema = z.object({
  id: z.string().min(1, "شناسه نامعتبر است"),
  code: z
    .string()
    .trim()
    .min(1, "کد الزامی است")
    .max(40, "کد باید حداکثر ۴۰ کاراکتر باشد")
    .optional(),
  type: couponTypeSchema.optional(),
  value: z.coerce
    .number({ error: "مقدار باید عدد باشد" })
    .min(0, "مقدار نمی‌تواند منفی باشد")
    .optional(),
  maxUses: z.coerce
    .number()
    .int("سقف استفاده باید عدد صحیح باشد")
    .min(1, "سقف استفاده باید حداقل ۱ باشد")
    .nullable()
    .optional(),
  expiresAt: z.string().nullable().optional(),
  applicablePlans: z.array(planKeySchema).optional(),
  applicableToOrders: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export type UpdateCouponValues = z.infer<typeof updateCouponSchema>;
export type UpdateCouponInput = z.input<typeof updateCouponSchema>;
