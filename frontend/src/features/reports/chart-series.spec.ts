import { describe, expect, it } from "vitest";
import { formatNumber } from "@/libs/price";
import {
  categoryColor,
  centerTotal,
  hasDailyActivity,
  hasHourlyActivity,
  hourLabel,
  orderTypeSlices,
  paymentSlices,
  ratingBars,
  reportSectionState,
  sliceSeries,
  sumDaily,
  topItemSeries,
} from "./chart-series";
import { CHART_CATEGORICAL, CHART_PALETTE } from "./chart-theme";

describe("reportSectionState", () => {
  it("prefers data over a stale error", () => {
    expect(reportSectionState(true, true, true)).toBe("ready");
  });

  it("reports a failure only when there is nothing to draw", () => {
    expect(reportSectionState(false, true, false)).toBe("error");
    expect(reportSectionState(false, true, true)).toBe("error");
  });

  it("distinguishes loading from a settled empty result", () => {
    expect(reportSectionState(false, false, false)).toBe("loading");
    expect(reportSectionState(false, false, true)).toBe("empty");
  });
});

describe("sumDaily", () => {
  it("sums orders and revenue across the window", () => {
    expect(
      sumDaily([
        { date: "2026-11-01", orders: 2, revenue: 100 },
        { date: "2026-11-02", orders: 3, revenue: 250 },
      ])
    ).toEqual({ revenue: 350, orders: 5, averageTicket: 70 });
  });

  it("never divides by zero orders", () => {
    expect(sumDaily([])).toEqual({
      revenue: 0,
      orders: 0,
      averageTicket: 0,
    });
  });

  it("keeps the average exact and lets the formatter round", () => {
    const total = sumDaily([{ date: "2026-11-02", orders: 3, revenue: 100 }]);
    expect(total.averageTicket).toBeCloseTo(100 / 3);
  });
});

describe("hasDailyActivity / hasHourlyActivity", () => {
  it("is false for a zero-filled series", () => {
    expect(
      hasDailyActivity([
        { date: "2026-11-01", orders: 0, revenue: 0 },
        { date: "2026-11-02", orders: 0, revenue: 0 },
      ])
    ).toBe(false);
    expect(
      hasHourlyActivity([{ hour: 0, orders: 0, revenue: 0 }])
    ).toBe(false);
  });

  it("is true as soon as either metric is non-zero", () => {
    expect(
      hasDailyActivity([{ date: "2026-11-02", orders: 0, revenue: 10 }])
    ).toBe(true);
    expect(
      hasHourlyActivity([{ hour: 12, orders: 1, revenue: 0 }])
    ).toBe(true);
  });
});

describe("hourLabel", () => {
  it("pads the contract's hours to two Latin digits", () => {
    expect(hourLabel(0)).toBe("00");
    expect(hourLabel(9)).toBe("09");
    expect(hourLabel(23)).toBe("23");
  });

  it("refuses an out-of-contract hour instead of inventing one", () => {
    expect(hourLabel(-1)).toBe("--");
    expect(hourLabel(24)).toBe("--");
    expect(hourLabel(1.5)).toBe("--");
  });
});

describe("paymentSlices", () => {
  it("labels and colors the methods, dropping zero buckets", () => {
    const slices = paymentSlices([
      { method: "cash", count: 3, revenue: 300 },
      { method: "card", count: 0, revenue: 0 },
      { method: "credit", count: 1, revenue: 50 },
      { method: "unknown", count: 2, revenue: 80 },
    ]);

    expect(slices).toEqual([
      { label: "نقدی", value: 3, color: CHART_PALETTE.espresso },
      { label: "اعتباری", value: 1, color: CHART_PALETTE.terracotta },
      { label: "نامشخص", value: 2, color: CHART_PALETTE.latte },
    ]);
  });

  it("returns no slices for a zero-filled mix", () => {
    expect(
      paymentSlices([
        { method: "cash", count: 0, revenue: 0 },
        { method: "card", count: 0, revenue: 0 },
      ])
    ).toEqual([]);
  });
});

describe("orderTypeSlices", () => {
  it("labels the three order types and drops empty ones", () => {
    expect(
      orderTypeSlices([
        { type: "dine_in", count: 4 },
        { type: "takeaway", count: 0 },
        { type: "delivery", count: 2 },
      ])
    ).toEqual([
      { label: "حضوری", value: 4, color: CHART_PALETTE.espresso },
      { label: "ارسال", value: 2, color: CHART_PALETTE.terracotta },
    ]);
  });
});

describe("sliceSeries", () => {
  it("flattens slices into Chart.js parallel arrays", () => {
    expect(
      sliceSeries([
        { label: "الف", value: 1, color: "#111111" },
        { label: "ب", value: 2, color: "#222222" },
      ])
    ).toEqual({
      labels: ["الف", "ب"],
      values: [1, 2],
      colors: ["#111111", "#222222"],
    });
  });
});

describe("ratingBars", () => {
  it("orders highest stars first and sizes bars against the total", () => {
    expect(
      ratingBars([
        { stars: 1, count: 1 },
        { stars: 2, count: 0 },
        { stars: 3, count: 1 },
        { stars: 4, count: 0 },
        { stars: 5, count: 2 },
      ])
    ).toEqual([
      { stars: 5, count: 2, width: 50 },
      { stars: 4, count: 0, width: 0 },
      { stars: 3, count: 1, width: 25 },
      { stars: 2, count: 0, width: 0 },
      { stars: 1, count: 1, width: 25 },
    ]);
  });

  it("keeps every width at zero when there are no reviews", () => {
    expect(
      ratingBars([
        { stars: 1, count: 0 },
        { stars: 2, count: 0 },
        { stars: 3, count: 0 },
        { stars: 4, count: 0 },
        { stars: 5, count: 0 },
      ]).every((bar) => bar.width === 0)
    ).toBe(true);
  });
});

describe("topItemSeries", () => {
  it("clamps to five rows and drops zero quantities", () => {
    const items = Array.from({ length: 7 }, (_, index) => ({
      name: `آیتم ${index}`,
      qty: index === 0 ? 0 : index + 1,
      revenue: 10,
    }));
    const top = topItemSeries(items);
    expect(top).toHaveLength(5);
    expect(top.every((item) => item.qty > 0)).toBe(true);
  });

  it("honours a smaller max", () => {
    expect(
      topItemSeries([{ name: "الف", qty: 2, revenue: 1 }], 0)
    ).toEqual([]);
  });
});

describe("categoryColor", () => {
  it("cycles the shared categorical palette", () => {
    expect(categoryColor(0)).toBe(CHART_CATEGORICAL[0]);
    expect(categoryColor(CHART_CATEGORICAL.length)).toBe(
      CHART_CATEGORICAL[0]
    );
  });
});

describe("centerTotal", () => {
  it("formats the number in Persian digits with its unit", () => {
    expect(centerTotal(12, "سفارش")).toBe(`${formatNumber(12)} سفارش`);
  });
});
