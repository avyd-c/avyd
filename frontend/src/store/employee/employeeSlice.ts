import { createSlice } from "@reduxjs/toolkit";
import { getEmployees, createEmployee, updateEmployee } from "./action";

interface EmployeeItem {
  _id: string;
  /** Capability grant (#257); absent on a row read before the migration. */
  permissions?: string[];
  [key: string]: unknown;
}

interface EmployeeState {
  items: EmployeeItem[];
  pending: boolean;
  error: string | null;
  /**
   * The raw rejection behind `error`. Unlike the flattened message it keeps the
   * envelope's `statusCode`, so a 403 can render as a permission-denied state
   * instead of a generic failure.
   */
  lastError: unknown;
}

const initialState: EmployeeState = {
  items: [],
  pending: false,
  error: null,
  lastError: null,
};

const employeeSlice = createSlice({
  name: "employee",
  initialState,
  reducers: {},
  extraReducers(builder) {
    builder
      .addCase(getEmployees.pending, (s) => { s.pending = true; s.error = null; s.lastError = null; })
      .addCase(getEmployees.fulfilled, (s, a) => {
        s.pending = false;
        const payload = a.payload as { data?: { items?: EmployeeItem[] } } | undefined;
        s.items = payload?.data?.items ?? [];
      })
      .addCase(getEmployees.rejected, (s, a) => {
        s.pending = false;
        const payload = a.payload as { message?: string } | undefined;
        s.error = payload?.message ?? "error";
        s.lastError = a.payload ?? a.error;
      })
      .addCase(createEmployee.fulfilled, (s, a) => {
        const payload = a.payload as { data?: { employee?: EmployeeItem } } | undefined;
        const item = payload?.data?.employee;
        if (item) s.items.unshift(item);
      })
      .addCase(updateEmployee.fulfilled, (s, a) => {
        const payload = a.payload as { data?: { employee?: EmployeeItem } } | undefined;
        const item = payload?.data?.employee;
        if (item) {
          const idx = s.items.findIndex((x) => x._id === item._id);
          if (idx >= 0) s.items[idx] = item;
        }
      });
  },
});

export default employeeSlice.reducer;
