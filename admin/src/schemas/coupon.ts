import { z } from "zod";

export const couponTypeSchema = z.enum(["percent", "amount"]);
export type CouponType = z.infer<typeof couponTypeSchema>;

export interface Coupon {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  applicablePlans: string[];
  isActive: boolean;
}

export const createCouponSchema = z.object({
  code: z.string().min(1, "کد الزامی است").max(40, "کد باید حداکثر ۴۰ کاراکتر باشد"),
  type: couponTypeSchema,
  value: z.coerce.number().min(0, "مقدار نمی‌تواند منفی باشد"),
  maxUses: z.coerce.number().int().min(1).optional().nullable().catch(null),
  expiresAt: z
    .string()
    .optional()
    .nullable()
    .catch(null)
    .refine((v) => !v || new Date(v).getTime() > Date.now(), {
      message: "تاریخ انقضا نباید در گذشته باشد",
    }),
  applicablePlans: z.array(z.string()).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

export type CreateCouponValues = z.infer<typeof createCouponSchema>;
export type CreateCouponInput = z.input<typeof createCouponSchema>;

export const updateCouponSchema = z.object({
  id: z.string().min(1, "شناسه نامعتبر است"),
  code: z.string().min(1).max(40).optional(),
  type: z.enum(["percent", "amount"]).optional(),
  value: z.coerce.number().min(0).optional(),
  maxUses: z.coerce.number().int().min(1).optional().nullable(),
  expiresAt: z
    .string()
    .optional()
    .nullable()
    .refine((v) => !v || new Date(v).getTime() > Date.now(), {
      message: "تاریخ انقضا نباید در گذشته باشد",
    }),
  applicablePlans: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

export type UpdateCouponValues = z.infer<typeof updateCouponSchema>;
export type UpdateCouponInput = z.input<typeof updateCouponSchema>;
