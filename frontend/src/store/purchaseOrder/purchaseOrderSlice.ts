import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type {
  PurchaseOrderType,
  ReceivePurchaseOrderResultType,
} from "@/features/inventory/purchases";
import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  createPurchaseOrder,
  deletePurchaseOrder,
  getPurchaseOrder,
  getPurchaseOrders,
  receivePurchaseOrder,
} from "./action";

export interface PurchaseOrderState {
  items: PurchaseOrderType[];
  total: number;
  current: PurchaseOrderType | null;
  /** The applied delivery of the last receive call (replayed or fresh). */
  lastReceipt: ReceivePurchaseOrderResultType | null;
  pending: boolean;
  error: SerializedError | null;
  lastError: unknown;
}

const initialState: PurchaseOrderState = {
  items: [],
  total: 0,
  current: null,
  lastReceipt: null,
  pending: false,
  error: null,
  lastError: null,
};

function setPending(state: PurchaseOrderState) {
  state.pending = true;
  state.error = null;
  state.lastError = null;
}

function setRejected(
  state: PurchaseOrderState,
  action: { error: SerializedError; payload?: unknown }
) {
  state.pending = false;
  state.error = action.error;
  state.lastError = action.payload ?? action.error;
}

function setDone(state: PurchaseOrderState) {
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
  state: PurchaseOrderState,
  order: PurchaseOrderType | undefined
) {
  if (!order?.id) return;
  const index = state.items.findIndex((item) => item.id === order.id);
  if (index >= 0) state.items[index] = order;
  else {
    state.items.unshift(order);
    state.total += 1;
  }
  if (state.current?.id === order.id) state.current = order;
}

const purchaseOrderSlice = createSlice({
  name: "purchaseOrder",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
      state.lastReceipt = null;
    },
    clearReceipt(state) {
      state.lastReceipt = null;
    },
  },
  extraReducers(builder) {
    const all = [
      getPurchaseOrders,
      getPurchaseOrder,
      createPurchaseOrder,
      approvePurchaseOrder,
      receivePurchaseOrder,
      cancelPurchaseOrder,
      deletePurchaseOrder,
    ];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action)
      );
    }

    builder.addCase(getPurchaseOrders.fulfilled, (state, action) => {
      setDone(state);
      state.items = dataOf<PurchaseOrderType[]>(action.payload) ?? [];
      state.total = metaOf(action.payload)?.total ?? 0;
    });

    builder.addCase(getPurchaseOrder.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf<PurchaseOrderType>(action.payload) ?? null;
    });

    for (const thunk of [
      createPurchaseOrder,
      approvePurchaseOrder,
      cancelPurchaseOrder,
    ]) {
      builder.addCase(thunk.fulfilled, (state, action) => {
        setDone(state);
        upsert(state, dataOf<PurchaseOrderType>(action.payload));
      });
    }

    builder.addCase(receivePurchaseOrder.fulfilled, (state, action) => {
      setDone(state);
      const result = dataOf<ReceivePurchaseOrderResultType>(action.payload);
      state.lastReceipt = result ?? null;
      upsert(state, result?.purchaseOrder);
    });

    builder.addCase(deletePurchaseOrder.fulfilled, (state, action) => {
      setDone(state);
      const id = action.meta.arg;
      const before = state.items.length;
      state.items = state.items.filter((item) => item.id !== id);
      if (state.items.length !== before) state.total = Math.max(0, state.total - 1);
      if (state.current?.id === id) state.current = null;
    });
  },
});

export const { clearCurrent, clearReceipt } = purchaseOrderSlice.actions;
export default purchaseOrderSlice.reducer;
