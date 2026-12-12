/**
 * Response shapes for discount codes.
 *
 * `DISCOUNT_TYPES` is the single source of truth for the const-array + union
 * pattern (see CONVENTIONS-backend: no TypeScript enums anywhere).
 */

import { PlanKey } from './plan-response';

export const DISCOUNT_TYPES = ['percent', 'amount'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export interface DiscountResponse {
  id: string;
  code: string;
  type: DiscountType;
  value: number;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  applicablePlans: PlanKey[];
  /** #197: true when the code applies to orders instead of subscriptions. */
  applicableToOrders: boolean;
  isActive: boolean;
}

export interface ValidateDiscountResponse {
  code: string;
  type: DiscountType;
  value: number;
  /** Toman. */
  baseAmount: number;
  /** Toman. */
  discountAmount: number;
  /** Toman. */
  payableAmount: number;
}
