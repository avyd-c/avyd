import { describe, expect, it } from "vitest";
import { formatNumber } from "@/libs/price";
import {
  displayMetricValue,
  displayReportValue,
  formatPeriodLabel,
  isMoneyMetricLabel,
  isZeroReportValue,
  parseLeadingNumber,
  reportDataState,
  stockThresholdLimitation,
  truncationSummary,
} from "./report-view";
import type { AssistantReport } from "./types";

/**
 * Report-card view model (§3): numbers come from `report`, units are never
 * guessed, and zero / no-data / truncated stay three different states.
 */

const report = (overrides: Partial<AssistantReport>): AssistantReport => ({
  title: "گزارش فروش",
  period: "2026-11-25 تا 2026-12-01",
  metrics: [{ label: "فروش کل", value: "48,200,000" }],
  ...overrides,
});

describe("parseLeadingNumber / displayReportValue", () => {
  it("reads a bare Latin amount and prints Persian digits with grouping", () => {
    expect(parseLeadingNumber("48,200,000")).toEqual({
      value: 48200000,
      rest: "",
    });
    expect(displayReportValue("48,200,000")).toBe(formatNumber(48200000));
  });

  it("keeps a printed unit and Persian-ifies the number before it", () => {
    expect(displayReportValue("۹۸ سفارش")).toBe("۹۸ سفارش");
    expect(displayReportValue("12 سفارش")).toBe("۱۲ سفارش");
    expect(displayReportValue("2000 g")).toBe("۲٬۰۰۰ g");
  });

  it("appends the product currency only when the caller says money", () => {
    expect(displayReportValue("1500", { money: true })).toBe("۱٬۵۰۰ تومان");
    expect(displayReportValue("1500")).toBe("۱٬۵۰۰");
    // A value that already prints its unit never gains a second one.
    expect(displayReportValue("۰ تومان", { money: true })).toBe("۰ تومان");
  });

  it("echoes prose instead of mangling it", () => {
    expect(displayReportValue("بدون تغییر")).toBe("بدون تغییر");
    expect(parseLeadingNumber("ندارد")).toBeUndefined();
  });

  it("decides currency from the metric label, never for counts", () => {
    expect(displayMetricValue({ label: "فروش کل", value: "48200000" })).toBe(
      "۴۸٬۲۰۰٬۰۰۰ تومان"
    );
    expect(displayMetricValue({ label: "تعداد سفارش", value: "312" })).toBe(
      "۳۱۲"
    );
    expect(displayMetricValue({ label: "میانگین هر سفارش", value: "154000" })).toBe(
      "۱۵۴٬۰۰۰ تومان"
    );
    expect(isMoneyMetricLabel("اقلام رو به اتمام")).toBe(false);
    expect(isMoneyMetricLabel("هزینه تمام‌شده")).toBe(true);
  });
});

describe("zero detection", () => {
  it("recognises zero in Persian, Latin and with a unit", () => {
    expect(isZeroReportValue("۰")).toBe(true);
    expect(isZeroReportValue("0")).toBe(true);
    expect(isZeroReportValue("۰ تومان")).toBe(true);
    expect(isZeroReportValue("۳۱۲")).toBe(false);
    expect(isZeroReportValue("بدون تغییر")).toBe(false);
  });
});

describe("formatPeriodLabel", () => {
  it("formats an ISO range in Jalali instead of printing Latin dates", () => {
    const label = formatPeriodLabel("2026-11-25 تا 2026-12-01");
    expect(label).not.toContain("2026");
    expect(label).toContain("تا");
    expect(label).toMatch(/[۰-۹]/);
  });

  it("echoes a Persian label the backend already wrote", () => {
    expect(formatPeriodLabel("امروز")).toBe("امروز");
    expect(formatPeriodLabel("هفته گذشته · ۳ تا ۹ آبان")).toBe(
      "هفته گذشته · ۳ تا ۹ آبان"
    );
  });

  it("tolerates a missing period (guide reports) as an empty label", () => {
    expect(formatPeriodLabel(undefined)).toBe("");
    expect(formatPeriodLabel("")).toBe("");
  });
});

describe("reportDataState", () => {
  it("keeps no-data and measured zero apart", () => {
    expect(reportDataState(report({ metrics: [] }))).toBe("empty");
    expect(
      reportDataState(
        report({
          metrics: [
            { label: "فروش کل", value: "0" },
            { label: "تعداد سفارش", value: "۰" },
          ],
        })
      )
    ).toBe("zero");
    expect(reportDataState(report({}))).toBe("ready");
    // Rows are data even when every metric happens to be zero.
    expect(
      reportDataState(
        report({
          metrics: [{ label: "فروش کل", value: "0" }],
          rows: [{ label: "لاتّه", value: "0", share: 0 }],
        })
      )
    ).toBe("ready");
  });
});

describe("truncationSummary", () => {
  it("prints shown/total counts when the wire carries totalRows", () => {
    const text = truncationSummary(
      report({
        truncated: true,
        totalRows: 90,
        rows: Array.from({ length: 12 }, (_, i) => ({
          label: `آیتم ${i}`,
          value: "1",
          share: 1,
        })),
      })
    );
    expect(text).toContain(formatNumber(12));
    expect(text).toContain(formatNumber(90));
  });

  it("falls back to a count-free note and stays quiet when not truncated", () => {
    expect(truncationSummary(report({ truncated: true }))).toContain("ناقص");
    expect(truncationSummary(report({}))).toBeUndefined();
    expect(truncationSummary(report({ truncated: false }))).toBeUndefined();
  });
});

describe("stockThresholdLimitation", () => {
  const stock = (runningOut: string) =>
    report({
      title: "بررسی موجودی",
      metrics: [
        { label: "ارزش موجودی", value: "1000" },
        { label: "اقلام رو به اتمام", value: runningOut },
        { label: "اقلام انبار", value: "18" },
      ],
    });

  it("states the limit when nothing is at the threshold", () => {
    const text = stockThresholdLimitation(stock("0"));
    expect(text).toContain("آستانهٔ کمبود");
    expect(text).toContain("آخر هفته");
    expect(text).toContain("مادهٔ مشخص");
  });

  it("stays quiet when items are running out or the metric is absent", () => {
    expect(stockThresholdLimitation(stock("3"))).toBeUndefined();
    expect(
      stockThresholdLimitation(
        report({ metrics: [{ label: "فروش کل", value: "1" }] })
      )
    ).toBeUndefined();
  });
});
