import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type { CustomerProfileValues } from "@/features/customer/schemas";
import {
  buildCustomerListQuery,
  type CustomerListArgs,
} from "@/features/customer/list";
import type { CustomerNotesBody } from "@/features/customer/types";

/**
 * Customer (CRM) endpoints (#194) — the only place they are called.
 * Every route is authenticated, so failures go through `handleError` (a dead
 * session logs out; everything else rejects with the envelope).
 */

export const getCustomers = createAsyncThunk(
  "customer/getCustomers",
  async (args: CustomerListArgs, ThunkAPI) => {
    try {
      const response = await api.get("/customer", {
        params: buildCustomerListQuery(args),
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const getCustomer = createAsyncThunk(
  "customer/getCustomer",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(`/customer/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const createCustomer = createAsyncThunk(
  "customer/createCustomer",
  async (body: Pick<CustomerProfileValues, "name" | "phone">, ThunkAPI) => {
    try {
      const response = await api.post("/customer/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

/** Profile edits and notes-tab saves share this route (`UpdateCustomerDto`). */
export const updateCustomer = createAsyncThunk(
  "customer/updateCustomer",
  async (body: CustomerProfileValues | CustomerNotesBody, ThunkAPI) => {
    try {
      const response = await api.post("/customer/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const deleteCustomer = createAsyncThunk(
  "customer/deleteCustomer",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/customer/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);
