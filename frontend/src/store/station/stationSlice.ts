import { createSlice, SerializedError } from "@reduxjs/toolkit";
import {
  assignItemStation,
  createStation,
  deleteStation,
  getStations,
  updateStation,
} from "./action";

/**
 * One kitchen station on the wire (#203), from `GET /station`. `itemCount` is
 * how many menu items are currently routed here; `id` and `_id` are the same
 * uuid (`withWireId` keeps the legacy `_id` for old readers).
 */
export type StationType = {
  id: string;
  _id?: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  itemCount: number;
  createdAt?: string;
  updatedAt?: string;
};

export interface StationState {
  items: StationType[];
  total: number;
  page: number;
  limit: number;
  pending: boolean;
  error: SerializedError | null;
  /**
   * The last successful `POST /station/assign` answer, so the item form can
   * report what was routed without re-reading the item.
   */
  lastAssigned: { itemId: string; stationId: string | null } | null;
}

const initialState: StationState = {
  items: [],
  total: 0,
  page: 1,
  limit: 100,
  pending: false,
  error: null,
  lastAssigned: null,
};

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number; page: number; limit: number } })
    ?.meta;

/**
 * The station-write pending/error pair. One shared `pending` per slice is the
 * house rule; the modals read it to disable their submits.
 */
const setPending = (state: StationState) => {
  state.pending = true;
  state.error = null;
};

const stationSlice = createSlice({
  name: "station",
  initialState,
  reducers: {
    /** Drop the last assignment answer when leaving the item form. */
    clearLastAssigned(state) {
      state.lastAssigned = null;
    },
  },
  extraReducers(builder) {
    builder.addCase(getStations.pending, setPending);
    builder.addCase(getStations.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(getStations.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      state.items = dataOf<StationType[]>(action.payload) ?? [];
      const meta = metaOf(action.payload);
      state.total = meta?.total ?? 0;
      state.page = meta?.page ?? 1;
      state.limit = meta?.limit ?? state.limit;
    });

    builder.addCase(createStation.pending, setPending);
    builder.addCase(createStation.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(createStation.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      const created = dataOf<StationType>(action.payload);
      // A created station is active by default; only insert it when the
      // current list is not filtered to another state.
      if (created?.id) {
        state.items = [created, ...state.items.filter((s) => s.id !== created.id)];
        state.total += 1;
      }
    });

    builder.addCase(updateStation.pending, setPending);
    builder.addCase(updateStation.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(updateStation.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      const updated = dataOf<StationType>(action.payload);
      if (updated?.id) {
        state.items = state.items.map((s) => (s.id === updated.id ? updated : s));
      }
    });

    builder.addCase(deleteStation.pending, setPending);
    builder.addCase(deleteStation.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(deleteStation.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      state.items = state.items.filter((s) => s.id !== action.meta.arg);
      state.total = Math.max(0, state.total - 1);
    });

    builder.addCase(assignItemStation.pending, setPending);
    builder.addCase(assignItemStation.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(assignItemStation.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      const assigned = dataOf<{ itemId: string; stationId: string | null }>(
        action.payload
      );
      state.lastAssigned = assigned ?? {
        itemId: action.meta.arg.itemId,
        stationId: action.meta.arg.stationId ?? null,
      };
    });
  },
});

export const { clearLastAssigned } = stationSlice.actions;
export default stationSlice.reducer;
