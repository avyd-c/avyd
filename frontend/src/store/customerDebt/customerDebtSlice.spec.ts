import { describe, expect, it } from "vitest";
import { getDebts } from "./action";
import reducer from "./customerDebtSlice";
import type { CustomerDebtItemType } from "@/features/customer-debt/schemas";

const row = (orderId: string, balance: number): CustomerDebtItemType => ({
  orderId,
  customerId: null,
  customerPhone: "09120000000",
  customerName: "مشتری",
  orderNumber: orderId,
  status: "completed",
  total: 100,
  paid: 100 - balance,
  balance,
  createdAt: "2026-01-01T00:00:00.000Z",
  orderCreatedAt: null,
});

const totals = {
  count: 25,
  total: 2500,
  paid: 0,
  balance: 2500,
  openCount: 25,
  debtorsCount: 1,
  unlinkedOpenCount: 0,
  unlinkedDebtorsCount: 0,
};
const args = { page: 1 };

const fulfilled = (items: CustomerDebtItemType[], total: number) =>
  getDebts.fulfilled({ data: { items, total, totals } }, "req-1", args);

describe("customerDebtSlice server-side paging", () => {
  it("stores the server total and every item of the returned page", () => {
    const items = Array.from({ length: 10 }, (_, i) => row(`row-${i}`, i));
    const state = reducer(undefined, fulfilled(items, 25));

    expect(state.total).toBe(25);
    expect(state.items).toHaveLength(10);
    expect(state.totals).toEqual(totals);
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("keeps the page-local largest-debtor-first order", () => {
    const state = reducer(
      undefined,
      fulfilled([row("a", 10), row("b", 50), row("c", 30)], 25),
    );
    expect(state.items.map((d) => d.orderId)).toEqual(["b", "c", "a"]);
  });

  it("records an empty page without dropping the loading flags", () => {
    const state = reducer(undefined, fulfilled([], 0));
    expect(state.items).toEqual([]);
    expect(state.total).toBe(0);

    const pending = reducer(state, getDebts.pending("req-2", args));
    expect(pending.pending).toBe(true);
    expect(pending.error).toBeNull();

    const rejected = reducer(pending, getDebts.rejected(new Error("failed"), "req-2", args));
    expect(rejected.pending).toBe(false);
    expect(rejected.error?.message).toBe("failed");
  });
});
