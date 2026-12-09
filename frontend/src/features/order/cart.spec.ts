import { describe, expect, it } from "vitest";
import { buildQtyByItem, type CartLine } from "./cart";

const line = (menuItemId: string, qty: number) =>
  ({ menuItemId, qty }) as CartLine;

describe("buildQtyByItem", () => {
  it("sums quantities per item across selections", () => {
    const map = buildQtyByItem([
      line("a", 2),
      line("b", 1),
      line("a", 3),
    ]);

    expect(map.get("a")).toBe(5);
    expect(map.get("b")).toBe(1);
    expect(map.get("c")).toBeUndefined();
  });

  it("is empty for an empty cart", () => {
    expect(buildQtyByItem([]).size).toBe(0);
  });
});
