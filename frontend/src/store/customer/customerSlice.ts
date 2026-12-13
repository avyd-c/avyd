import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { CustomerType } from "@/features/customer/types";
import { readCustomerPage } from "@/features/customer/list";
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  getCustomers,
  updateCustomer,
} from "./action";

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
      state.current = dataOf<CustomerType | null>(action.payload);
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
      }
    });
  },
});

export const { clearCurrent, clearLastCreated } = customerSlice.actions;
export default customerSlice.reducer;
