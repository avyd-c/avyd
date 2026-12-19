import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import type { AppDispatch, RootState } from "@/store";
import { ErrorResponse, handleError } from "../handleError";
import { shouldFetchUnread } from "@/features/messaging/unread";
import type {
  CreateMessageValues,
  UpdateMessageValues,
} from "@/features/messaging/schemas";

export interface MessageListParams {
  kind?: string;
  isRead?: boolean;
  search?: string;
  page?: number;
  limit?: number;
}

/** `handleError` dispatches the logout pair, so the thunk needs the real store types. */
interface MessagingThunkConfig {
  state: RootState;
  dispatch: AppDispatch;
  rejectValue: unknown;
}

const stripEmpty = (obj: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== "" && v !== undefined)
  );

export const getMessages = createAsyncThunk(
  "messaging/getMessages",
  async (params: MessageListParams, ThunkAPI) => {
    try {
      const response = await api.get("/messages/", { params: stripEmpty(params as Record<string, unknown>) });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * The unread-messages badge, fetched at most once per TTL window (issue #378).
 *
 * Three call sites mount together (desktop header, mobile tab bar, «بیشتر»),
 * so `condition` reads the live store at dispatch time and collapses the burst
 * into one request; `shouldFetchUnread` is the pure decision. `force` belongs
 * to the messages page, whose refresh follows a read/delete and must not be
 * throttled away. A skipped dispatch touches no slice state.
 */
export const getUnreadCount = createAsyncThunk<
  unknown,
  boolean | void,
  MessagingThunkConfig
>(
  "messaging/getUnreadCount",
  async (_force, ThunkAPI) => {
    try {
      const response = await api.get("/messages/", {
        params: { isRead: false, page: 1, limit: 1 },
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
  {
    condition: (force, { getState }) => {
      const { unreadFetchedAt, unreadPending } = getState().messaging;
      return shouldFetchUnread({
        fetchedAt: unreadFetchedAt,
        pending: unreadPending,
        force: force === true,
      });
    },
  }
);

export const getMessage = createAsyncThunk(
  "messaging/getMessage",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(`/messages/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createMessage = createAsyncThunk(
  "messaging/createMessage",
  async (body: CreateMessageValues, ThunkAPI) => {
    try {
      const response = await api.post("/messages/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateMessage = createAsyncThunk(
  "messaging/updateMessage",
  async (body: UpdateMessageValues, ThunkAPI) => {
    try {
      const response = await api.post("/messages/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteMessage = createAsyncThunk(
  "messaging/deleteMessage",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/messages/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
