import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type {
  ComplaintType,
  PublicComplaint,
} from "@/features/complaint/schemas";
import {
  createPublicComplaint,
  getComplaint,
  getComplaints,
  getPublicComplaint,
  notifyComplaint,
  updateComplaint,
} from "./action";

export interface ComplaintState {
  items: ComplaintType[];
  total: number;
  page: number;
  limit: number;
  current: ComplaintType | null;
  lastCreated: ComplaintType | null;
  /** Public lookup page (#296) — token-scoped, cleared when the page unmounts. */
  publicComplaint: PublicComplaint | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: ComplaintState = {
  items: [],
  total: 0,
  page: 1,
  limit: 20,
  current: null,
  lastCreated: null,
  publicComplaint: null,
  pending: false,
  error: null,
};

function setPending(state: ComplaintState) {
  state.pending = true;
  state.error = null;
}

function setRejected(state: ComplaintState, error: SerializedError) {
  state.pending = false;
  state.error = error;
}

function setDone(state: ComplaintState) {
  state.pending = false;
  state.error = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number; page: number; limit: number } })
    ?.meta;

const complaintSlice = createSlice({
  name: "complaint",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
    },
    clearLastCreated(state) {
      state.lastCreated = null;
    },
    clearPublicComplaint(state) {
      state.publicComplaint = null;
    },
  },
  extraReducers(builder) {
    const all = [
      createPublicComplaint,
      getComplaints,
      getComplaint,
      getPublicComplaint,
      notifyComplaint,
      updateComplaint,
    ];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error),
      );
    }

    builder.addCase(createPublicComplaint.fulfilled, (state, action) => {
      setDone(state);
      state.lastCreated = dataOf<ComplaintType>(action.payload);
    });

    builder.addCase(getComplaints.fulfilled, (state, action) => {
      setDone(state);
      // `GET /complaint/` answers `data: Complaint[]` plus pagination `meta`.
      const data = dataOf<ComplaintType[]>(action.payload);
      const meta = metaOf(action.payload);
      state.items = data ?? [];
      state.total = meta?.total ?? 0;
      state.page = meta?.page ?? 1;
      state.limit = meta?.limit ?? 20;
    });

    builder.addCase(getComplaint.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf<ComplaintType>(action.payload);
    });

    builder.addCase(getPublicComplaint.fulfilled, (state, action) => {
      setDone(state);
      state.publicComplaint = dataOf<PublicComplaint>(action.payload) ?? null;
    });

    // A successful notify (including `notified: false`, which is still a 200)
    // must clear the shared pending flag.
    builder.addCase(notifyComplaint.fulfilled, setDone);

    builder.addCase(updateComplaint.fulfilled, (state, action) => {
      setDone(state);
      const updated = dataOf<ComplaintType>(action.payload);
      if (updated) {
        state.current = updated;
        state.items = state.items.map((c) =>
          c.id === updated.id ? updated : c,
        );
      }
    });
  },
});

export const { clearCurrent, clearLastCreated, clearPublicComplaint } =
  complaintSlice.actions;
export default complaintSlice.reducer;
