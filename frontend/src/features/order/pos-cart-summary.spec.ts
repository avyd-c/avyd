import { describe, it, expect } from "vitest";
import { summarizePosCart } from "./pos-cart-summary";

describe("summarizePosCart", () => {
  it("counts quantity, not lines, for the basket badge", () => {
    const summary = summarizePosCart([
      { qty: 2, unitPrice: 100 },
      { qty: 1, unitPrice: 50 },
    ]);
    expect(summary.lineCount).toBe(2);
    expect(summary.itemCount).toBe(3);
    expect(summary.total).toBe(250);
  });

  it("is all zeros for an empty basket", () => {
    expect(summarizePosCart([])).toEqual({
      lineCount: 0,
      itemCount: 0,
      total: 0,
    });
  });

  it("ignores zero/negative quantities instead of counting ghosts", () => {
    const summary = summarizePosCart([
      { qty: 0, unitPrice: 100 },
      { qty: -1, unitPrice: 100 },
      { qty: 2, unitPrice: 30 },
    ]);
    expect(summary).toEqual({ lineCount: 1, itemCount: 2, total: 60 });
  });

  it("keeps a free line in the counts without adding money", () => {
    const summary = summarizePosCart([{ qty: 3, unitPrice: 0 }]);
    expect(summary).toEqual({ lineCount: 1, itemCount: 3, total: 0 });
  });
});
