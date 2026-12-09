import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { getVapidKey, subscribePush, unsubscribePush } from "./action";
import type { PushSubscriptionResponse } from "./action";

export type PushSliceState = {
  vapidKey: string;
  subscriptionId: string | null;
  endpoint: string | null;
  subscribed: boolean;
  vapidPending: boolean;
  subscribePending: boolean;
  unsubscribePending: boolean;
  error: string | null;
};

const initialState: PushSliceState = {
  vapidKey: "",
  subscriptionId: null,
  endpoint: null,
  subscribed: false,
  vapidPending: false,
  subscribePending: false,
  unsubscribePending: false,
  error: null,
};

const pushSlice = createSlice({
  name: "push",
  initialState,
  reducers: {
    clearPushError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(getVapidKey.pending, (state) => {
        state.vapidPending = true;
        state.error = null;
      })
      .addCase(getVapidKey.fulfilled, (state, action: PayloadAction<{ publicKey: string }>) => {
        state.vapidPending = false;
        state.vapidKey = action.payload.publicKey;
      })
      .addCase(getVapidKey.rejected, (state, action) => {
        state.vapidPending = false;
        state.error = action.error.message ?? "Failed to get VAPID key";
      })
      .addCase(subscribePush.pending, (state) => {
        state.subscribePending = true;
        state.error = null;
      })
      .addCase(subscribePush.fulfilled, (state, action: PayloadAction<{ data: PushSubscriptionResponse; message: string }>) => {
        state.subscribePending = false;
        state.subscriptionId = action.payload.data.id;
        state.endpoint = action.payload.data.endpoint;
        state.subscribed = true;
      })
      .addCase(subscribePush.rejected, (state, action) => {
        state.subscribePending = false;
        state.error = action.error.message ?? "Subscription failed";
      })
      .addCase(unsubscribePush.pending, (state) => {
        state.unsubscribePending = true;
        state.error = null;
      })
      .addCase(unsubscribePush.fulfilled, (state) => {
        state.unsubscribePending = false;
        state.subscriptionId = null;
        state.endpoint = null;
        state.subscribed = false;
      })
      .addCase(unsubscribePush.rejected, (state, action) => {
        state.unsubscribePending = false;
        state.error = action.error.message ?? "Unsubscription failed";
      });
  },
});

export const { clearPushError } = pushSlice.actions;
export default pushSlice.reducer;