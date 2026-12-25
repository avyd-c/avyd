import { describe, expect, it } from "vitest";
import {
  createPublicOrder,
  getOrder,
  initiateOrderPayment,
  registerTender,
  verifyOrderPayment,
} from "./action";
import reducer, { clearCurrent, clearPayment } from "./orderSlice";
import type { OrderType } from "./orderSlice";
import { detailForId } from "./detail-state";

function order(id: string): OrderType {
  return {
    id,
    orderNumber: `۱۰۰${id}`,
    type: "dine_in",
    table: "۱",
    customerName: "مشتری",
    customerPhone: "",
    lang: "fa",
    items: [],
    subtotal: 0,
    discount: 0,
    total: 0,
    status: "pending",
    statusHistory: [],
    notes: "",
    source: "qr",
    cancelReason: "",
  };
}

const A = order("A");
const B = order("B");

const pendingA = getOrder.pending("req-a", "A");
const pendingB = getOrder.pending("req-b", "B");
const fulfilledA = getOrder.fulfilled({ data: A }, "req-a", "A");
const fulfilledB = getOrder.fulfilled({ data: B }, "req-b", "B");
const rejectedA = getOrder.rejected(new Error("۱۰۴"), "req-a", "A");

describe("order detail request state (#34)", () => {
  it("opens an order: loading first, then its data", () => {
    let state = reducer(undefined, pendingA);
    expect(state.current).toBeNull();
    expect(state.detailPending).toBe(true);
    expect(state.detailError).toBeNull();

    state = reducer(state, fulfilledA);
    expect(state.current).toEqual(A);
    expect(state.detailPending).toBe(false);
  });

  it("clears the previous order and resets loading/error as soon as a request starts", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, fulfilledA);
    expect(state.current).toEqual(A);

    state = reducer(state, pendingB);

    expect(state.current).toBeNull();
    expect(state.detailPending).toBe(true);
    expect(state.detailError).toBeNull();
  });

  it("keeps the previous payload out while a newer order is still loading", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, fulfilledA);
    state = reducer(state, pendingB);
    state = reducer(state, fulfilledA); // slow answer for the order we left

    expect(state.current).toBeNull();
    expect(state.detailPending).toBe(true);
    expect(state.detailError).toBeNull();

    state = reducer(state, fulfilledB);
    expect(state.current).toEqual(B);
    expect(state.detailPending).toBe(false);
    expect(state.detailError).toBeNull();
  });

  it("exposes the error and stops loading on rejection, with no stale payload", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, fulfilledA);
    state = reducer(state, pendingB);
    state = reducer(state, getOrder.rejected(new Error("۴۰۴"), "req-b", "B"));

    expect(state.current).toBeNull();
    expect(state.detailPending).toBe(false);
    expect(state.detailError?.message).toBe("۴۰۴");
    expect(state.detailErrorId).toBe("B");
  });

  it("does not carry the failed order's error over to a different order", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, rejectedA);
    expect(state.detailErrorId).toBe("A");

    state = reducer(state, pendingB);
    expect(state.detailError).toBeNull();
    expect(state.detailErrorId).toBeNull();
  });

  it("ignores a stale rejection while the newest request is still pending", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, pendingB);
    state = reducer(state, rejectedA);

    expect(state.detailPending).toBe(true);
    expect(state.detailError).toBeNull();
  });

  it("clears the error on retry and applies the successful retry", () => {
    let state = reducer(undefined, pendingB);
    state = reducer(state, getOrder.rejected(new Error("۵۰۰"), "req-b", "B"));
    expect(state.detailError?.message).toBe("۵۰۰");

    state = reducer(state, getOrder.pending("req-retry", "B"));
    expect(state.detailError).toBeNull();
    expect(state.detailErrorId).toBeNull();
    expect(state.detailPending).toBe(true);
    expect(state.current).toBeNull();

    state = reducer(
      state,
      getOrder.fulfilled({ data: B }, "req-retry", "B")
    );
    expect(state.current).toEqual(B);
    expect(state.detailPending).toBe(false);
    expect(state.detailError).toBeNull();
  });

  it("resets every detail field on close so reopening cannot show old data", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, fulfilledA);
    state = reducer(state, pendingB);
    state = reducer(state, clearCurrent());

    expect(state.current).toBeNull();
    expect(state.detailPending).toBe(false);
    expect(state.detailError).toBeNull();
    expect(state.detailErrorId).toBeNull();
    expect(state.detailRequestId).toBeNull();

    // A response to the abandoned request must not land after the close.
    state = reducer(state, fulfilledB);
    expect(state.current).toBeNull();
  });
});

describe("detailForId", () => {
  it("never returns a payload that belongs to another order", () => {
    expect(detailForId(A, "B")).toBeNull();
    expect(detailForId(A, null)).toBeNull();
    expect(detailForId(null, "A")).toBeNull();
  });

  it("returns the payload only when it matches the open order", () => {
    expect(detailForId(A, "A")).toEqual(A);
  });
});

/**
 * #197 — the discount is the server's answer: the slice only carries
 * `discountCode` through verbatim (never derives or recomputes it).
 */
describe("order discount fields (#197)", () => {
  it("keeps a server discount code on the order detail", () => {
    const discounted = {
      ...A,
      subtotal: 250000,
      discount: 25000,
      total: 225000,
      discountCode: "AVID10",
    };
    let state = reducer(undefined, getOrder.pending("req-d", "A"));
    state = reducer(
      state,
      getOrder.fulfilled({ data: discounted }, "req-d", "A")
    );
    expect(state.current).toEqual(discounted);
    expect(state.current?.discountCode).toBe("AVID10");
  });

  it("stores the created order's discount fields verbatim", () => {
    const created = {
      ...order("C"),
      subtotal: 30000,
      discount: 30000,
      total: 0,
      discountCode: "FULLOFF",
      cancelToken: "tok",
    };
    const state = reducer(
      undefined,
      createPublicOrder.fulfilled(
        { data: created, message: "سفارش ثبت شد" },
        "req-c",
        {
          slug: "menu",
          body: { items: [], type: "dine_in", customerName: "علی" },
        }
      )
    );
    expect(state.lastCreated).toEqual(created);
  });
});

/**
 * #312 - tender and gateway state. The tender answer is a projection: it
 * patches the payment fields of the open order and appends its row, and never
 * replaces the payload. The gateway pair keeps its own pending/error so the
 * callback page cannot fight the board's spinner.
 */
describe("order payment state (#312)", () => {
  const tender = { id: "t1", method: "cash", amount: 50000 };
  const tenderResult = {
    tender,
    orderNumber: A.orderNumber,
    total: A.total,
    paidAmount: 50000,
    remaining: 50000,
    isPaid: false,
    status: "pending",
  };
  const intent = {
    intentId: "i1",
    orderId: "A",
    orderNumber: A.orderNumber,
    trackId: "15966442233311",
    paymentUrl: "https://gateway/1",
    amount: 50000,
  };
  const verifyResult = {
    status: "paid" as const,
    orderId: "A",
    orderNumber: A.orderNumber,
    amount: 50000,
    paidAmount: 50000,
    remaining: 0,
    isPaid: true,
    orderStatus: "served",
    tenderId: "t1",
    refId: "ref-1",
    redirectUrl: "/order/payment/result?status=paid&orderId=A",
  };

  const withDetail = () => {
    let state = reducer(undefined, getOrder.pending("req-a", "A"));
    state = reducer(state, getOrder.fulfilled({ data: A }, "req-a", "A"));
    return state;
  };

  it("patches the open order with the tender's payment state", () => {
    let state = withDetail();
    state = reducer(
      state,
      registerTender.fulfilled({ data: tenderResult }, "req-t", {
        orderId: "A",
        method: "cash",
        amount: 50000,
        idempotencyKey: "key-1",
      })
    );
    expect(state.lastTender).toEqual(tenderResult);
    expect(state.current?.paidAmount).toBe(50000);
    expect(state.current?.remaining).toBe(50000);
    expect(state.current?.isPaid).toBe(false);
    expect(state.current?.tenders).toEqual([tender]);
    // The projection never replaces the whole detail.
    expect(state.current?.items).toEqual(A.items);
    expect(state.pending).toBe(false);
  });

  it("does not touch another order's detail", () => {
    let state = withDetail();
    state = reducer(
      state,
      registerTender.fulfilled({ data: tenderResult }, "req-t", {
        orderId: "B",
        method: "cash",
        amount: 50000,
        idempotencyKey: "key-1",
      })
    );
    expect(state.current?.paidAmount).toBeUndefined();
    expect(state.current?.tenders).toBeUndefined();
  });

  it("keeps the initiated intent and the verified result", () => {
    let state = withDetail();
    state = reducer(
      state,
      initiateOrderPayment.fulfilled({ data: intent }, "req-i", {
        orderId: "A",
      })
    );
    expect(state.paymentIntent).toEqual(intent);
    expect(state.paymentPending).toBe(false);

    state = reducer(
      state,
      verifyOrderPayment.fulfilled({ data: verifyResult }, "req-v", {
        trackId: "15966442233311",
      })
    );
    expect(state.paymentResult).toEqual(verifyResult);
    expect(state.current?.isPaid).toBe(true);
    expect(state.current?.remaining).toBe(0);
  });

  it("owns its pending/error flags instead of the shared ones", () => {
    let state = reducer(
      undefined,
      initiateOrderPayment.pending("req-i", { orderId: "A" })
    );
    expect(state.paymentPending).toBe(true);
    expect(state.pending).toBe(false);

    state = reducer(
      state,
      initiateOrderPayment.rejected(new Error("۵۰۳"), "req-i", { orderId: "A" })
    );
    expect(state.paymentPending).toBe(false);
    expect(state.paymentError?.message).toBe("۵۰۳");
    expect(state.error).toBeNull();
  });

  it("clears the gateway state between attempts", () => {
    let state = reducer(
      undefined,
      verifyOrderPayment.fulfilled({ data: verifyResult }, "req-v", {
        trackId: "15966442233311",
      })
    );
    state = reducer(state, clearPayment());
    expect(state.paymentResult).toBeNull();
    expect(state.paymentIntent).toBeNull();
    expect(state.paymentError).toBeNull();
    expect(state.paymentPending).toBe(false);
  });
});
