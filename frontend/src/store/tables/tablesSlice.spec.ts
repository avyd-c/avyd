import { describe, expect, it } from "vitest";
import { createTable, getTables } from "./action";
import reducer from "./tablesSlice";
import type { TableType } from "@/features/tables/types";

const row: TableType = {
  _id: "11111111-1111-1111-1111-111111111111",
  id: "11111111-1111-1111-1111-111111111111",
  label: "۱۲",
  capacity: 4,
  isActive: true,
  floorSectionId: null,
  occupied: false,
  activeOrderCount: 0,
  reserved: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const arg = { page: 1, limit: 100 };
const pendingA = getTables.pending("req-a", arg);
const pendingB = getTables.pending("req-b", arg);
const fulfilledA = getTables.fulfilled(
  { data: [row], meta: { page: 1, limit: 100, total: 1, totalPages: 1 } },
  "req-a",
  arg
);
const fulfilledB = getTables.fulfilled(
  { data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 0 } },
  "req-b",
  arg
);
const rejectedA = getTables.rejected(new Error("stale"), "req-a", arg);
const rejectedB = getTables.rejected(new Error("newest"), "req-b", arg);

const createArg = { label: "۱۲", capacity: 4, isActive: true };
const createRejected = createTable.rejected(
  new Error("bad"),
  "req-c",
  createArg,
  { statusCode: 409, success: false, message: "میزی با این شماره ثبت شده است.", data: null }
);

describe("tablesSlice list ordering", () => {
  it("applies only the newest fulfilled table request", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, pendingB);
    state = reducer(state, fulfilledA);

    // The slower earlier answer is stale: the newer query owns the list.
    expect(state.tables).toEqual([]);
    expect(state.pending).toBe(true);

    state = reducer(state, fulfilledB);
    expect(state.tables).toEqual([]);
    expect(state.tablesTotal).toBe(0);
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("stores the rows and the total of the newest request", () => {
    let state = reducer(undefined, pendingA);
    state = reducer(state, fulfilledA);
    expect(state.tables).toEqual([row]);
    expect(state.tablesTotal).toBe(1);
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

describe("tablesSlice mutations", () => {
  it("keeps the raw rejection so a 409 can be shown in the form", () => {
    const state = reducer(undefined, createRejected);
    expect(state.pending).toBe(false);
    expect(state.error?.message).toBe("bad");
    expect(state.lastError).toMatchObject({ statusCode: 409 });
  });
});
