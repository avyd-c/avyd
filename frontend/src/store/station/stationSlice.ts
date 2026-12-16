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
  /**
   * Request id of the newest list read. A page switch can leave an older read
   * in flight; only the latest answer may write the list.
   */
  listRequestId: string | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: StationState = {
  items: [],
  total: 0,
  page: 1,
  limit: 100,
  listRequestId: null,
  pending: false,
  error: null,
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
  reducers: {},
  extraReducers(builder) {
    builder.addCase(getStations.pending, (state, action) => {
      setPending(state);
      state.listRequestId = action.meta.requestId;
    });
    builder.addCase(getStations.rejected, (state, action) => {
      if (state.listRequestId !== action.meta.requestId) return;
      state.listRequestId = null;
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(getStations.fulfilled, (state, action) => {
      if (state.listRequestId !== action.meta.requestId) return;
      state.listRequestId = null;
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
      // Inserted at the top so the new station is visible immediately; the
      // next list read is the authority on the filtered set and the total.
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
    builder.addCase(assignItemStation.fulfilled, (state) => {
      state.pending = false;
      state.error = null;
    });
  },
});

export default stationSlice.reducer;
