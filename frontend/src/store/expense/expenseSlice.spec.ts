import { describe, expect, it } from "vitest";
import { createExpense, getExpenses } from "./action";
import reducer from "./expenseSlice";
import type { ExpenseType } from "@/features/expense/expense";

const row: ExpenseType = {
  _id: "11111111-1111-1111-1111-111111111111",
  category: "rent",
  amount: 250000,
  date: "2026-12-01T12:00:00.000Z",
  note: "اجاره",
  receiptMediaId: null,
};

const arg = { page: 1, limit: 10 };
const pendingA = getExpenses.pending("req-a", arg);
const pendingB = getExpenses.pending("req-b", arg);
const fulfilledA = getExpenses.fulfilled(
  { data: [row], meta: { page: 1, limit: 10, total: 1, totalPages: 1 } },
  "req-a",
  arg
);
const fulfilledB = getExpenses.fulfilled(
  { data: [], meta: { page: 1, limit: 10, total: 0, totalPages: 0 } },
  "req-b",
  arg
);
const rejectedA = getExpenses.rejected(new Error("stale"), "req-a", arg);
const rejectedB = getExpenses.rejected(new Error("newest"), "req-b", arg);

const createArg = {
  category: "rent",
  amount: 1,
  date: "2026-12-01T12:00:00.000Z",
};
const createRejected = createExpense.rejected(
  new Error("bad"),
  "req-c",
  createArg,
  { statusCode: 400, success: false, message: "مبلغ نامعتبر است", data: null }
);

describe("expenseSlice list ordering", () => {
  it("applies only the newest fulfilled request", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, pendingB);
    state = reducer(state, fulfilledA);

    // The slower earlier answer is stale: the newer filter owns the list.
    expect(state.expenses).toEqual([]);
    expect(state.pending).toBe(true);

    state = reducer(state, fulfilledB);
    expect(state.expenses).toEqual([]);
    expect(state.total).toBe(0);
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("stores the page and the total of a fulfilled list request", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, fulfilledA);
    expect(state.expenses).toEqual([row]);
    expect(state.total).toBe(1);
    expect(state.pending).toBe(false);
  });

  it("ignores a stale rejection and keeps waiting for the newest", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, pendingB);
    state = reducer(state, rejectedA);

    expect(state.pending).toBe(true);
    expect(state.error).toBeNull();

    state = reducer(state, rejectedB);
    expect(state.pending).toBe(false);
    expect(state.error?.message).toBe("newest");
  });
});

describe("expenseSlice mutations", () => {
  it("keeps the raw rejection so a 403 can be told apart from a retryable error", () => {
    const state = reducer(undefined, createRejected);
    expect(state.pending).toBe(false);
    expect(state.error?.message).toBe("bad");
    expect(state.lastError).toMatchObject({ statusCode: 400 });
  });
});
