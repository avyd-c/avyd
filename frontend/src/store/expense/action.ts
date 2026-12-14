import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import { expenseListQuery } from "@/features/expense/expense";
import type {
  ExpenseCreatePayload,
  ExpenseFilterState,
  ExpenseUpdatePayload,
} from "@/features/expense/schemas";

/**
 * The expense ledger's server calls (#273, backend #271). This file is the
 * only place the `/expense` endpoints are reached; the page reads the slice.
 *
 * Every call is authenticated, so a 401 goes through `handleError` and ends the
 * session instead of being swallowed locally.
 */

/** One page of the tenant's ledger, narrowed by the optional filters. */
export const getExpenses = createAsyncThunk(
  "expense/getExpenses",
  async (filters: ExpenseFilterState | void, ThunkAPI) => {
    try {
      const response = await api.get("/expense", {
        params: expenseListQuery(filters ?? {}),
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createExpense = createAsyncThunk(
  "expense/createExpense",
  async (body: ExpenseCreatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/expense/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateExpense = createAsyncThunk(
  "expense/updateExpense",
  async (body: ExpenseUpdatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/expense/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteExpense = createAsyncThunk(
  "expense/deleteExpense",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/expense/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
