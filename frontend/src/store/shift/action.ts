import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";

export const getShifts = createAsyncThunk(
  "shift/getShifts",
  async (params: { employeeId?: string; from?: string; to?: string } | void, ThunkAPI) => {
    try {
      const response = await api.get("/shift/", { params: params || {} });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getOpenShift = createAsyncThunk(
  "shift/getOpenShift",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/shift/open");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const clockIn = createAsyncThunk(
  "shift/clockIn",
  async (
    body: { cashRegisterId: string; employeeId?: string; openingCash?: number },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/shift/clock-in", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const clockOut = createAsyncThunk(
  "shift/clockOut",
  async (
    body: { shiftId: string; closingCash?: number; notes?: string },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/shift/clock-out", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getShiftReport = createAsyncThunk(
  "shift/getShiftReport",
  async (
    params: { cashRegisterId?: string; from?: string; to?: string } | void,
    ThunkAPI
  ) => {
    try {
      const response = await api.get("/shift/report", { params: params || {} });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getPerformance = createAsyncThunk(
  "shift/getPerformance",
  async (params: { from?: string; to?: string } | void, ThunkAPI) => {
    try {
      const response = await api.get("/shift/performance", { params: params || {} });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
