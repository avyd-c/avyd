import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { InventoryCountType } from "@/features/inventory/counts";
import {
  approveInventoryCount,
  cancelInventoryCount,
  createInventoryCount,
  deleteInventoryCount,
  getInventoryCount,
  getInventoryCounts,
  submitInventoryCount,
  updateInventoryCount,
} from "./action";

export interface InventoryCountState {
  items: InventoryCountType[];
  total: number;
  current: InventoryCountType | null;
  pending: boolean;
  error: SerializedError | null;
  lastError: unknown;
}

const initialState: InventoryCountState = {
  items: [],
  total: 0,
  current: null,
  pending: false,
  error: null,
  lastError: null,
};

function setPending(state: InventoryCountState) {
  state.pending = true;
  state.error = null;
  state.lastError = null;
}

function setRejected(
  state: InventoryCountState,
  action: { error: SerializedError; payload?: unknown }
) {
  state.pending = false;
  state.error = action.error;
  state.lastError = action.payload ?? action.error;
}

function setDone(state: InventoryCountState) {
  state.pending = false;
  state.error = null;
  state.lastError = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number } })?.meta;

/** Replace a row or prepend it, so a mutation updates both list and detail. */
function upsert(
  state: InventoryCountState,
  count: InventoryCountType | undefined
) {
  if (!count?.id) return;
  const index = state.items.findIndex((item) => item.id === count.id);
  if (index >= 0) state.items[index] = count;
  else {
    state.items.unshift(count);
    state.total += 1;
  }
  if (state.current?.id === count.id) state.current = count;
}

const inventoryCountSlice = createSlice({
  name: "inventoryCount",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
    },
  },
  extraReducers(builder) {
    const all = [
      getInventoryCounts,
      getInventoryCount,
      createInventoryCount,
      updateInventoryCount,
      submitInventoryCount,
      approveInventoryCount,
      cancelInventoryCount,
      deleteInventoryCount,
    ];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action)
      );
    }

    builder.addCase(getInventoryCounts.fulfilled, (state, action) => {
      setDone(state);
      state.items = dataOf<InventoryCountType[]>(action.payload) ?? [];
      state.total = metaOf(action.payload)?.total ?? 0;
    });

    builder.addCase(getInventoryCount.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf<InventoryCountType>(action.payload) ?? null;
    });

    for (const thunk of [
      createInventoryCount,
      updateInventoryCount,
      submitInventoryCount,
      approveInventoryCount,
      cancelInventoryCount,
    ]) {
      builder.addCase(thunk.fulfilled, (state, action) => {
        setDone(state);
        upsert(state, dataOf<InventoryCountType>(action.payload));
      });
    }

    builder.addCase(deleteInventoryCount.fulfilled, (state, action) => {
      setDone(state);
      const id = action.meta.arg;
      const before = state.items.length;
      state.items = state.items.filter((item) => item.id !== id);
      if (state.items.length !== before) state.total = Math.max(0, state.total - 1);
      if (state.current?.id === id) state.current = null;
    });
  },
});

export const { clearCurrent } = inventoryCountSlice.actions;
export default inventoryCountSlice.reducer;
