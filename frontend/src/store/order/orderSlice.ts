import { createSlice, SerializedError } from "@reduxjs/toolkit";
import {
  cancelPublicOrder,
  changeOrderStatus,
  createPublicOrder,
  createManualOrder,
  getOrder,
  getOrders,
  getOrdersFeed,
  getOrdersSummary,
  getOrdersTrend,
  initiateOrderPayment,
  refundOrder,
  registerTender,
  trackPublicOrder,
  verifyOrderPayment,
  TREND_DEFAULT_DAYS,
} from "./action";

/** One payment row on an order (`GET /order/:id` → `tenders[]`). */
export type OrderTenderType = {
  id: string;
  /** `cash` | `card` | `credit` | `online`. */
  method: string;
  /** Whole rials. */
  amount: number;
  /** ISO 8601, server clock. */
  paidAt?: string;
  gatewayRef?: string;
  /** Present on the register-tender answer only. */
  orderId?: string;
};

export type OrderItemSnapshotType = {
  menuItemId: string;
  nameSnapshot: string;
  unitPriceSnapshot: number;
  qty: number;
  lineTotal: number;
};

export type OrderStatusEntryType = {
  from: string;
  to: string;
  at: string;
  by: string;
  note: string;
};

export type OrderType = {
  id: string;
  userId?: string;
  menuId?: string;
  orderNumber: string;
  type: string;
  table: string;
  customerName: string;
  customerPhone: string;
  lang: string;
  items: OrderItemSnapshotType[];
  subtotal: number;
  discount: number;
  /** Promo code applied by the server (#197); absent when none was used. */
  discountCode?: string;
  /**
   * Service charge and tax the server computed when the order was created
   * (#309), in rials. Absent on a payload that predates them - read as 0.
   */
  serviceCharge?: number;
  tax?: number;
  /** Tip the customer chose (#309), already inside `total`. */
  tip?: number;
  total: number;
  status: string;
  statusHistory: OrderStatusEntryType[];
  notes: string;
  source: string;
  cancelReason: string;
  /** Register the order is attributed to; absent on legacy unlinked orders. */
  cashRegisterId?: string;
  /** Cashier who created/handled the order; absent for owner and QR orders. */
  employeeId?: string;
  /** Locked at creation by the cashier flow; absent otherwise. */
  paymentMethod?: string;
  /** Optional prep estimate in minutes (#122); absent means unknown. */
  etaMinutes?: number;
  /**
   * Payment state carried by the detail payload (#312): how much the tenders
   * have covered, what is left and whether the order is settled. The server
   * owns all three; nothing here is derived on the client.
   */
  paidAmount?: number;
  remaining?: number;
  isPaid?: boolean;
  /** Every tender of this order, oldest first. Detail payload only. */
  tenders?: OrderTenderType[];
  /**
   * Refund ledger totals carried by the detail payload (#198): how much has
   * already been refunded and how much is still refundable. The server owns
   * both numbers and `fullyRefunded`; nothing here is derived on the client.
   * Absent on rows that predate the ledger.
   */
  refunded?: number;
  refundable?: number;
  fullyRefunded?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type OrderCreateResultType = OrderType & {
  cancelToken: string;
};

/** `POST /order/tender` answer: the new row plus the order's payment state. */
export type TenderResultType = {
  tender: OrderTenderType;
  orderNumber: string;
  total: number;
  paidAmount: number;
  remaining: number;
  isPaid: boolean;
  status: string;
};

/** `POST /order/payment/initiate` answer - where the gateway takes the payer. */
export type PaymentIntentType = {
  intentId: string;
  orderId: string;
  orderNumber: string;
  authority: string;
  paymentUrl: string;
  amount: number;
};

/**
 * `POST /order/payment/verify` answer. A managed outcome is always 200, so
 * `status` is the decision: `paid` or `failed`. `redirectUrl` is the frontend
 * result page the server wants the visitor sent to.
 */
export type PaymentVerifyResultType = {
  status: "paid" | "failed";
  orderId: string;
  orderNumber: string;
  amount: number;
  paidAmount: number;
  remaining: number;
  isPaid: boolean;
  orderStatus: string;
  tenderId?: string;
  refId?: string;
  redirectUrl?: string;
};

export type OrdersSummaryType = {
  byStatus: Record<string, number>;
  today: number;
  active: number;
  revenue: { total: number; today: number; active: number };
  topItems: Array<{ name: string; qty: number; revenue: number }>;
};

/** One zero-filled local calendar day of `GET /orders/trend`. */
export type OrderTrendPointType = {
  /** `YYYY-MM-DD`, owner-local. Never parsed as UTC — see `trendDayLabel`. */
  date: string;
  orders: number;
  /** Sum of `Order.total` for the day, in the same unit as `Item.price`. */
  revenue: number;
};

/** `GET /orders/trend` — exactly `days` points plus the two windows. */
export type OrderTrendType = {
  days: number;
  /** First bucket, inclusive. */
  from: string;
  /** Last bucket = today, owner-local. */
  to: string;
  points: OrderTrendPointType[];
  totals: { orders: number; revenue: number };
  /** The equal-length window just before `from`. */
  previous: { orders: number; revenue: number };
};

/**
 * The projection `GET /orders/feed` returns per changed row. It is deliberately
 * **not** an `OrderType`: no line items, no status history, no phone. A feed row
 * only patches the nine fields it carries onto the row the list already loaded.
 */
export type OrderFeedItemType = {
  id: string;
  orderNumber: string;
  type: string;
  table: string;
  customerName: string;
  status: string;
  total: number;
  createdAt?: string;
  updatedAt?: string;
};

export type OrdersFeedType = {
  /** Watermark: send it back verbatim as the next `since`. */
  serverTime: string;
  hasChanges: boolean;
  updated: OrderFeedItemType[];
  /** The change set was cut short by `limit` — do not advance the watermark. */
  hasMore: boolean;
  /** Keyset continuation of a cut-short change set; `null` on the last page. */
  nextCursorUpdatedAt: string | null;
  nextCursorId: string | null;
  summary: OrdersSummaryType | null;
};

export type OrderFeedStateType = {
  serverTime: string | null;
  hasChanges: boolean;
  hasMore: boolean;
};

export interface OrderState {
  orders: OrderType[];
  ordersTotal: number;
  ordersPage: number;
  ordersLimit: number;
  current: OrderType | null;
  /**
   * Detail-modal request state (#34). Kept separate from the board's shared
   * `pending`/`error`: the detail must report its own loading and failure even
   * while a list refresh is in flight, and never render another order's data.
   */
  detailRequestId: string | null;
  detailPending: boolean;
  detailError: SerializedError | null;
  /** Id of the order the error belongs to, so a switch cannot show a stale one. */
  detailErrorId: string | null;
  tracked: OrderType | null;
  lastCreated: OrderCreateResultType | null;
  summary: OrdersSummaryType | null;
  /** `GET /orders/trend` for the window the page last asked for. */
  trend: OrderTrendType | null;
  /** Watermark + flags of the last feed response; the board reads them. */
  feed: OrderFeedStateType;
  // The feed has its own loading flags: it polls on a timer beside the list
  // requests, and sharing `pending` would spin the refresh button every 30s.
  feedPending: boolean;
  feedError: SerializedError | null;
  // The trend is the same story: the home page re-reads it whenever the owner
  // switches the day window, and it must never drag the board's own flags with
  // it. Kept out of the `all` loop below for exactly that reason.
  trendPending: boolean;
  trendError: SerializedError | null;
  /**
   * Window of the most recent trend request, `null` when none is in flight.
   * A response whose `days` disagrees with it answered a window the owner has
   * already left, so the reducer drops it instead of overwriting the current one.
   */
  trendRequestDays: number | null;
  /** Last accepted `POST /order/tender` answer. */
  lastTender: TenderResultType | null;
  /** `POST /order/payment/initiate` answer - the URL to redirect the payer to. */
  paymentIntent: PaymentIntentType | null;
  /** `POST /order/payment/verify` answer - the callback page's outcome. */
  paymentResult: PaymentVerifyResultType | null;
  // The gateway calls run beside the board's requests, so they keep their own
  // flags: a payment spinner must not grey the whole POS or the board.
  paymentPending: boolean;
  paymentError: SerializedError | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: OrderState = {
  orders: [],
  ordersTotal: 0,
  ordersPage: 1,
  ordersLimit: 20,
  current: null,
  detailRequestId: null,
  detailPending: false,
  detailError: null,
  detailErrorId: null,
  tracked: null,
  lastCreated: null,
  summary: null,
  trend: null,
  feed: { serverTime: null, hasChanges: false, hasMore: false },
  feedPending: false,
  feedError: null,
  trendPending: false,
  trendError: null,
  trendRequestDays: null,
  lastTender: null,
  paymentIntent: null,
  paymentResult: null,
  paymentPending: false,
  paymentError: null,
  pending: false,
  error: null,
};

function setPending(state: OrderState) {
  state.pending = true;
  state.error = null;
}

function setRejected(state: OrderState, error: SerializedError) {
  state.pending = false;
  state.error = error;
}

function setDone(state: OrderState) {
  state.pending = false;
  state.error = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number; page: number; limit: number } })
    ?.meta;

/**
 * A brand-new board row built from a feed item. The nine feed fields are real;
 * everything the feed does not carry is an empty placeholder, and the next
 * `getOrders()` replaces the whole row. Rendering a placeholder row is the
 * point — a new order shows up in the board immediately instead of waiting for
 * the full list to come back.
 */
function feedItemToOrder(item: OrderFeedItemType): OrderType {
  return {
    id: item.id,
    orderNumber: item.orderNumber,
    type: item.type,
    table: item.table ?? "",
    customerName: item.customerName,
    customerPhone: "",
    lang: "fa",
    items: [],
    subtotal: 0,
    discount: 0,
    total: item.total,
    status: item.status,
    statusHistory: [],
    notes: "",
    source: "",
    cancelReason: "",
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

/**
 * Overwrite **only** the nine fields the feed carries. `items`,
 * `statusHistory`, `customerPhone`, `notes` and the rest are the ones a status
 * change would otherwise blank, so they are spread through untouched.
 */
function mergeFeedItem(order: OrderType, item: OrderFeedItemType): OrderType {
  return {
    ...order,
    orderNumber: item.orderNumber,
    type: item.type,
    table: item.table ?? order.table,
    customerName: item.customerName,
    status: item.status,
    total: item.total,
    createdAt: item.createdAt ?? order.createdAt,
    updatedAt: item.updatedAt ?? order.updatedAt,
  };
}

const orderSlice = createSlice({
  name: "order",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
      state.detailRequestId = null;
      state.detailPending = false;
      state.detailError = null;
      state.detailErrorId = null;
    },
    clearTracked(state) {
      state.tracked = null;
    },
    clearLastCreated(state) {
      state.lastCreated = null;
    },
    /** Drop the gateway outcome (leaving the callback page, starting over). */
    clearPayment(state) {
      state.lastTender = null;
      state.paymentIntent = null;
      state.paymentResult = null;
      state.paymentPending = false;
      state.paymentError = null;
    },
  },
  extraReducers(builder) {
    const all = [
      createPublicOrder,
      createManualOrder,
      cancelPublicOrder,
      trackPublicOrder,
      getOrders,
      changeOrderStatus,
      getOrdersSummary,
      refundOrder,
      registerTender,
    ];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error)
      );
    }

    builder.addCase(createPublicOrder.fulfilled, (state, action) => {
      setDone(state);
      state.lastCreated = dataOf<OrderCreateResultType>(action.payload);
    });

    builder.addCase(createManualOrder.fulfilled, (state, action) => {
      setDone(state);
      state.lastCreated = dataOf<OrderCreateResultType>(action.payload);
    });

    builder.addCase(cancelPublicOrder.fulfilled, (state, action) => {
      setDone(state);
      state.tracked = dataOf<OrderType>(action.payload);
    });

    builder.addCase(trackPublicOrder.fulfilled, (state, action) => {
      setDone(state);
      state.tracked = dataOf<OrderType>(action.payload);
    });

    builder.addCase(getOrders.fulfilled, (state, action) => {
      setDone(state);
      // `GET /orders` answers `data: Order[]` plus pagination `meta`.
      const data = dataOf<OrderType[]>(action.payload);
      const meta = metaOf(action.payload);
      state.orders = data ?? [];
      state.ordersTotal = meta?.total ?? 0;
      state.ordersPage = meta?.page ?? 1;
      state.ordersLimit = meta?.limit ?? 20;
    });

    /*
      The detail modal has its own loading/error state. `getOrder` is kept out
      of the shared `all` loop above so a board refresh cannot decide what the
      modal shows, and so a failure leaves an explicit error for the retry
      button instead of an endless spinner (#34).
    */
    builder.addCase(getOrder.pending, (state, action) => {
      state.detailRequestId = action.meta.requestId;
      state.detailPending = true;
      state.detailError = null;
      state.detailErrorId = null;
      // The payload of the previously open order must be gone before the new
      // one answers — otherwise the modal renders the wrong order while it
      // loads, and keeps showing it forever if the new request fails.
      state.current = null;
    });

    builder.addCase(getOrder.rejected, (state, action) => {
      if (action.meta.requestId !== state.detailRequestId) return;
      state.detailRequestId = null;
      state.detailPending = false;
      state.detailError = action.error;
      state.detailErrorId = action.meta.arg ?? null;
      state.current = null;
    });

    builder.addCase(getOrder.fulfilled, (state, action) => {
      // A slow answer for an order the user has already left is stale. The
      // newest request is the only one allowed to write to the modal.
      if (action.meta.requestId !== state.detailRequestId) return;
      state.detailRequestId = null;
      state.detailPending = false;
      state.detailError = null;
      state.current = dataOf<OrderType>(action.payload) ?? null;
    });

    /*
      The feed is deliberately kept out of the `all` loop above: it fires on a
      timer next to the list requests, so it carries its own pending/error and
      must never clear (or set) the shared flags the page reads.
    */
    builder.addCase(getOrdersFeed.pending, (state) => {
      state.feedPending = true;
      state.feedError = null;
    });

    builder.addCase(getOrdersFeed.rejected, (state, action) => {
      state.feedPending = false;
      state.feedError = action.error;
    });

    builder.addCase(getOrdersFeed.fulfilled, (state, action) => {
      state.feedPending = false;
      state.feedError = null;

      // `GET /orders/feed` answers one `data` block — watermark, changed rows
      // and counters. It is not a paginated list, so there is no `meta`.
      const data = dataOf<OrdersFeedType>(action.payload);
      if (!data) return;

      state.feed.hasChanges = !!data.hasChanges;
      state.feed.hasMore = !!data.hasMore;
      // Only the first page of a walk may move the resume watermark. A later
      // page's `serverTime` is stamped after the walk began; seeding a remount
      // from it would skip an update written while the walk was in flight.
      // (`useOrdersLive` keeps the walk's own floor and is not affected.)
      if (data.serverTime && !action.meta.arg?.cursorUpdatedAt) {
        state.feed.serverTime = data.serverTime;
      }
      if (data.summary) state.summary = data.summary;

      // Nothing moved: the watermark and the counters are the whole payload.
      if (!data.hasChanges) return;

      /*
        A response to a poll that carried neither `since` nor a cursor is not a
        delta — the server answered "your newest rows", an arbitrary slice of
        the board rather than a set of changes. Pushing those into the list
        would inject rows that do not belong on the page being looked at (a
        status filter is active, or the owner is on page 3), so that one
        response only moves the watermark; the full reload the poller fires on
        `hasChanges` fills the board properly. A cursor continuation with no
        `since` (a walk that started from the newest rows) IS a delta.
      */
      const request = action.meta.arg;
      const continuesWalk = !!request?.cursorUpdatedAt && !!request?.cursorId;
      if (!request?.since && !continuesWalk) return;

      const updated = Array.isArray(data.updated) ? data.updated : [];
      if (updated.length === 0) return;

      const merged = new Map<string, OrderType>();
      for (const order of state.orders) merged.set(order.id, order);
      const fresh: OrderType[] = [];
      const freshIds = new Set<string>();

      for (const item of updated) {
        if (!item?.id) continue;
        // The `since` boundary is inclusive, so the same row can arrive twice;
        // merging by id is what keeps it one row.
        const existing = merged.get(item.id);
        if (existing) {
          merged.set(item.id, mergeFeedItem(existing, item));
          continue;
        }
        if (freshIds.has(item.id)) continue;
        freshIds.add(item.id);
        fresh.push(feedItemToOrder(item));
      }

      // `Map` keeps insertion order, so the list keeps its own ordering and the
      // brand-new rows land in front of it, in feed order.
      state.orders = [...fresh, ...merged.values()];
    });

    builder.addCase(changeOrderStatus.fulfilled, (state, action) => {
      setDone(state);
      const updated = dataOf<OrderType>(action.payload);
      if (updated) {
        state.current = updated;
        state.orders = state.orders.map((o) =>
          o.id === updated.id ? updated : o
        );
      }
    });

    /*
      A refund answers with its ledger row, not the order. `current` is never
      overwritten with it: the thunk re-reads the detail instead, so the modal
      keeps showing a real `OrderType` with the new refundable balance.
    */
    builder.addCase(refundOrder.fulfilled, (state) => {
      setDone(state);
    });

    /*
      A tender answers the order's payment state, not the whole order. The row
      is merged into `current` and the matching board row so the receipt and
      the detail modal see the new paid/remaining immediately; the list payload
      is never replaced with this projection.
    */
    builder.addCase(registerTender.fulfilled, (state, action) => {
      setDone(state);
      const data = dataOf<TenderResultType>(action.payload);
      if (!data) return;
      state.lastTender = data;
      const orderId = action.meta.arg.orderId;
      const patch = (order: OrderType): OrderType => ({
        ...order,
        total: data.total,
        paidAmount: data.paidAmount,
        remaining: data.remaining,
        isPaid: data.isPaid,
        status: data.status,
        tenders: [
          ...(order.tenders ?? []).filter((t) => t.id !== data.tender.id),
          data.tender,
        ],
      });
      if (state.current?.id === orderId) state.current = patch(state.current);
      state.orders = state.orders.map((order) =>
        order.id === orderId ? patch(order) : order
      );
    });

    /*
      The gateway pair keeps its own flags (like the feed and the trend): the
      callback page and the POS payment panel run beside the board's requests
      and must not flip its shared spinner.
    */
    builder.addCase(initiateOrderPayment.pending, (state) => {
      state.paymentPending = true;
      state.paymentError = null;
      state.paymentIntent = null;
    });
    builder.addCase(initiateOrderPayment.rejected, (state, action) => {
      state.paymentPending = false;
      state.paymentError = action.error;
    });
    builder.addCase(initiateOrderPayment.fulfilled, (state, action) => {
      state.paymentPending = false;
      state.paymentError = null;
      state.paymentIntent = dataOf<PaymentIntentType>(action.payload) ?? null;
    });

    builder.addCase(verifyOrderPayment.pending, (state) => {
      state.paymentPending = true;
      state.paymentError = null;
      state.paymentResult = null;
    });
    builder.addCase(verifyOrderPayment.rejected, (state, action) => {
      state.paymentPending = false;
      state.paymentError = action.error;
    });
    builder.addCase(verifyOrderPayment.fulfilled, (state, action) => {
      state.paymentPending = false;
      state.paymentError = null;
      const data = dataOf<PaymentVerifyResultType>(action.payload) ?? null;
      state.paymentResult = data;
      if (!data) return;
      const patch = (order: OrderType): OrderType => ({
        ...order,
        paidAmount: data.paidAmount,
        remaining: data.remaining,
        isPaid: data.isPaid,
        status: data.orderStatus,
      });
      if (state.current?.id === data.orderId) {
        state.current = patch(state.current);
      }
      state.orders = state.orders.map((order) =>
        order.id === data.orderId ? patch(order) : order
      );
    });

    builder.addCase(getOrdersSummary.fulfilled, (state, action) => {
      setDone(state);
      state.summary = dataOf<OrdersSummaryType>(action.payload);
    });

    /*
      The trend is deliberately kept out of the `all` loop as well: it is
      re-read every time the owner picks another day window, and folding it into
      the shared flags would light the board's spinner for a chart refresh.
    */
    builder.addCase(getOrdersTrend.pending, (state, action) => {
      state.trendPending = true;
      state.trendError = null;
      state.trendRequestDays = action.meta.arg?.days ?? TREND_DEFAULT_DAYS;
    });

    builder.addCase(getOrdersTrend.rejected, (state, action) => {
      state.trendPending = false;
      state.trendError = action.error;
      state.trendRequestDays = null;
    });

    builder.addCase(getOrdersTrend.fulfilled, (state, action) => {
      state.trendPending = false;
      state.trendError = null;
      // `points` is drawn as sent — the server already zero-filled the window.
      const data = dataOf<OrderTrendType>(action.payload);
      if (!data) return;
      /*
        A response for a window the owner has already navigated away from is
        dropped, not stored. Switching 7 → 30 → 7 fast enough for the 30-day
        answer to land last used to leave `trend` holding a payload for a window
        nobody is looking at, with no request in flight — and the page, which only
        draws a payload whose `days` matches its selection, sat in its loading
        state forever.
      */
      if (data.days !== state.trendRequestDays) return;
      state.trend = data;
    });
  },
});

export const { clearCurrent, clearTracked, clearLastCreated, clearPayment } =
  orderSlice.actions;
export default orderSlice.reducer;
