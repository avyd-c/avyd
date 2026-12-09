import { createSlice } from "@reduxjs/toolkit";
import { getApiMessage } from "@/libs/api-errors";
import type { ApiResponse } from "@/types/api";
import {
  getCurrentPlan,
  getPlans,
  purchaseSubscription,
  verifyPayment,
  validateDiscount,
} from "./action";

/** The three seeded plans, keyed as the server keys them. */
export type PlanKey = "free" | "plus" | "pro";

/**
 * A plan's caps. THREE STATES, NEVER TWO:
 *   `null` → unlimited, `0` → not part of the plan at all, `n > 0` → hard cap.
 * `null` and `0` must never be rendered the same way — see `format.ts`.
 */
export interface PlanLimitsResponse {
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

/** One catalogue entry. `price` is an integer amount in Toman. */
export interface PlanResponse {
  id: string;
  key: PlanKey;
  name: string;
  description: string;
  price: number;
  sortOrder: number;
  isActive: boolean;
  limits: PlanLimitsResponse;
}

/** What the caller has consumed this period. */
export interface PlanUsageResponse {
  menus: number;
  categories: number;
  items: number;
  employees: number;
  cashRegisters: number;
  aiRequestsThisMonth: number;
}

/** `GET /subscription/me` → the plan itself plus its live usage. */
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

export interface PurchaseResult {
  authority: string;
  amount: number;
  paymentUrl: string;
}

export interface VerifyPaymentResult {
  refId: string | number;
  authority: string;
  amount: number;
  planKey: PlanKey;
  endDate: string;
}

export interface ValidateDiscountResult {
  code: string;
  type: "percent" | "amount";
  value: number;
  baseAmount: number;
  discountAmount: number;
  payableAmount: number;
}

export interface SubscriptionState {
  plans: PlanResponse[];
  current: PlanSnapshotResponse | null;
  purchase: PurchaseResult | null;
  verifyResult: VerifyPaymentResult | null;
  discountPreview: ValidateDiscountResult | null;
  pending: boolean;
  error: string | null;
}

const initialState: SubscriptionState = {
  plans: [],
  current: null,
  purchase: null,
  verifyResult: null,
  discountPreview: null,
  pending: false,
  error: null,
};

const GENERIC_ERROR = "دریافت اطلاعات اشتراک ناموفق بود.";

/** The envelope's `data`, or null when the server sent none. */
const dataOf = <T,>(payload: unknown): T | null =>
  (payload as ApiResponse<T> | undefined)?.data ?? null;

function setPending(state: SubscriptionState) {
  state.pending = true;
  state.error = null;
}

function setDone(state: SubscriptionState) {
  state.pending = false;
  state.error = null;
}

const subscriptionSlice = createSlice({
  name: "subscription",
  initialState,
  reducers: {},
  extraReducers(builder) {
    for (const thunk of [getPlans, getCurrentPlan, purchaseSubscription, verifyPayment, validateDiscount]) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) => {
        state.pending = false;
        // `handleError` rejects with the whole envelope, so the server's Persian
        // message is in the payload; `action.error.message` is the generic RTK
        // string ("Rejected") and only reads as a last resort.
        state.error = getApiMessage(
          action.payload,
          action.error.message ?? GENERIC_ERROR
        );
      });
    }

    builder.addCase(getPlans.fulfilled, (state, action) => {
      setDone(state);
      state.plans = dataOf<PlanResponse[]>(action.payload) ?? [];
    });

    builder.addCase(getCurrentPlan.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf<PlanSnapshotResponse>(action.payload);
    });

    builder.addCase(purchaseSubscription.fulfilled, (state, action) => {
      setDone(state);
      state.purchase = dataOf<PurchaseResult>(action.payload);
    });

    builder.addCase(verifyPayment.fulfilled, (state, action) => {
      setDone(state);
      state.verifyResult = dataOf<VerifyPaymentResult>(action.payload);
    });

    builder.addCase(validateDiscount.fulfilled, (state, action) => {
      setDone(state);
      state.discountPreview = dataOf<ValidateDiscountResult>(action.payload);
    });
  },
});

export default subscriptionSlice.reducer;