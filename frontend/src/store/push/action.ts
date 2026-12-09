import { createAsyncThunk } from "@reduxjs/toolkit";
import api from "@/libs/axios";
import { handleError, type ErrorResponse } from "@/store/handleError";

export interface SubscribePushBody {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
}

export interface PushSubscriptionResponse {
  id: string;
  endpoint: string;
  createdAt: string;
}

/** Public route — 401 must not trigger global logout. */
export const getVapidKey = createAsyncThunk(
  "push/getVapidKey",
  async (): Promise<{ publicKey: string }> => {
    const res = await api.get("/push/vapid-key");
    return res.data.data as { publicKey: string };
  },
);

export const subscribePush = createAsyncThunk(
  "push/subscribe",
  async (body: SubscribePushBody, thunkAPI) => {
    try {
      const res = await api.post("/push/subscribe", body);
      return res.data as { data: PushSubscriptionResponse; message: string };
    } catch (error: unknown) {
      return handleError(error as ErrorResponse, thunkAPI);
    }
  },
);

export const unsubscribePush = createAsyncThunk(
  "push/unsubscribe",
  async ({ id }: { id: string }, thunkAPI) => {
    try {
      const res = await api.delete(`/push/subscription/${encodeURIComponent(id)}`);
      return res.data;
    } catch (error: unknown) {
      return handleError(error as ErrorResponse, thunkAPI);
    }
  },
);