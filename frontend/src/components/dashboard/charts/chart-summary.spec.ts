import { describe, expect, it } from "vitest";
import { formatNumber } from "@/libs/price";
import {
  chartAriaLabel,
  chartView,
  hourlySummary,
  sliceSummary,
  topItemsSummary,
  trendSummary,
} from "./chart-summary";

describe("chartAriaLabel", () => {
  it("names the chart in Persian", () => {
    expect(chartAriaLabel("روش پرداخت")).toBe("نمودار روش پرداخت");
  });
});

describe("chartView", () => {
  const messages = {
    loading: "در حال دریافت...",
    empty: "داده‌ای برای نمایش نیست.",
    error: "دریافت این بخش ناموفق بود.",
  };

  it("keeps the ready chart as an image with its own name", () => {
    expect(chartView("ready", "روش پرداخت", messages)).toEqual({
      role: "img",
      label: "نمودار روش پرداخت",
    });
  });

  it("renders every non-ready state as a status message", () => {
    expect(chartView("loading", "روش پرداخت", messages)).toEqual({
      role: "status",
      message: messages.loading,
    });
    expect(chartView("empty", "روش پرداخت", messages)).toEqual({
      role: "status",
      message: messages.empty,
    });
    expect(chartView("error", "روش پرداخت", messages)).toEqual({
      role: "status",
      message: messages.error,
    });
  });

  it("never exposes state text on the image branch", () => {
    expect(
      "message" in chartView("ready", "روش پرداخت", messages)
    ).toBe(false);
  });
});

describe("trendSummary", () => {
  it("pairs each day label with its revenue and order count", () => {
    const title = "روند فروش";
    const summary = trendSummary(
      title,
      ["شنبه", "یکشنبه"],
      [100, 250],
      [2, 3]
    );

    expect(summary.caption).toContain(title);
    expect(summary.headers).toEqual(["روز", "فروش", "تعداد سفارش"]);
    expect(summary.rows).toEqual([
      { label: "شنبه", values: [formatNumber(100), formatNumber(2)] },
      { label: "یکشنبه", values: [formatNumber(250), formatNumber(3)] },
    ]);
    expect(summary.total).toEqual({
      label: "مجموع",
      values: [formatNumber(350), formatNumber(5)],
    });
  });

  it("reads a short series as zero instead of shifting the rows", () => {
    const summary = trendSummary("روند", ["الف", "ب"], [10], []);

    expect(summary.rows[1]).toEqual({
      label: "ب",
      values: [formatNumber(0), formatNumber(0)],
    });
    expect(summary.total?.values).toEqual([formatNumber(10), formatNumber(0)]);
  });

  it("uses the caller's revenue formatter but keeps orders numeric", () => {
    const summary = trendSummary("روند", ["الف"], [1000], [4], (value) =>
      `مبلغ ${formatNumber(value)}`
    );

    expect(summary.rows[0].values).toEqual([
      `مبلغ ${formatNumber(1000)}`,
      formatNumber(4),
    ]);
    expect(summary.total?.values[0]).toBe(`مبلغ ${formatNumber(1000)}`);
  });
});

describe("hourlySummary", () => {
  it("keeps only active hours and totals every bucket", () => {
    const title = "ساعات پرترافیک";
    const summary = hourlySummary(title, [
      { hour: 0, orders: 0, revenue: 0 },
      { hour: 9, orders: 2, revenue: 150 },
      { hour: 14, orders: 1, revenue: 50 },
    ]);

    expect(summary.caption).toContain(title);
    expect(summary.headers).toEqual(["ساعت", "تعداد سفارش", "درآمد"]);
    expect(summary.rows).toEqual([
      { label: "ساعت 09", values: [formatNumber(2), formatNumber(150)] },
      { label: "ساعت 14", values: [formatNumber(1), formatNumber(50)] },
    ]);
    expect(summary.total).toEqual({
      label: "مجموع",
      values: [formatNumber(3), formatNumber(200)],
    });
  });

  it("has no rows when nothing happened, but the totals stay zero", () => {
    const summary = hourlySummary("ساعات", [
      { hour: 3, orders: 0, revenue: 0 },
    ]);

    expect(summary.rows).toEqual([]);
    expect(summary.total?.values).toEqual([formatNumber(0), formatNumber(0)]);
  });
});

describe("sliceSummary", () => {
  it("formats each value and its rounded share", () => {
    const title = "روش پرداخت";
    const summary = sliceSummary(title, ["نقدی", "کارتی"], [1, 2]);

    expect(summary.caption).toContain(title);
    expect(summary.headers).toEqual(["بخش", "مقدار", "سهم"]);
    expect(summary.rows).toEqual([
      { label: "نقدی", values: [formatNumber(1), `${formatNumber(33)}٪`] },
      { label: "کارتی", values: [formatNumber(2), `${formatNumber(67)}٪`] },
    ]);
    expect(summary.total).toEqual({
      label: "مجموع",
      values: [formatNumber(3), `${formatNumber(100)}٪`],
    });
  });

  it("never divides by a zero total", () => {
    const summary = sliceSummary("پرداخت", ["نقدی"], [0]);

    expect(summary.rows[0].values[1]).toBe(`${formatNumber(0)}٪`);
    expect(summary.total?.values[1]).toBe(`${formatNumber(0)}٪`);
  });

  it("reads a missing value as zero", () => {
    const summary = sliceSummary("پرداخت", ["نقدی", "کارتی"], [5]);

    expect(summary.rows[1].values[0]).toBe(formatNumber(0));
  });
});

describe("topItemsSummary", () => {
  it("lists quantity and revenue per item with both totals", () => {
    const title = "پرفروش‌ترین آیتم‌ها";
    const summary = topItemsSummary(title, [
      { name: "قهوه", qty: 3, revenue: 300 },
      { name: "چای", qty: 1, revenue: 50 },
    ]);

    expect(summary.caption).toContain(title);
    expect(summary.headers).toEqual(["آیتم", "تعداد فروش", "درآمد"]);
    expect(summary.rows).toEqual([
      { label: "قهوه", values: [formatNumber(3), formatNumber(300)] },
      { label: "چای", values: [formatNumber(1), formatNumber(50)] },
    ]);
    expect(summary.total).toEqual({
      label: "مجموع",
      values: [formatNumber(4), formatNumber(350)],
    });
  });

  it("uses the caller's revenue formatter", () => {
    const summary = topItemsSummary(
      "آیتم‌ها",
      [{ name: "قهوه", qty: 2, revenue: 100 }],
      (value) => `مبلغ ${formatNumber(value)}`
    );

    expect(summary.rows[0].values[1]).toBe(`مبلغ ${formatNumber(100)}`);
    expect(summary.total?.values[1]).toBe(`مبلغ ${formatNumber(100)}`);
  });
});
