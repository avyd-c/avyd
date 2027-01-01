import { describe, expect, it } from "vitest";
import { getInventoryItems } from "./action";
import reducer, {
  clearCurrent,
  type InventoryItemType,
} from "./inventorySlice";

/**
 * Items-list stale-response pins: queries race (search, filters, paging), so
 * only the newest request may write the list — a late fulfilled or rejected
 * response from an older query leaves items, pending and lastError alone.
 */

const item = (
  id: string,
  overrides: Partial<InventoryItemType> = {},
): InventoryItemType => ({
  _id: id,
  name: "آرد",
  unitType: "MASS",
  baseUnit: "g",
  currentStock: 10,
  minStock: 2,
  isActive: true,
  description: "",
  allowNegative: false,
  ...overrides,
});

const page = (items: InventoryItemType[], total: number) => ({
  data: items,
  meta: { total },
});

describe("inventorySlice items request guard", () => {
  it("applies the latest fulfilled response (items and total)", () => {
    let state = reducer(undefined, getInventoryItems.pending("req-1", {}));
    expect(state.pending).toBe(true);
    expect(state.itemsRequestId).toBe("req-1");

    state = reducer(
      state,
      getInventoryItems.fulfilled(page([item("i1"), item("i2")], 7), "req-1", {}),
    );
    expect(state.items.map((i) => i._id)).toEqual(["i1", "i2"]);
    expect(state.itemsTotal).toBe(7);
    expect(state.pending).toBe(false);
  });

  it("ignores a stale fulfilled response once a newer query is in flight", () => {
    let state = reducer(undefined, getInventoryItems.pending("req-1", {}));
    state = reducer(state, getInventoryItems.pending("req-2", {}));

    state = reducer(
      state,
      getInventoryItems.fulfilled(page([item("old")], 1), "req-1", {}),
    );
    expect(state.items).toEqual([]);
    expect(state.itemsTotal).toBe(0);
    // The newer query is still running: a stale success must not clear it.
    expect(state.pending).toBe(true);

    state = reducer(
      state,
      getInventoryItems.fulfilled(page([item("new")], 1), "req-2", {}),
    );
    expect(state.items.map((i) => i._id)).toEqual(["new"]);
    expect(state.pending).toBe(false);
  });

  it("ignores a stale rejected response (pending and lastError untouched)", () => {
    let state = reducer(undefined, getInventoryItems.pending("req-1", {}));
    state = reducer(state, getInventoryItems.pending("req-2", {}));

    state = reducer(
      state,
      getInventoryItems.rejected(new Error("stale boom"), "req-1", {}, "stale"),
    );
    expect(state.pending).toBe(true);
    expect(state.error).toBeNull();
    expect(state.lastError).toBeNull();
  });

  it("records the latest rejected response", () => {
    let state = reducer(undefined, getInventoryItems.pending("req-1", {}));
    state = reducer(
      state,
      getInventoryItems.rejected(new Error("boom"), "req-1", {}, "خطای سرور"),
    );
    expect(state.pending).toBe(false);
    expect(state.lastError).toBe("خطای سرور");
    expect(state.error?.message).toBe("boom");
  });

  it("forgetting the current item also forgets the in-flight items query", () => {
    let state = reducer(undefined, getInventoryItems.pending("req-1", {}));
    state = reducer(state, clearCurrent());
    expect(state.itemsRequestId).toBeNull();

    // The abandoned query can no longer write the list when it lands.
    state = reducer(
      state,
      getInventoryItems.fulfilled(page([item("i1")], 1), "req-1", {}),
    );
    expect(state.items).toEqual([]);
    expect(state.itemsTotal).toBe(0);
  });
});
