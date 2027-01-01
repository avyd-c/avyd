import { describe, expect, it } from "vitest";
import type { CustomerDebtItemType } from "./schemas";
import {
  UNLINKED_DEBT_GROUP_LABEL,
  balanceAfter,
  canSubmit,
  debtAgeDays,
  debtAgeLabel,
  debtFinancialStatusLabel,
  debtProgressPercent,
  groupDebtsByCustomer,
  isDebtOverdue,
  isUnknownSettleOutcome,
  methodLabel,
  settleAmountFor,
  shouldRotateKey,
  toDebtStatusFilter,
  validateSettleAmount,
} from "./display";

const NOW = new Date("2026-02-15T12:00:00.000Z");

describe("toDebtStatusFilter", () => {
  it("keeps every known filter", () => {
    expect(toDebtStatusFilter("open")).toBe("open");
    expect(toDebtStatusFilter("settled")).toBe("settled");
    expect(toDebtStatusFilter("all")).toBe("all");
  });

  it("falls back to «all» for absent or hand-edited values", () => {
    expect(toDebtStatusFilter(null)).toBe("all");
    expect(toDebtStatusFilter(undefined)).toBe("all");
    expect(toDebtStatusFilter("hacked")).toBe("all");
  });
});

describe("debtProgressPercent", () => {
  it("is the paid share, clamped to 0..100", () => {
    expect(debtProgressPercent(1000, 0)).toBe(0);
    expect(debtProgressPercent(1000, 250)).toBe(25);
    expect(debtProgressPercent(1000, 1000)).toBe(100);
    expect(debtProgressPercent(1000, 1500)).toBe(100);
  });

  it("reads a zero total as settled only when something was paid", () => {
    expect(debtProgressPercent(0, 0)).toBe(0);
    expect(debtProgressPercent(0, 10)).toBe(100);
  });
});

describe("debtAgeDays / isDebtOverdue / debtAgeLabel", () => {
  it("counts whole days, never negative", () => {
    expect(debtAgeDays("2026-02-15T00:00:00.000Z", NOW)).toBe(0);
    expect(debtAgeDays("2026-02-10T12:00:00.000Z", NOW)).toBe(5);
    expect(debtAgeDays("2027-01-01T00:00:00.000Z", NOW)).toBe(0);
    expect(debtAgeDays("not-a-date", NOW)).toBe(0);
  });

  it("is overdue from 30 days on", () => {
    expect(isDebtOverdue("2026-01-17T12:00:00.000Z", NOW)).toBe(false); // 29d
    expect(isDebtOverdue("2026-01-16T12:00:00.000Z", NOW)).toBe(true); // 30d
  });

  it("labels today, yesterday, days and months in Persian", () => {
    expect(debtAgeLabel("2026-02-15T01:00:00.000Z", NOW)).toBe("امروز");
    expect(debtAgeLabel("2026-02-14T12:00:00.000Z", NOW)).toBe("دیروز");
    expect(debtAgeLabel("2026-02-05T12:00:00.000Z", NOW)).toContain("روز پیش");
    expect(debtAgeLabel("2025-12-16T12:00:00.000Z", NOW)).toContain("ماه پیش");
  });
});

describe("validateSettleAmount", () => {
  it("requires a mode before anything else", () => {
    expect(validateSettleAmount({ mode: null, custom: "", balance: 1000 }))
      .toMatchObject({ key: "no_mode" });
    expect(validateSettleAmount({ mode: undefined, custom: "5", balance: 1000 }))
      .toMatchObject({ key: "no_mode" });
  });

  it("accepts «کل مانده» only against a positive balance", () => {
    expect(validateSettleAmount({ mode: "full", custom: "", balance: 1000 }))
      .toBeNull();
    expect(validateSettleAmount({ mode: "full", custom: "", balance: 0 }))
      .toMatchObject({ key: "no_balance" });
  });

  it("rejects an empty custom amount", () => {
    expect(validateSettleAmount({ mode: "custom", custom: "", balance: 1000 }))
      .toMatchObject({ key: "empty" });
    expect(validateSettleAmount({ mode: "custom", custom: "   ", balance: 1000 }))
      .toMatchObject({ key: "empty" });
  });

  it("rejects non-numeric and fractional custom amounts", () => {
    expect(validateSettleAmount({ mode: "custom", custom: "abc", balance: 1000 }))
      .toMatchObject({ key: "non_numeric" });
    expect(validateSettleAmount({ mode: "custom", custom: "12.5", balance: 1000 }))
      .toMatchObject({ key: "not_integer" });
  });

  it("rejects zero and negatives", () => {
    expect(validateSettleAmount({ mode: "custom", custom: "0", balance: 1000 }))
      .toMatchObject({ key: "zero" });
  });

  it("rejects overpayment and names the maximum", () => {
    const error = validateSettleAmount({
      mode: "custom",
      custom: "1001",
      balance: 1000,
    });
    expect(error?.key).toBe("over_balance");
    expect(error?.message).toContain("بیش از مانده");
    expect(error?.message).toContain("۱٬۰۰۰");
  });

  it("accepts the exact balance and grouped/Persian-digit input", () => {
    expect(validateSettleAmount({ mode: "custom", custom: "1000", balance: 1000 }))
      .toBeNull();
    expect(validateSettleAmount({ mode: "custom", custom: "1,000", balance: 1000 }))
      .toBeNull();
    expect(validateSettleAmount({ mode: "custom", custom: "۵۰۰", balance: 1000 }))
      .toBeNull();
  });
});

describe("settleAmountFor / balanceAfter", () => {
  it("resolves full to the balance and custom to the parsed amount", () => {
    expect(settleAmountFor({ mode: "full", custom: "", balance: 700 })).toBe(700);
    expect(settleAmountFor({ mode: "custom", custom: "1,200", balance: 7000 }))
      .toBe(1200);
  });

  it("is null while the selection is invalid", () => {
    expect(settleAmountFor({ mode: null, custom: "", balance: 700 })).toBeNull();
    expect(settleAmountFor({ mode: "custom", custom: "800", balance: 700 }))
      .toBeNull();
  });

  it("never goes below zero", () => {
    expect(balanceAfter(300, 1000)).toBe(700);
    expect(balanceAfter(1000, 1000)).toBe(0);
    expect(balanceAfter(1200, 1000)).toBe(0);
  });
});

describe("methodLabel / canSubmit", () => {
  it("labels cash/card and dash for anything unrecorded", () => {
    expect(methodLabel("cash")).toBe("نقدی");
    expect(methodLabel("card")).toBe("کارت");
    expect(methodLabel(null)).toBe("—");
    expect(methodLabel(undefined)).toBe("—");
    expect(methodLabel("credit")).toBe("—");
  });

  it("needs both a valid amount and a chosen method", () => {
    expect(canSubmit({ mode: "full", custom: "", balance: 10, method: "cash" }))
      .toBe(true);
    expect(canSubmit({ mode: "full", custom: "", balance: 10, method: null }))
      .toBe(false);
    expect(canSubmit({ mode: null, custom: "", balance: 10, method: "card" }))
      .toBe(false);
    expect(canSubmit({ mode: "custom", custom: "99", balance: 10, method: "card" }))
      .toBe(false);
  });
});

describe("isUnknownSettleOutcome", () => {
  it("treats network/string/missing-status failures as unknown", () => {
    expect(isUnknownSettleOutcome("خطای ناشناخته رخ داد.")).toBe(true);
    expect(isUnknownSettleOutcome(new Error("Network Error"))).toBe(true);
    expect(isUnknownSettleOutcome(null)).toBe(true);
  });

  it("treats a 5xx envelope as unknown and a 4xx refusal as definite", () => {
    expect(isUnknownSettleOutcome({ statusCode: 503, message: "x" })).toBe(true);
    expect(isUnknownSettleOutcome({ statusCode: 400, message: "x" })).toBe(false);
    expect(isUnknownSettleOutcome({ statusCode: 409, message: "x" })).toBe(false);
  });
});

describe("shouldRotateKey", () => {
  const prev = { key: "k-1", amount: 500, method: "cash" };

  it("mints fresh when there is no previous attempt", () => {
    expect(shouldRotateKey(null, { amount: 500, method: "cash" })).toBe(true);
  });

  it("reuses the key for an identical retry (unknown-outcome replay)", () => {
    expect(shouldRotateKey(prev, { amount: 500, method: "cash" })).toBe(false);
  });

  it("rotates when the amount changes", () => {
    expect(shouldRotateKey(prev, { amount: 600, method: "cash" })).toBe(true);
  });

  it("rotates when the method changes", () => {
    expect(shouldRotateKey(prev, { amount: 500, method: "card" })).toBe(true);
  });
});

describe("debtFinancialStatusLabel", () => {
  it("derives settled / partial / unpaid from the ledger numbers", () => {
    expect(debtFinancialStatusLabel({ total: 1000, paid: 1000, balance: 0 }))
      .toBe("تسویه‌شده");
    expect(debtFinancialStatusLabel({ total: 1000, paid: 400, balance: 600 }))
      .toBe("پرداخت جزئی");
    expect(debtFinancialStatusLabel({ total: 1000, paid: 0, balance: 1000 }))
      .toBe("پرداخت‌نشده");
  });
});

describe("groupDebtsByCustomer", () => {
  const debt = (
    orderId: string,
    overrides: Partial<CustomerDebtItemType> = {},
  ): CustomerDebtItemType => ({
    orderId,
    customerId: "c-1",
    customerPhone: "09120000000",
    customerName: "سارا",
    orderNumber: orderId,
    status: "completed",
    total: 1000,
    paid: 0,
    balance: 1000,
    createdAt: "2026-01-01T00:00:00.000Z",
    orderCreatedAt: null,
    ...overrides,
  });

  it("keeps first-seen order and sums balance/open counts per customer", () => {
    const groups = groupDebtsByCustomer([
      debt("a", { balance: 300 }),
      debt("b", { customerId: "c-2", customerName: "رضا", balance: 200 }),
      debt("c", { balance: 100, paid: 900 }),
      debt("d", { balance: 0, paid: 1000 }),
    ]);
    expect(groups.map((g) => g.customerId)).toEqual(["c-1", "c-2"]);
    expect(groups[0]).toMatchObject({
      customerName: "سارا",
      balance: 400,
      openCount: 2,
    });
    expect(groups[0].debts.map((d) => d.orderId)).toEqual(["a", "c", "d"]);
  });

  it("collects unlinked rows under the review label", () => {
    const groups = groupDebtsByCustomer([
      debt("x", { customerId: null, balance: 50 }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].customerId).toBeNull();
    expect(groups[0].customerName).toBe(UNLINKED_DEBT_GROUP_LABEL);
    expect(groups[0].balance).toBe(50);
  });
});
