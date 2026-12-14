import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { ProfitLossReport } from "@/features/reports/profit-loss";
import { getProfitLoss } from "./action";

/**
 * The profit-and-loss statement (#272/#273), kept apart from `reports` so a
 * P&L request never flips the overview's shared spinner against it.
 */
export interface ProfitLossState {
  /** Last fetched statement for the picked window. Never persisted. */
  report: ProfitLossReport | null;
  /** The request whose answer may still be applied; older ones are stale. */
  requestId: string | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: ProfitLossState = {
  report: null,
  requestId: null,
  pending: false,
  error: null,
};

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const profitLossSlice = createSlice({
  name: "profitLoss",
  initialState,
  reducers: {
    clearProfitLoss(state) {
      state.report = null;
    },
  },
  extraReducers(builder) {
    builder.addCase(getProfitLoss.pending, (state, action) => {
      state.requestId = action.meta.requestId;
      state.pending = true;
      state.error = null;
    });
    builder.addCase(getProfitLoss.rejected, (state, action) => {
      // A stale rejection belongs to a range the user already left.
      if (action.meta.requestId !== state.requestId) return;
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(getProfitLoss.fulfilled, (state, action) => {
      // One window's statement replaces the last, but only the newest request
      // may write: a slow earlier answer is stale, not this range's data.
      if (action.meta.requestId !== state.requestId) return;
      state.pending = false;
      state.error = null;
      state.report = dataOf<ProfitLossReport>(action.payload) ?? null;
    });
  },
});

export const { clearProfitLoss } = profitLossSlice.actions;
export default profitLossSlice.reducer;
