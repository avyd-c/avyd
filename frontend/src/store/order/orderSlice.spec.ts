import { describe, expect, it } from "vitest";
import { createPublicOrder, getOrder } from "./action";
import reducer, { clearCurrent } from "./orderSlice";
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
