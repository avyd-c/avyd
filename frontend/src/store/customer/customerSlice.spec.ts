import { describe, expect, it } from "vitest";
import reducer, { clearCurrent } from "./customerSlice";
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  getCustomerPoints,
  getCustomers,
  updateCustomer,
} from "./action";
import type { CustomerType } from "@/features/customer/types";

const customer = (id: string, overrides: Partial<CustomerType> = {}): CustomerType => ({
  _id: id,
  id,
  name: `مشتری ${id}`,
  phone: "09120000000",
  notes: "",
  preferences: null,
  marketingOptOut: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  stats: {
    ordersCount: 0,
    totalSpent: 0,
    debtBalance: 0,
    openDebtsCount: 0,
    lastOrderAt: null,
  },
  ...overrides,
});

const listArgs = { page: 1, limit: 10 };

const listFulfilled = (items: CustomerType[], total: number) =>
  getCustomers.fulfilled(
    {
      data: items,
      meta: { page: 1, limit: 10, total, totalPages: Math.ceil(total / 10) },
    },
    "req-list",
    listArgs,
  );

describe("customerSlice", () => {
  it("stores one server page and the full matching count", () => {
    const state = reducer(
      undefined,
      listFulfilled([customer("c-1"), customer("c-2")], 25),
    );
    expect(state.items.map((c) => c._id)).toEqual(["c-1", "c-2"]);
    expect(state.total).toBe(25);
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("keeps the detail row separate from the list", () => {
    const pending = reducer(undefined, getCustomer.pending("req-detail", "c-9"));
    const state = reducer(
      pending,
      getCustomer.fulfilled({ data: customer("c-9") }, "req-detail", "c-9"),
    );
    expect(state.current?._id).toBe("c-9");
    expect(state.items).toEqual([]);
  });

  it("ignores a late detail response for a previous request", () => {
    const first = reducer(undefined, getCustomer.pending("req-A", "c-1"));
    const second = reducer(first, getCustomer.pending("req-B", "c-2"));

    // A answers after B was requested: it must not overwrite the screen.
    const late = reducer(
      second,
      getCustomer.fulfilled({ data: customer("c-1") }, "req-A", "c-1"),
    );
    expect(late.current).toBeNull();

    const latest = reducer(
      late,
      getCustomer.fulfilled({ data: customer("c-2") }, "req-B", "c-2"),
    );
    expect(latest.current?._id).toBe("c-2");
  });

  it("keeps a cleared detail cleared when its response lands late", () => {
    const pending = reducer(undefined, getCustomer.pending("req-A", "c-1"));
    const cleared = reducer(pending, clearCurrent());
    const late = reducer(
      cleared,
      getCustomer.fulfilled({ data: customer("c-1") }, "req-A", "c-1"),
    );
    expect(late.current).toBeNull();
  });

  it("records the created row without touching the page", () => {
    const state = reducer(
      undefined,
      createCustomer.fulfilled(
        { data: customer("c-new"), message: "مشتری ایجاد شد" },
        "req-create",
        { name: "سارا", phone: "09120000000" },
      ),
    );
    expect(state.lastCreated?._id).toBe("c-new");
    expect(state.items).toEqual([]);
  });

  it("folds an update into the detail row and the visible list", () => {
    const listed = reducer(undefined, listFulfilled([customer("c-1")], 1));
    const detailPending = reducer(
      listed,
      getCustomer.pending("req-detail", "c-1"),
    );
    const detailed = reducer(
      detailPending,
      getCustomer.fulfilled({ data: customer("c-1") }, "req-detail", "c-1"),
    );
    const updated = reducer(
      detailed,
      updateCustomer.fulfilled(
        { data: customer("c-1", { notes: "وفادار" }) },
        "req-update",
        { id: "c-1", notes: "وفادار", preferences: null },
      ),
    );
    expect(updated.current?.notes).toBe("وفادار");
    expect(updated.items[0].notes).toBe("وفادار");
  });

  it("drops a deleted row, decrements the total and clears its detail", () => {
    const listed = reducer(undefined, listFulfilled([customer("c-1"), customer("c-2")], 2));
    const detailPending = reducer(
      listed,
      getCustomer.pending("req-detail", "c-1"),
    );
    const detailed = reducer(
      detailPending,
      getCustomer.fulfilled({ data: customer("c-1") }, "req-detail", "c-1"),
    );
    const deleted = reducer(
      detailed,
      deleteCustomer.fulfilled({ data: null, message: "حذف شد" }, "req-del", "c-1"),
    );
    expect(deleted.items.map((c) => c._id)).toEqual(["c-2"]);
    expect(deleted.total).toBe(1);
    expect(deleted.current).toBeNull();
  });

  it("tracks pending and the serialized error", () => {
    const pending = reducer(undefined, getCustomers.pending("req-1", listArgs));
    expect(pending.pending).toBe(true);
    expect(pending.error).toBeNull();

    const rejected = reducer(
      pending,
      getCustomers.rejected(new Error("failed"), "req-1", listArgs),
    );
    expect(rejected.pending).toBe(false);
    expect(rejected.error?.message).toBe("failed");
  });

  describe("points (#324)", () => {
    const pointsArgs = { customerId: "c-1", page: 1, limit: 10 };
    const pointsPayload = {
      data: {
        customerId: "c-1",
        balance: 120,
        expiringSoon: 20,
        entries: {
          items: [{ id: "p-1", delta: 120, reason: "earn" }],
          total: 1,
          page: 1,
          limit: 10,
        },
      },
    };

    it("stores the balance and ledger page of the requested customer", () => {
      const pending = reducer(
        undefined,
        getCustomerPoints.pending("req-p", pointsArgs),
      );
      const ready = reducer(
        pending,
        getCustomerPoints.fulfilled(pointsPayload, "req-p", pointsArgs),
      );
      expect(ready.points.customerId).toBe("c-1");
      expect(ready.points.balance).toBe(120);
      expect(ready.points.expiringSoon).toBe(20);
      expect(ready.points.entries.map((e) => e.id)).toEqual(["p-1"]);
      expect(ready.points.pending).toBe(false);
    });

    it("never shows another customer's balance while a page loads", () => {
      const first = reducer(
        reducer(
          undefined,
          getCustomerPoints.pending("req-1", pointsArgs),
        ),
        getCustomerPoints.fulfilled(pointsPayload, "req-1", pointsArgs),
      );
      const second = reducer(
        first,
        getCustomerPoints.pending("req-2", { ...pointsArgs, customerId: "c-2" }),
      );
      expect(second.points.customerId).toBe("c-2");
      expect(second.points.balance).toBe(0);
      expect(second.points.entries).toEqual([]);
    });

    it("ignores a late answer for a replaced request", () => {
      const pending1 = reducer(
        undefined,
        getCustomerPoints.pending("req-1", pointsArgs),
      );
      const pending2 = reducer(
        pending1,
        getCustomerPoints.pending("req-2", { ...pointsArgs, customerId: "c-2" }),
      );
      const late = reducer(
        pending2,
        getCustomerPoints.fulfilled(pointsPayload, "req-1", pointsArgs),
      );
      expect(late.points.customerId).toBe("c-2");
      expect(late.points.balance).toBe(0);
    });

    it("ignores a late rejection for a replaced request", () => {
      const pending2 = reducer(
        reducer(undefined, getCustomerPoints.pending("req-1", pointsArgs)),
        getCustomerPoints.pending("req-2", { ...pointsArgs, customerId: "c-2" }),
      );
      const late = reducer(
        pending2,
        getCustomerPoints.rejected(
          new Error("late failure"),
          "req-1",
          pointsArgs,
          { statusCode: 500, message: "خطای سرور" },
        ),
      );
      expect(late.points.pending).toBe(true);
      expect(late.points.lastError).toBeNull();
      expect(late.points.customerId).toBe("c-2");
    });

    it("never paints an unreadable 200 body as an empty ledger", () => {
      const pending = reducer(
        undefined,
        getCustomerPoints.pending("req-p", pointsArgs),
      );
      const unreadable = reducer(
        pending,
        getCustomerPoints.fulfilled(
          { data: { balance: 10 } },
          "req-p",
          pointsArgs,
        ),
      );
      expect(unreadable.points.pending).toBe(false);
      expect(unreadable.points.customerId).toBeNull();
      expect(unreadable.points.lastError).toMatchObject({
        message: expect.stringContaining("قابل خواندن نبود"),
      });
    });

    it("keeps the raw rejection so a 403 can be told from a retryable error", () => {
      const pending = reducer(
        undefined,
        getCustomerPoints.pending("req-p", pointsArgs),
      );
      const rejected = reducer(
        pending,
        getCustomerPoints.rejected(
          new Error("Forbidden"),
          "req-p",
          pointsArgs,
          { statusCode: 403, message: "پلن شما این قابلیت را ندارد" },
        ),
      );
      expect(rejected.points.pending).toBe(false);
      expect(rejected.points.lastError).toMatchObject({ statusCode: 403 });
    });

    it("drops the points with the customer", () => {
      const ready = reducer(
        reducer(undefined, getCustomerPoints.pending("req-p", pointsArgs)),
        getCustomerPoints.fulfilled(pointsPayload, "req-p", pointsArgs),
      );
      expect(reducer(ready, clearCurrent()).points.customerId).toBeNull();
      expect(reducer(ready, clearCurrent()).points.balance).toBe(0);
    });
  });
});
