import { describe, it, expect } from "vitest";
import {
  cashDifference,
  formatShiftDuration,
  rankBySales,
  salesPerHour,
  shiftElapsedMs,
} from "./summary";

/**
 * Shift-summary pins: the my-shift timer, the register-report cards and the
 * shifts tables all read their math from here. A wrong clamp parks the live
 * timer on a negative number, a swallowed sign hides a cash shortage, and an
 * unstable sort reshuffles tied rows on every render. Pure helpers only, no
 * DOM.
 */

describe("shiftElapsedMs", () => {
  it("measures the gap between clock-in and now", () => {
    const start = new Date("2026-11-29T08:00:00.000Z").getTime();
    expect(shiftElapsedMs(start, start + 90_000)).toBe(90_000);
  });

  it("accepts ISO strings and Date objects like the wire sends", () => {
    const iso = "2026-11-29T08:00:00.000Z";
    const now = new Date(iso).getTime() + 60_000;
    expect(shiftElapsedMs(iso, now)).toBe(60_000);
    expect(shiftElapsedMs(new Date(iso), now)).toBe(60_000);
  });

  it("clamps a future clock-in (clock skew) to zero, never negative", () => {
    const now = Date.now();
    expect(shiftElapsedMs(now + 60_000, now)).toBe(0);
  });

  it("returns zero for unparseable or missing input, never NaN", () => {
    const now = Date.now();
    expect(shiftElapsedMs("not-a-date", now)).toBe(0);
    expect(shiftElapsedMs(null, now)).toBe(0);
    expect(shiftElapsedMs(undefined, now)).toBe(0);
    expect(shiftElapsedMs(now - 1_000, Number.NaN)).toBe(0);
  });
});

describe("salesPerHour", () => {
  it("divides sales by elapsed hours", () => {
    expect(salesPerHour(500_000, 3_600_000)).toBe(500_000);
    expect(salesPerHour(250_000, 1_800_000)).toBe(500_000);
  });

  it("returns zero when no time has elapsed", () => {
    expect(salesPerHour(500_000, 0)).toBe(0);
    expect(salesPerHour(500_000, -1_000)).toBe(0);
  });

  it("returns zero for unknown sales figures, never NaN", () => {
    expect(salesPerHour(Number.NaN, 3_600_000)).toBe(0);
    expect(salesPerHour(Number.POSITIVE_INFINITY, 3_600_000)).toBe(0);
  });
});

describe("cashDifference", () => {
  it("returns the signed gap: over reads positive, short reads negative", () => {
    expect(cashDifference(1_050_000, 1_000_000)).toBe(50_000);
    expect(cashDifference(950_000, 1_000_000)).toBe(-50_000);
  });

  it("reads exactly even as zero", () => {
    expect(cashDifference(1_000_000, 1_000_000)).toBe(0);
  });

  it("counts unknown sides as zero instead of NaN", () => {
    expect(cashDifference(Number.NaN, 1_000_000)).toBe(-1_000_000);
    expect(cashDifference(500_000, Number.NaN)).toBe(500_000);
  });
});

describe("rankBySales", () => {
  it("sorts a copy by sales descending without mutating the input", () => {
    const rows = [{ id: "a", sales: 10 }, { id: "b", sales: 30 }, { id: "c", sales: 20 }];
    const ranked = rankBySales(rows);
    expect(ranked.map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps tied rows in input order (stable)", () => {
    const rows = [
      { id: "first", sales: 100 },
      { id: "second", sales: 100 },
      { id: "third", sales: 50 },
    ];
    expect(rankBySales(rows).map((r) => r.id)).toEqual(["first", "second", "third"]);
  });

  it("returns an empty array for empty input", () => {
    expect(rankBySales([])).toEqual([]);
  });

  it("sorts NaN/Infinity sales as 0 without throwing or mutating", () => {
    const rows = [
      { id: "nan", sales: Number.NaN },
      { id: "inf", sales: Number.POSITIVE_INFINITY },
      { id: "real", sales: 10 },
    ];
    expect(rankBySales(rows).map((r) => r.id)).toEqual(["real", "nan", "inf"]);
    expect(rows.map((r) => r.id)).toEqual(["nan", "inf", "real"]);
  });
});

describe("formatShiftDuration", () => {
  it("reads minutes under an hour in minutes", () => {
    expect(formatShiftDuration(45)).toBe("۴۵ دقیقه");
    expect(formatShiftDuration(0)).toBe("۰ دقیقه");
  });

  it("drops the minute part on an exact hour", () => {
    expect(formatShiftDuration(60)).toBe("۱ ساعت");
    expect(formatShiftDuration(120)).toBe("۲ ساعت");
  });

  it("combines hours and minutes", () => {
    expect(formatShiftDuration(125)).toBe("۲ ساعت و ۵ دقیقه");
    expect(formatShiftDuration(90)).toBe("۱ ساعت و ۳۰ دقیقه");
  });

  it("rounds fractional minutes and clamps unknown input to zero", () => {
    expect(formatShiftDuration(59.6)).toBe("۱ ساعت");
    expect(formatShiftDuration(-30)).toBe("۰ دقیقه");
    expect(formatShiftDuration(Number.NaN)).toBe("۰ دقیقه");
    expect(formatShiftDuration(Number.POSITIVE_INFINITY)).toBe("۰ دقیقه");
    expect(formatShiftDuration(null)).toBe("۰ دقیقه");
    expect(formatShiftDuration(undefined)).toBe("۰ دقیقه");
  });
});
