import { describe, it, expect } from "vitest";
import { sortDebtsByBalanceDesc } from "./sort";
import type { CustomerDebtItemType } from "./schemas";

const row = (orderId: string, balance: number): CustomerDebtItemType => ({
  orderId,
  customerId: null,
  customerPhone: "09120000000",
  customerName: "مشتری",
  orderNumber: orderId,
  status: "completed",
  total: balance,
  paid: 0,
  balance,
  createdAt: "2026-01-01T00:00:00.000Z",
  orderCreatedAt: null,
});

describe("sortDebtsByBalanceDesc", () => {
  it("orders largest debtor first", () => {
    const out = sortDebtsByBalanceDesc([row("a", 10), row("b", 50), row("c", 30)]);
    expect(out.map((r) => r.orderId)).toEqual(["b", "c", "a"]);
  });

  it("does not mutate the input", () => {
    const input = [row("a", 5), row("b", 9)];
    sortDebtsByBalanceDesc(input);
    expect(input.map((r) => r.orderId)).toEqual(["a", "b"]);
  });

  it("returns empty for empty", () => {
    expect(sortDebtsByBalanceDesc([])).toEqual([]);
  });
});
