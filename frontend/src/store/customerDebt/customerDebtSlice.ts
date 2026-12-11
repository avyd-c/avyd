import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type {
  CustomerDebtDetailType,
  CustomerDebtItemType,
  CustomerDebtTotalsType,
} from "@/features/customer-debt/schemas";
import { sortDebtsByBalanceDesc } from "@/features/customer-debt/sort";
import { readDebtPage } from "@/features/customer-debt/pagination";
import { getDebtDetail, getDebts, settleDebt } from "./action";

export interface CustomerDebtState {
  items: CustomerDebtItemType[];
  /** Full count of matching live debts from the response, not items.length. */
  total: number;
  totals: CustomerDebtTotalsType | null;
  current: CustomerDebtDetailType | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: CustomerDebtState = {
  items: [],
  total: 0,
  totals: null,
  current: null,
  pending: false,
  error: null,
};

function setPending(state: CustomerDebtState) {
  state.pending = true;
  state.error = null;
}

function setRejected(state: CustomerDebtState, error: SerializedError) {
  state.pending = false;
  state.error = error;
}

function setDone(state: CustomerDebtState) {
  state.pending = false;
  state.error = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const customerDebtSlice = createSlice({
  name: "customerDebt",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
    },
  },
  extraReducers(builder) {
    const all = [getDebts, getDebtDetail, settleDebt];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error),
      );
    }

    builder.addCase(getDebts.fulfilled, (state, action) => {
      setDone(state);
      // `GET /order/debt` answers via `results.message`:
      // `data: { items, total, totals }`. `total` is the real server count
      // and drives paging; sorting stays page-local (the route has no sort
      // query) so the page's balance order is unchanged.
      const page = readDebtPage(action.payload);
      state.items = sortDebtsByBalanceDesc(page.items);
      state.total = page.total;
      state.totals = page.totals;
    });

    builder.addCase(getDebtDetail.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf<CustomerDebtDetailType>(action.payload);
    });

    builder.addCase(settleDebt.fulfilled, (state) => {
      setDone(state);
    });
  },
});

export const { clearCurrent } = customerDebtSlice.actions;
export default customerDebtSlice.reducer;
