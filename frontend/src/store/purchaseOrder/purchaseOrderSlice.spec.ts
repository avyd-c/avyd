import { describe, expect, it } from "vitest";
import type {
  PurchaseOrderType,
  ReceivePurchaseOrderResultType,
} from "@/features/inventory/purchases";
import {
  approvePurchaseOrder,
  deletePurchaseOrder,
  getPurchaseOrder,
  getPurchaseOrders,
  receivePurchaseOrder,
} from "./action";
import reducer, {
  clearReceiveKey,
  ensureReceiveKey,
} from "./purchaseOrderSlice";

/**
 * Purchase-order slice pins: list/detail loads, lifecycle upserts, receive
 * bookkeeping (receipt + key retirement) and delete accounting.
 */

const order = (
  id: string,
  overrides: Partial<PurchaseOrderType> = {}
): PurchaseOrderType => ({
  id,
  supplierId: "sup1",
  supplierName: "تأمین‌کننده",
  status: "approved",
  notes: "",
  expectedAt: null,
  approvedAt: null,
  receivedAt: null,
  cancelledAt: null,
  cancelReason: "",
  itemCount: 1,
  totalAmount: 1000,
  receivedAmount: 0,
  items: [],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

const receipt: ReceivePurchaseOrderResultType = {
  purchaseOrder: order("po1", { status: "partially_received" }),
  receipt: {
    id: "r1",
    idempotencyKey: "key-1",
    receivedAt: "2026-12-02T00:00:00.000Z",
    lines: [],
  },
  replayed: false,
};

describe("purchaseOrderSlice", () => {
  it("loads a page and its total", () => {
    const state = reducer(
      undefined,
      getPurchaseOrders.fulfilled(
        { data: [order("po1"), order("po2")], meta: { total: 7 } },
        "req",
        {}
      )
    );
    expect(state.items.map((o) => o.id)).toEqual(["po1", "po2"]);
    expect(state.total).toBe(7);
  });

  it("tracks pending and the rejected payload", () => {
    let state = reducer(undefined, getPurchaseOrders.pending("req", {}));
    expect(state.pending).toBe(true);
    state = reducer(
      state,
      getPurchaseOrders.rejected(new Error("boom"), "req", {}, { statusCode: 403 })
    );
    expect(state.pending).toBe(false);
    expect(state.lastError).toEqual({ statusCode: 403 });
  });

  it("keeps the detail current and lets an approval update it", () => {
    let state = reducer(
      undefined,
      getPurchaseOrder.fulfilled({ data: order("po1") }, "req", "po1")
    );
    expect(state.current?.status).toBe("approved");
    state = reducer(
      state,
      approvePurchaseOrder.fulfilled(
        { data: order("po1", { status: "approved" }) },
        "req",
        "po1"
      )
    );
    expect(state.current?.id).toBe("po1");
    expect(state.items.map((o) => o.id)).toEqual(["po1"]);
    expect(state.total).toBe(1);
  });

  it("stores the receipt, refreshes the order and retires the key", () => {
    let state = reducer(
      undefined,
      getPurchaseOrder.fulfilled({ data: order("po1") }, "req", "po1")
    );
    state = reducer(
      state,
      ensureReceiveKey({ purchaseOrderId: "po1", key: "key-1" })
    );
    expect(state.receiveKeys.po1).toBe("key-1");

    state = reducer(
      state,
      receivePurchaseOrder.fulfilled({ data: receipt }, "req", {} as never)
    );
    expect(state.lastReceipt).toEqual(receipt);
    expect(state.current?.status).toBe("partially_received");
    expect(state.receiveKeys.po1).toBeUndefined();
  });

  it("keeps the first receive key and clears it explicitly", () => {
    let state = reducer(
      undefined,
      ensureReceiveKey({ purchaseOrderId: "po1", key: "first" })
    );
    state = reducer(
      state,
      ensureReceiveKey({ purchaseOrderId: "po1", key: "second" })
    );
    expect(state.receiveKeys.po1).toBe("first");
    state = reducer(state, clearReceiveKey("po1"));
    expect(state.receiveKeys.po1).toBeUndefined();
  });

  it("removes a deleted order and decrements the total", () => {
    let state = reducer(
      undefined,
      getPurchaseOrders.fulfilled(
        { data: [order("po1"), order("po2")], meta: { total: 2 } },
        "req",
        {}
      )
    );
    state = reducer(state, getPurchaseOrder.fulfilled({ data: order("po1") }, "req", "po1"));
    state = reducer(state, deletePurchaseOrder.fulfilled(undefined, "req", "po1"));
    expect(state.items.map((o) => o.id)).toEqual(["po2"]);
    expect(state.total).toBe(1);
    expect(state.current).toBeNull();
  });
});
