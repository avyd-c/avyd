import { describe, expect, it } from "vitest";
import {
  assignItemStation,
  createStation,
  deleteStation,
  getStations,
  updateStation,
} from "./action";
import reducer, { clearLastAssigned } from "./stationSlice";
import type { StationType } from "./stationSlice";

const station = (id: string, overrides: Partial<StationType> = {}): StationType => ({
  id,
  name: `ایستگاه ${id}`,
  isActive: true,
  sortOrder: 0,
  itemCount: 0,
  ...overrides,
});

const A = station("A");
const B = station("B");

const listFulfilled = getStations.fulfilled(
  { data: [A], meta: { total: 1, page: 1, limit: 100 } },
  "req-1",
  {}
);

describe("station list", () => {
  it("stores the page and its meta", () => {
    let state = reducer(undefined, getStations.pending("req-1", {}));
    expect(state.pending).toBe(true);

    state = reducer(state, listFulfilled);
    expect(state.pending).toBe(false);
    expect(state.items).toEqual([A]);
    expect(state.total).toBe(1);
    expect(state.page).toBe(1);
    expect(state.limit).toBe(100);
  });

  it("keeps the last good rows on a failed read", () => {
    let state = reducer(undefined, listFulfilled);
    state = reducer(state, getStations.rejected(new Error("403"), "req-2", {}));
    expect(state.items).toEqual([A]);
    expect(state.error).not.toBeNull();
  });
});

describe("station writes", () => {
  it("inserts a created station without duplicating it", () => {
    let state = reducer(undefined, listFulfilled);
    state = reducer(
      state,
      createStation.fulfilled({ data: B }, "req-3", { name: B.name })
    );
    expect(state.items.map((s) => s.id)).toEqual(["B", "A"]);
    expect(state.total).toBe(2);
  });

  it("replaces an updated station in place", () => {
    let state = reducer(undefined, listFulfilled);
    state = reducer(
      state,
      updateStation.fulfilled(
        { data: { ...A, name: "گریل" } },
        "req-4",
        { id: "A", name: "گریل" }
      )
    );
    expect(state.items).toEqual([{ ...A, name: "گریل" }]);
  });

  it("drops a deleted station and decrements the total", () => {
    let state = reducer(undefined, listFulfilled);
    state = reducer(state, deleteStation.fulfilled({}, "req-5", "A"));
    expect(state.items).toEqual([]);
    expect(state.total).toBe(0);
  });

  it("remembers the last assignment until it is cleared", () => {
    let state = reducer(
      undefined,
      assignItemStation.fulfilled(
        { data: { itemId: "item-1", stationId: "A" } },
        "req-6",
        { itemId: "item-1", stationId: "A" }
      )
    );
    expect(state.lastAssigned).toEqual({ itemId: "item-1", stationId: "A" });

    state = reducer(state, clearLastAssigned());
    expect(state.lastAssigned).toBeNull();
  });

  it("falls back to the request args when the answer carries no data", () => {
    const state = reducer(
      undefined,
      assignItemStation.fulfilled({}, "req-7", {
        itemId: "item-2",
        stationId: null,
      })
    );
    expect(state.lastAssigned).toEqual({ itemId: "item-2", stationId: null });
  });
});
