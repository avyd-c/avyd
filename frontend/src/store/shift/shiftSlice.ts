import { createSlice, type SerializedError } from "@reduxjs/toolkit";
import { getShifts, getOpenShift, clockIn, clockOut, getPerformance, getShiftReport } from "./action";

interface ShiftItem {
  _id: string;
  [key: string]: unknown;
}

interface State {
  items: ShiftItem[];
  openShift: ShiftItem | null;
  lastClosed: ShiftItem | null;
  performance: ShiftItem[];
  report: { items: ShiftItem[]; totals: Record<string, number> } | null;
  pending: boolean;
  reportPending: boolean;
  openShiftPending: boolean;
  openShiftError: SerializedError | null;
  error: SerializedError | null;
}
const initialState: State = {
  items: [],
  openShift: null,
  lastClosed: null,
  performance: [],
  report: null,
  pending: false,
  reportPending: false,
  openShiftPending: false,
  openShiftError: null,
  error: null,
};

const slice = createSlice({
  name: "shift",
  initialState,
  reducers: {},
  extraReducers(builder) {
    builder
      .addCase(getShifts.pending, (s) => { s.pending = true; s.error = null; })
      .addCase(getShifts.fulfilled, (s, a) => {
        s.pending = false;
        const payload = a.payload as { data?: { items?: ShiftItem[] } } | undefined;
        s.items = payload?.data?.items ?? [];
      })
      .addCase(getShifts.rejected, (s, a) => {
        s.pending = false;
        s.error = a.error;
      })
      .addCase(getOpenShift.pending, (s) => {
        s.openShiftPending = true;
        s.openShiftError = null;
        s.error = null;
      })
      .addCase(getOpenShift.fulfilled, (s, a) => {
        s.openShiftPending = false;
        s.openShiftError = null;
        const payload = a.payload as { data?: { shift?: ShiftItem | null } } | undefined;
        s.openShift = payload?.data?.shift ?? null;
      })
      .addCase(getOpenShift.rejected, (s, a) => {
        s.openShiftPending = false;
        s.openShiftError = a.error;
        s.error = a.error;
      })
      .addCase(clockIn.fulfilled, (s, a) => {
        const payload = a.payload as { data?: { shift?: ShiftItem } } | undefined;
        const sh = payload?.data?.shift;
        if (sh) s.openShift = sh;
        s.error = null;
      })
      .addCase(clockIn.rejected, (s, a) => {
        s.error = a.error;
      })
      .addCase(clockOut.fulfilled, (s, a) => {
        const payload = a.payload as { data?: { shift?: ShiftItem } } | undefined;
        const sh = payload?.data?.shift;
        if (sh) s.lastClosed = sh;
        s.openShift = null;
        s.error = null;
      })
      .addCase(clockOut.rejected, (s, a) => {
        s.error = a.error;
      })
      .addCase(getShiftReport.pending, (s) => {
        s.reportPending = true;
        s.report = null;
        s.error = null;
      })
      .addCase(getShiftReport.fulfilled, (s, a) => {
        s.reportPending = false;
        const payload = a.payload as { data?: { items?: ShiftItem[]; totals?: Record<string, number> } } | undefined;
        s.report = {
          items: payload?.data?.items ?? [],
          totals: payload?.data?.totals ?? {},
        };
      })
      .addCase(getShiftReport.rejected, (s, a) => {
        s.reportPending = false;
        s.error = a.error;
      })
      .addCase(getPerformance.fulfilled, (s, a) => {
        const payload = a.payload as { data?: { items?: ShiftItem[] } } | undefined;
        s.performance = payload?.data?.items ?? [];
      })
      .addCase(getPerformance.rejected, (s, a) => {
        s.error = a.error;
      });
  },
});

export default slice.reducer;
