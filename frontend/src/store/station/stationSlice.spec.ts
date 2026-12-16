import { describe, expect, it } from "vitest";
import {
  createStation,
  deleteStation,
  getStations,
  updateStation,
} from "./action";
import reducer from "./stationSlice";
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

/** The state after one successful list read. */
const loaded = () =>
  reducer(reducer(undefined, getStations.pending("req-1", {})), listFulfilled);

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
    let state = loaded();
    state = reducer(state, getStations.rejected(new Error("403"), "req-2", {}));
    // req-2 was never pending, so the failure of a superseded read is ignored.
    expect(state.error).toBeNull();

    state = reducer(state, getStations.pending("req-3", {}));
    state = reducer(state, getStations.rejected(new Error("403"), "req-3", {}));
    expect(state.items).toEqual([A]);
    expect(state.error).not.toBeNull();
  });

  it("drops a stale answer for a page the owner already left", () => {
    let state = reducer(undefined, getStations.pending("req-old", {}));
    state = reducer(state, getStations.pending("req-new", {}));

    // The older read resolves late with another page's rows.
    state = reducer(
      state,
      getStations.fulfilled(
        { data: [B], meta: { total: 9, page: 2, limit: 100 } },
        "req-old",
        {}
      )
    );
    expect(state.items).toEqual([]);
    expect(state.total).toBe(0);
    expect(state.pending).toBe(true);

    state = reducer(
      state,
      getStations.fulfilled(
        { data: [A], meta: { total: 1, page: 1, limit: 100 } },
        "req-new",
        {}
      )
    );
    expect(state.items).toEqual([A]);
    expect(state.total).toBe(1);
    expect(state.pending).toBe(false);
  });

  it("ignores a stale rejection", () => {
    let state = reducer(undefined, getStations.pending("req-old", {}));
    state = reducer(state, getStations.pending("req-new", {}));

    state = reducer(
      state,
      getStations.rejected(new Error("offline"), "req-old", {})
    );
    expect(state.error).toBeNull();
    expect(state.pending).toBe(true);
    expect(state.listRequestId).toBe("req-new");
  });
});

describe("station writes", () => {
  it("inserts a created station without duplicating it", () => {
    let state = loaded();
    state = reducer(
      state,
      createStation.fulfilled({ data: B }, "req-3", { name: B.name })
    );
    expect(state.items.map((s) => s.id)).toEqual(["B", "A"]);
    expect(state.total).toBe(2);
  });

  it("replaces an updated station in place", () => {
    let state = loaded();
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
    let state = loaded();
    state = reducer(state, deleteStation.fulfilled({}, "req-5", "A"));
    expect(state.items).toEqual([]);
    expect(state.total).toBe(0);
  });
});
