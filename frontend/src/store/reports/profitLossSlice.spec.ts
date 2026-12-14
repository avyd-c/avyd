import { describe, expect, it } from "vitest";
import { getProfitLoss } from "./action";
import reducer, { clearProfitLoss } from "./profitLossSlice";
import type { ProfitLossReport } from "@/features/reports/profit-loss";

function statement(days: number): ProfitLossReport {
  return {
    range: { from: "2026-12-01", to: "2026-12-31", days },
    revenue: 0,
    discounts: 0,
    refunds: 0,
    cogs: 0,
    grossProfit: 0,
    expenses: 0,
    netProfit: 0,
    cashFlow: { inflow: 0, outflow: 0, net: 0 },
  };
}

const arg = { from: "2026-12-01", to: "2026-12-31" };
const pendingA = getProfitLoss.pending("req-a", arg);
const pendingB = getProfitLoss.pending("req-b", arg);
const fulfilledA = getProfitLoss.fulfilled(
  { data: statement(31) },
  "req-a",
  arg
);
const fulfilledB = getProfitLoss.fulfilled(
  { data: statement(7) },
  "req-b",
  arg
);
const rejectedA = getProfitLoss.rejected(new Error("stale"), "req-a", arg);
const rejectedB = getProfitLoss.rejected(new Error("newest"), "req-b", arg);

describe("profitLossSlice request ordering", () => {
  it("applies only the newest fulfilled request", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, pendingB);
    state = reducer(state, fulfilledA);

    // The slower earlier answer is stale: the newer range owns the store.
    expect(state.report).toBeNull();
    expect(state.pending).toBe(true);

    state = reducer(state, fulfilledB);
    expect(state.report?.range.days).toBe(7);
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("keeps an all-zero statement as a real payload", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, fulfilledA);
    expect(state.report).not.toBeNull();
    expect(state.report?.netProfit).toBe(0);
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

  it("clears the last payload explicitly", () => {
    let state = reducer(undefined, pendingB);
    state = reducer(state, fulfilledB);
    expect(state.report).not.toBeNull();

    state = reducer(state, clearProfitLoss());
    expect(state.report).toBeNull();
  });
});
