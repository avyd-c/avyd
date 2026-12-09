import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type {
  CreatedRating,
  RatingAggregate,
} from "@/features/rating/schemas";
import { createItemRating, fetchItemRatings, updateRatingVisibility } from "./action";

export interface RatingState {
  /** Aggregate per menu item, keyed by `itemId`. Never persisted. */
  byItemId: Record<string, RatingAggregate>;
  lastCreated: CreatedRating | null;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: RatingState = {
  byItemId: {},
  lastCreated: null,
  pending: false,
  error: null,
};

function setPending(state: RatingState) {
  state.pending = true;
  state.error = null;
}

function setRejected(state: RatingState, error: SerializedError) {
  state.pending = false;
  state.error = error;
}

function setDone(state: RatingState) {
  state.pending = false;
  state.error = null;
}

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const ratingSlice = createSlice({
  name: "rating",
  initialState,
  reducers: {
    clearLastCreated(state) {
      state.lastCreated = null;
    },
  },
  extraReducers(builder) {
    const all = [fetchItemRatings, createItemRating, updateRatingVisibility];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error),
      );
    }

    builder.addCase(fetchItemRatings.fulfilled, (state, action) => {
      setDone(state);
      const aggregate = dataOf<RatingAggregate>(action.payload);
      if (aggregate?.itemId) {
        state.byItemId[aggregate.itemId] = aggregate;
      }
    });

    builder.addCase(createItemRating.fulfilled, (state, action) => {
      setDone(state);
      // The aggregate is refreshed by a follow-up `fetchItemRatings`: an
      // upsert changes the average without changing the count, so no local
      // arithmetic here could stay correct.
      state.lastCreated = dataOf<CreatedRating>(action.payload) ?? null;
    });

    // The page re-reads the item aggregate after a toggle, so the slice
    // only needs its `pending` flag cleared here.
    builder.addCase(updateRatingVisibility.fulfilled, setDone);
  },
});

export const { clearLastCreated } = ratingSlice.actions;
export default ratingSlice.reducer;
