import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { StockProposalType } from "@/features/stock-proposal/schemas";
import {
  approveProposal,
  createProposal,
  getProposal,
  getProposals,
  rejectProposal,
} from "./action";

export interface StockProposalState {
  items: StockProposalType[];
  total: number;
  page: number;
  limit: number;
  current: StockProposalType | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: StockProposalState = {
  items: [],
  total: 0,
  page: 1,
  limit: 20,
  current: null,
  pending: false,
  error: null,
};

function setPending(state: StockProposalState) {
  state.pending = true;
  state.error = null;
}

function setRejected(state: StockProposalState, error: SerializedError) {
  state.pending = false;
  state.error = error;
}

function setDone(state: StockProposalState) {
  state.pending = false;
  state.error = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const stockProposalSlice = createSlice({
  name: "stockProposal",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
    },
  },
  extraReducers(builder) {
    const all = [approveProposal, createProposal, getProposal, getProposals, rejectProposal];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error),
      );
    }

    builder.addCase(getProposals.fulfilled, (state, action) => {
      setDone(state);
      // `GET /inventory/proposals` answers via `results.message` (not
      // paginated): `data: { proposals, total, page, limit }`.
      const data = dataOf<{
        proposals: StockProposalType[];
        total: number;
        page: number;
        limit: number;
      }>(action.payload);
      state.items = data?.proposals ?? [];
      state.total = data?.total ?? 0;
      state.page = data?.page ?? 1;
      state.limit = data?.limit ?? 20;
    });

    builder.addCase(getProposal.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf<StockProposalType>(action.payload);
    });

    for (const thunk of [createProposal, approveProposal, rejectProposal]) {
      builder.addCase(thunk.fulfilled, (state, action) => {
        setDone(state);
        const updated = dataOf<StockProposalType>(action.payload);
        if (updated?.id) {
          state.items = state.items.map((p) =>
            p.id === updated.id ? updated : p,
          );
          if (state.current?.id === updated.id) state.current = updated;
        }
      });
    }
  },
});

export const { clearCurrent } = stockProposalSlice.actions;
export default stockProposalSlice.reducer;
