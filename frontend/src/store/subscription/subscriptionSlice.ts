import { createSlice } from "@reduxjs/toolkit";
import { getApiMessage } from "@/libs/api-errors";
import type { ApiResponse } from "@/types/api";
import {
  getCurrentPlan,
  getPlans,
  getSubscriptionHistory,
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
  /**
   * #322: the loyalty club capability. Optional because a snapshot cached
   * before the backend sent it (or a fixture) may lack the field;
   * `isFeatureAllowed` treats a missing value as allowed, so it never hides the
   * club, while `planFeatureRows` only shows «فعال» for an explicit true.
   */
  loyalty?: boolean;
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

/**
 * One row of the owner's subscription ledger (`GET /subscription/history`,
 * issue #208). The wire shape is additive: the receipt fields may be absent on
 * older rows, hence the `null`s.
 *
 * There is deliberately no `authority` field: it is a payment token, not a
 * receipt field, and the server never sends it on this route.
 */
export interface SubscriptionHistoryItem {
  id: string;
  /** The plan id; resolve against the catalogue for a display name. */
  plan: string;
  /** `pending | completed | failed | expired | cancelled` (server string). */
  status: string;
  durationInMonths: number;
  /** Toman actually paid. */
  pricePaid: number;
  /** Toman before discount and upgrade credit; null when not recorded. */
  originalAmount: number | null;
  /** Coupon + upgrade credit, in Toman; null when not recorded, 0 = none. */
  discountAmount: number | null;
  discountCode: string | null;
  /** Gateway reference for the receipt. Never the payment `authority` token. */
  refId: string | null;
  startDate: string | null;
  endDate: string | null;
  createdAt: string | null;
}

/**
 * The `data` payload of `GET /subscription/history`. Page arithmetic lives
 * inside `data` (the controller does not emit a top-level `meta`).
 */
export interface SubscriptionHistoryPage {
  items: SubscriptionHistoryItem[];
  total: number;
  page: number;
  limit: number;
}

export interface SubscriptionState {
  plans: PlanResponse[];
  current: PlanSnapshotResponse | null;
  purchase: PurchaseResult | null;
  verifyResult: VerifyPaymentResult | null;
  discountPreview: ValidateDiscountResult | null;
  history: SubscriptionHistoryPage | null;
  /**
   * The page of the newest dispatched history request. A slow older response
   * must never replace newer rows (or clear the newer request's spinner), so a
   * settlement whose `meta.arg.page` no longer matches is ignored.
   */
  historyRequestedPage: number | null;
  pending: boolean;
  error: string | null;
}

const initialState: SubscriptionState = {
  plans: [],
  current: null,
  purchase: null,
  verifyResult: null,
  discountPreview: null,
  history: null,
  historyRequestedPage: null,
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

/**
 * Whether a history settlement still belongs to the newest dispatched page.
 * `null` (nothing tracked yet, e.g. right after a store reset) accepts it.
 */
function isCurrentHistoryRequest(
  requestedPage: number | null,
  arg: { page?: number } | undefined
): boolean {
  return requestedPage === null || (arg?.page ?? 1) === requestedPage;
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

    // History is the one thunk that can settle out of order: the owner pages
    // faster than the network answers, and a slow page-2 response must not
    // overwrite page-3 rows or clear page-3's spinner.
    builder.addCase(getSubscriptionHistory.pending, (state, action) => {
      setPending(state);
      state.historyRequestedPage = action.meta.arg?.page ?? 1;
    });

    builder.addCase(getSubscriptionHistory.rejected, (state, action) => {
      if (!isCurrentHistoryRequest(state.historyRequestedPage, action.meta.arg)) {
        return;
      }
      state.pending = false;
      state.error = getApiMessage(
        action.payload,
        action.error.message ?? GENERIC_ERROR
      );
    });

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

    builder.addCase(getSubscriptionHistory.fulfilled, (state, action) => {
      if (!isCurrentHistoryRequest(state.historyRequestedPage, action.meta.arg)) {
        return;
      }
      setDone(state);
      state.history = dataOf<SubscriptionHistoryPage>(action.payload);
    });
  },
});

export default subscriptionSlice.reducer;