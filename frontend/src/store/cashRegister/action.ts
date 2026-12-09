import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type { GetRegisterReportArgs } from "@/features/cash-register/schemas";

export const getCashRegisters = createAsyncThunk(
  "cashRegister/getCashRegisters",
  async (_: void, ThunkAPI) => {
    try {
      // Contract: `GET /cash-register/` (authenticated; employee callers get
      // their linked registers only, unlinked callers get `{ items: [] }`).
      const response = await api.get("/cash-register/");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createCashRegister = createAsyncThunk(
  "cashRegister/createCashRegister",
  async (body: Record<string, unknown>, ThunkAPI) => {
    try {
      const response = await api.post("/cash-register/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateCashRegister = createAsyncThunk(
  "cashRegister/updateCashRegister",
  async (body: Record<string, unknown>, ThunkAPI) => {
    try {
      const response = await api.post("/cash-register/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteCashRegister = createAsyncThunk(
  "cashRegister/deleteCashRegister",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/cash-register/${id}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getRegisterReport = createAsyncThunk(
  "cashRegister/getRegisterReport",
  async (args: GetRegisterReportArgs, ThunkAPI) => {
    try {
      const params: Record<string, string> = {};
      if (args.from) params.from = args.from;
      if (args.to) params.to = args.to;
      const response = await api.get(
        `/cash-register/${encodeURIComponent(args.id)}/report`,
        { params }
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
