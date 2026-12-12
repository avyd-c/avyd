import { describe, expect, it } from "vitest";
import { PAGINATION_MAX_ITEMS, pageWindow } from "./pagination-window";

describe("pageWindow", () => {
  it("renders every page when they already fit", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("returns no items for an empty collection", () => {
    expect(pageWindow(1, 0)).toEqual([]);
    expect(pageWindow(1, -3)).toEqual([]);
  });

  it("windows 8 pages keeping the first, last and current page", () => {
    expect(pageWindow(1, 8)).toEqual([1, 2, 3, 4, 5, "ellipsis", 8]);
    expect(pageWindow(4, 8)).toEqual([1, 2, 3, 4, 5, "ellipsis", 8]);
    expect(pageWindow(5, 8)).toEqual([1, "ellipsis", 4, 5, 6, 7, 8]);
    expect(pageWindow(8, 8)).toEqual([1, "ellipsis", 4, 5, 6, 7, 8]);
  });

  it("windows 100 pages around the current page", () => {
    expect(pageWindow(50, 100)).toEqual([
      1,
      "ellipsis",
      49,
      50,
      51,
      "ellipsis",
      100,
    ]);
    expect(pageWindow(1, 100)).toEqual([1, 2, 3, 4, 5, "ellipsis", 100]);
    expect(pageWindow(100, 100)).toEqual([
      1,
      "ellipsis",
      96,
      97,
      98,
      99,
      100,
    ]);
  });

  it("clamps an out-of-range current page", () => {
    expect(pageWindow(0, 100)).toEqual([1, 2, 3, 4, 5, "ellipsis", 100]);
    expect(pageWindow(999, 100)).toEqual([
      1,
      "ellipsis",
      96,
      97,
      98,
      99,
      100,
    ]);
  });

  it("never exceeds 7 items and always keeps 1, current and last", () => {
    for (const total of [8, 9, 20, 100]) {
      for (let current = 1; current <= total; current++) {
        const items = pageWindow(current, total);
        const numbers = items.filter(
          (item): item is number => typeof item === "number"
        );

        expect(items.length).toBeLessThanOrEqual(PAGINATION_MAX_ITEMS);
        expect(items[0]).toBe(1);
        expect(items[items.length - 1]).toBe(total);
        expect(numbers).toContain(current);
        expect(items.filter((item) => item === "ellipsis").length).toBeLessThanOrEqual(2);
        expect(new Set(numbers).size).toBe(numbers.length);
        expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
      }
    }
  });
});
