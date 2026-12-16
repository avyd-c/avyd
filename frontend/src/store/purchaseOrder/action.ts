import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type {
  CreatePurchaseOrderBody,
  PurchaseOrderListParams,
  ReceivePurchaseOrderBody,
} from "@/features/inventory/purchases";

/** Purchase orders and deliveries (#204): every `/purchase-order` call. */

export const getPurchaseOrders = createAsyncThunk(
  "purchaseOrder/getPurchaseOrders",
  async (params: PurchaseOrderListParams, ThunkAPI) => {
    try {
      const response = await api.get("/purchase-order", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getPurchaseOrder = createAsyncThunk(
  "purchaseOrder/getPurchaseOrder",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(
        `/purchase-order/${encodeURIComponent(id)}`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createPurchaseOrder = createAsyncThunk(
  "purchaseOrder/createPurchaseOrder",
  async (body: CreatePurchaseOrderBody, ThunkAPI) => {
    try {
      const response = await api.post("/purchase-order/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const approvePurchaseOrder = createAsyncThunk(
  "purchaseOrder/approvePurchaseOrder",
  async (purchaseOrderId: string, ThunkAPI) => {
    try {
      const response = await api.post("/purchase-order/approve", {
        purchaseOrderId,
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const receivePurchaseOrder = createAsyncThunk(
  "purchaseOrder/receivePurchaseOrder",
  async (body: ReceivePurchaseOrderBody, ThunkAPI) => {
    try {
      const response = await api.post("/purchase-order/receive", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const cancelPurchaseOrder = createAsyncThunk(
  "purchaseOrder/cancelPurchaseOrder",
  async (
    input: { purchaseOrderId: string; reason?: string },
    ThunkAPI
  ) => {
    try {
      const body: { purchaseOrderId: string; reason?: string } = {
        purchaseOrderId: input.purchaseOrderId,
      };
      const reason = input.reason?.trim();
      if (reason) body.reason = reason;
      const response = await api.post("/purchase-order/cancel", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deletePurchaseOrder = createAsyncThunk(
  "purchaseOrder/deletePurchaseOrder",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(
        `/purchase-order/${encodeURIComponent(id)}`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
