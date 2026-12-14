import { describe, expect, it } from "vitest";
import {
  PROFIT_LOSS_LABELS,
  PROFIT_LOSS_MAX_RANGE_DAYS,
  formatProfitLossMargin,
  profitLossBarRows,
  profitLossCards,
  profitLossCashFlowRows,
  profitLossCsvFilename,
  profitLossLines,
  profitLossLoadState,
  profitLossMargin,
  profitLossParams,
  profitLossRangeError,
  profitLossSummaryText,
  type ProfitLossReport,
} from "./profit-loss";

function report(
  overrides: Partial<ProfitLossReport> = {}
): ProfitLossReport {
  return {
    range: { from: "2026-12-01", to: "2026-12-31", days: 31 },
    revenue: 10_000_000,
    discounts: 500_000,
    refunds: 200_000,
    cogs: 3_000_000,
    grossProfit: 6_800_000,
    expenses: 1_800_000,
    netProfit: 5_000_000,
    cashFlow: { inflow: 10_000_000, outflow: 2_000_000, net: 8_000_000 },
    ...overrides,
  };
}

const ZEROED = report({
  revenue: 0,
  discounts: 0,
  refunds: 0,
  cogs: 0,
  grossProfit: 0,
  expenses: 0,
  netProfit: 0,
  cashFlow: { inflow: 0, outflow: 0, net: 0 },
});

describe("profitLossRangeError", () => {
  it("requires both ends", () => {
    expect(profitLossRangeError("", "")).not.toBeNull();
    expect(profitLossRangeError("2026-12-01", "")).not.toBeNull();
    expect(profitLossRangeError("", "2026-12-01")).not.toBeNull();
    expect(profitLossRangeError("nope", "2026-12-01")).not.toBeNull();
  });

  it("rejects an inverted range", () => {
    expect(
      profitLossRangeError("2026-12-31T12:00:00.000Z", "2026-12-01T12:00:00.000Z")
    ).not.toBeNull();
  });

  it("accepts a valid range and caps the span at one leap year", () => {
    expect(
      profitLossRangeError(
        "2026-12-01T12:00:00.000Z",
        "2026-12-31T12:00:00.000Z"
      )
    ).toBeNull();
    // 2024 is a leap year: Jan 1 .. Dec 31 is exactly 366 days.
    expect(profitLossRangeError("2024-01-01", "2024-12-31")).toBeNull();
    expect(profitLossRangeError("2025-01-01", "2026-12-31")).not.toBeNull();
    expect(PROFIT_LOSS_MAX_RANGE_DAYS).toBe(366);
  });
});

describe("profitLossParams", () => {
  it("keeps a valid value verbatim and drops an empty side", () => {
    expect(profitLossParams({ from: "2026-12-01", to: "" })).toEqual({
      from: "2026-12-01",
    });
    const iso = "2026-12-01T12:00:00.000Z";
    expect(profitLossParams({ from: iso, to: iso })).toEqual({
      from: iso,
      to: iso,
    });
  });
});

describe("profitLossLoadState", () => {
  it("treats an all-zero statement as ready, never as empty or error", () => {
    expect(
      profitLossLoadState({ report: ZEROED, pending: false, error: null })
    ).toBe("ready");
  });

  it("keeps the figures on a failed refresh", () => {
    expect(
      profitLossLoadState({
        report: report(),
        pending: false,
        error: new Error("boom"),
      })
    ).toBe("stale");
  });

  it("separates loading, error and idle", () => {
    expect(
      profitLossLoadState({ report: null, pending: true, error: null })
    ).toBe("loading");
    expect(
      profitLossLoadState({
        report: null,
        pending: false,
        error: new Error("boom"),
      })
    ).toBe("error");
    expect(
      profitLossLoadState({ report: null, pending: false, error: null })
    ).toBe("idle");
  });
});

describe("profitLossCards", () => {
  it("labels the four headline figures in Persian, in order", () => {
    const cards = profitLossCards(report());
    expect(cards.map((card) => card.label)).toEqual([
      "درآمد فروش",
      "سود ناخالص",
      "سود خالص",
      "جریان نقدی خالص",
    ]);
    expect(cards.map((card) => card.value)).toEqual([
      10_000_000,
      6_800_000,
      5_000_000,
      8_000_000,
    ]);
    expect(cards[0].formatted).toContain("تومان");
  });

  it("gives the net card an explicit profit/loss/even word", () => {
    expect(profitLossCards(report())[2].status).toBe("profit");
    expect(profitLossCards(report({ netProfit: -1 }))[2].status).toBe("loss");
    expect(profitLossCards(report({ netProfit: 0 }))[2].status).toBe("even");
  });
});

describe("profitLossLines", () => {
  it("shows revenue, deductions, the gross subtotal, expenses and the net total", () => {
    const lines = profitLossLines(report());
    expect(lines.map((line) => line.kind)).toEqual([
      "income",
      "deduction",
      "deduction",
      "subtotal",
      "deduction",
      "total",
    ]);
    const cogs = lines.find((line) => line.key === "cogs");
    const expenses = lines.find((line) => line.key === "expenses");
    expect(cogs?.label).toContain(PROFIT_LOSS_LABELS.cogs);
    expect(expenses?.label).toContain(PROFIT_LOSS_LABELS.expenses);
    // A deduction says so in words, not only in colour.
    expect(cogs?.label).toContain("کسر");
    expect(expenses?.label).toContain("کسر");
    expect(lines[lines.length - 1]?.value).toBe(5_000_000);
  });
});

describe("profitLossCashFlowRows", () => {
  it("lists inflow, outflow and the net", () => {
    const rows = profitLossCashFlowRows(report());
    expect(rows.map((row) => row.key)).toEqual(["inflow", "outflow", "net"]);
    expect(rows.map((row) => row.label)).toEqual([
      "ورودی نقدی (فروش)",
      "خروجی نقدی (برگشت و هزینه)",
      "جریان نقدی خالص",
    ]);
  });
});

describe("profitLossBarRows", () => {
  it("scales widths to the largest absolute value", () => {
    const rows = profitLossBarRows(report());
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));
    expect(byKey.revenue.width).toBe(100);
    expect(byKey.netProfit.width).toBe(50);
    expect(byKey.cogs.width).toBe(30);
  });

  it("draws zero-width bars for an all-zero statement instead of dividing by zero", () => {
    const rows = profitLossBarRows(ZEROED);
    expect(rows.every((row) => row.width === 0)).toBe(true);
  });

  it("carries the meaning in text for every row", () => {
    for (const row of profitLossBarRows(report())) {
      expect(row.ariaLabel).toContain(row.label);
      expect(row.ariaLabel).toContain(row.formatted);
    }
  });
});

describe("profitLossMargin", () => {
  it("is null without revenue and one decimal otherwise", () => {
    expect(profitLossMargin(ZEROED)).toBeNull();
    expect(profitLossMargin(report())).toBe(50);
    expect(profitLossMargin(report({ revenue: 1000, netProfit: 125 }))).toBe(
      12.5
    );
  });

  it("formats with a Persian percent sign or a dash", () => {
    expect(formatProfitLossMargin(12.5)).toContain("٪");
    expect(formatProfitLossMargin(null)).toBe("—");
  });
});

describe("profitLossSummaryText", () => {
  it("states the figures in words", () => {
    const text = profitLossSummaryText(report());
    expect(text).toContain("درآمد");
    expect(text).toContain("سود ناخالص");
    expect(text).toContain("سود خالص");
  });
});

describe("profitLossCsvFilename", () => {
  it("keys the file by the effective day range", () => {
    expect(profitLossCsvFilename(report())).toBe(
      "profit-loss-2026-12-01_2026-12-31.csv"
    );
    expect(profitLossCsvFilename(null)).toBe("profit-loss.csv");
  });
});
