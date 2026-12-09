import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type { SettleDebtValues } from "@/features/customer-debt/schemas";

export const getDebts = createAsyncThunk(
  "customerDebt/getDebts",
  async (search: string | undefined, ThunkAPI) => {
    try {
      const response = await api.get("/order/debt", {
        params: search ? { search } : {},
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getDebtDetail = createAsyncThunk(
  "customerDebt/getDebtDetail",
  async (orderId: string, ThunkAPI) => {
    try {
      const response = await api.get(`/order/debt/${encodeURIComponent(orderId)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const settleDebt = createAsyncThunk(
  "customerDebt/settleDebt",
  async (body: SettleDebtValues, ThunkAPI) => {
    try {
      const response = await api.post("/order/debt/settle", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
