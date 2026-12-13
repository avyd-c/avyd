import {
  createSlice,
  PayloadAction,
  type UnknownAction,
} from "@reduxjs/toolkit";
import { getApiMessage } from "@/libs/api-errors";
import { isSubscriptionGoneError } from "@/features/push/status";
import { getVapidKey, subscribePush, unsubscribePush } from "./action";

export type PushSliceState = {
  vapidKey: string;
  subscriptionId: string | null;
  endpoint: string | null;
  subscribed: boolean;
  /** What the browser sent when it subscribed; kept for inspection. */
  userAgent: string | null;
  /** The server's `createdAt` for the current subscription. */
  subscribedAt: string | null;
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
  userAgent: null,
  subscribedAt: null,
  vapidPending: false,
  subscribePending: false,
  unsubscribePending: false,
  error: null,
};

/**
 * redux-persist's rehydrate action type. Importing the package for one string
 * is not worth it, and the value is part of its public wire contract.
 */
const REHYDRATE = "persist/REHYDRATE";

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Keep only the durable facts of a subscription across a reload: the server id
 * and whether it is on. Everything else in the slice is either server state
 * re-learned from the subscription itself (endpoint, userAgent, createdAt),
 * public data refetched on mount (vapidKey), or a request flag.
 *
 * Pending flags and errors describe a request in this tab: a reload can land
 * mid-request and a persisted `pending: true` would otherwise brick the
 * controls until localStorage is cleared. The persisted `subscribed` flag is
 * only trusted with its id: without one the page cannot call DELETE, so it
 * reads as off until the registrar heals the id.
 */
function sanitizePersistedPush(
  inbound: Partial<PushSliceState>,
  current: PushSliceState | undefined
): PushSliceState {
  const subscriptionId = stringOrNull(inbound.subscriptionId);
  return {
    ...initialState,
    // Never restored from storage, but a key fetched before rehydration
    // completed is live and must not be wiped by the merge.
    vapidKey: current?.vapidKey ?? "",
    subscriptionId,
    subscribed: Boolean(inbound.subscribed && subscriptionId),
  };
}

/** Forgets this device's server subscription; leaves the pending flags alone. */
function clearSubscription(state: PushSliceState): void {
  state.subscriptionId = null;
  state.endpoint = null;
  state.subscribed = false;
  state.userAgent = null;
  state.subscribedAt = null;
}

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
        state.error = getApiMessage(
          action.payload,
          "دریافت کلید اعلان‌ها ناموفق بود."
        );
      })
      .addCase(subscribePush.pending, (state) => {
        state.subscribePending = true;
        state.error = null;
      })
      .addCase(subscribePush.fulfilled, (state, action) => {
        state.subscribePending = false;
        state.subscriptionId = action.payload.data.id;
        state.endpoint = action.payload.data.endpoint;
        state.subscribed = true;
        state.subscribedAt = action.payload.data.createdAt;
        state.userAgent = action.meta.arg.userAgent ?? null;
      })
      .addCase(subscribePush.rejected, (state, action) => {
        state.subscribePending = false;
        state.error = getApiMessage(
          action.payload,
          "فعال‌سازی اعلان‌ها ناموفق بود."
        );
      })
      .addCase(unsubscribePush.pending, (state) => {
        state.unsubscribePending = true;
        state.error = null;
      })
      .addCase(unsubscribePush.fulfilled, (state) => {
        state.unsubscribePending = false;
        clearSubscription(state);
      })
      .addCase(unsubscribePush.rejected, (state, action) => {
        state.unsubscribePending = false;
        // 404 = the row is already gone (a stale persisted id): the DELETE
        // achieved its goal, so the page goes off instead of offering a retry
        // that can never succeed.
        if (isSubscriptionGoneError(action.payload)) {
          clearSubscription(state);
          return;
        }
        // Any other failure keeps the previous subscription: the server still
        // has the row, so the page must stay "on" and offer a retry instead of
        // pretending it is off.
        state.error = getApiMessage(
          action.payload,
          "غیرفعال‌سازی اعلان‌ها ناموفق بود."
        );
      });
  },
});

export const { clearPushError } = pushSlice.actions;

const baseReducer = pushSlice.reducer;

/**
 * The slice reducer plus a rehydration guard.
 *
 * Returning a fresh object for REHYDRATE is deliberate: redux-persist's
 * autoMergeLevel1 only merges a slice the reducer left untouched, so returning
 * the sanitized state is exactly what stops the raw persisted payload from
 * winning over it.
 */
export default function pushReducer(
  state: PushSliceState | undefined,
  action: UnknownAction
): PushSliceState {
  if (action.type === REHYDRATE) {
    const payload =
      "payload" in action
        ? (action.payload as { push?: Partial<PushSliceState> } | undefined)
        : undefined;
    if (payload?.push) return sanitizePersistedPush(payload.push, state);
  }
  return baseReducer(state, action);
}
