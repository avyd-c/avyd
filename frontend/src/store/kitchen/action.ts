import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";

/**
 * Kitchen display (#203): the queue read and the one allowed status move.
 *
 * The backend route is `/kitchen/orders` for the read and `/kitchen/status`
 * for the write; the wire only ever accepts `to: "ready"` (the board shows the
 * button on a preparing ticket and nothing else). A kitchen token holds
 * `kitchen:read`/`kitchen:write`, so both calls are authenticated and go
 * through `handleError` like every other dashboard request.
 */

export interface KitchenQueueParams {
  /** Only orders with a line routed here, and only that station's lines. */
  stationId?: string;
  page?: number;
  limit?: number;
}

export interface KitchenStatusBody {
  orderId: string;
  /** The only target the DTO accepts. */
  to: "ready";
  /** Optional line for the status history row (max 500). */
  note?: string;
}

export const getKitchenOrders = createAsyncThunk(
  "kitchen/getKitchenOrders",
  async (params: KitchenQueueParams, ThunkAPI) => {
    try {
      const response = await api.get("/kitchen/orders", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const markKitchenOrderReady = createAsyncThunk(
  "kitchen/markKitchenOrderReady",
  async (body: KitchenStatusBody, ThunkAPI) => {
    try {
      const response = await api.post("/kitchen/status", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
