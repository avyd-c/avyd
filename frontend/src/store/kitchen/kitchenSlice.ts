import { createSlice, SerializedError } from "@reduxjs/toolkit";
import { getKitchenOrders, markKitchenOrderReady } from "./action";

/**
 * One order line on a kitchen ticket, as `GET /kitchen/orders` projects it
 * (#203). `stationId` is null for an unrouted item, which belongs to no
 * station column and stays on the whole-queue view.
 */
export type KitchenOrderItemType = {
  id: string;
  menuItemId: string | null;
  name: string;
  qty: number;
  stationId: string | null;
  stationName: string | null;
};

/**
 * One kitchen ticket (#203).
 *
 * `elapsedSeconds` is the SERVER's answer, computed from the order's status
 * history when the page was built; the board renders it and only ever advances
 * it from a monotonic client tick anchored to that answer, never from the
 * device clock. `kitchenEnteredAt` is the ISO moment the timer started.
 */
export type KitchenOrderType = {
  id: string;
  orderNumber: string;
  type: string;
  table: string;
  customerName: string;
  status: string;
  kitchenEnteredAt: string;
  elapsedSeconds: number;
  items: KitchenOrderItemType[];
};

export interface KitchenState {
  orders: KitchenOrderType[];
  total: number;
  page: number;
  limit: number;
  /**
   * Bumped on every accepted queue response. The page keys its monotonic
   * elapsed ticker on it, so a fresh server answer re-anchors every timer.
   */
  version: number;
  /**
   * Request id of the newest queue read. A poll for the previous station or
   * page can resolve late; only the latest answer may write `orders`/`total`
   * (or re-anchor the timers by bumping `version`).
   */
  queueRequestId: string | null;
  pending: boolean;
  error: SerializedError | null;
  /** The ticket whose «آماده شد» is in flight; null when none is. */
  markingId: string | null;
  markError: SerializedError | null;
}

const initialState: KitchenState = {
  orders: [],
  total: 0,
  page: 1,
  limit: 20,
  version: 0,
  queueRequestId: null,
  pending: false,
  error: null,
  markingId: null,
  markError: null,
};

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number; page: number; limit: number } })
    ?.meta;

const kitchenSlice = createSlice({
  name: "kitchen",
  initialState,
  reducers: {},
  extraReducers(builder) {
    builder.addCase(getKitchenOrders.pending, (state, action) => {
      state.pending = true;
      state.error = null;
      state.queueRequestId = action.meta.requestId;
    });

    builder.addCase(getKitchenOrders.rejected, (state, action) => {
      // A late failure for a superseded read must not clear the newer one.
      if (state.queueRequestId !== action.meta.requestId) return;
      state.queueRequestId = null;
      state.pending = false;
      state.error = action.error;
    });

    builder.addCase(getKitchenOrders.fulfilled, (state, action) => {
      if (state.queueRequestId !== action.meta.requestId) return;
      state.queueRequestId = null;
      state.pending = false;
      state.error = null;
      // `GET /kitchen/orders` answers `data: KitchenOrder[]` plus the page
      // arithmetic in `meta`; a station filter trims the lines server-side.
      state.orders = dataOf<KitchenOrderType[]>(action.payload) ?? [];
      const meta = metaOf(action.payload);
      state.total = meta?.total ?? 0;
      state.page = meta?.page ?? 1;
      state.limit = meta?.limit ?? state.limit;
      state.version += 1;
    });

    /*
      The advance keeps its own flags: it runs beside the poller and must not
      flip the board's shared `pending` (which would grey the whole page on
      one ticket) or let a poll answer overwrite which ticket is busy.
    */
    builder.addCase(markKitchenOrderReady.pending, (state, action) => {
      state.markingId = action.meta.arg.orderId;
      state.markError = null;
    });

    builder.addCase(markKitchenOrderReady.rejected, (state, action) => {
      state.markingId = null;
      state.markError = action.error;
    });

    builder.addCase(markKitchenOrderReady.fulfilled, (state, action) => {
      state.markingId = null;
      state.markError = null;
      const updated = dataOf<{ id?: string; status?: string }>(action.payload);
      const orderId = updated?.id ?? action.meta.arg.orderId;
      const order = state.orders.find((row) => row.id === orderId);
      // The ticket stays in the queue (ready is still a kitchen status); only
      // its column changes, and the next poll re-reads the server's timer.
      if (order && updated?.status) order.status = updated.status;
    });
  },
});

export default kitchenSlice.reducer;
