import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type {
  CustomerDebtDetailType,
  CustomerDebtItemType,
  CustomerDebtTotalsType,
} from "@/features/customer-debt/schemas";
import { sortDebtsByBalanceDesc } from "@/features/customer-debt/sort";
import { getDebtDetail, getDebts, settleDebt } from "./action";

export interface CustomerDebtState {
  items: CustomerDebtItemType[];
  totals: CustomerDebtTotalsType | null;
  current: CustomerDebtDetailType | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: CustomerDebtState = {
  items: [],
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
      // `data: { items, totals }`. One number governs the page — the
      // balance — so the list is sorted largest-debtor-first here.
      const data = dataOf<{
        items: CustomerDebtItemType[];
        totals: CustomerDebtTotalsType;
      }>(action.payload);
      state.items = sortDebtsByBalanceDesc(data?.items ?? []);
      state.totals = data?.totals ?? null;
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
