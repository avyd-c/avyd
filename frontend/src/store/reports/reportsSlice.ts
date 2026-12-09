import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { ReportsOverview } from "@/features/reports/types";
import { getReportsOverview } from "./action";

export interface ReportsState {
  /** Last fetched overview for the picked window. Never persisted. */
  overview: ReportsOverview | null;
  /**
   * The request whose answer may still be applied. A range change can leave
   * an older request in flight; its result must not overwrite the newer one.
   */
  requestId: string | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: ReportsState = {
  overview: null,
  requestId: null,
  pending: false,
  error: null,
};

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const reportsSlice = createSlice({
  name: "reports",
  initialState,
  reducers: {
    clearReportsOverview(state) {
      state.overview = null;
    },
  },
  extraReducers(builder) {
    builder.addCase(getReportsOverview.pending, (state, action) => {
      state.requestId = action.meta.requestId;
      state.pending = true;
      state.error = null;
    });
    builder.addCase(getReportsOverview.rejected, (state, action) => {
      // A stale rejection belongs to a range the user already left.
      if (action.meta.requestId !== state.requestId) return;
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(getReportsOverview.fulfilled, (state, action) => {
      // One window's payload replaces the last, but only the newest request
      // may write: a slow earlier answer is stale, not this range's data.
      if (action.meta.requestId !== state.requestId) return;
      state.pending = false;
      state.error = null;
      state.overview = dataOf<ReportsOverview>(action.payload) ?? null;
    });
  },
});

export const { clearReportsOverview } = reportsSlice.actions;
export default reportsSlice.reducer;
