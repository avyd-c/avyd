import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import { notifyError, notifySuccess } from "@/libs/toast";
import type { ItemOptionGroupType } from "@/store/menu/menuSlice";
import {
  normalizeLineSelections,
  validateLineSelections,
  type LineSelection,
} from "@/features/order/line-options";
import { parseTip, type TenderMethod } from "@/features/order/payment";

/**
 * One single-select pick on an order line. Must exactly match a group and an
 * option name on the item — the server resolves the priceDelta, so the client
 * never sends money for these. At most one pick per group, max 10 picks.
 */
export type OrderLineSelection = LineSelection;

export interface PublicOrderLine {
  menuItemId: string;
  qty: number;
  selections?: OrderLineSelection[];
}

/**
 * One line of a manual order as the UIs hold it. `optionGroups` is the item's
 * groups when the caller knows them: the builder then enforces the backend's
 * own rules before the request. It is client-only and never sent.
 */
export interface ManualOrderLine {
  menuItemId: string;
  qty: number;
  selections?: OrderLineSelection[];
  optionGroups?: ItemOptionGroupType[];
}

export interface CreatePublicOrderBody {
  items: PublicOrderLine[];
  type: string;
  table?: string;
  customerName: string;
  customerPhone?: string;
  notes?: string;
  lang?: string;
  source?: string;
  /**
   * Optional promo code (#197). Omitted when empty; the server validates it
   * and answers the discount/total on the created order.
   */
  discountCode?: string;
  /**
   * Optional tip in rials (#309). The only money field the client sends: the
   * server computes service charge and tax from the tenant rates and folds
   * the tip into the total. Omitted when zero.
   */
  tip?: number;
  // No pointsToRedeem here (#323): redemption is staff-only until the public
  // checkout can verify the customer's identity (#324). The backend public DTO
  // does not carry the field and rejects it as unknown, so the client must
  // never send it on this route.
}

export interface CreateManualOrderBody {
  menuId?: string;
  slug?: string;
  items: {
    menuItemId: string;
    qty: number;
    selections?: OrderLineSelection[];
  }[];
  type: string;
  table?: string;
  customerName: string;
  customerPhone?: string;
  notes?: string;
  lang?: string;
  source?: string;
  /**
   * Cash contract (#143/#144, locked):
   * - role=employee: `paymentMethod` REQUIRED, `cashRegisterId` must NOT be
   *   sent (the server resolves it from the employee's own open shift and
   *   answers 400 `shift.no_open_shift` with source `pos` when there is none).
   * - role=user/admin: `cashRegisterId` optional (must be an owned active
   *   register, else 404), `paymentMethod` optional (`credit` needs a phone),
   *   source `owner`.
   */
  cashRegisterId?: string;
  paymentMethod?: "cash" | "card" | "credit";
  /** Optional promo code (#197); omitted when empty. */
  discountCode?: string;
  /** Optional tip in rials (#309); omitted when zero, like the public route. */
  tip?: number;
  /**
   * Optional loyalty points to spend as a discount (#323); omitted when
   * absent. The server prices them and debits the customer ledger.
   */
  pointsToRedeem?: number;
  /**
   * Optional client-generated replay key (#290). A retried submit with the
   * same key answers the order the first call created instead of a duplicate;
   * the same key with a different payload is a 409. Manual orders only - the
   * public route does not accept it. The offline queue keeps it on the entry
   * and injects it here at replay time.
   */
  idempotencyKey?: string;
}

export const MANUAL_ORDER_PAYMENT_METHODS = ["cash", "card", "credit"] as const;

export type ManualOrderPaymentMethod =
  (typeof MANUAL_ORDER_PAYMENT_METHODS)[number];

export interface BuildManualOrderInput {
  /** `true` for role=employee — the register is server-resolved, never sent. */
  isEmployee: boolean;
  menuId?: string;
  slug?: string;
  items: ManualOrderLine[];
  type: string;
  table?: string;
  customerName: string;
  customerPhone?: string;
  notes?: string;
  lang?: string;
  source?: string;
  cashRegisterId?: string;
  paymentMethod?: string;
  /** Optional promo code (#197); blank is omitted from the body. */
  discountCode?: string;
  /** Optional tip in rials (#309); blank or 0 is omitted, a bad value errors. */
  tip?: number | string;
  /**
   * Optional loyalty points to redeem (#323); blank or 0 is omitted, a
   * malformed value errors. The client never computes the money value.
   */
  pointsToRedeem?: number | string;
}

export interface BuildManualOrderResult {
  body?: CreateManualOrderBody;
  /** Persian, display-ready — the caller shows it verbatim. */
  error?: string;
}

function trimOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * #323: the points to redeem are optional and never a money amount. The
 * builder forwards a positive integer only; blank and zero mean "untouched"
 * (omitted, like the tip) and a malformed value is rejected here with the
 * backend DTO's own rule instead of becoming a 400 after the form was filled.
 * The upper bound mirrors `@Max(2147483647)` so a count the DTO would reject
 * never reaches the wire.
 */
function parsePointsToRedeem(
  value: number | string | undefined
): { points?: number; error?: string } {
  const raw = typeof value === "string" ? value.trim() : value;
  if (raw === undefined || raw === "") return {};
  const n = typeof raw === "string" ? Number(raw) : raw;
  // Zero is "untouched", like the tip: the user cleared the field. It is
  // omitted rather than sent, because the backend DTO's Min(1) rejects 0.
  if (n === 0) return {};
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) {
    return {
      error: "امتیاز قابل استفاده باید عددی صحیح بین ۱ تا ۲٬۱۴۷٬۴۸۳٬۶۴۷ باشد.",
    };
  }
  return { points: n };
}

/**
 * Pure request-body builder for `POST /order/create` (cash contract).
 * No I/O, no DOM — safe for vitest.
 *
 * Guards (all Persian):
 * - empty cart / blank customer name are rejected for every role;
 * - a line's option picks are checked against the item's groups when the
 *   caller supplies them (`validateLineSelections`), so a missing required
 *   option is caught before the backend's 400;
 * - employee calls require `paymentMethod` and never carry `cashRegisterId`;
 * - `credit` requires a customer phone for every role (owner source included);
 * - blank optionals (`table`, `customerPhone`, `notes`, `cashRegisterId`,
 *   `paymentMethod`, `discountCode`) are omitted, never sent as `""` (whitelist 400).
 */
export function buildManualOrderBody(
  input: BuildManualOrderInput
): BuildManualOrderResult {
  const lines = Array.isArray(input.items)
    ? input.items.filter(
        (line) =>
          line &&
          typeof line.menuItemId === "string" &&
          line.menuItemId.trim() !== "" &&
          Number.isFinite(line.qty) &&
          line.qty > 0
      )
    : [];
  if (lines.length === 0) {
    return { error: "سبد خالی است — حداقل یک آیتم اضافه کن." };
  }
  for (const line of lines) {
    // Unconditional: with `optionGroups` unknown the helper still enforces
    // the structural rules (one pick per group, the backend's max of 10).
    const invalid = validateLineSelections(line.optionGroups, line.selections);
    if (invalid) return { error: invalid };
  }
  const customerName = trimOrUndefined(input.customerName);
  if (!customerName) {
    return { error: "نام مشتری الزامی است." };
  }
  const type = trimOrUndefined(input.type);
  if (!type) {
    return { error: "نوع سفارش را انتخاب کن." };
  }
  const paymentMethod = trimOrUndefined(input.paymentMethod);
  if (
    paymentMethod &&
    !(MANUAL_ORDER_PAYMENT_METHODS as readonly string[]).includes(paymentMethod)
  ) {
    return { error: "روش پرداخت نامعتبر است." };
  }
  if (input.isEmployee && !paymentMethod) {
    return { error: "روش پرداخت را انتخاب کن." };
  }
  const customerPhone = trimOrUndefined(input.customerPhone);
  if (paymentMethod === "credit" && !customerPhone) {
    return { error: "برای فروش اعتباری شماره تلفن الزامی است." };
  }
  const table = trimOrUndefined(input.table);
  const notes = trimOrUndefined(input.notes);
  const menuId = trimOrUndefined(input.menuId);
  const slug = trimOrUndefined(input.slug);
  const lang = trimOrUndefined(input.lang);
  const source = trimOrUndefined(input.source);
  const discountCode = trimOrUndefined(input.discountCode);
  // #309: the tip is the only money field the client sends. The server owns
  // service charge and tax, so a bad tip is rejected here with its own
  // message instead of becoming a 400 after the whole form was filled.
  const tip = parseTip(input.tip);
  if (tip.error) return { error: tip.error };
  // #323: points are priced by the server; the builder only forwards a
  // well-formed positive integer and rejects the rest.
  const points = parsePointsToRedeem(input.pointsToRedeem);
  if (points.error) return { error: points.error };
  // Employee calls never carry a register: the server resolves it from the
  // caller's own open shift. An owner call carries it only when picked.
  const cashRegisterId = input.isEmployee
    ? undefined
    : trimOrUndefined(input.cashRegisterId);

  const body: CreateManualOrderBody = {
    ...(menuId ? { menuId } : {}),
    ...(slug ? { slug } : {}),
    items: lines.map((line) => {
      const selections = normalizeLineSelections(line.selections);
      return {
        menuItemId: line.menuItemId.trim(),
        qty: line.qty,
        ...(selections.length > 0 ? { selections } : {}),
      };
    }),
    type,
    ...(table ? { table } : {}),
    customerName,
    ...(customerPhone ? { customerPhone } : {}),
    ...(notes ? { notes } : {}),
    ...(lang ? { lang } : {}),
    ...(source ? { source } : {}),
    ...(discountCode ? { discountCode } : {}),
    ...(cashRegisterId ? { cashRegisterId } : {}),
    ...(paymentMethod
      ? { paymentMethod: paymentMethod as ManualOrderPaymentMethod }
      : {}),
    ...(tip.tip ? { tip: tip.tip } : {}),
    ...(points.points ? { pointsToRedeem: points.points } : {}),
  };
  return { body };
}

/** The exact fields ManualOrderModal holds in local state (#31). */
export interface ManualOrderModalDraft {
  menuId: string;
  items: ManualOrderLine[];
  type: string;
  table?: string;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  paymentMethod?: string;
  discountCode?: string;
}

/**
 * #31 — the modal's pure draft → wire-body mapping. The role is always taken
 * from the caller (Redux), never from the draft, so an employee cannot fall
 * back to the owner flow and send a body without `paymentMethod`. For an
 * owner the body is byte-for-byte what the modal used to build: no payment
 * method and no register unless the caller supplies one.
 */
export function buildModalManualOrderBody(
  draft: ManualOrderModalDraft,
  isEmployee: boolean
): BuildManualOrderResult {
  return buildManualOrderBody({
    ...draft,
    isEmployee,
    customerName: draft.customerName?.trim() || "مشتری حضوری",
  });
}

export interface CancelPublicOrderBody {
  orderId: string;
  cancelToken: string;
  reason?: string;
}

export interface ChangeOrderStatusBody {
  orderId: string;
  to: string;
  note?: string;
  /** Optional prep estimate in minutes (#122). */
  etaMinutes?: number;
}

export interface RefundOrderBody {
  orderId: string;
  /** Whole rials; the server caps it at the order's refundable balance. */
  amount: number;
  reason?: string;
  /**
   * Client-generated replay key, one per attempt. A retry after a failure
   * reuses it so the server replays the original refund instead of writing a
   * second one; the same key with another amount is a 409 conflict.
   */
  idempotencyKey: string;
}

export interface OrdersListParams {
  status?: string;
  type?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface OrdersFeedParams {
  /** Watermark from the previous response, sent back verbatim. */
  since?: string;
  /**
   * Keyset continuation of a change set cut short by `limit`, echoed verbatim
   * from the previous response's `nextCursor*`. Both or neither: the server
   * rejects half a pair.
   */
  cursorUpdatedAt?: string;
  cursorId?: string;
  limit?: number;
}

export interface OrdersTrendParams {
  /**
   * Length of the window in days (1..30). Always a number on the wire — an
   * omitted value is the server's default of 7, never an empty `days`.
   */
  days?: number;
}

/**
 * The window `GET /orders/trend` serves when the caller sends no `days`. It
 * mirrors the backend DTO's own default so the slice can recognise which request
 * a response belongs to without being told twice.
 */
export const TREND_DEFAULT_DAYS = 7;

// Public thunks never log the visitor out (no session exists here).
const rejectPublic = (error: unknown, ThunkAPI: { rejectWithValue: (v: unknown) => unknown }) => {
  const err = error as ErrorResponse;
  return ThunkAPI.rejectWithValue(
    err.response?.data || "خطای ناشناخته رخ داد."
  );
};

export const createPublicOrder = createAsyncThunk(
  "order/createPublicOrder",
  async ({ slug, body }: { slug: string; body: CreatePublicOrderBody }, ThunkAPI) => {
    try {
      const response = await api.post(
        `/order/public/${encodeURIComponent(slug)}`,
        body
      );
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  }
);

export const createManualOrder = createAsyncThunk(
  "order/createManualOrder",
  async (body: CreateManualOrderBody, ThunkAPI) => {
    try {
      const response = await api.post("/order/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const cancelPublicOrder = createAsyncThunk(
  "order/cancelPublicOrder",
  async (body: CancelPublicOrderBody, ThunkAPI) => {
    try {
      const response = await api.post("/order/public/cancel", body);
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  }
);

export const trackPublicOrder = createAsyncThunk(
  "order/trackPublicOrder",
  async ({ id, token }: { id: string; token: string }, ThunkAPI) => {
    try {
      const response = await api.get(
        `/order/public/track/${encodeURIComponent(id)}`,
        { params: { token } }
      );
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  }
);

export const getOrders = createAsyncThunk(
  "order/getOrders",
  async (params: OrdersListParams, ThunkAPI) => {
    try {
      const response = await api.get("/orders", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * Lightweight change feed for the owner board — the poll that replaced the
 * full-list `getOrders()` poll. `since` is the walk's floor and the cursor pair
 * continues a change set the server cut short; the answer is the changed rows
 * (not an `OrderType`, a nine-field projection), the counters, the next
 * watermark and the next cursor. Authenticated, so a 401 goes through
 * `handleError` rather than a local reject.
 */
export const getOrdersFeed = createAsyncThunk(
  "order/getOrdersFeed",
  async (params: OrdersFeedParams, ThunkAPI) => {
    try {
      const response = await api.get("/orders/feed", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getOrder = createAsyncThunk(
  "order/getOrder",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(`/order/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const changeOrderStatus = createAsyncThunk(
  "order/changeOrderStatus",
  async (body: ChangeOrderStatusBody, ThunkAPI) => {
    try {
      const response = await api.post("/order/status", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * `POST /order/refund` (#198). The answer is one ledger row, not the order, so
 * the detail is re-read on success instead of patching `current` with it. The
 * request itself is idempotent on `(orderId, idempotencyKey)`; the caller owns
 * keeping the same key across retries.
 */
export const refundOrder = createAsyncThunk(
  "order/refundOrder",
  async (body: RefundOrderBody, ThunkAPI) => {
    try {
      const response = await api.post("/order/refund", body);
      notifySuccess(response.data?.message, "بازپرداخت ثبت شد");
      // Fire and forget: the refetch owns its own detail pending/error state,
      // and a failed refetch must not turn a recorded refund into a failure.
      ThunkAPI.dispatch(getOrder(body.orderId));
      return response.data;
    } catch (error) {
      notifyError(error, "ثبت بازپرداخت انجام نشد");
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getOrdersSummary = createAsyncThunk(
  "order/getOrdersSummary",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/orders/summary");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * `GET /orders/trend?days=N` — the owner's sales series. The answer is
 * `days` zero-filled ascending local-day buckets plus a `totals` /`previous`
 * pair, so the client draws the window as-is: no re-zero-filling, no rebuilding
 * of the date axis. `previous` is the equal-length window just before `from` and
 * is the only honest basis for a period-over-period percentage.
 *
 * Authenticated, so a 401 goes through `handleError` like the rest of the board.
 */
export const getOrdersTrend = createAsyncThunk(
  "order/getOrdersTrend",
  async (params: OrdersTrendParams, ThunkAPI) => {
    try {
      const response = await api.get("/orders/trend", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

// ---------------------------------------------------------------------------
// Payment: split tender and the online gateway (#312)
// ---------------------------------------------------------------------------

/**
 * One manual payment on an order. `online` is part of the wire enum but the
 * server refuses it here (`order.tender_online_requires_verification`) - an
 * online payment only exists through initiate/verify.
 */
export interface RegisterTenderBody {
  orderId: string;
  method: TenderMethod;
  /** Whole rials, 1..the remaining balance at the time of this row. */
  amount: number;
  /** 1..100 chars; one key per logical payment (`stableSubmitKey`). */
  idempotencyKey: string;
  /** Optional gateway reference, at most 100 chars. */
  gatewayRef?: string;
}

export interface InitiateOrderPaymentBody {
  orderId: string;
}

/**
 * The gateway's return parameters, sent verbatim from the callback URL.
 * `Authority` identifies the intent (never the order id); `Status` is only
 * forwarded when it is exactly `OK` / `NOK`.
 */
export interface VerifyOrderPaymentBody {
  Authority: string;
  Status?: "OK" | "NOK";
}

export const registerTender = createAsyncThunk(
  "order/registerTender",
  async (body: RegisterTenderBody, ThunkAPI) => {
    try {
      const response = await api.post("/order/tender", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * Start an online payment for the unpaid remainder. The amount is the
 * server's (remaining), never the client's: the body carries only the id.
 */
export const initiateOrderPayment = createAsyncThunk(
  "order/initiateOrderPayment",
  async (body: InitiateOrderPaymentBody, ThunkAPI) => {
    try {
      const response = await api.post("/order/payment/initiate", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * Confirm what the gateway did, on the public callback page. PUBLIC on
 * purpose: the returning visitor has no session to lose, so a 401 rejects
 * locally instead of logging anyone out.
 */
export const verifyOrderPayment = createAsyncThunk(
  "order/verifyOrderPayment",
  async (body: VerifyOrderPaymentBody, ThunkAPI) => {
    try {
      const response = await api.post("/order/payment/verify", body);
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  }
);
