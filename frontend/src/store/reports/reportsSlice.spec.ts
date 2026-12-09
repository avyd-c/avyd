import { describe, expect, it } from "vitest";
import { getReportsOverview } from "./action";
import reducer, { clearReportsOverview } from "./reportsSlice";
import type {
  ReportSection,
  ReportsOverview,
} from "@/features/reports/types";

const arg = { include: ["breakdowns"] as ReportSection[] };

function overview(trendDays: number): ReportsOverview {
  return {
    range: { from: null, to: null, trendDays, truncated: false },
  };
}

const pendingA = getReportsOverview.pending("req-a", arg);
const pendingB = getReportsOverview.pending("req-b", arg);
const fulfilledA = getReportsOverview.fulfilled(
  { data: overview(7) },
  "req-a",
  arg,
);
const fulfilledB = getReportsOverview.fulfilled(
  { data: overview(30) },
  "req-b",
  arg,
);
const rejectedA = getReportsOverview.rejected(new Error("stale"), "req-a", arg);
const rejectedB = getReportsOverview.rejected(new Error("newest"), "req-b", arg);

describe("reportsSlice request ordering", () => {
  it("applies only the newest fulfilled request", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, pendingB);
    state = reducer(state, fulfilledA);

    // The slower earlier answer is stale: the newer range owns the store.
    expect(state.overview).toBeNull();
    expect(state.pending).toBe(true);

    state = reducer(state, fulfilledB);
    expect(state.overview?.range.trendDays).toBe(30);
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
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
    expect(state.overview).not.toBeNull();

    state = reducer(state, clearReportsOverview());
    expect(state.overview).toBeNull();
  });
});
