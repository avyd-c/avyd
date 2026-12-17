import { describe, expect, it } from "vitest";
import type { SupplierType } from "@/features/inventory/suppliers";
import { createSupplier, deleteSupplier, getSuppliers, updateSupplier } from "./action";
import reducer from "./supplierSlice";

/**
 * Supplier slice pins: one page load feeds the list + total, a mutation upserts
 * (never duplicates) and a delete does the bookkeeping the page would otherwise
 * have to refetch for. The shared pending/error flags are asserted once.
 */

const supplier = (id: string, name = id): SupplierType => ({
  id,
  name,
  phone: "",
  email: "",
  address: "",
  notes: "",
  isActive: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

describe("supplierSlice", () => {
  it("loads a page and its total from the envelope", () => {
    const state = reducer(
      undefined,
      getSuppliers.fulfilled(
        { data: [supplier("a"), supplier("b")], meta: { total: 5 } },
        "req",
        {}
      )
    );
    expect(state.items.map((s) => s.id)).toEqual(["a", "b"]);
    expect(state.total).toBe(5);
    expect(state.pending).toBe(false);
  });

  it("tracks pending and the rejected error/payload", () => {
    let state = reducer(undefined, getSuppliers.pending("req", {}));
    expect(state.pending).toBe(true);
    expect(state.error).toBeNull();

    state = reducer(
      state,
      getSuppliers.rejected(new Error("boom"), "req", {}, { statusCode: 500 })
    );
    expect(state.pending).toBe(false);
    expect(state.error?.message).toBe("boom");
    expect(state.lastError).toEqual({ statusCode: 500 });
  });

  it("prepends a created supplier and bumps the total", () => {
    let state = reducer(
      undefined,
      getSuppliers.fulfilled({ data: [supplier("a")], meta: { total: 1 } }, "req", {})
    );
    state = reducer(
      state,
      createSupplier.fulfilled({ data: supplier("b") }, "req", {} as never)
    );
    expect(state.items.map((s) => s.id)).toEqual(["b", "a"]);
    expect(state.total).toBe(2);
  });

  it("replaces an edited supplier instead of duplicating it", () => {
    let state = reducer(
      undefined,
      getSuppliers.fulfilled({ data: [supplier("a")], meta: { total: 1 } }, "req", {})
    );
    state = reducer(
      state,
      updateSupplier.fulfilled(
        { data: supplier("a", "نام جدید") },
        "req",
        {} as never
      )
    );
    expect(state.items).toHaveLength(1);
    expect(state.items[0].name).toBe("نام جدید");
    expect(state.total).toBe(1);
  });

  it("removes a deleted supplier and decrements the total", () => {
    let state = reducer(
      undefined,
      getSuppliers.fulfilled(
        { data: [supplier("a"), supplier("b")], meta: { total: 2 } },
        "req",
        {}
      )
    );
    state = reducer(state, deleteSupplier.fulfilled(undefined, "req", "a"));
    expect(state.items.map((s) => s.id)).toEqual(["b"]);
    expect(state.total).toBe(1);
  });

  it("never goes below zero when deleting an unknown id", () => {
    const state = reducer(
      undefined,
      deleteSupplier.fulfilled(undefined, "req", "missing")
    );
    expect(state.items).toEqual([]);
    expect(state.total).toBe(0);
  });
});
