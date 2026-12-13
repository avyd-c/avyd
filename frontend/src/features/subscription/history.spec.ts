import { describe, expect, it } from "vitest";
import {
  HISTORY_MISSING_VALUE,
  HISTORY_PAGE_SIZE,
  UNKNOWN_PLAN_LABEL,
  formatHistoryDate,
  historyNewestFirst,
  historyPageParams,
  historyPlanName,
  historyStatusKind,
  historyStatusLabel,
  historyStatusTone,
  historyTotalPages,
  historyValidityLabel,
  receiptAmountLines,
  receiptReferences,
} from "./history";
import type { SubscriptionHistoryItem } from "@/store/subscription/subscriptionSlice";

/** A ledger row with only the fields a helper under test reads. */
function row(id: string, createdAt: string | null): SubscriptionHistoryItem {
  return {
    id,
    plan: "p1",
    status: "completed",
    durationInMonths: 1,
    pricePaid: 100000,
    originalAmount: null,
    discountAmount: null,
    discountCode: null,
    refId: null,
    startDate: null,
    endDate: null,
    createdAt,
  };
}

/**
 * The ledger's display decisions, pinned: the status vocabulary, the nullable
 * receipt amounts and the page arithmetic the billing page feeds to the thunk
 * and the Pagination control.
 */
describe("history status", () => {
  it("classifies every documented wire status", () => {
    expect(historyStatusKind("pending")).toBe("pending");
    expect(historyStatusKind("completed")).toBe("completed");
    expect(historyStatusKind("failed")).toBe("failed");
    expect(historyStatusKind("expired")).toBe("expired");
    expect(historyStatusKind("cancelled")).toBe("cancelled");
  });

  it("is case and whitespace insensitive", () => {
    expect(historyStatusKind("  COMPLETED ")).toBe("completed");
  });

  it("keeps an unknown status neutral instead of guessing a known one", () => {
    expect(historyStatusKind("refunded")).toBe("unknown");
    expect(historyStatusLabel("refunded")).toBe("نامشخص");
    expect(historyStatusTone("refunded")).toBe("neutral");
  });

  it("gives each status a Persian label and an explicit tone", () => {
    expect(historyStatusLabel("pending")).toBe("در انتظار پرداخت");
    expect(historyStatusLabel("completed")).toBe("پرداخت موفق");
    expect(historyStatusLabel("failed")).toBe("ناموفق");
    expect(historyStatusTone("completed")).toBe("success");
    expect(historyStatusTone("failed")).toBe("danger");
    expect(historyStatusTone("pending")).toBe("warning");
    expect(historyStatusTone("cancelled")).toBe("neutral");
  });
});

describe("historyPlanName", () => {
  const plans = [
    { id: "p1", name: "پلن پایه" },
    { id: "p2", name: "پلن حرفه‌ای" },
  ];

  it("resolves the wire plan id against the loaded catalogue", () => {
    expect(historyPlanName(plans, "p2")).toBe("پلن حرفه‌ای");
  });

  it("falls back when the catalogue is not loaded or the plan is gone", () => {
    expect(historyPlanName([], "p1")).toBe(UNKNOWN_PLAN_LABEL);
    expect(historyPlanName(plans, "deleted")).toBe(UNKNOWN_PLAN_LABEL);
  });
});

describe("formatHistoryDate / historyValidityLabel", () => {
  it("prints a placeholder instead of an invalid date", () => {
    expect(formatHistoryDate(null)).toBe(HISTORY_MISSING_VALUE);
    expect(formatHistoryDate(undefined)).toBe(HISTORY_MISSING_VALUE);
    expect(formatHistoryDate("not-a-date")).toBe(HISTORY_MISSING_VALUE);
  });

  it("formats a real ISO date", () => {
    const formatted = formatHistoryDate("2026-01-01T00:00:00.000Z");
    expect(formatted).not.toBe(HISTORY_MISSING_VALUE);
    expect(formatted.length).toBeGreaterThan(0);
  });

  it("keeps a half-known validity range readable", () => {
    const iso = "2026-01-01T00:00:00.000Z";
    expect(historyValidityLabel({ startDate: iso, endDate: null })).toContain(
      "تا"
    );
    expect(
      historyValidityLabel({ startDate: null, endDate: null })
    ).toBe(HISTORY_MISSING_VALUE);
  });
});

describe("receiptAmountLines", () => {
  it("always ends with the paid line", () => {
    expect(
      receiptAmountLines({
        status: "completed",
        originalAmount: null,
        discountAmount: null,
        pricePaid: 120000,
      })
    ).toEqual([{ key: "paid", label: "مبلغ پرداخت‌شده", amount: 120000 }]);
  });

  it("shows a recorded original amount and a real deduction", () => {
    expect(
      receiptAmountLines({
        status: "completed",
        originalAmount: 500000,
        discountAmount: 50000,
        pricePaid: 450000,
      })
    ).toEqual([
      { key: "original", label: "مبلغ اولیه", amount: 500000 },
      { key: "discount", label: "تخفیف و اعتبار", amount: 50000 },
      { key: "paid", label: "مبلغ پرداخت‌شده", amount: 450000 },
    ]);
  });

  it("hides a recorded zero discount but keeps the recorded original amount", () => {
    const lines = receiptAmountLines({
      status: "completed",
      originalAmount: 500000,
      discountAmount: 0,
      pricePaid: 500000,
    });
    expect(lines.map((line) => line.key)).toEqual(["original", "paid"]);
  });

  it("labels the amount neutrally while a payment is pending or failed", () => {
    for (const status of ["pending", "failed", "refunded"]) {
      const lines = receiptAmountLines({
        status,
        originalAmount: null,
        discountAmount: null,
        pricePaid: 100000,
      });
      expect(lines[lines.length - 1]).toEqual({
        key: "paid",
        label: "مبلغ",
        amount: 100000,
      });
    }
  });

  it("calls it paid for the terminal statuses that carry a paid term", () => {
    for (const status of ["completed", "cancelled", "expired"]) {
      const lines = receiptAmountLines({
        status,
        originalAmount: null,
        discountAmount: null,
        pricePaid: 100000,
      });
      expect(lines[lines.length - 1].label).toBe("مبلغ پرداخت‌شده");
    }
  });
});

describe("receiptReferences", () => {
  it("passes real references through", () => {
    expect(
      receiptReferences({ discountCode: "OFF20", refId: "123456" })
    ).toEqual({ discountCode: "OFF20", refId: "123456" });
  });

  it("normalizes absent and blank references to null", () => {
    expect(receiptReferences({ discountCode: null, refId: null })).toEqual({
      discountCode: null,
      refId: null,
    });
    expect(receiptReferences({ discountCode: "  ", refId: "" })).toEqual({
      discountCode: null,
      refId: null,
    });
  });

  it("trims a reference before showing it", () => {
    expect(
      receiptReferences({ discountCode: " OFF20 ", refId: " 123 " })
    ).toEqual({ discountCode: "OFF20", refId: "123" });
  });
});

describe("historyNewestFirst", () => {
  it("orders rows newest first without mutating the server page", () => {
    const page = [
      row("old", "2025-01-01T00:00:00.000Z"),
      row("new", "2026-01-01T00:00:00.000Z"),
      row("mid", "2025-06-01T00:00:00.000Z"),
    ];
    expect(historyNewestFirst(page).map((item) => item.id)).toEqual([
      "new",
      "mid",
      "old",
    ]);
    expect(page.map((item) => item.id)).toEqual(["old", "new", "mid"]);
  });

  it("keeps rows without a readable date last and in their original order", () => {
    const ordered = historyNewestFirst([
      row("no-date", null),
      row("dated", "2026-01-01T00:00:00.000Z"),
      row("bad-date", "not-a-date"),
    ]);
    expect(ordered.map((item) => item.id)).toEqual([
      "dated",
      "no-date",
      "bad-date",
    ]);
  });
});

describe("historyPageParams", () => {
  it("clamps to the backend DTO bounds", () => {
    expect(historyPageParams(0, 0)).toEqual({ page: 1, limit: 1 });
    expect(historyPageParams(-3, 1000)).toEqual({ page: 1, limit: 100 });
    expect(historyPageParams(2, 10)).toEqual({ page: 2, limit: 10 });
  });

  it("falls back to page 1 and the ledger page size for non-finite input", () => {
    expect(historyPageParams(NaN, NaN)).toEqual({
      page: 1,
      limit: HISTORY_PAGE_SIZE,
    });
  });

  it("truncates fractional input", () => {
    expect(historyPageParams(2.9, 10.9)).toEqual({ page: 2, limit: 10 });
  });
});

describe("historyTotalPages", () => {
  it("counts whole pages", () => {
    expect(historyTotalPages(0, 10)).toBe(1);
    expect(historyTotalPages(10, 10)).toBe(1);
    expect(historyTotalPages(11, 10)).toBe(2);
    expect(historyTotalPages(35, 10)).toBe(4);
  });

  it("guards a missing or zero limit", () => {
    expect(historyTotalPages(35, 0)).toBe(1);
    expect(historyTotalPages(35, NaN)).toBe(1);
  });
});
