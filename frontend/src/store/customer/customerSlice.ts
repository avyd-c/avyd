import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { CustomerType } from "@/features/customer/types";
import { normalizeCustomer, readCustomerPage } from "@/features/customer/list";
import {
  POINTS_PAGE_SIZE,
  readCustomerPoints,
  type PointsEntry,
  type PointsReason,
} from "@/features/loyalty/points";
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  getCustomerPoints,
  getCustomers,
  updateCustomer,
} from "./action";

/**
 * The points tab's state (#324). It is keyed by the request, like the detail
 * row: a late answer for customer A never paints customer B's page.
 */
export interface CustomerPointsState {
  customerId: string | null;
  balance: number;
  expiringSoon: number;
  entries: PointsEntry[];
  total: number;
  page: number;
  limit: number;
  /** The reason filter the current page was read with. */
  reason: PointsReason | null;
  requestId: string | null;
  pending: boolean;
  error: SerializedError | null;
  /** The raw rejection behind `error`; the envelope's statusCode lives here. */
  lastError: unknown;
}

export function emptyCustomerPoints(): CustomerPointsState {
  return {
    customerId: null,
    balance: 0,
    expiringSoon: 0,
    entries: [],
    total: 0,
    page: 1,
    limit: POINTS_PAGE_SIZE,
    reason: null,
    requestId: null,
    pending: false,
    error: null,
    lastError: null,
  };
}

export interface CustomerState {
  items: CustomerType[];
  /** Full count of matching customers from `meta.total`, not items.length. */
  total: number;
  page: number;
  limit: number;
  current: CustomerType | null;
  /**
   * Request id of the latest detail query. A slower older response (customer
   * A after the owner already opened B) is dropped instead of overwriting the
   * row on screen.
   */
  currentRequestId: string | null;
  lastCreated: CustomerType | null;
  /** The loyalty balance/ledger of the customer on screen (#324). */
  points: CustomerPointsState;
  pending: boolean;
  error: SerializedError | null;
  /**
   * The raw rejection behind `error`. RTK's `SerializedError` keeps only
   * name/message/stack, so the envelope's `statusCode` (a 403, a plan limit)
   * survives only here.
   */
  lastError: unknown;
}

const initialState: CustomerState = {
  items: [],
  total: 0,
  page: 1,
  limit: 10,
  current: null,
  currentRequestId: null,
  lastCreated: null,
  points: emptyCustomerPoints(),
  pending: false,
  error: null,
  lastError: null,
};

function setPending(state: CustomerState) {
  state.pending = true;
  state.error = null;
  state.lastError = null;
}

function setRejected(
  state: CustomerState,
  action: { error: SerializedError; payload?: unknown }
) {
  state.pending = false;
  state.error = action.error;
  state.lastError = action.payload ?? action.error;
}

function setDone(state: CustomerState) {
  state.pending = false;
  state.error = null;
  state.lastError = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const customerSlice = createSlice({
  name: "customer",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
      // A response still in flight for the cleared page must not resurrect it.
      state.currentRequestId = null;
      // The points belong to the customer being left, not to the next one.
      state.points = emptyCustomerPoints();
    },
    clearLastCreated(state) {
      state.lastCreated = null;
    },
  },
  extraReducers(builder) {
    const all = [
      getCustomers,
      createCustomer,
      updateCustomer,
      deleteCustomer,
    ];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action),
      );
    }

    // Detail is request-identified: only the latest query may write
    // `current` / `error`, so a late response for a previously opened
    // customer cannot overwrite the one the owner is looking at now.
    builder.addCase(getCustomer.pending, (state, action) => {
      setPending(state);
      state.currentRequestId = action.meta.requestId;
    });

    builder.addCase(getCustomer.fulfilled, (state, action) => {
      if (state.currentRequestId !== action.meta.requestId) return;
      setDone(state);
      state.current =
        normalizeCustomer(dataOf<CustomerType | null>(action.payload)) ??
        null;
    });

    builder.addCase(getCustomer.rejected, (state, action) => {
      if (state.currentRequestId !== action.meta.requestId) return;
      setRejected(state, action);
    });

    builder.addCase(getCustomers.fulfilled, (state, action) => {
      setDone(state);
      const page = readCustomerPage(action.payload);
      state.items = page.items;
      state.total = page.total;
      state.page = page.page;
      state.limit = page.limit;
    });

    builder.addCase(createCustomer.fulfilled, (state, action) => {
      setDone(state);
      state.lastCreated = dataOf<CustomerType | null>(action.payload);
    });

    builder.addCase(updateCustomer.fulfilled, (state, action) => {
      setDone(state);
      const updated = dataOf<CustomerType>(action.payload);
      if (!updated) return;
      if (state.current?._id === updated._id) state.current = updated;
      state.items = state.items.map((customer) =>
        customer._id === updated._id ? updated : customer,
      );
    });

    builder.addCase(deleteCustomer.fulfilled, (state, action) => {
      setDone(state);
      const id = action.meta.arg;
      state.items = state.items.filter((customer) => customer._id !== id);
      state.total = Math.max(0, state.total - 1);
      if (state.current?._id === id) {
        state.current = null;
        state.currentRequestId = null;
        state.points = emptyCustomerPoints();
      }
    });

    // The points tab is request-identified for the same reason as the detail
    // row: a slow page for customer A must not paint over B, and a reason
    // filter change races the page it replaced.
    builder.addCase(getCustomerPoints.pending, (state, action) => {
      const points = state.points;
      points.requestId = action.meta.requestId;
      points.customerId = action.meta.arg.customerId;
      points.page = action.meta.arg.page ?? 1;
      points.limit = action.meta.arg.limit ?? points.limit;
      points.reason = action.meta.arg.reason ?? null;
      points.balance = 0;
      points.expiringSoon = 0;
      points.entries = [];
      points.total = 0;
      points.pending = true;
      points.error = null;
      points.lastError = null;
    });

    builder.addCase(getCustomerPoints.fulfilled, (state, action) => {
      const points = state.points;
      if (points.requestId !== action.meta.requestId) return;
      points.pending = false;
      points.error = null;
      points.lastError = null;
      const data = readCustomerPoints(action.payload);
      if (!data) {
        // A 200 whose body cannot be read is not an empty ledger: say so and
        // keep the panel out of its ready state instead of painting zeros.
        points.customerId = null;
        points.lastError = {
          message: "پاسخ امتیازها قابل خواندن نبود؛ دوباره تلاش کنید.",
        };
        return;
      }
      points.customerId = data.customerId;
      points.balance = data.balance;
      points.expiringSoon = data.expiringSoon;
      points.entries = data.entries.items;
      points.total = data.entries.total;
      points.page = data.entries.page;
      points.limit = data.entries.limit;
    });

    builder.addCase(getCustomerPoints.rejected, (state, action) => {
      const points = state.points;
      if (points.requestId !== action.meta.requestId) return;
      points.pending = false;
      points.error = action.error;
      points.lastError = action.payload ?? action.error;
    });
  },
});

export const { clearCurrent, clearLastCreated } = customerSlice.actions;
export default customerSlice.reducer;
