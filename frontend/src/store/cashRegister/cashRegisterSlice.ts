import { createSlice, type SerializedError } from "@reduxjs/toolkit";
import { getCashRegisters, createCashRegister, updateCashRegister, getRegisterReport } from "./action";

export interface CashRegisterItem {
  _id: string;
  name?: string;
  location?: string;
  isActive?: boolean;
  [key: string]: unknown;
}

export interface RegisterReportMethodTotals {
  orders: number;
  total: number;
}

export interface RegisterReport {
  cashRegister: {
    _id: string;
    name: string;
    location?: string;
  };
  orders: {
    count: number;
    total: number;
    byMethod: {
      cash: RegisterReportMethodTotals;
      card: RegisterReportMethodTotals;
      credit: RegisterReportMethodTotals;
      unknown: RegisterReportMethodTotals;
    };
  };
  shifts: {
    sessions: number;
    openingCash: number;
    closingCash: number;
    expectedCash: number;
    discrepancy: number;
  };
}

interface State {
  items: CashRegisterItem[];
  report: RegisterReport | null;
  pending: boolean;
  error: SerializedError | null;
}
const initialState: State = { items: [], report: null, pending: false, error: null };

const slice = createSlice({
  name: "cashRegister",
  initialState,
  reducers: {
    clearRegisterReport(s) {
      s.report = null;
    },
  },
  extraReducers(builder) {
    builder
      .addCase(getCashRegisters.pending, (s) => { s.pending = true; s.error = null; })
      .addCase(getCashRegisters.fulfilled, (s, a) => {
        s.pending = false;
        const payload = a.payload as { data?: { items?: CashRegisterItem[] } } | undefined;
        s.items = payload?.data?.items ?? [];
      })
      .addCase(getCashRegisters.rejected, (s, a) => {
        s.pending = false;
        s.error = a.error;
      })
      .addCase(createCashRegister.fulfilled, (s, a) => {
        const payload = a.payload as { data?: { cashRegister?: CashRegisterItem } } | undefined;
        const item = payload?.data?.cashRegister;
        if (item) s.items.unshift(item);
      })
      .addCase(updateCashRegister.fulfilled, (s, a) => {
        const payload = a.payload as { data?: { cashRegister?: CashRegisterItem } } | undefined;
        const item = payload?.data?.cashRegister;
        if (item) {
          const idx = s.items.findIndex((x) => x._id === item._id);
          if (idx >= 0) s.items[idx] = item;
        }
      })
      .addCase(getRegisterReport.pending, (s) => { s.pending = true; s.error = null; })
      .addCase(getRegisterReport.fulfilled, (s, a) => {
        s.pending = false;
        const payload = a.payload as { data?: RegisterReport } | undefined;
        s.report = payload?.data ?? null;
      })
      .addCase(getRegisterReport.rejected, (s, a) => {
        s.pending = false;
        s.error = a.error;
      });
  },
});

export const { clearRegisterReport } = slice.actions;
export default slice.reducer;
