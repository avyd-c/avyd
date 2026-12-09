import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import { objectToFormData } from "@/libs/utils";
import type { UploadMediaInput } from "@/features/media/schemas";

export interface MediaListParams {
  page?: number;
  limit?: number;
  search?: string;
}

export const getMediaList = createAsyncThunk(
  "media/getMediaList",
  async (params: MediaListParams, ThunkAPI) => {
    try {
      const response = await api.get("/media/", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteMedia = createAsyncThunk(
  "media/deleteMedia",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/media/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * Delete several assets in one all-or-nothing request. The body is JSON
 * (`{ ids }` only — the backend ValidationPipe forbids extra fields) and the
 * ids are the current page's selection, so the caller refetches afterwards.
 * A 404 (one id is gone) or 409 (one file is in use) deletes nothing; the
 * backend's translated `message` reaches the toast through `handleError`.
 */
export const bulkDeleteMedia = createAsyncThunk(
  "media/bulkDeleteMedia",
  async (ids: string[], ThunkAPI) => {
    try {
      const response = await api.post("/media/delete-many", { ids });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const uploadMedia = createAsyncThunk(
  "media/uploadMedia",
  async (body: UploadMediaInput, ThunkAPI) => {
    try {
      const response = await api.post("/media/create", objectToFormData(body));
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getMediaStats = createAsyncThunk(
  "media/getMediaStats",
  async (_, ThunkAPI) => {
    try {
      const response = await api.get("/media/stats");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
