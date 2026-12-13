import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";

/**
 * `GET /subscription/plans` — the active plan catalogue, ascending `sortOrder`.
 * Public: no auth required. The thunk returns the whole envelope, so a
 * fulfilled payload is `{ statusCode, success, message, data: PlanResponse[] }`
 * and the slice reads `payload.data`.
 */
export const getPlans = createAsyncThunk(
  "subscription/getPlans",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/subscription/plans");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * `GET /subscription/me` — the caller's own plan plus its live usage
 * (`{ plan, usage }`), behind `JwtAuthGuard`. Purchase, verify, discount-quote
 * and renewal is the same purchase route; this one stays a read.
 */
export const getCurrentPlan = createAsyncThunk(
  "subscription/getCurrentPlan",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/subscription/me");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export interface PurchaseSubscriptionBody {
  planKey: "free" | "plus" | "pro";
  durationInMonths: number;
  discountCode?: string;
}

export const purchaseSubscription = createAsyncThunk(
  "subscription/purchaseSubscription",
  async (body: PurchaseSubscriptionBody, ThunkAPI) => {
    try {
      const response = await api.post("/subscription/purchase", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const verifyPayment = createAsyncThunk(
  "subscription/verifyPayment",
  async (body: { authority: string; status?: string }, ThunkAPI) => {
    try {
      const response = await api.post("/subscription/verify", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export interface ValidateDiscountBody {
  code: string;
  planKey: "free" | "plus" | "pro";
  durationInMonths: number;
}

export const validateDiscount = createAsyncThunk(
  "subscription/validateDiscount",
  async (body: ValidateDiscountBody, ThunkAPI) => {
    try {
      const response = await api.post("/subscription/discount/validate", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * `GET /subscription/history` — the owner's own ledger, newest first, behind
 * `JwtAuthGuard`. `page`/`limit` default to 1/20 server-side and `limit` caps at
 * 100. The controller wraps the page inside `data`, so a fulfilled payload is
 * `{ ..., data: { items, total, page, limit } }`.
 */
export const getSubscriptionHistory = createAsyncThunk(
  "subscription/getSubscriptionHistory",
  async (params: { page?: number; limit?: number } = {}, ThunkAPI) => {
    try {
      const response = await api.get("/subscription/history", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);