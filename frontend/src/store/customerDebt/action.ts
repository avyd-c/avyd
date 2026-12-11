import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type { SettleDebtValues } from "@/features/customer-debt/schemas";
import {
  buildDebtQuery,
  type DebtQueryArgs,
} from "@/features/customer-debt/pagination";

export const getDebts = createAsyncThunk(
  "customerDebt/getDebts",
  async (args: DebtQueryArgs, ThunkAPI) => {
    try {
      const response = await api.get("/order/debt", {
        params: buildDebtQuery(args),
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
