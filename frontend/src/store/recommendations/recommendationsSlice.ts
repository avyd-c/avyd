import { createSlice, SerializedError } from "@reduxjs/toolkit";
import type { RecommendationItem } from "@/features/recommendations/schemas";
import { fetchRecommendations } from "./action";

export interface RecommendationsState {
  /** Last fetched picks for the open menu. Never persisted. */
  items: RecommendationItem[];
  pending: boolean;
  error: SerializedError | null;
}

const initialState: RecommendationsState = {
  items: [],
  pending: false,
  error: null,
};

const dataOf = <T>(payload: unknown): T =>
  (payload as { data?: T })?.data as T;

const recommendationsSlice = createSlice({
  name: "recommendations",
  initialState,
  reducers: {
    clearRecommendations(state) {
      state.items = [];
    },
  },
  extraReducers(builder) {
    builder.addCase(fetchRecommendations.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(fetchRecommendations.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(fetchRecommendations.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      // The service only emits known, available ids — an absent shape still
      // resolves to an empty strip, never to stale picks from another menu.
      state.items = dataOf<{ items?: RecommendationItem[] }>(
        action.payload,
      )?.items ?? [];
    });
  },
});

export const { clearRecommendations } = recommendationsSlice.actions;
export default recommendationsSlice.reducer;
