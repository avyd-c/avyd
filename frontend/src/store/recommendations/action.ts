import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import type { ErrorResponse } from "../handleError";
import type { GetRecommendationsParams } from "@/features/recommendations/schemas";

// Public thunks never log the visitor out (no session exists here).
const rejectPublic = (
  error: unknown,
  ThunkAPI: { rejectWithValue: (v: unknown) => unknown },
) => {
  const err = error as ErrorResponse;
  return ThunkAPI.rejectWithValue(
    err.response?.data || "خطای ناشناخته رخ داد.",
  );
};

export const fetchRecommendations = createAsyncThunk(
  "recommendations/fetchRecommendations",
  async (params: GetRecommendationsParams, ThunkAPI) => {
    try {
      // `history` travels comma-joined: one of the three shapes the backend
      // accepts, so the client never depends on an axios bracket format.
      // Empty/absent fields are omitted, never sent as blanks.
      const { history, ...rest } = params;
      const response = await api.get("/recommendations/", {
        params: {
          ...rest,
          ...(history && history.length > 0
            ? { history: history.join(",") }
            : {}),
        },
      });
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  },
);
