import { describe, expect, it } from "vitest";
import {
  debtAgeDays,
  debtAgeLabel,
  debtProgressPercent,
  isDebtOverdue,
  settleQuickAmount,
  toDebtStatusFilter,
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

describe("settleQuickAmount", () => {
  it("full is the whole balance", () => {
    expect(settleQuickAmount(1000, "full")).toBe(1000);
  });

  it("half rounds up so a payment always moves", () => {
    expect(settleQuickAmount(1000, "half")).toBe(500);
    expect(settleQuickAmount(999, "half")).toBe(500);
    expect(settleQuickAmount(1, "half")).toBe(1);
  });

  it("has no quick amount for a non-positive balance", () => {
    expect(settleQuickAmount(0, "full")).toBe(0);
    expect(settleQuickAmount(0, "half")).toBe(0);
    expect(settleQuickAmount(-5, "full")).toBe(0);
  });
});
