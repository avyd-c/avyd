import { describe, expect, it } from "vitest";
import type { InventoryCountType } from "@/features/inventory/counts";
import {
  approveInventoryCount,
  deleteInventoryCount,
  getInventoryCount,
  getInventoryCounts,
} from "./action";
import reducer from "./inventoryCountSlice";

/**
 * Stock-count slice pins: list/detail loads, the approve snapshot replacing
 * both views, pending/error flags and delete accounting.
 */

const count = (
  id: string,
  overrides: Partial<InventoryCountType> = {}
): InventoryCountType => ({
  id,
  status: "draft",
  notes: "",
  countedBy: null,
  approvedBy: null,
  countedAt: null,
  approvedAt: null,
  cancelledAt: null,
  resultingGroupId: null,
  lineCount: 1,
  varianceLineCount: 0,
  lines: [],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

describe("inventoryCountSlice", () => {
  it("loads a page and its total", () => {
    const state = reducer(
      undefined,
      getInventoryCounts.fulfilled(
        { data: [count("c1"), count("c2")], meta: { total: 4 } },
        "req",
        {}
      )
    );
    expect(state.items.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(state.total).toBe(4);
  });

  it("tracks pending and the rejected payload", () => {
    let state = reducer(undefined, getInventoryCounts.pending("req", {}));
    expect(state.pending).toBe(true);
    state = reducer(
      state,
      getInventoryCounts.rejected(new Error("boom"), "req", {}, "خطای سرور")
    );
    expect(state.pending).toBe(false);
    expect(state.lastError).toBe("خطای سرور");
  });

  it("keeps the detail current and lets an approval update it", () => {
    let state = reducer(
      undefined,
      getInventoryCount.fulfilled({ data: count("c1") }, "req", "c1")
    );
    expect(state.current?.status).toBe("draft");
    state = reducer(
      state,
      approveInventoryCount.fulfilled(
        { data: count("c1", { status: "approved", resultingGroupId: "g1" }) },
        "req",
        "c1"
      )
    );
    expect(state.current?.status).toBe("approved");
    expect(state.current?.resultingGroupId).toBe("g1");
    expect(state.items.map((c) => c.id)).toEqual(["c1"]);
  });

  it("removes a deleted count and decrements the total", () => {
    let state = reducer(
      undefined,
      getInventoryCounts.fulfilled(
        { data: [count("c1"), count("c2")], meta: { total: 2 } },
        "req",
        {}
      )
    );
    state = reducer(
      state,
      getInventoryCount.fulfilled({ data: count("c1") }, "req", "c1")
    );
    state = reducer(
      state,
      deleteInventoryCount.fulfilled(undefined, "req", "c1")
    );
    expect(state.items.map((c) => c.id)).toEqual(["c2"]);
    expect(state.total).toBe(1);
    expect(state.current).toBeNull();
  });
});
