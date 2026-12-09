import { describe, expect, it } from "vitest";
import {
  inclusiveDays,
  isValidRange,
  normalizeISODate,
  reportParams,
  stripEmpty,
} from "./range";

/**
 * Pure range helpers for the reports overview (issue #188): inclusive days,
 * ISO normalisation and empty-stripping. See `CONVENTIONS-frontend.md` — pure
 * helpers only, colocated spec.
 */

describe("normalizeISODate", () => {
  it("trims a valid date but never re-serialises it", () => {
    // Re-serialising via toISOString() would shift the calendar day behind
    // UTC; the raw string is what both sides parse with `new Date(...)`.
    expect(normalizeISODate("  2026-11-10  ")).toBe("2026-11-10");
  });

  it("accepts full ISO datetimes verbatim", () => {
    expect(normalizeISODate("2026-11-10T08:30:00.000Z")).toBe(
      "2026-11-10T08:30:00.000Z",
    );
  });

  it("returns empty for missing or unparseable input", () => {
    expect(normalizeISODate("")).toBe("");
    expect(normalizeISODate("   ")).toBe("");
    expect(normalizeISODate("not-a-date")).toBe("");
    expect(normalizeISODate(undefined)).toBe("");
    expect(normalizeISODate(null)).toBe("");
    expect(normalizeISODate(123)).toBe("");
  });
});

describe("stripEmpty", () => {
  it("drops empty sides so no undefined key is ever sent", () => {
    expect(stripEmpty({})).toEqual({});
    expect(stripEmpty({ from: "", to: "" })).toEqual({});
    expect(stripEmpty({ from: undefined, to: undefined })).toEqual({});
    expect(stripEmpty({ from: "   ", to: null })).toEqual({});
  });

  it("keeps only the sides that survived normalisation", () => {
    expect(stripEmpty({ from: "2026-11-01", to: "" })).toEqual({
      from: "2026-11-01",
    });
    expect(stripEmpty({ from: "", to: "2026-11-10" })).toEqual({
      to: "2026-11-10",
    });
    expect(stripEmpty({ from: "2026-11-01", to: "2026-11-10" })).toEqual({
      from: "2026-11-01",
      to: "2026-11-10",
    });
  });

  it("trims kept values and drops unparseable ones", () => {
    expect(stripEmpty({ from: "  2026-11-01 ", to: "junk" })).toEqual({
      from: "2026-11-01",
    });
  });
});

describe("reportParams", () => {
  it("omits both the range sides and include when nothing is selected", () => {
    expect(reportParams({})).toEqual({});
    expect(reportParams({ from: "", to: "" }, [])).toEqual({});
  });

  it("keeps only the present range sides", () => {
    expect(reportParams({ from: "2026-11-01", to: "" })).toEqual({
      from: "2026-11-01",
    });
    expect(reportParams({ from: "", to: "2026-11-10" })).toEqual({
      to: "2026-11-10",
    });
  });

  it("sends include as ONE comma-joined string, never an array", () => {
    const params = reportParams({}, ["sales", "breakdowns", "inventory"]);
    expect(params.include).toBe("sales,breakdowns,inventory");
    expect(Array.isArray(params.include)).toBe(false);
    expect(Object.keys(params)).not.toContain("include[]");
  });

  it("handles a single selected section", () => {
    expect(reportParams({}, ["shifts"]).include).toBe("shifts");
  });
});

describe("inclusiveDays", () => {
  it("counts both ends, so equality is one day", () => {
    expect(inclusiveDays("2026-11-10", "2026-11-10")).toBe(1);
  });

  it("counts a multi-day window inclusively", () => {
    expect(inclusiveDays("2026-11-01", "2026-11-10")).toBe(10);
  });

  it("spans month boundaries", () => {
    expect(inclusiveDays("2026-10-30", "2026-11-02")).toBe(4);
  });

  it("goes negative past an inversion instead of clamping", () => {
    // Ordering is `isValidRange`'s job; the count stays arithmetic.
    expect(inclusiveDays("2026-11-10", "2026-11-01")).toBe(-8);
  });

  it("refuses unparseable sides with null", () => {
    expect(inclusiveDays("junk", "2026-11-10")).toBeNull();
    expect(inclusiveDays("2026-11-10", "")).toBeNull();
  });
});

describe("isValidRange", () => {
  it("accepts open-ended windows", () => {
    expect(isValidRange("", "")).toBe(true);
    expect(isValidRange("2026-11-01", "")).toBe(true);
    expect(isValidRange("", "2026-11-10")).toBe(true);
    expect(isValidRange(undefined, undefined)).toBe(true);
  });

  it("accepts ordered windows including equality", () => {
    expect(isValidRange("2026-11-01", "2026-11-10")).toBe(true);
    expect(isValidRange("2026-11-10", "2026-11-10")).toBe(true);
  });

  it("compares local calendar days, not instants", () => {
    // Same day, a later wall-clock time on the from side: still one day.
    expect(
      isValidRange("2026-11-10T18:00:00", "2026-11-10T09:00:00"),
    ).toBe(true);
  });

  it("rejects a future from when the end is open", () => {
    const now = new Date(2026, 10, 10, 9, 0, 0);
    // Same day, later clock time, no end: valid.
    expect(isValidRange("2026-11-10T12:00:00", "", now)).toBe(true);
    // Tomorrow with no end: invalid.
    expect(isValidRange("2026-11-11T12:00:00", "", now)).toBe(false);
  });

  it("rejects inverted windows (the server's reports.invalid_range)", () => {
    expect(isValidRange("2026-11-10", "2026-11-01")).toBe(false);
  });

  it("rejects a typed-but-unparseable side", () => {
    expect(isValidRange("junk", "")).toBe(false);
    expect(isValidRange("", "junk")).toBe(false);
  });
});
