import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type {
  FloorSectionType,
  ReservationType,
  TableType,
  WaitlistEntryType,
} from "@/features/tables/types";
import {
  createFloorSection,
  createReservation,
  createTable,
  createWaitlistEntry,
  deleteFloorSection,
  deleteReservation,
  deleteTable,
  deleteWaitlistEntry,
  getFloorSections,
  getReservations,
  getTables,
  getWaitlist,
  updateFloorSection,
  updateReservation,
  updateTable,
  updateWaitlistEntry,
} from "./action";

/**
 * The dining-room slice: one list per resource, each with its own request id so
 * a slow earlier answer can never overwrite a newer filter, plus the shared
 * `pending` / `error` pair every slice keeps (one flag for all thunks, the
 * documented RTK limitation).
 *
 * `lastError` keeps the raw rejection: `SerializedError` drops the envelope's
 * `statusCode`, and the pages need it for the 403 branch.
 */
export interface TablesState {
  tables: TableType[];
  tablesTotal: number;
  tablesRequestId: string | null;
  floorSections: FloorSectionType[];
  floorSectionsTotal: number;
  floorSectionsRequestId: string | null;
  reservations: ReservationType[];
  reservationsTotal: number;
  reservationsRequestId: string | null;
  waitlist: WaitlistEntryType[];
  waitlistTotal: number;
  waitlistRequestId: string | null;
  pending: boolean;
  error: SerializedError | null;
  lastError: unknown;
}

const initialState: TablesState = {
  tables: [],
  tablesTotal: 0,
  tablesRequestId: null,
  floorSections: [],
  floorSectionsTotal: 0,
  floorSectionsRequestId: null,
  reservations: [],
  reservationsTotal: 0,
  reservationsRequestId: null,
  waitlist: [],
  waitlistTotal: 0,
  waitlistRequestId: null,
  pending: false,
  error: null,
  lastError: null,
};

const dataOf = <T>(payload: unknown): T | null =>
  ((payload as { data?: T | null })?.data ?? null) as T | null;

const totalOf = (payload: unknown): number =>
  (payload as { meta?: { total?: number } })?.meta?.total ?? 0;

function setPending(state: TablesState) {
  state.pending = true;
  state.error = null;
  state.lastError = null;
}

function setRejected(
  state: TablesState,
  action: { error: SerializedError; payload?: unknown }
) {
  state.pending = false;
  state.error = action.error;
  state.lastError = action.payload ?? action.error;
}

function setDone(state: TablesState) {
  state.pending = false;
  state.error = null;
  state.lastError = null;
}

const tablesSlice = createSlice({
  name: "tables",
  initialState,
  reducers: {},
  extraReducers(builder) {
    // Mutations only settle the shared request state; the page refetches the
    // list after `.unwrap()` resolves.
    const mutations = [
      createTable,
      updateTable,
      deleteTable,
      createFloorSection,
      updateFloorSection,
      deleteFloorSection,
      createReservation,
      updateReservation,
      deleteReservation,
      createWaitlistEntry,
      updateWaitlistEntry,
      deleteWaitlistEntry,
    ];
    for (const thunk of mutations) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action)
      );
      builder.addCase(thunk.fulfilled, (state) => setDone(state));
    }

    builder.addCase(getTables.pending, (state, action) => {
      setPending(state);
      state.tablesRequestId = action.meta.requestId;
    });
    builder.addCase(getTables.rejected, (state, action) => {
      if (state.tablesRequestId !== action.meta.requestId) return;
      setRejected(state, action);
    });
    builder.addCase(getTables.fulfilled, (state, action) => {
      if (state.tablesRequestId !== action.meta.requestId) return;
      setDone(state);
      state.tables = dataOf<TableType[]>(action.payload) ?? [];
      state.tablesTotal = totalOf(action.payload);
    });

    builder.addCase(getFloorSections.pending, (state, action) => {
      setPending(state);
      state.floorSectionsRequestId = action.meta.requestId;
    });
    builder.addCase(getFloorSections.rejected, (state, action) => {
      if (state.floorSectionsRequestId !== action.meta.requestId) return;
      setRejected(state, action);
    });
    builder.addCase(getFloorSections.fulfilled, (state, action) => {
      if (state.floorSectionsRequestId !== action.meta.requestId) return;
      setDone(state);
      state.floorSections = dataOf<FloorSectionType[]>(action.payload) ?? [];
      state.floorSectionsTotal = totalOf(action.payload);
    });

    builder.addCase(getReservations.pending, (state, action) => {
      setPending(state);
      state.reservationsRequestId = action.meta.requestId;
    });
    builder.addCase(getReservations.rejected, (state, action) => {
      if (state.reservationsRequestId !== action.meta.requestId) return;
      setRejected(state, action);
    });
    builder.addCase(getReservations.fulfilled, (state, action) => {
      if (state.reservationsRequestId !== action.meta.requestId) return;
      setDone(state);
      state.reservations = dataOf<ReservationType[]>(action.payload) ?? [];
      state.reservationsTotal = totalOf(action.payload);
    });

    builder.addCase(getWaitlist.pending, (state, action) => {
      setPending(state);
      state.waitlistRequestId = action.meta.requestId;
    });
    builder.addCase(getWaitlist.rejected, (state, action) => {
      if (state.waitlistRequestId !== action.meta.requestId) return;
      setRejected(state, action);
    });
    builder.addCase(getWaitlist.fulfilled, (state, action) => {
      if (state.waitlistRequestId !== action.meta.requestId) return;
      setDone(state);
      state.waitlist = dataOf<WaitlistEntryType[]>(action.payload) ?? [];
      state.waitlistTotal = totalOf(action.payload);
    });
  },
});

export default tablesSlice.reducer;
