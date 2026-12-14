import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { ExpenseType } from "@/features/expense/expense";
import { createExpense, deleteExpense, getExpenses, updateExpense } from "./action";

export interface ExpenseState {
  /** The last page of the ledger for the current filters. Never persisted. */
  expenses: ExpenseType[];
  /** Total matching rows, from the response `meta`. */
  total: number;
  /**
   * Request id of the latest list query. A filter change can leave an older
   * request in flight; its answer must not overwrite the newer one.
   */
  requestId: string | null;
  /**
   * The raw rejection behind `error`. RTK's `SerializedError` keeps only
   * name/message/stack, so the envelope's `statusCode` survives only here.
   */
  lastError: unknown;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: ExpenseState = {
  expenses: [],
  total: 0,
  requestId: null,
  lastError: null,
  pending: false,
  error: null,
};

const dataOf = (payload: unknown) =>
  (payload as { data?: unknown })?.data as never;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total?: number } })?.meta;

function setPending(state: ExpenseState) {
  state.pending = true;
  state.error = null;
  state.lastError = null;
}

function setRejected(
  state: ExpenseState,
  action: { error: SerializedError; payload?: unknown }
) {
  state.pending = false;
  state.error = action.error;
  state.lastError = action.payload ?? action.error;
}

function setDone(state: ExpenseState) {
  state.pending = false;
  state.error = null;
  state.lastError = null;
}

const expenseSlice = createSlice({
  name: "expense",
  initialState,
  reducers: {},
  extraReducers(builder) {
    // Mutations: any answer just settles the shared request state. The page
    // refetches the list after `.unwrap()` resolves.
    for (const thunk of [createExpense, updateExpense, deleteExpense]) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action)
      );
      builder.addCase(thunk.fulfilled, (state) => setDone(state));
    }

    builder.addCase(getExpenses.pending, (state, action) => {
      setPending(state);
      state.requestId = action.meta.requestId;
    });
    builder.addCase(getExpenses.rejected, (state, action) => {
      // A stale rejection belongs to a filter set the user already left.
      if (action.meta.requestId !== state.requestId) return;
      setRejected(state, action);
    });
    builder.addCase(getExpenses.fulfilled, (state, action) => {
      // One page replaces the last, but only the newest request may write.
      if (action.meta.requestId !== state.requestId) return;
      setDone(state);
      state.expenses = (dataOf(action.payload) as ExpenseType[]) ?? [];
      state.total = metaOf(action.payload)?.total ?? 0;
    });
  },
});

export default expenseSlice.reducer;
