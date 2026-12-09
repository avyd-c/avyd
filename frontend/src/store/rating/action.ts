import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import type { ErrorResponse } from "../handleError";
import { handleError } from "../handleError";
import type {
  CreateRatingValues,
  UpdateRatingVisibilityValues,
} from "@/features/rating/schemas";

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

export const fetchItemRatings = createAsyncThunk(
  "rating/fetchItemRatings",
  async (itemId: string, ThunkAPI) => {
    try {
      const response = await api.get("/ratings/", {
        params: { itemId },
      });
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  },
);

export const createItemRating = createAsyncThunk(
  "rating/createItemRating",
  async (body: CreateRatingValues, ThunkAPI) => {
    try {
      const comment = body.comment?.trim();
      const response = await api.post("/ratings/create", {
        itemId: body.itemId,
        deviceId: body.deviceId,
        stars: body.stars,
        ...(comment ? { comment } : {}),
      });
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  },
);

/**
 * Owner moderation (#177): flip one review's visibility. Dashboard-only —
 * auth failures follow the global logout path, never the public rejection.
 */
export const updateRatingVisibility = createAsyncThunk(
  "rating/updateRatingVisibility",
  async (body: UpdateRatingVisibilityValues, ThunkAPI) => {
    try {
      // Exact DTO: ValidationPipe forbids unknown fields — send only these.
      const response = await api.post("/ratings/update", {
        id: body.id,
        visible: body.visible,
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);
