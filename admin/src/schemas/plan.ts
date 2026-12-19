import { z } from "zod";

// Wire types for GET /admin/plans and POST /admin/plans/update.
// The three plans are seeded server-side and `key` is a stable identifier:
// there is no create and no delete, only an edit of name/description/price
// and the active flag. Mirrors the backend PlanResponse / AdminUpdatePlanDto.

/** Stable plan identifiers seeded by the server. Read-only — never sent back. */
export const planKeySchema = z.enum(["free", "plus", "pro"]);
export type PlanKey = z.infer<typeof planKeySchema>;

/**
 * Quotas of one plan. `null` means UNLIMITED and `0` means the feature is not
 * part of the plan — two different states that must never render the same
 * («نامحدود» vs «۰»).
 */
export interface PlanLimits {
  menus: number | null;
  categories: number | null;
  items: number | null;
  orders: boolean;
  inventory: boolean;
  receipts: boolean;
  ai: boolean;
  aiRequestsPerMonth: number | null;
  employees: number | null;
  cashRegisters: number | null;
}

/** One row of `GET /admin/plans` — inactive plans are included. */
export interface Plan {
  id: string;
  key: PlanKey;
  name: string;
  description: string;
  price: number;
  sortOrder: number;
  isActive: boolean;
  limits: PlanLimits;
}

/**
 * Exactly the AdminUpdatePlanDto fields. The backend ValidationPipe runs
 * `forbidNonWhitelisted`, so `key`, `sortOrder` and `limits` must never be
 * added here — sending them is a 400. Every bound below mirrors a backend
 * validation so the form rejects a value the server would reject.
 */
export const updatePlanSchema = z.object({
  id: z.string().min(1, "شناسه پلن نامعتبر است"),
  name: z
    .string()
    .min(2, "نام پلن باید حداقل ۲ کاراکتر باشد")
    .max(40, "نام پلن باید حداکثر ۴۰ کاراکتر باشد"),
  description: z.string().max(300, "توضیحات باید حداکثر ۳۰۰ کاراکتر باشد"),
  price: z.coerce
    .number({ error: "قیمت باید عدد باشد" })
    .int("قیمت باید عدد صحیح باشد")
    .min(0, "قیمت نمی‌تواند منفی باشد")
    .max(200_000_000, "قیمت حداکثر ۲۰۰٬۰۰۰٬۰۰۰ تومان است"),
  isActive: z.boolean(),
});

export type UpdatePlanValues = z.infer<typeof updatePlanSchema>;
export type UpdatePlanInput = z.input<typeof updatePlanSchema>;
