/**
 * Response shapes for the subscription-plan API.
 *
 * Interfaces, not classes: nothing here is ever instantiated or validated —
 * these describe what the repository maps a `SubscriptionPlan` document onto
 * before the controller hands it to `ResponseInterceptor`. The single source of
 * truth for the three plan keys lives here too (`PLAN_KEYS`), so the schema's
 * `enum` and any `@IsIn` read the same array the API can return.
 */

export const PLAN_KEYS = ['free', 'plus', 'pro'] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export interface PlanLimitsResponse {
  /** null = unlimited (پرو). 0 = the capability is not part of the plan (رایگان). */
  menus: number | null;
  categories: number | null;
  items: number | null;
  orders: boolean;
  inventory: boolean;
  receipts: boolean;
  ai: boolean;
  /** #322: the loyalty programme is an on/off capability. */
  loyalty: boolean;
  aiRequestsPerMonth: number | null;
  employees: number | null;
  cashRegisters: number | null;
  /** Media storage in bytes. null = unlimited (پرو). */
  storageBytes: number | null;
}

export interface PlanResponse {
  id: string;
  key: PlanKey;
  name: string;
  description: string;
  /** Toman. */
  price: number;
  sortOrder: number;
  isActive: boolean;
  limits: PlanLimitsResponse;
}

export interface PlanUsageResponse {
  menus: number;
  categories: number;
  items: number;
  employees: number;
  cashRegisters: number;
  aiRequestsThisMonth: number;
  /** Sum of owned Media bytes (the quota meter). */
  storageBytes: number;
}

export interface PlanSubscriptionResponse {
  startDate: string | null;
  endDate: string | null;
  daysRemaining: number | null;
  isExpiringSoon: boolean;
  /**
   * Term of the newest completed/cancelled subscription for the current plan;
   * null when none exists.
   */
  durationInMonths: number | null;
  /** Toman actually paid for that term; null when none exists. */
  pricePaid: number | null;
}

export interface PlanSnapshotResponse {
  plan: PlanResponse;
  usage: PlanUsageResponse;
  subscription?: PlanSubscriptionResponse | null;
}
