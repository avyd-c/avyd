import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type {
  CreateInventoryCountBody,
  InventoryCountListParams,
  UpdateInventoryCountBody,
} from "@/features/inventory/counts";

/** Physical stock counts (#204): every `/inventory-count` call. */

export const getInventoryCounts = createAsyncThunk(
  "inventoryCount/getInventoryCounts",
  async (params: InventoryCountListParams, ThunkAPI) => {
    try {
      const response = await api.get("/inventory-count", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getInventoryCount = createAsyncThunk(
  "inventoryCount/getInventoryCount",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(
        `/inventory-count/${encodeURIComponent(id)}`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createInventoryCount = createAsyncThunk(
  "inventoryCount/createInventoryCount",
  async (body: CreateInventoryCountBody, ThunkAPI) => {
    try {
      const response = await api.post("/inventory-count/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateInventoryCount = createAsyncThunk(
  "inventoryCount/updateInventoryCount",
  async (body: UpdateInventoryCountBody, ThunkAPI) => {
    try {
      const response = await api.post("/inventory-count/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const submitInventoryCount = createAsyncThunk(
  "inventoryCount/submitInventoryCount",
  async (countId: string, ThunkAPI) => {
    try {
      const response = await api.post("/inventory-count/submit", { countId });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const approveInventoryCount = createAsyncThunk(
  "inventoryCount/approveInventoryCount",
  async (countId: string, ThunkAPI) => {
    try {
      const response = await api.post("/inventory-count/approve", { countId });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const cancelInventoryCount = createAsyncThunk(
  "inventoryCount/cancelInventoryCount",
  async (countId: string, ThunkAPI) => {
    try {
      const response = await api.post("/inventory-count/cancel", { countId });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteInventoryCount = createAsyncThunk(
  "inventoryCount/deleteInventoryCount",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(
        `/inventory-count/${encodeURIComponent(id)}`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
