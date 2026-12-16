import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type {
  CreateSupplierBody,
  SupplierListParams,
  UpdateSupplierBody,
} from "@/features/inventory/suppliers";

/** Supplier directory (#204): every `/supplier` call lives here. */

export const getSuppliers = createAsyncThunk(
  "supplier/getSuppliers",
  async (params: SupplierListParams, ThunkAPI) => {
    try {
      const response = await api.get("/supplier", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getSupplier = createAsyncThunk(
  "supplier/getSupplier",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(`/supplier/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createSupplier = createAsyncThunk(
  "supplier/createSupplier",
  async (body: CreateSupplierBody, ThunkAPI) => {
    try {
      const response = await api.post("/supplier/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateSupplier = createAsyncThunk(
  "supplier/updateSupplier",
  async (body: UpdateSupplierBody, ThunkAPI) => {
    try {
      const response = await api.post("/supplier/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteSupplier = createAsyncThunk(
  "supplier/deleteSupplier",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/supplier/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
