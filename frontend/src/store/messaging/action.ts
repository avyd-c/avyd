import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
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

export const getUnreadCount = createAsyncThunk(
  "messaging/getUnreadCount",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/messages/", {
        params: { isRead: false, page: 1, limit: 1 },
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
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
