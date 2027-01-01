import { describe, expect, it } from "vitest";
import {
  showValuationShare,
  sortValuationLines,
  valuationShare,
  valuationTotal,
  type ValuationLineType,
} from "./valuation";

/**
 * Valuation pins: the report section sorts by value, draws the share bar and
 * falls back to the row sum only when the server total is missing.
 */

const line = (
  overrides: Partial<ValuationLineType> = {}
): ValuationLineType => ({
  itemId: "i1",
  name: "آرد",
  baseUnit: "g",
  qty: 1000,
  value: 100,
  lowStock: false,
  ...overrides,
});

describe("sortValuationLines", () => {
  it("sorts by value descending and does not mutate the input", () => {
    const input = [
      line({ itemId: "a", name: "ب", value: 10 }),
      line({ itemId: "b", name: "الف", value: 30 }),
      line({ itemId: "c", name: "ج", value: 10 }),
    ];
    const before = input.map((l) => l.itemId);
    const sorted = sortValuationLines(input);
    expect(sorted.map((l) => l.itemId)).toEqual(["b", "a", "c"]);
    expect(input.map((l) => l.itemId)).toEqual(before);
  });

  it("breaks equal values by Persian name", () => {
    const sorted = sortValuationLines([
      line({ itemId: "z", name: "ی", value: 5 }),
      line({ itemId: "a", name: "آ", value: 5 }),
    ]);
    expect(sorted[0].name).toBe("آ");
  });
});

describe("valuationShare", () => {
  it("is a rounded 0-100 share", () => {
    expect(valuationShare(25, 100)).toBe(25);
    expect(valuationShare(1, 3)).toBe(33);
  });

  it("clamps and survives a zero total", () => {
    expect(valuationShare(5, 0)).toBe(0);
    expect(valuationShare(200, 100)).toBe(100);
    expect(valuationShare(-5, 100)).toBe(0);
    expect(valuationShare(Number.NaN, 100)).toBe(0);
  });
});

describe("showValuationShare", () => {
  it("shows the share only for a finite, positive total", () => {
    expect(showValuationShare(100)).toBe(true);
    expect(showValuationShare(0.5)).toBe(true);
    expect(showValuationShare(0)).toBe(false);
    expect(showValuationShare(-5)).toBe(false);
    expect(showValuationShare(Number.NaN)).toBe(false);
    expect(showValuationShare(Infinity)).toBe(false);
  });
});

describe("valuationTotal", () => {
  it("prefers the server total", () => {
    expect(valuationTotal({ lines: [line()], totalValue: 999 })).toBe(999);
  });

  it("falls back to the row sum", () => {
    expect(
      valuationTotal({
        lines: [line({ value: 10 }), line({ value: 2.5 })],
        totalValue: Number.NaN,
      })
    ).toBe(12.5);
  });

  it("is zero without a report", () => {
    expect(valuationTotal(null)).toBe(0);
  });
});
