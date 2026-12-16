import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";

/**
 * Kitchen stations (#203): the prep areas a menu item can be routed to.
 *
 * Reads are capability-gated (`kitchen:read`) on the backend so a kitchen
 * token can render its board; writes are owner/admin configuration. Every
 * call is authenticated and goes through `handleError`.
 */

export interface StationsListParams {
  page?: number;
  limit?: number;
  /** `true`/`false` as a query string; omitted lists both states. */
  isActive?: boolean;
}

export interface CreateStationBody {
  name: string;
  isActive?: boolean;
  sortOrder?: number;
}

export interface UpdateStationBody {
  id: string;
  name?: string;
  isActive?: boolean;
  sortOrder?: number;
}

export interface AssignItemStationBody {
  itemId: string;
  /** Omitted or null unroutes the item. */
  stationId?: string | null;
}

export const getStations = createAsyncThunk(
  "station/getStations",
  async (params: StationsListParams, ThunkAPI) => {
    try {
      const response = await api.get("/station", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createStation = createAsyncThunk(
  "station/createStation",
  async (body: CreateStationBody, ThunkAPI) => {
    try {
      const response = await api.post("/station/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateStation = createAsyncThunk(
  "station/updateStation",
  async (body: UpdateStationBody, ThunkAPI) => {
    try {
      const response = await api.post("/station/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteStation = createAsyncThunk(
  "station/deleteStation",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/station/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const assignItemStation = createAsyncThunk(
  "station/assignItemStation",
  async (body: AssignItemStationBody, ThunkAPI) => {
    try {
      const response = await api.post("/station/assign", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
