import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { SupplierType } from "@/features/inventory/suppliers";
import {
  createSupplier,
  deleteSupplier,
  getSupplier,
  getSuppliers,
  updateSupplier,
} from "./action";

export interface SupplierState {
  items: SupplierType[];
  total: number;
  current: SupplierType | null;
  pending: boolean;
  error: SerializedError | null;
  /** The raw rejection behind `error`; the envelope status survives here. */
  lastError: unknown;
}

const initialState: SupplierState = {
  items: [],
  total: 0,
  current: null,
  pending: false,
  error: null,
  lastError: null,
};

function setPending(state: SupplierState) {
  state.pending = true;
  state.error = null;
  state.lastError = null;
}

function setRejected(
  state: SupplierState,
  action: { error: SerializedError; payload?: unknown }
) {
  state.pending = false;
  state.error = action.error;
  state.lastError = action.payload ?? action.error;
}

function setDone(state: SupplierState) {
  state.pending = false;
  state.error = null;
  state.lastError = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number } })?.meta;

/** Replace a row in the list or prepend it, so a modal save updates the table. */
function upsert(state: SupplierState, supplier: SupplierType | undefined) {
  if (!supplier?.id) return;
  const index = state.items.findIndex((item) => item.id === supplier.id);
  if (index >= 0) state.items[index] = supplier;
  else {
    state.items.unshift(supplier);
    state.total += 1;
  }
  if (state.current?.id === supplier.id) state.current = supplier;
}

const supplierSlice = createSlice({
  name: "supplier",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
    },
  },
  extraReducers(builder) {
    const all = [
      getSuppliers,
      getSupplier,
      createSupplier,
      updateSupplier,
      deleteSupplier,
    ];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action)
      );
    }

    builder.addCase(getSuppliers.fulfilled, (state, action) => {
      setDone(state);
      state.items = dataOf<SupplierType[]>(action.payload) ?? [];
      state.total = metaOf(action.payload)?.total ?? 0;
    });

    builder.addCase(getSupplier.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf<SupplierType>(action.payload) ?? null;
    });

    builder.addCase(createSupplier.fulfilled, (state, action) => {
      setDone(state);
      upsert(state, dataOf<SupplierType>(action.payload));
    });

    builder.addCase(updateSupplier.fulfilled, (state, action) => {
      setDone(state);
      upsert(state, dataOf<SupplierType>(action.payload));
    });

    builder.addCase(deleteSupplier.fulfilled, (state) => {
      setDone(state);
    });
  },
});

export const { clearCurrent } = supplierSlice.actions;
export default supplierSlice.reducer;
