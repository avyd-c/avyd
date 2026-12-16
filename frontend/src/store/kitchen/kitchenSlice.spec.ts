import { describe, expect, it } from "vitest";
import { getKitchenOrders, markKitchenOrderReady } from "./action";
import reducer from "./kitchenSlice";
import type { KitchenOrderType } from "./kitchenSlice";

function order(id: string, status = "preparing"): KitchenOrderType {
  return {
    id,
    orderNumber: `A-${id}`,
    type: "dine_in",
    table: "۱",
    customerName: "مشتری",
    status,
    kitchenEnteredAt: "2026-12-16T10:00:00.000Z",
    elapsedSeconds: 120,
    items: [
      {
        id: `${id}-line`,
        menuItemId: null,
        name: "پیتزا",
        qty: 1,
        stationId: null,
        stationName: null,
      },
    ],
  };
}

const A = order("A");
const B = order("B", "ready");

const queueFulfilled = getKitchenOrders.fulfilled(
  { data: [A, B], meta: { total: 2, page: 1, limit: 30 } },
  "req-1",
  { page: 1 }
);
const queueFulfilledAgain = getKitchenOrders.fulfilled(
  { data: [B], meta: { total: 1, page: 1, limit: 30 } },
  "req-2",
  { page: 1 }
);

describe("kitchen queue", () => {
  it("stores the page, its meta and bumps the timer version", () => {
    let state = reducer(undefined, getKitchenOrders.pending("req-1", {}));
    expect(state.pending).toBe(true);

    state = reducer(state, queueFulfilled);
    expect(state.pending).toBe(false);
    expect(state.orders).toEqual([A, B]);
    expect(state.total).toBe(2);
    expect(state.page).toBe(1);
    expect(state.limit).toBe(30);
    expect(state.version).toBe(1);

    // Every accepted answer re-anchors the elapsed tickers.
    state = reducer(state, queueFulfilledAgain);
    expect(state.version).toBe(2);
    expect(state.orders).toEqual([B]);
  });

  it("keeps the last good rows on a failed poll", () => {
    let state = reducer(undefined, queueFulfilled);
    state = reducer(
      state,
      getKitchenOrders.rejected(new Error("offline"), "req-2", {})
    );
    expect(state.orders).toEqual([A, B]);
    expect(state.error).not.toBeNull();
    expect(state.version).toBe(1);
  });
});

describe("marking ready", () => {
  it("tracks which ticket is in flight and patches its status", () => {
    let state = reducer(undefined, queueFulfilled);
    state = reducer(
      state,
      markKitchenOrderReady.pending("req-3", { orderId: "A", to: "ready" })
    );
    expect(state.markingId).toBe("A");

    state = reducer(
      state,
      markKitchenOrderReady.fulfilled(
        { data: { id: "A", status: "ready" } },
        "req-3",
        { orderId: "A", to: "ready" }
      )
    );
    expect(state.markingId).toBeNull();
    expect(state.markError).toBeNull();
    // The ticket stays in the queue; only its column changes.
    expect(state.orders.find((row) => row.id === "A")?.status).toBe("ready");
    expect(state.orders).toHaveLength(2);
  });

  it("reports a refusal and leaves the ticket untouched", () => {
    let state = reducer(undefined, queueFulfilled);
    state = reducer(
      state,
      markKitchenOrderReady.rejected(
        new Error("bad transition"),
        "req-4",
        { orderId: "A", to: "ready" }
      )
    );
    expect(state.markingId).toBeNull();
    expect(state.markError).not.toBeNull();
    expect(state.orders.find((row) => row.id === "A")?.status).toBe("preparing");
  });
});
